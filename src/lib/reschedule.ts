import { dbQuery, dbQueryOne } from './db';
import { randomId } from './crypto';
import type { ChangeRecord, PlanRecord, SessionRecord } from './types';
import { isOfficialRace } from './types';

export interface RescheduleCheckResult {
  ok: boolean;
  error?: string;
  sourceWeek: number;
  targetWeek: number;
  sourceWeekNewMinutes: number;
  targetWeekNewMinutes: number;
  targetWeekLimit: number;
}

export async function validateAndRescheduleSession(params: {
  ownerId: string;
  sessionId: string;
  targetDate: string;
  newMinutes?: number;
  newDescription?: string;
  reason?: string;
}): Promise<{ session: SessionRecord; change: ChangeRecord; check: RescheduleCheckResult }> {
  const { ownerId, sessionId, targetDate, newMinutes, newDescription, reason } = params;

  const session = await dbQueryOne<SessionRecord>(
    `SELECT * FROM sessions WHERE id = $1 AND owner_id = $2`,
    [sessionId, ownerId]
  );
  if (!session) {
    throw new Error('找不到要改期的課程');
  }

  if (isOfficialRace(session)) {
    throw new Error('正賽日期不可自動或手動改期，請保留原主賽日期');
  }

  const plan = await dbQueryOne<PlanRecord>(
    `SELECT * FROM plans WHERE id = $1 AND owner_id = $2`,
    [session.plan_id, ownerId]
  );
  if (!plan) {
    throw new Error('找不到對應的課表主檔');
  }

  const targetDayMeta = plan.days_meta[targetDate];
  if (!targetDayMeta) {
    throw new Error(`目標日期 ${targetDate} 超出目前課表區間（${plan.start_date} 至 ${plan.end_date}）`);
  }

  // Enforce eveningClass conflict rule
  if (targetDayMeta.eveningClass && session.slot === 'evening') {
    throw new Error(`${targetDate} 晚上有課（eveningClass），不可將晚間課程移至該日`);
  }

  // Enforce after_bike constraint if moving brick_run away from bike
  if (session.slot === 'after_bike' && targetDate !== session.date) {
    const bikeOnTarget = await dbQueryOne<{ id: string }>(
      `SELECT id FROM sessions WHERE owner_id = $1 AND date = $2 AND type = 'bike' AND status != 'skipped' LIMIT 1`,
      [ownerId, targetDate]
    );
    if (!bikeOnTarget) {
      throw new Error(`轉跑（after_bike）必須接在單車課後，但 ${targetDate} 沒有排定單車課程`);
    }
  }

  const finalMinutes = newMinutes !== undefined ? newMinutes : session.minutes;
  // Never allow silently increasing total volume
  if (
    finalMinutes !== null &&
    session.minutes !== null &&
    finalMinutes > session.minutes
  ) {
    throw new Error(
      `改期不得增加訓練總量（原 ${session.minutes} 分，請求 ${finalMinutes} 分）`
    );
  }

  const sourceWeek = session.week;
  const targetWeek = targetDayMeta.week;
  const targetWeekMeta = plan.weeks_meta.find((w) => w.week === targetWeek);
  const targetWeekLimit = targetWeekMeta?.limit ?? 600;

  // Recalculate both source & target week minutes
  const weekSessionsRes = await dbQuery<SessionRecord>(
    `SELECT * FROM sessions WHERE owner_id = $1 AND week IN ($2, $3)`,
    [ownerId, sourceWeek, targetWeek]
  );

  let sourceWeekMinutes = 0;
  let targetWeekMinutes = 0;
  for (const s of weekSessionsRes.rows) {
    if (s.id === session.id) continue;
    if (isOfficialRace(s) || s.status === 'skipped') continue;
    if (s.week === sourceWeek) sourceWeekMinutes += s.minutes ?? 0;
    if (s.week === targetWeek) targetWeekMinutes += s.minutes ?? 0;
  }

  const addedMin = finalMinutes ?? 0;
  if (sourceWeek === targetWeek) {
    sourceWeekMinutes += addedMin;
    targetWeekMinutes = sourceWeekMinutes;
  } else {
    targetWeekMinutes += addedMin;
  }

  if (targetWeekMinutes > targetWeekLimit) {
    throw new Error(
      `跨週改期後 W${String(targetWeek).padStart(2, '0')} 總時數將達 ${targetWeekMinutes} 分，超過週上限 ${targetWeekLimit} 分`
    );
  }

  const beforeSnapshot = {
    date: session.date,
    week: session.week,
    minutes: session.minutes,
    description: session.description,
    status: session.status,
    status_reason: session.status_reason,
    has_manual_adjustment: session.has_manual_adjustment,
  };

  const nextDesc = newDescription ?? session.description;
  const nextStatus = targetDate !== session.date ? 'rescheduled' : session.status;

  await dbQuery(
    `UPDATE sessions
     SET date = $1,
         week = $2,
         minutes = $3,
         description = $4,
         status = $5,
         status_reason = $6,
         has_manual_adjustment = TRUE,
         updated_at = NOW()
     WHERE id = $7 AND owner_id = $8`,
    [
      targetDate,
      targetWeek,
      finalMinutes,
      nextDesc,
      nextStatus,
      reason ?? `改期自 ${session.date}`,
      session.id,
      ownerId,
    ]
  );

  // Recalculate and update weeks_meta planned minutes for affected weeks
  const updatedWeeksMeta = plan.weeks_meta.map((w) => {
    if (w.week === sourceWeek && sourceWeek !== targetWeek) {
      return { ...w, minutes: sourceWeekMinutes };
    }
    if (w.week === targetWeek) {
      return { ...w, minutes: targetWeekMinutes };
    }
    return w;
  });

  await dbQuery(
    `UPDATE plans SET weeks_meta = $1::jsonb, updated_at = NOW() WHERE id = $2 AND owner_id = $3`,
    [JSON.stringify(updatedWeeksMeta), plan.id, ownerId]
  );

  const afterSnapshot = {
    date: targetDate,
    week: targetWeek,
    minutes: finalMinutes,
    description: nextDesc,
    status: nextStatus,
    status_reason: reason ?? `改期自 ${session.date}`,
    has_manual_adjustment: true,
  };

  const changeId = randomId('chg');
  await dbQuery(
    `INSERT INTO changes (id, owner_id, session_id, review_id, change_type, before_snapshot, after_snapshot, reason)
     VALUES ($1, $2, $3, NULL, 'manual_reschedule', $4::jsonb, $5::jsonb, $6)`,
    [
      changeId,
      ownerId,
      session.id,
      JSON.stringify(beforeSnapshot),
      JSON.stringify(afterSnapshot),
      reason ?? `改期：${session.date} → ${targetDate}`,
    ]
  );

  const updatedSession = (await dbQueryOne<SessionRecord>(
    `SELECT * FROM sessions WHERE id = $1 AND owner_id = $2`,
    [session.id, ownerId]
  ))!;
  const change = (await dbQueryOne<ChangeRecord>(
    `SELECT * FROM changes WHERE id = $1 AND owner_id = $2`,
    [changeId, ownerId]
  ))!;

  return {
    session: updatedSession,
    change,
    check: {
      ok: true,
      sourceWeek,
      targetWeek,
      sourceWeekNewMinutes: sourceWeekMinutes,
      targetWeekNewMinutes: targetWeekMinutes,
      targetWeekLimit,
    },
  };
}

export async function editSessionPlanContent(params: {
  ownerId: string;
  sessionId: string;
  minutes: number;
  description: string;
  slot?: SessionRecord['slot'];
  reason?: string;
}): Promise<{ session: SessionRecord; change: ChangeRecord; weekNewMinutes: number; weekLimit: number }> {
  const { ownerId, sessionId, minutes, description, slot, reason } = params;

  const session = await dbQueryOne<SessionRecord>(
    `SELECT * FROM sessions WHERE id = $1 AND owner_id = $2`,
    [sessionId, ownerId]
  );
  if (!session) {
    throw new Error('找不到要調整的課程');
  }
  if (isOfficialRace(session)) {
    throw new Error('正賽項目請保留原賽事設定，不可修改為一般課表');
  }

  const plan = await dbQueryOne<PlanRecord>(
    `SELECT * FROM plans WHERE id = $1 AND owner_id = $2`,
    [session.plan_id, ownerId]
  );
  if (!plan) {
    throw new Error('找不到對應的課表主檔');
  }

  const dayMeta = plan.days_meta[session.date];
  const nextSlot = slot ?? session.slot;
  if (dayMeta?.eveningClass && nextSlot === 'evening') {
    throw new Error(`${session.date} 晚上有課（eveningClass），不可將時段改為晚間`);
  }

  const weekMeta = plan.weeks_meta.find((w) => w.week === session.week);
  const weekLimit = weekMeta?.limit ?? 600;

  const weekSessionsRes = await dbQuery<SessionRecord>(
    `SELECT * FROM sessions WHERE owner_id = $1 AND week = $2`,
    [ownerId, session.week]
  );
  let weekOtherMinutes = 0;
  for (const s of weekSessionsRes.rows) {
    if (s.id === session.id) continue;
    if (isOfficialRace(s) || s.status === 'skipped') continue;
    weekOtherMinutes += s.minutes ?? 0;
  }
  const weekNewMinutes = weekOtherMinutes + minutes;
  if (weekNewMinutes > weekLimit) {
    throw new Error(
      `調整後 W${String(session.week).padStart(2, '0')} 計畫總量將達 ${weekNewMinutes} 分，超過本週上限 ${weekLimit} 分`
    );
  }

  const beforeSnapshot = {
    date: session.date,
    week: session.week,
    minutes: session.minutes,
    description: session.description,
    slot: session.slot,
    status: session.status,
    status_reason: session.status_reason,
    has_manual_adjustment: session.has_manual_adjustment,
  };

  await dbQuery(
    `UPDATE sessions
     SET minutes = $1,
         description = $2,
         slot = $3,
         status_reason = $4,
         has_manual_adjustment = TRUE,
         updated_at = NOW()
     WHERE id = $5 AND owner_id = $6`,
    [minutes, description.trim(), nextSlot, reason ?? '手動調整當日課表', session.id, ownerId]
  );

  const updatedWeeksMeta = plan.weeks_meta.map((w) =>
    w.week === session.week ? { ...w, minutes: weekNewMinutes } : w
  );
  await dbQuery(
    `UPDATE plans SET weeks_meta = $1::jsonb, updated_at = NOW() WHERE id = $2 AND owner_id = $3`,
    [JSON.stringify(updatedWeeksMeta), plan.id, ownerId]
  );

  const afterSnapshot = {
    date: session.date,
    week: session.week,
    minutes,
    description: description.trim(),
    slot: nextSlot,
    status: session.status,
    status_reason: reason ?? '手動調整當日課表',
    has_manual_adjustment: true,
  };

  const changeId = randomId('chg');
  await dbQuery(
    `INSERT INTO changes (id, owner_id, session_id, review_id, change_type, before_snapshot, after_snapshot, reason)
     VALUES ($1, $2, $3, NULL, 'manual_edit', $4::jsonb, $5::jsonb, $6)`,
    [
      changeId,
      ownerId,
      session.id,
      JSON.stringify(beforeSnapshot),
      JSON.stringify(afterSnapshot),
      reason ?? '手動調整當日課表內容',
    ]
  );

  const updatedSession = (await dbQueryOne<SessionRecord>(
    `SELECT * FROM sessions WHERE id = $1 AND owner_id = $2`,
    [session.id, ownerId]
  ))!;
  const change = (await dbQueryOne<ChangeRecord>(
    `SELECT * FROM changes WHERE id = $1 AND owner_id = $2`,
    [changeId, ownerId]
  ))!;

  return { session: updatedSession, change, weekNewMinutes, weekLimit };
}

export async function addExtraSessionForDate(params: {
  ownerId: string;
  date: string;
  type: 'pool' | 'open_water' | 'bike' | 'run' | 'brick_run' | 'strength';
  minutes: number;
  description: string;
  slot?: SessionRecord['slot'];
  optional?: boolean;
  allowOverLimit?: boolean;
  reason?: string;
}): Promise<{ session: SessionRecord; change: ChangeRecord; weekNewMinutes: number; weekLimit: number }> {
  const {
    ownerId,
    date,
    type,
    minutes,
    description,
    slot = 'flexible',
    optional = false,
    allowOverLimit = false,
    reason,
  } = params;

  const plan = await dbQueryOne<PlanRecord>(
    `SELECT * FROM plans WHERE owner_id = $1 AND is_active = TRUE ORDER BY imported_at DESC LIMIT 1`,
    [ownerId]
  );
  if (!plan) {
    throw new Error('尚未匯入訓練課表，無法新增當日課程');
  }

  const dayMeta = plan.days_meta[date];
  if (!dayMeta) {
    throw new Error(`日期 ${date} 不在目前課表區間（${plan.start_date} 至 ${plan.end_date}）內`);
  }

  if (dayMeta.eveningClass && slot === 'evening') {
    throw new Error(`${date} 晚上有課（eveningClass），不可將新增課程排在晚間時段`);
  }

  if (slot === 'after_bike') {
    const bikeOnDay = await dbQueryOne<{ id: string }>(
      `SELECT id FROM sessions WHERE owner_id = $1 AND date = $2 AND type = 'bike' AND status != 'skipped' LIMIT 1`,
      [ownerId, date]
    );
    if (!bikeOnDay) {
      throw new Error(`「接騎車後（after_bike）」必須接在當日單車課後，但 ${date} 目前沒有單車課`);
    }
  }

  const weekMeta = plan.weeks_meta.find((w) => w.week === dayMeta.week);
  const weekLimit = weekMeta?.limit ?? 600;

  const weekSessionsRes = await dbQuery<SessionRecord>(
    `SELECT * FROM sessions WHERE owner_id = $1 AND plan_id = $2 AND week = $3`,
    [ownerId, plan.id, dayMeta.week]
  );
  let weekCurrentMinutes = 0;
  let maxSortOnDay = -1;
  for (const s of weekSessionsRes.rows) {
    if (s.date === date && s.sort_order > maxSortOnDay) {
      maxSortOnDay = s.sort_order;
    }
    if (isOfficialRace(s) || s.status === 'skipped') continue;
    weekCurrentMinutes += s.minutes ?? 0;
  }

  const weekNewMinutes = weekCurrentMinutes + minutes;
  if (weekNewMinutes > weekLimit && !allowOverLimit) {
    const remaining = Math.max(0, weekLimit - weekCurrentMinutes);
    throw new Error(
      `新增後 W${String(dayMeta.week).padStart(2, '0')} 計畫總量將達 ${weekNewMinutes} 分，超過週上限 ${weekLimit} 分（目前剩餘額度 ${remaining} 分）。若確認要手動覆寫上限，請勾選「允許超過本週上限」。`
    );
  }

  const sessionId = randomId('ses');
  const externalSessionId = `custom-${date}-${sessionId.slice(-6)}`;
  const cleanDesc = description.trim();

  await dbQuery(
    `INSERT INTO sessions (
       id, owner_id, plan_id, external_session_id,
       date, original_date, week, original_week,
       type, minutes, original_minutes,
       description, original_description,
       slot, optional, status, status_reason, sort_order, has_manual_adjustment
     ) VALUES (
       $1, $2, $3, $4,
       $5, $5, $6, $6,
       $7, $8, $8,
       $9, $9,
       $10, $11, 'pending', $12, $13, TRUE
     )`,
    [
      sessionId,
      ownerId,
      plan.id,
      externalSessionId,
      date,
      dayMeta.week,
      type,
      minutes,
      cleanDesc,
      slot,
      optional,
      reason?.trim() || '額外新增訓練',
      maxSortOnDay + 1,
    ]
  );

  const updatedWeeksMeta = plan.weeks_meta.map((w) =>
    w.week === dayMeta.week ? { ...w, minutes: weekNewMinutes } : w
  );
  await dbQuery(
    `UPDATE plans SET weeks_meta = $1::jsonb, updated_at = NOW() WHERE id = $2 AND owner_id = $3`,
    [JSON.stringify(updatedWeeksMeta), plan.id, ownerId]
  );

  const changeId = randomId('chg');
  await dbQuery(
    `INSERT INTO changes (id, owner_id, session_id, review_id, change_type, before_snapshot, after_snapshot, reason)
     VALUES ($1, $2, $3, NULL, 'manual_add', $4::jsonb, $5::jsonb, $6)`,
    [
      changeId,
      ownerId,
      sessionId,
      JSON.stringify({ existed: false, date, week: dayMeta.week }),
      JSON.stringify({ date, week: dayMeta.week, type, minutes, description: cleanDesc, slot, optional }),
      reason?.trim() || '當天額外新增訓練',
    ]
  );

  const created = (await dbQueryOne<SessionRecord>(
    `SELECT * FROM sessions WHERE id = $1 AND owner_id = $2`,
    [sessionId, ownerId]
  ))!;
  const change = (await dbQueryOne<ChangeRecord>(
    `SELECT * FROM changes WHERE id = $1 AND owner_id = $2`,
    [changeId, ownerId]
  ))!;

  return { session: created, change, weekNewMinutes, weekLimit };
}

export async function deleteCustomSession(
  ownerId: string,
  sessionId: string
): Promise<{ deletedId: string; week: number }> {
  const session = await dbQueryOne<SessionRecord>(
    `SELECT * FROM sessions WHERE id = $1 AND owner_id = $2`,
    [sessionId, ownerId]
  );
  if (!session) {
    throw new Error('找不到指定的課程');
  }
  if (!session.external_session_id.startsWith('custom-')) {
    throw new Error('原課表項目不可直接刪除，請改用「跳過」或「改期」以保留原始紀錄');
  }

  await dbQuery(`DELETE FROM sessions WHERE id = $1 AND owner_id = $2`, [sessionId, ownerId]);

  const plan = await dbQueryOne<PlanRecord>(
    `SELECT * FROM plans WHERE id = $1 AND owner_id = $2`,
    [session.plan_id, ownerId]
  );
  if (plan) {
    const weekSessions = (
      await dbQuery<SessionRecord>(
        `SELECT * FROM sessions WHERE owner_id = $1 AND plan_id = $2 AND week = $3`,
        [ownerId, plan.id, session.week]
      )
    ).rows;
    const sum = weekSessions
      .filter((s) => !isOfficialRace(s) && s.status !== 'skipped')
      .reduce((acc, s) => acc + (s.minutes ?? 0), 0);
    const updatedWeeks = plan.weeks_meta.map((w) =>
      w.week === session.week ? { ...w, minutes: sum } : w
    );
    await dbQuery(
      `UPDATE plans SET weeks_meta = $1::jsonb, updated_at = NOW() WHERE id = $2 AND owner_id = $3`,
      [JSON.stringify(updatedWeeks), plan.id, ownerId]
    );
  }

  return { deletedId: sessionId, week: session.week };
}

export async function revertChange(
  ownerId: string,
  changeId: string
): Promise<{ session: SessionRecord; change: ChangeRecord }> {
  const change = await dbQueryOne<ChangeRecord>(
    `SELECT * FROM changes WHERE id = $1 AND owner_id = $2`,
    [changeId, ownerId]
  );
  if (!change) {
    throw new Error('找不到指定的調整紀錄');
  }
  if (change.reverted_at) {
    throw new Error('此筆調整已經復原');
  }

  const before = change.before_snapshot as {
    date?: string;
    week?: number;
    minutes?: number | null;
    description?: string;
    slot?: string;
    status?: string;
    status_reason?: string | null;
    has_manual_adjustment?: boolean;
  };

  await dbQuery(
    `UPDATE sessions
     SET date = COALESCE($1, date),
         week = COALESCE($2, week),
         minutes = $3,
         description = COALESCE($4, description),
         slot = COALESCE($5, slot),
         status = COALESCE($6, status),
         status_reason = $7,
         has_manual_adjustment = COALESCE($8, FALSE),
         updated_at = NOW()
     WHERE id = $9 AND owner_id = $10`,
    [
      before.date ?? null,
      before.week ?? null,
      before.minutes ?? null,
      before.description ?? null,
      before.slot ?? null,
      before.status ?? null,
      before.status_reason ?? null,
      before.has_manual_adjustment ?? false,
      change.session_id,
      ownerId,
    ]
  );

  await dbQuery(
    `UPDATE changes SET reverted_at = NOW() WHERE id = $1 AND owner_id = $2`,
    [changeId, ownerId]
  );

  if (change.review_id) {
    await dbQuery(
      `UPDATE reviews SET proposal_status = 'reverted' WHERE id = $1 AND owner_id = $2`,
      [change.review_id, ownerId]
    );
  }

  // Recompute plan weeks_meta minutes cleanly from current sessions
  const session = (await dbQueryOne<SessionRecord>(
    `SELECT * FROM sessions WHERE id = $1 AND owner_id = $2`,
    [change.session_id, ownerId]
  ))!;

  const plan = await dbQueryOne<PlanRecord>(
    `SELECT * FROM plans WHERE id = $1 AND owner_id = $2`,
    [session.plan_id, ownerId]
  );
  if (plan) {
    const allSessions = (
      await dbQuery<SessionRecord>(`SELECT * FROM sessions WHERE owner_id = $1 AND plan_id = $2`, [
        ownerId,
        plan.id,
      ])
    ).rows;
    const sumByWeek = new Map<number, number>();
    for (const s of allSessions) {
      if (isOfficialRace(s) || s.status === 'skipped') continue;
      sumByWeek.set(s.week, (sumByWeek.get(s.week) ?? 0) + (s.minutes ?? 0));
    }
    const rebuiltWeeks = plan.weeks_meta.map((w) => ({
      ...w,
      minutes: sumByWeek.get(w.week) ?? 0,
    }));
    await dbQuery(
      `UPDATE plans SET weeks_meta = $1::jsonb, updated_at = NOW() WHERE id = $2 AND owner_id = $3`,
      [JSON.stringify(rebuiltWeeks), plan.id, ownerId]
    );
  }

  const updatedChange = (await dbQueryOne<ChangeRecord>(
    `SELECT * FROM changes WHERE id = $1 AND owner_id = $2`,
    [changeId, ownerId]
  ))!;

  return { session, change: updatedChange };
}
