import { dbQuery, dbQueryOne } from './db';
import { randomId, sha256Hex } from './crypto';
import { addDays, getTaipeiDate, getTaipeiTimeHHMM, timeHHMMToMinutes } from './timezone';
import { syncCorosActivities } from './coros-mcp';
import { buildDeidentifiedCoachInput, generateDailyReview } from './coach-engine';
import type { JobRunRecord, PlanRecord, UserProfile } from './types';

export interface DailyJobResult {
  ownerId: string;
  targetDate: string;
  outcome: 'executed' | 'skipped_locked' | 'skipped_not_due' | 'skipped_plan_ended' | 'failed';
  jobRunId?: string;
  reviewId?: string;
  syncStatus?: string;
  message: string;
}

/**
 * Runs a single owner's daily check (Sync first -> Analyze second) with idempotent locking
 * keyed by (owner_id, target_date, input_version) and retry/backoff support.
 */
export async function runOwnerDailyCheck(params: {
  ownerId: string;
  targetDate: string;
  forceReanalyze?: boolean;
  simulateSyncFailure?: boolean;
}): Promise<DailyJobResult> {
  const { ownerId, targetDate, forceReanalyze = false, simulateSyncFailure = false } = params;

  const plan = await dbQueryOne<PlanRecord>(
    `SELECT * FROM plans WHERE owner_id = $1 AND is_active = TRUE ORDER BY imported_at DESC LIMIT 1`,
    [ownerId]
  );

  // Stop scheduled runs after plan end_date (e.g., after 4/24 CT226)
  if (plan && targetDate > plan.end_date) {
    return {
      ownerId,
      targetDate,
      outcome: 'skipped_plan_ended',
      message: `課表已於 ${plan.end_date} 結束，停止排程檢查。`,
    };
  }

  // Step 1: Sync first (COROS MCP read-only). Failure NEVER blocks analysis!
  const syncRes = await syncCorosActivities(ownerId, addDays(targetDate, -2), targetDate, {
    simulateFailure: simulateSyncFailure,
  });

  // Compute deterministic input_version AFTER sync so late-arriving data produces a new version
  const { input } = await buildDeidentifiedCoachInput(ownerId, targetDate);
  const inputVersion = sha256Hex(JSON.stringify(input)).slice(0, 16);
  const lockKey = forceReanalyze
    ? `${ownerId}:${targetDate}:${inputVersion}:manual:${Date.now()}`
    : `${ownerId}:${targetDate}:${inputVersion}`;

  const dataCutoffAt = new Date().toISOString();
  const jobId = randomId('job');

  // Acquire idempotent lock in job_runs
  const lockRes = await dbQuery<{ id: string }>(
    `INSERT INTO job_runs (
       id, owner_id, job_type, target_date, input_version, lock_key,
       status, attempt, max_attempts, data_cutoff_at, sync_status
     ) VALUES (
       $1, $2, 'daily_check', $3, $4, $5,
       'running', 1, 3, $6, $7
     )
     ON CONFLICT (lock_key) DO NOTHING
     RETURNING id`,
    [jobId, ownerId, targetDate, inputVersion, lockKey, dataCutoffAt, syncRes.status]
  );

  if (lockRes.rows.length === 0) {
    return {
      ownerId,
      targetDate,
      outcome: 'skipped_locked',
      syncStatus: syncRes.status,
      message: `今日（${targetDate}）相同資料版本已完成或正在執行中，略過重複觸發。`,
    };
  }

  // Step 2: Analyze with exponential retry (up to 3 attempts)
  let lastError: string | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const { review, fallbackReason } = await generateDailyReview({ ownerId, targetDate });
      await dbQuery(
        `UPDATE job_runs
         SET status = 'success',
             attempt = $1,
             analysis_status = $2,
             finished_at = NOW()
         WHERE id = $3`,
        [attempt, `${review.source}:${review.status}:v${review.version}`, jobId]
      );
      return {
        ownerId,
        targetDate,
        outcome: 'executed',
        jobRunId: jobId,
        reviewId: review.id,
        syncStatus: syncRes.status,
        message: fallbackReason
          ? `完成 ${targetDate} 每日檢查（v${review.version}，${fallbackReason}）。`
          : `完成 ${targetDate} 每日檢查（v${review.version}，${review.source === 'ai' ? 'AI 回饋' : '規則回饋'}）。`,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : '分析執行失敗';
      await dbQuery(
        `UPDATE job_runs SET attempt = $1, error_message = $2 WHERE id = $3`,
        [attempt, lastError, jobId]
      );
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 150 * Math.pow(2, attempt - 1)));
      }
    }
  }

  await dbQuery(
    `UPDATE job_runs SET status = 'failed', error_message = $1, finished_at = NOW() WHERE id = $2`,
    [lastError, jobId]
  );

  return {
    ownerId,
    targetDate,
    outcome: 'failed',
    jobRunId: jobId,
    syncStatus: syncRes.status,
    message: `每日檢查失敗：${lastError}`,
  };
}

/**
 * Invoked every 15 minutes by server-side cron (/api/cron/daily-check).
 * Evaluates due users in Asia/Taipei, backfills ONLY the most recent missed day,
 * and stops automatically once a user's plan end_date has passed.
 */
export async function runScheduledDailyChecks(now: Date = new Date()): Promise<DailyJobResult[]> {
  const todayTaipei = getTaipeiDate(now);
  const nowHHMM = getTaipeiTimeHHMM(now);
  const nowMinutes = timeHHMMToMinutes(nowHHMM);

  const profiles = (await dbQuery<UserProfile>(`SELECT * FROM profiles`)).rows;
  const results: DailyJobResult[] = [];

  for (const profile of profiles) {
    const plan = await dbQueryOne<PlanRecord>(
      `SELECT * FROM plans WHERE owner_id = $1 AND is_active = TRUE ORDER BY imported_at DESC LIMIT 1`,
      [profile.owner_id]
    );
    if (!plan) continue;

    // Schedule stops after plan end_date (e.g., after 4/24)
    if (todayTaipei > plan.end_date) {
      // Backfill at most the final day if yesterday was end_date and never ran
      const yesterday = addDays(todayTaipei, -1);
      if (yesterday === plan.end_date) {
        const ranFinal = await dbQueryOne<{ id: string }>(
          `SELECT id FROM job_runs WHERE owner_id = $1 AND target_date = $2 AND status = 'success' LIMIT 1`,
          [profile.owner_id, plan.end_date]
        );
        if (!ranFinal) {
          results.push(await runOwnerDailyCheck({ ownerId: profile.owner_id, targetDate: plan.end_date }));
          continue;
        }
      }
      results.push({
        ownerId: profile.owner_id,
        targetDate: todayTaipei,
        outcome: 'skipped_plan_ended',
        message: `排程已於 ${plan.end_date} 到期並停止。`,
      });
      continue;
    }

    // Backfill at most ONE missed day (yesterday) if yesterday was within plan range and had no success run
    const yesterday = addDays(todayTaipei, -1);
    if (yesterday >= plan.start_date && yesterday <= plan.end_date) {
      const ranYesterday = await dbQueryOne<{ id: string }>(
        `SELECT id FROM job_runs WHERE owner_id = $1 AND target_date = $2 AND status = 'success' LIMIT 1`,
        [profile.owner_id, yesterday]
      );
      if (!ranYesterday) {
        results.push(await runOwnerDailyCheck({ ownerId: profile.owner_id, targetDate: yesterday }));
      }
    }

    // Check if today is due (>= user's schedule_time, default 21:30 Asia/Taipei)
    if (todayTaipei < plan.start_date) {
      results.push({
        ownerId: profile.owner_id,
        targetDate: todayTaipei,
        outcome: 'skipped_not_due',
        message: `課表將於 ${plan.start_date} 開始，尚未啟動每日排程。`,
      });
      continue;
    }

    const dueMinutes = timeHHMMToMinutes(profile.schedule_time || '21:30');
    if (nowMinutes < dueMinutes) {
      results.push({
        ownerId: profile.owner_id,
        targetDate: todayTaipei,
        outcome: 'skipped_not_due',
        message: `目前台灣時間 ${nowHHMM}，尚未到達排程時間 ${profile.schedule_time || '21:30'}。`,
      });
      continue;
    }

    results.push(await runOwnerDailyCheck({ ownerId: profile.owner_id, targetDate: todayTaipei }));
  }

  return results;
}

export async function listRecentJobRuns(ownerId: string, limit = 20): Promise<JobRunRecord[]> {
  const res = await dbQuery<JobRunRecord>(
    `SELECT * FROM job_runs WHERE owner_id = $1 ORDER BY started_at DESC LIMIT $2`,
    [ownerId, limit]
  );
  return res.rows;
}
