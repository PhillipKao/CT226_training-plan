import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { dbQuery } from '@/lib/db';

export async function GET() {
  try {
    const user = await requireSessionUser();
    const [profile, plans, sessions, activities, matches, checkins, reviews, changes, jobs] =
      await Promise.all([
        dbQuery(`SELECT * FROM profiles WHERE owner_id = $1`, [user.id]),
        dbQuery(`SELECT * FROM plans WHERE owner_id = $1`, [user.id]),
        dbQuery(`SELECT * FROM sessions WHERE owner_id = $1 ORDER BY date, sort_order`, [user.id]),
        dbQuery(`SELECT * FROM activity_logs WHERE owner_id = $1 ORDER BY activity_date DESC`, [
          user.id,
        ]),
        dbQuery(`SELECT * FROM matches WHERE owner_id = $1`, [user.id]),
        dbQuery(`SELECT * FROM daily_checkins WHERE owner_id = $1 ORDER BY date DESC`, [user.id]),
        dbQuery(`SELECT * FROM reviews WHERE owner_id = $1 ORDER BY review_date DESC, version DESC`, [
          user.id,
        ]),
        dbQuery(`SELECT * FROM changes WHERE owner_id = $1 ORDER BY created_at DESC`, [user.id]),
        dbQuery(`SELECT * FROM job_runs WHERE owner_id = $1 ORDER BY started_at DESC`, [user.id]),
      ]);

    const exportPayload = {
      exported_at: new Date().toISOString(),
      warning: '此檔案包含個人訓練與健康紀錄，請勿上傳或提交至公開 GitHub 儲存庫。',
      profile: profile.rows[0] ?? null,
      plans: plans.rows,
      sessions: sessions.rows,
      activity_logs: activities.rows,
      matches: matches.rows,
      daily_checkins: checkins.rows,
      reviews: reviews.rows,
      changes: changes.rows,
      job_runs: jobs.rows,
    };

    return new NextResponse(JSON.stringify(exportPayload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="triathlon-export-${new Date().toISOString().slice(0, 10)}.export.json"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
