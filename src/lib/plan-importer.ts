import { z } from 'zod';
import { dbQuery, dbQueryOne } from './db';
import { randomId, sha256Hex } from './crypto';
import { addDays, isValidYmd } from './timezone';
import type {
  DayMeta,
  PlanRecord,
  RaceTarget,
  RawPlanJson,
  SessionRecord,
  TrainingZonesGuide,
} from './types';

const sessionTypeSchema = z.enum([
  'pool',
  'open_water',
  'bike',
  'run',
  'brick_run',
  'strength',
  'marathon',
  'triathlon',
]);

const sessionSlotSchema = z.enum(['morning', 'evening', 'flexible', 'after_bike']);

const rawSessionSchema = z.object({
  id: z.string().min(1),
  type: sessionTypeSchema,
  minutes: z.number().int().positive().nullable(),
  description: z.string().min(1),
  slot: sessionSlotSchema,
  optional: z.boolean(),
});

const rawDaySchema = z.object({
  date: z.string().refine(isValidYmd, '日期格式須為 YYYY-MM-DD'),
  week: z.number().int().positive(),
  eveningClass: z.boolean(),
  rest: z.boolean(),
  sessions: z.array(rawSessionSchema),
});

const rawWeekSchema = z.object({
  week: z.number().int().positive(),
  title: z.string().min(1),
  note: z.string(),
  minutes: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
});

export const rawPlanSchema = z.object({
  timezone: z.string().min(1),
  weeks: z.array(rawWeekSchema).min(1),
  days: z.array(rawDaySchema).min(1),
});

export interface PlanValidationSummary {
  valid: boolean;
  errors: string[];
  warnings: string[];
  stats: {
    timezone: string;
    startDate: string;
    endDate: string;
    weekCount: number;
    dayCount: number;
    contiguousDays: boolean;
    uniqueSessionCount: number;
    raceCount: number;
    restDayCount: number;
    optionalCount: number;
    totalTrainingMinutes: number;
    matchesSeventeenWeekSpec: boolean;
  };
  raceTargets: RaceTarget[];
  plan?: RawPlanJson;
}

export function validatePlanJson(input: unknown): PlanValidationSummary {
  const parsed = rawPlanSchema.safeParse(input);
  if (!parsed.success) {
    return {
      valid: false,
      errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      warnings: [],
      stats: {
        timezone: '',
        startDate: '',
        endDate: '',
        weekCount: 0,
        dayCount: 0,
        contiguousDays: false,
        uniqueSessionCount: 0,
        raceCount: 0,
        restDayCount: 0,
        optionalCount: 0,
        totalTrainingMinutes: 0,
        matchesSeventeenWeekSpec: false,
      },
      raceTargets: [],
    };
  }

  const plan = parsed.data;
  const errors: string[] = [];
  const warnings: string[] = [];

  if (plan.timezone !== 'Asia/Taipei') {
    warnings.push(`時區為 ${plan.timezone}，系統將以 Asia/Taipei 作為顯示基準。`);
  }

  // Sort check & contiguous days check
  const sortedDays = [...plan.days].sort((a, b) => a.date.localeCompare(b.date));
  let contiguousDays = true;
  const dateSet = new Set<string>();
  for (let i = 0; i < sortedDays.length; i++) {
    const d = sortedDays[i];
    if (dateSet.has(d.date)) {
      errors.push(`重複日期：${d.date}`);
      contiguousDays = false;
    }
    dateSet.add(d.date);
    if (i > 0) {
      const expected = addDays(sortedDays[i - 1].date, 1);
      if (d.date !== expected) {
        errors.push(`日期不連續：${sortedDays[i - 1].date} 之後應為 ${expected}，實際為 ${d.date}`);
        contiguousDays = false;
      }
    }
  }

  const weekMap = new Map(plan.weeks.map((w) => [w.week, w]));
  const computedWeekMinutes = new Map<number, number>();
  const seenSessionIds = new Set<string>();
  let restDayCount = 0;
  let raceCount = 0;
  let optionalCount = 0;
  let totalTrainingMinutes = 0;
  const raceTargets: RaceTarget[] = [];

  for (const day of sortedDays) {
    if (!weekMap.has(day.week)) {
      errors.push(`${day.date} 所屬週次 W${day.week} 未定義於 weeks 陣列`);
    }
    if (day.rest) {
      restDayCount += 1;
      if (day.sessions.length > 0) {
        errors.push(`${day.date} 標記為休息日，但仍包含 ${day.sessions.length} 筆課程`);
      }
    }

    let hasBikeEarlier = false;
    for (const s of day.sessions) {
      if (seenSessionIds.has(s.id)) {
        errors.push(`重複的課程 ID：${s.id}`);
      }
      seenSessionIds.add(s.id);

      if (s.optional) optionalCount += 1;

      if (day.eveningClass && s.slot === 'evening') {
        errors.push(`${day.date} 晚上有課（eveningClass），但課程 ${s.id} 排於 evening 時段`);
      }

      if (s.slot === 'after_bike' && !hasBikeEarlier) {
        errors.push(`${day.date} 課程 ${s.id}（after_bike）必須接在當日單車課之後`);
      }
      if (s.type === 'bike') {
        hasBikeEarlier = true;
      }

      if (s.minutes === null || s.type === 'marathon' || s.type === 'triathlon') {
        raceCount += 1;
        if (s.minutes !== null) {
          warnings.push(`${day.date} 正賽 ${s.id} 的 minutes 建議設為 null，不計入週訓練總時數`);
        }
        const cleanedTitle = s.description.replace(/^正賽\s*/, '').trim();
        raceTargets.push({
          id: s.id,
          name: cleanedTitle || s.description,
          date: day.date,
          type: s.type === 'marathon' ? 'marathon' : s.type === 'triathlon' ? 'triathlon' : 'other',
        });
      } else {
        totalTrainingMinutes += s.minutes;
        computedWeekMinutes.set(day.week, (computedWeekMinutes.get(day.week) ?? 0) + s.minutes);
      }
    }
  }

  for (const w of plan.weeks) {
    const sum = computedWeekMinutes.get(w.week) ?? 0;
    if (sum !== w.minutes) {
      errors.push(`W${String(w.week).padStart(2, '0')} 宣告訓練分鐘為 ${w.minutes}，但各日加總為 ${sum}`);
    }
    if (sum > w.limit) {
      warnings.push(`W${String(w.week).padStart(2, '0')} 計畫總量 ${sum} 分超過週上限 ${w.limit} 分`);
    }
  }

  const startDate = sortedDays[0]?.date ?? '';
  const endDate = sortedDays[sortedDays.length - 1]?.date ?? '';

  const matchesSeventeenWeekSpec =
    plan.weeks.length === 17 &&
    sortedDays.length === 116 &&
    contiguousDays &&
    seenSessionIds.size === 149 &&
    raceCount === 2 &&
    restDayCount === 13 &&
    totalTrainingMinutes === 8610;

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stats: {
      timezone: plan.timezone,
      startDate,
      endDate,
      weekCount: plan.weeks.length,
      dayCount: sortedDays.length,
      contiguousDays,
      uniqueSessionCount: seenSessionIds.size,
      raceCount,
      restDayCount,
      optionalCount,
      totalTrainingMinutes,
      matchesSeventeenWeekSpec,
    },
    raceTargets,
    plan: {
      timezone: plan.timezone,
      weeks: plan.weeks,
      days: sortedDays,
    },
  };
}

export interface PlanImportDiffItem {
  externalSessionId: string;
  date: string;
  description: string;
  minutes: number | null;
  action: 'add' | 'update' | 'unchanged' | 'protected';
  detail?: string;
}

export interface PlanImportPreview {
  validation: PlanValidationSummary;
  diff: {
    added: number;
    updated: number;
    unchanged: number;
    protected: number;
    items: PlanImportDiffItem[];
  };
}

export async function previewPlanImport(
  ownerId: string,
  input: unknown
): Promise<PlanImportPreview> {
  const validation = validatePlanJson(input);
  if (!validation.valid || !validation.plan) {
    return {
      validation,
      diff: { added: 0, updated: 0, unchanged: 0, protected: 0, items: [] },
    };
  }

  const existingRes = await dbQuery<SessionRecord>(
    `SELECT * FROM sessions WHERE owner_id = $1`,
    [ownerId]
  );
  const existingMap = new Map(existingRes.rows.map((s) => [s.external_session_id, s]));

  let added = 0;
  let updated = 0;
  let unchanged = 0;
  let protectedCount = 0;
  const items: PlanImportDiffItem[] = [];

  for (const day of validation.plan.days) {
    for (const s of day.sessions) {
      const ex = existingMap.get(s.id);
      if (!ex) {
        added += 1;
        items.push({
          externalSessionId: s.id,
          date: day.date,
          description: s.description,
          minutes: s.minutes,
          action: 'add',
          detail: '新增課程',
        });
        continue;
      }

      const isProtected =
        ex.status !== 'pending' ||
        ex.has_manual_adjustment ||
        ex.actual_minutes !== null ||
        ex.actual_distance_m !== null;

      const originalChanged =
        ex.original_date !== day.date ||
        ex.original_minutes !== s.minutes ||
        ex.original_description !== s.description ||
        ex.type !== s.type ||
        ex.slot !== s.slot ||
        ex.optional !== s.optional;

      if (isProtected) {
        protectedCount += 1;
        items.push({
          externalSessionId: s.id,
          date: day.date,
          description: s.description,
          minutes: s.minutes,
          action: 'protected',
          detail: originalChanged
            ? '已完成或曾手動調整：僅更新原始基準欄位，保留打卡與調整紀錄'
            : '保留已完成／調整紀錄',
        });
      } else if (originalChanged) {
        updated += 1;
        items.push({
          externalSessionId: s.id,
          date: day.date,
          description: s.description,
          minutes: s.minutes,
          action: 'update',
          detail: `${ex.description} (${ex.minutes ?? '正賽'}) → ${s.description} (${s.minutes ?? '正賽'})`,
        });
      } else {
        unchanged += 1;
      }
    }
  }

  return {
    validation,
    diff: {
      added,
      updated,
      unchanged,
      protected: protectedCount,
      items: items.slice(0, 200),
    },
  };
}

export async function commitPlanImport(
  ownerId: string,
  input: unknown,
  planName = '個人訓練課表'
): Promise<{
  plan: PlanRecord;
  preview: PlanImportPreview;
}> {
  const preview = await previewPlanImport(ownerId, input);
  if (!preview.validation.valid || !preview.validation.plan) {
    throw new Error(`課表驗證失敗：${preview.validation.errors.join('；')}`);
  }

  const plan = preview.validation.plan;
  const sourceHash = sha256Hex(JSON.stringify(plan));
  const daysMeta: Record<string, DayMeta> = {};
  for (const day of plan.days) {
    daysMeta[day.date] = {
      week: day.week,
      eveningClass: day.eveningClass,
      rest: day.rest,
    };
  }

  const existingPlan = await dbQueryOne<PlanRecord>(
    `SELECT * FROM plans WHERE owner_id = $1 AND is_active = TRUE ORDER BY imported_at DESC LIMIT 1`,
    [ownerId]
  );

  let planId: string;
  if (existingPlan) {
    planId = existingPlan.id;
    await dbQuery(
      `UPDATE plans
       SET name = $1, timezone = $2, start_date = $3, end_date = $4,
           weeks_meta = $5::jsonb, days_meta = $6::jsonb, source_hash = $7,
           imported_at = NOW(), updated_at = NOW()
       WHERE id = $8 AND owner_id = $9`,
      [
        planName,
        plan.timezone,
        preview.validation.stats.startDate,
        preview.validation.stats.endDate,
        JSON.stringify(plan.weeks),
        JSON.stringify(daysMeta),
        sourceHash,
        planId,
        ownerId,
      ]
    );
  } else {
    planId = randomId('pln');
    await dbQuery(
      `INSERT INTO plans (id, owner_id, name, timezone, start_date, end_date, weeks_meta, days_meta, source_hash, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, TRUE)`,
      [
        planId,
        ownerId,
        planName,
        plan.timezone,
        preview.validation.stats.startDate,
        preview.validation.stats.endDate,
        JSON.stringify(plan.weeks),
        JSON.stringify(daysMeta),
        sourceHash,
      ]
    );
  }

  // Upsert sessions preserving completed data & accepted adjustments
  const existingSessionsRes = await dbQuery<SessionRecord>(
    `SELECT * FROM sessions WHERE owner_id = $1`,
    [ownerId]
  );
  const existingMap = new Map(existingSessionsRes.rows.map((s) => [s.external_session_id, s]));

  for (const day of plan.days) {
    for (let idx = 0; idx < day.sessions.length; idx++) {
      const s = day.sessions[idx];
      const existing = existingMap.get(s.id);

      if (!existing) {
        const sessionId = randomId('ses');
        await dbQuery(
          `INSERT INTO sessions (
             id, owner_id, plan_id, external_session_id,
             date, original_date, week, original_week,
             type, minutes, original_minutes,
             description, original_description,
             slot, optional, status, sort_order, has_manual_adjustment
           ) VALUES (
             $1, $2, $3, $4,
             $5, $6, $7, $8,
             $9, $10, $11,
             $12, $13,
             $14, $15, 'pending', $16, FALSE
           )`,
          [
            sessionId,
            ownerId,
            planId,
            s.id,
            day.date,
            day.date,
            day.week,
            day.week,
            s.type,
            s.minutes,
            s.minutes,
            s.description,
            s.description,
            s.slot,
            s.optional,
            idx,
          ]
        );
      } else {
        const isProtected =
          existing.status !== 'pending' ||
          existing.has_manual_adjustment ||
          existing.actual_minutes !== null ||
          existing.actual_distance_m !== null;

        if (isProtected) {
          // NEVER overwrite completed status, actuals, or accepted adjustments!
          // Only keep original_* reference columns updated.
          await dbQuery(
            `UPDATE sessions
             SET plan_id = $1,
                 original_date = $2,
                 original_week = $3,
                 original_minutes = $4,
                 original_description = $5,
                 updated_at = NOW()
             WHERE id = $6 AND owner_id = $7`,
            [planId, day.date, day.week, s.minutes, s.description, existing.id, ownerId]
          );
        } else {
          await dbQuery(
            `UPDATE sessions
             SET plan_id = $1,
                 date = $2, original_date = $2,
                 week = $3, original_week = $3,
                 type = $4,
                 minutes = $5, original_minutes = $5,
                 description = $6, original_description = $6,
                 slot = $7, optional = $8, sort_order = $9,
                 updated_at = NOW()
             WHERE id = $10 AND owner_id = $11`,
            [
              planId,
              day.date,
              day.week,
              s.type,
              s.minutes,
              s.description,
              s.slot,
              s.optional,
              idx,
              existing.id,
              ownerId,
            ]
          );
        }
      }
    }
  }

  // Update profile race targets if extracted from plan
  if (preview.validation.raceTargets.length > 0) {
    await dbQuery(
      `UPDATE profiles SET race_targets = $1::jsonb, updated_at = NOW() WHERE owner_id = $2`,
      [JSON.stringify(preview.validation.raceTargets), ownerId]
    );
  }

  const savedPlan = await dbQueryOne<PlanRecord>(
    `SELECT * FROM plans WHERE id = $1 AND owner_id = $2`,
    [planId, ownerId]
  );
  if (!savedPlan) {
    throw new Error('匯入後無法讀取課表');
  }

  return { plan: savedPlan, preview };
}

/**
 * Extracts structured intensity, rest intervals, fueling, and race strategy notes
 * from a user-uploaded reference HTML file after login. Does NOT treat HTML as a database.
 */
export function parseReferenceHtmlToZones(html: string): TrainingZonesGuide {
  const stripTags = (s: string) =>
    s
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const extractByLabel = (label: string): string | undefined => {
    const regex = new RegExp(`<p[^>]*>\\s*<(?:b|strong)>${label}<\\/(?:b|strong)>([\\s\\S]*?)<\\/p>`, 'i');
    const m = html.match(regex);
    return m ? stripTags(m[1]) : undefined;
  };

  const guideSectionMatch = html.match(/<section[^>]*id=["']guide["'][^>]*>([\s\S]*?)<\/section>/i);
  let generalNote: string | undefined;
  if (guideSectionMatch) {
    const firstP = guideSectionMatch[1].match(/<p>([\s\S]*?)<\/p>/i);
    if (firstP && !/^<(?:b|strong)>/i.test(firstP[1].trim())) {
      generalNote = stripTags(firstP[1]);
    }
  }

  const raceNotes: Array<{ date: string; title: string; summary: string }> = [];
  const raceSectionMatch = html.match(/<section[^>]*id=["']race["'][^>]*>([\s\S]*?)<\/section>/i);
  if (raceSectionMatch) {
    const block = raceSectionMatch[1];
    const parts = block.split(/<h2>/i).slice(1);
    for (const part of parts) {
      const titleEnd = part.indexOf('</h2>');
      if (titleEnd === -1) continue;
      const heading = stripTags(part.slice(0, titleEnd));
      const bodyHtml = part.slice(titleEnd + 5).replace(/<footer>[\s\S]*?<\/footer>/gi, '');
      const summary = stripTags(bodyHtml);
      const dateMatch = heading.match(/(\d{1,2}\/\d{1,2})/);
      raceNotes.push({
        date: dateMatch ? dateMatch[1] : '',
        title: heading,
        summary,
      });
    }
  }

  return {
    generalNote,
    run: extractByLabel('跑步'),
    bike: extractByLabel('單車'),
    swim: extractByLabel('晨泳'),
    openWater: extractByLabel('開放水域'),
    strength: extractByLabel('肌力'),
    adjustmentRules: extractByLabel('調整原則'),
    raceNotes: raceNotes.length > 0 ? raceNotes : undefined,
  };
}
