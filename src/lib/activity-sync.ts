import { dbQuery, dbQueryOne } from './db';
import { randomId } from './crypto';
import { detectCrossTaipeiMidnight, isValidYmd, toTaipeiDateFromIso } from './timezone';
import type {
  ActivityLogRecord,
  ActivitySource,
  MatchRecord,
  SessionRecord,
} from './types';
import { getDisciplineGroup } from './types';

export const CSV_HEADERS = [
  'external_id',
  'date',
  'type',
  'minutes',
  'distance_m',
  'avg_hr',
  'avg_power',
  'rpe',
] as const;

export const CSV_TEMPLATE_CONTENT = [
  CSV_HEADERS.join(','),
  'coros-20270104-001,2027-01-04,pool,40,1600,138,,6',
  'coros-20270105-001,2027-01-05,run,62,12500,162,,7',
  'coros-20270109-001,2027-01-09,bike,122,58000,136,128,6',
].join('\n');

export interface IncomingActivityInput {
  external_id: string;
  parent_external_id?: string | null;
  is_multisport_parent?: boolean;
  date: string; // YYYY-MM-DD in Asia/Taipei
  started_at?: string | null;
  ended_at?: string | null;
  type: string;
  title?: string | null;
  minutes: number | null;
  distance_m: number | null;
  avg_hr: number | null;
  avg_power: number | null;
  rpe: number | null;
  raw_summary?: Record<string, unknown>;
}

export interface CsvParseResult {
  rows: IncomingActivityInput[];
  errors: string[];
}

function normalizeSportType(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (['pool', 'swim', 'pool_swim', 'swimming', '晨泳', '游泳'].includes(s)) return 'pool';
  if (['open_water', 'openwater', 'ow', '開放水域'].includes(s)) return 'open_water';
  if (['bike', 'cycling', 'ride', 'indoor_bike', '單車', '騎車'].includes(s)) return 'bike';
  if (['brick_run', 'brick', '轉跑'].includes(s)) return 'brick_run';
  if (['run', 'running', 'treadmill', 'trail_run', '跑步'].includes(s)) return 'run';
  if (['strength', 'gym', 'core', '肌力'].includes(s)) return 'strength';
  if (['marathon', '馬拉松'].includes(s)) return 'marathon';
  if (['triathlon', 'multisport', '三鐵'].includes(s)) return 'triathlon';
  return s || 'other';
}

function parseOptionalInt(val: string | undefined): number | null {
  if (!val || val.trim() === '') return null;
  const n = Number(val.trim());
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

/**
 * Parses CSV matching exact required schema:
 * external_id,date,type,minutes,distance_m,avg_hr,avg_power,rpe
 */
export function parseActivityCsv(csvText: string): CsvParseResult {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return { rows: [], errors: ['CSV 至少須包含標題列與一筆資料'] };
  }

  const headerCols = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const missingCols = CSV_HEADERS.filter((req) => !headerCols.includes(req));
  if (missingCols.length > 0) {
    return {
      rows: [],
      errors: [`CSV 缺少必要欄位：${missingCols.join(', ')}`],
    };
  }

  const colIdx = Object.fromEntries(headerCols.map((h, i) => [h, i]));
  const rows: IncomingActivityInput[] = [];
  const errors: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const externalId = cols[colIdx.external_id] || '';
    const dateRaw = cols[colIdx.date] || '';
    const typeRaw = cols[colIdx.type] || '';

    if (!externalId) {
      errors.push(`第 ${i + 1} 列缺少 external_id`);
      continue;
    }

    let activityDate = dateRaw;
    if (!isValidYmd(activityDate)) {
      try {
        activityDate = toTaipeiDateFromIso(dateRaw);
      } catch {
        errors.push(`第 ${i + 1} 列日期格式無效：${dateRaw}`);
        continue;
      }
    }

    const rpe = parseOptionalInt(cols[colIdx.rpe]);
    if (rpe !== null && (rpe < 1 || rpe > 10)) {
      errors.push(`第 ${i + 1} 列 RPE 超出 1–10 範圍：${rpe}`);
      continue;
    }

    rows.push({
      external_id: externalId,
      date: activityDate,
      type: normalizeSportType(typeRaw),
      minutes: parseOptionalInt(cols[colIdx.minutes]),
      distance_m: parseOptionalInt(cols[colIdx.distance_m]),
      avg_hr: parseOptionalInt(cols[colIdx.avg_hr]),
      avg_power: parseOptionalInt(cols[colIdx.avg_power]),
      rpe,
      parent_external_id:
        colIdx.parent_external_id !== undefined ? cols[colIdx.parent_external_id] || null : null,
      title: colIdx.title !== undefined ? cols[colIdx.title] || null : null,
    });
  }

  return { rows, errors };
}

export interface CandidateMatchResult {
  activity: IncomingActivityInput;
  isDuplicate: boolean;
  crossesMidnight: boolean;
  requiresManualReason: string[];
  candidateSessionId: string | null;
  candidateSessionDesc: string | null;
}

/**
 * Matches incoming activities against existing DB records & planned sessions.
 * Per spec:
 * - Deduplicate by (source, external_id)
 * - Candidate match by local date, sport type, start order, and duration
 * - Multi-activity days, commutes, warmups, double runs, cross-midnight, and multisport
 *   ALWAYS remain 'pending_confirm' for explicit human confirmation.
 */
export async function previewIncomingActivities(
  ownerId: string,
  source: ActivitySource,
  items: IncomingActivityInput[]
): Promise<CandidateMatchResult[]> {
  const existingActsRes = await dbQuery<{ external_id: string }>(
    `SELECT external_id FROM activity_logs WHERE owner_id = $1 AND source = $2`,
    [ownerId, source]
  );
  const existingExternalIds = new Set(existingActsRes.rows.map((r) => r.external_id));

  const dates = Array.from(new Set(items.map((i) => i.date)));
  const sessionsRes =
    dates.length > 0
      ? await dbQuery<SessionRecord>(
          `SELECT * FROM sessions WHERE owner_id = $1 AND date = ANY($2::text[]) ORDER BY date, sort_order`,
          [ownerId, dates]
        )
      : { rows: [] as SessionRecord[] };

  const sessionsByDate = new Map<string, SessionRecord[]>();
  for (const s of sessionsRes.rows) {
    const list = sessionsByDate.get(s.date) ?? [];
    list.push(s);
    sessionsByDate.set(s.date, list);
  }

  const countByDateAndGroup = new Map<string, number>();
  for (const item of items) {
    const key = `${item.date}:${getDisciplineGroup(item.type)}`;
    countByDateAndGroup.set(key, (countByDateAndGroup.get(key) ?? 0) + 1);
  }

  const seenInBatch = new Set<string>();
  const results: CandidateMatchResult[] = [];

  for (const item of items) {
    const isDuplicate = existingExternalIds.has(item.external_id) || seenInBatch.has(item.external_id);
    seenInBatch.add(item.external_id);

    const crossesMidnight = detectCrossTaipeiMidnight(
      item.started_at ?? null,
      item.ended_at ?? null,
      item.minutes
    );
    const reasons: string[] = ['同步活動預設待人工確認'];
    if (crossesMidnight) reasons.push('活動跨台灣午夜，請確認歸屬訓練日');
    if (item.parent_external_id || item.is_multisport_parent) {
      reasons.push('多項運動分段，請確認以分段或整體統計');
    }
    const dayGroupCount = countByDateAndGroup.get(`${item.date}:${getDisciplineGroup(item.type)}`) ?? 0;
    if (dayGroupCount > 1) {
      reasons.push('同日有多筆同類型運動（如暖身、通勤或雙跑）');
    }
    if (item.title && /(通勤|commute|暖身|warmup|warm-up)/i.test(item.title)) {
      reasons.push('疑似通勤或暖身活動，請確認是否抵扣輕轉或另計負荷');
    }

    const daySessions = sessionsByDate.get(item.date) ?? [];
    const itemGroup = getDisciplineGroup(item.type);

    // Score candidate sessions by discipline + duration closeness
    let bestSession: SessionRecord | null = null;
    let bestScore = -1;
    for (const s of daySessions) {
      const sGroup = getDisciplineGroup(s.type);
      const exactType = s.type === item.type;
      const sameGroup = sGroup === itemGroup || (sGroup === 'race' && itemGroup === 'run');
      if (!exactType && !sameGroup) continue;

      let score = exactType ? 100 : 70;
      if (s.minutes !== null && item.minutes !== null) {
        const diff = Math.abs(s.minutes - item.minutes);
        score += Math.max(0, 50 - diff);
      }
      if (score > bestScore) {
        bestScore = score;
        bestSession = s;
      }
    }

    results.push({
      activity: item,
      isDuplicate,
      crossesMidnight,
      requiresManualReason: reasons,
      candidateSessionId: bestSession?.id ?? null,
      candidateSessionDesc: bestSession?.description ?? null,
    });
  }

  return results;
}

/**
 * Inserts non-duplicate activities as 'pending_confirm' with candidate matches.
 * NEVER auto-marks planned sessions as completed.
 */
export async function ingestActivities(
  ownerId: string,
  source: ActivitySource,
  items: IncomingActivityInput[]
): Promise<{
  inserted: number;
  skippedDuplicates: number;
  createdIds: string[];
}> {
  const previews = await previewIncomingActivities(ownerId, source, items);
  let inserted = 0;
  let skippedDuplicates = 0;
  const createdIds: string[] = [];

  for (const p of previews) {
    if (p.isDuplicate) {
      skippedDuplicates += 1;
      continue;
    }

    const actId = randomId('act');
    const a = p.activity;

    const insertRes = await dbQuery<{ id: string }>(
      `INSERT INTO activity_logs (
         id, owner_id, source, external_id, parent_external_id, is_multisport_parent,
         activity_date, started_at, ended_at, crosses_midnight,
         sport_type, title, minutes, distance_m, avg_hr, avg_power, rpe,
         raw_summary, confirmation_status, multisport_count_mode
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, $10,
         $11, $12, $13, $14, $15, $16, $17,
         $18::jsonb, 'pending_confirm', 'split'
       )
       ON CONFLICT (owner_id, source, external_id) DO NOTHING
       RETURNING id`,
      [
        actId,
        ownerId,
        source,
        a.external_id,
        a.parent_external_id ?? null,
        a.is_multisport_parent ?? false,
        a.date,
        a.started_at ?? null,
        a.ended_at ?? null,
        p.crossesMidnight,
        a.type,
        a.title ?? null,
        a.minutes,
        a.distance_m,
        a.avg_hr,
        a.avg_power,
        a.rpe,
        JSON.stringify({
          ...(a.raw_summary ?? {}),
          manual_reasons: p.requiresManualReason,
        }),
      ]
    );

    if (insertRes.rows.length === 0) {
      skippedDuplicates += 1;
      continue;
    }

    inserted += 1;
    createdIds.push(actId);

    const matchId = randomId('mtc');
    await dbQuery(
      `INSERT INTO matches (id, owner_id, activity_log_id, session_id, match_type, status, count_in_actual, notes)
       VALUES ($1, $2, $3, $4, $5, 'pending', TRUE, $6)
       ON CONFLICT (owner_id, activity_log_id) DO NOTHING`,
      [
        matchId,
        ownerId,
        actId,
        p.candidateSessionId,
        p.candidateSessionId ? 'candidate' : 'unmatched_load',
        p.requiresManualReason.join('；'),
      ]
    );
  }

  return { inserted, skippedDuplicates, createdIds };
}

export async function confirmActivityAction(params: {
  ownerId: string;
  activityId: string;
  action: 'link_session' | 'unmatched_load' | 'commute_offset' | 'ignore';
  sessionId?: string | null;
  markSessionCompleted?: boolean;
  multisportCountMode?: 'split' | 'whole';
  notes?: string;
}): Promise<{ activity: ActivityLogRecord; match: MatchRecord | null }> {
  const {
    ownerId,
    activityId,
    action,
    sessionId,
    markSessionCompleted = false,
    multisportCountMode,
    notes,
  } = params;

  const act = await dbQueryOne<ActivityLogRecord>(
    `SELECT * FROM activity_logs WHERE id = $1 AND owner_id = $2`,
    [activityId, ownerId]
  );
  if (!act) {
    throw new Error('找不到指定的活動紀錄');
  }

  if (multisportCountMode) {
    await dbQuery(
      `UPDATE activity_logs SET multisport_count_mode = $1, updated_at = NOW() WHERE id = $2 AND owner_id = $3`,
      [multisportCountMode, activityId, ownerId]
    );
  }

  if (action === 'ignore') {
    await dbQuery(
      `UPDATE activity_logs SET confirmation_status = 'ignored', updated_at = NOW() WHERE id = $1 AND owner_id = $2`,
      [activityId, ownerId]
    );
    await dbQuery(
      `UPDATE matches SET status = 'rejected', count_in_actual = FALSE, session_id = NULL, notes = COALESCE($1, notes), updated_at = NOW()
       WHERE activity_log_id = $2 AND owner_id = $3`,
      [notes ?? '使用者標記忽略', activityId, ownerId]
    );
  } else if (action === 'unmatched_load' || action === 'commute_offset') {
    // Unmatched activities count toward actual load, NEVER auto-check a planned session
    await dbQuery(
      `UPDATE activity_logs SET confirmation_status = 'confirmed', updated_at = NOW() WHERE id = $1 AND owner_id = $2`,
      [activityId, ownerId]
    );
    await dbQuery(
      `INSERT INTO matches (id, owner_id, activity_log_id, session_id, match_type, status, count_in_actual, notes)
       VALUES ($1, $2, $3, NULL, $4, 'confirmed', TRUE, $5)
       ON CONFLICT (owner_id, activity_log_id)
       DO UPDATE SET session_id = NULL, match_type = $4, status = 'confirmed', count_in_actual = TRUE, notes = $5, updated_at = NOW()`,
      [
        randomId('mtc'),
        ownerId,
        activityId,
        action,
        notes ?? (action === 'commute_offset' ? '通勤計入週負荷' : '額外負荷，不抵消課表'),
      ]
    );
  } else if (action === 'link_session') {
    if (!sessionId) {
      throw new Error('連結課表時必須指定 sessionId');
    }
    const targetSession = await dbQueryOne<SessionRecord>(
      `SELECT * FROM sessions WHERE id = $1 AND owner_id = $2`,
      [sessionId, ownerId]
    );
    if (!targetSession) {
      throw new Error('找不到要對應的課表項目');
    }

    await dbQuery(
      `UPDATE activity_logs SET confirmation_status = 'confirmed', updated_at = NOW() WHERE id = $1 AND owner_id = $2`,
      [activityId, ownerId]
    );
    await dbQuery(
      `INSERT INTO matches (id, owner_id, activity_log_id, session_id, match_type, status, count_in_actual, notes)
       VALUES ($1, $2, $3, $4, 'manual_linked', 'confirmed', TRUE, $5)
       ON CONFLICT (owner_id, activity_log_id)
       DO UPDATE SET session_id = $4, match_type = 'manual_linked', status = 'confirmed', count_in_actual = TRUE, notes = $5, updated_at = NOW()`,
      [randomId('mtc'), ownerId, activityId, sessionId, notes ?? '人工確認對應課表']
    );

    // Only fill session metrics if user explicitly confirms and doesn't overwrite already filled manual numbers
    if (markSessionCompleted) {
      await dbQuery(
        `UPDATE sessions
         SET status = CASE WHEN status = 'pending' THEN 'completed' ELSE status END,
             completed_at = COALESCE(completed_at, NOW()),
             actual_minutes = COALESCE(actual_minutes, $1),
             actual_distance_m = COALESCE(actual_distance_m, $2),
             avg_hr = COALESCE(avg_hr, $3),
             avg_power = COALESCE(avg_power, $4),
             rpe = COALESCE(rpe, $5),
             updated_at = NOW()
         WHERE id = $6 AND owner_id = $7`,
        [
          act.minutes,
          act.distance_m,
          act.avg_hr,
          act.avg_power,
          act.rpe,
          sessionId,
          ownerId,
        ]
      );
    }
  }

  const updatedAct = await dbQueryOne<ActivityLogRecord>(
    `SELECT * FROM activity_logs WHERE id = $1 AND owner_id = $2`,
    [activityId, ownerId]
  );
  const updatedMatch = await dbQueryOne<MatchRecord>(
    `SELECT * FROM matches WHERE activity_log_id = $1 AND owner_id = $2`,
    [activityId, ownerId]
  );

  return { activity: updatedAct!, match: updatedMatch };
}
