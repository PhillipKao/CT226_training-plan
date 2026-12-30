import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { dbQuery } from '@/lib/db';
import { buildDeidentifiedCoachInput } from '@/lib/coach-engine';
import { listRecentJobRuns, runOwnerDailyCheck } from '@/lib/daily-job';
import { getTaipeiDate, isValidYmd } from '@/lib/timezone';
import type { ChangeRecord, ReviewRecord, SessionRecord } from '@/lib/types';

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser();
    const url = new URL(request.url);
    const previewDate = url.searchParams.get('date');
    const targetDate = previewDate && isValidYmd(previewDate) ? previewDate : getTaipeiDate();

    const [reviewsRes, changesRes, sessionsRes, jobRuns, payloadPreview] = await Promise.all([
      dbQuery<ReviewRecord>(
        `SELECT * FROM reviews WHERE owner_id = $1 ORDER BY review_date DESC, version DESC LIMIT 60`,
        [user.id]
      ),
      dbQuery<ChangeRecord>(
        `SELECT * FROM changes WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 60`,
        [user.id]
      ),
      dbQuery<SessionRecord>(`SELECT * FROM sessions WHERE owner_id = $1`, [user.id]),
      listRecentJobRuns(user.id, 20),
      buildDeidentifiedCoachInput(user.id, targetDate),
    ]);

    const sessionsById = Object.fromEntries(sessionsRes.rows.map((s) => [s.id, s]));

    return NextResponse.json({
      reviews: reviewsRes.rows,
      changes: changesRes.rows,
      sessionsById,
      jobRuns,
      deidentifiedPreview: payloadPreview.input,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser();
    const body = (await request.json().catch(() => ({}))) as {
      date?: string;
      forceReanalyze?: boolean;
      simulateSyncFailure?: boolean;
    };

    const targetDate = body.date && isValidYmd(body.date) ? body.date : getTaipeiDate();
    const result = await runOwnerDailyCheck({
      ownerId: user.id,
      targetDate,
      forceReanalyze: body.forceReanalyze ?? true,
      simulateSyncFailure: Boolean(body.simulateSyncFailure),
    });

    return NextResponse.json({ result });
  } catch (err) {
    return handleApiError(err);
  }
}
