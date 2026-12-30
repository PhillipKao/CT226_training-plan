import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { dbQuery } from '@/lib/db';

export async function DELETE() {
  try {
    const user = await requireSessionUser();

    await dbQuery(`DELETE FROM matches WHERE owner_id = $1`, [user.id]);
    await dbQuery(`DELETE FROM activity_logs WHERE owner_id = $1`, [user.id]);
    await dbQuery(`DELETE FROM changes WHERE owner_id = $1`, [user.id]);
    await dbQuery(`DELETE FROM reviews WHERE owner_id = $1`, [user.id]);
    await dbQuery(`DELETE FROM daily_checkins WHERE owner_id = $1`, [user.id]);
    await dbQuery(`DELETE FROM job_runs WHERE owner_id = $1`, [user.id]);
    await dbQuery(`DELETE FROM sessions WHERE owner_id = $1`, [user.id]);
    await dbQuery(`DELETE FROM plans WHERE owner_id = $1`, [user.id]);
    await dbQuery(`DELETE FROM oauth_connections WHERE owner_id = $1`, [user.id]);
    await dbQuery(
      `UPDATE profiles
       SET context_md = NULL,
           training_zones = '{}'::jsonb,
           race_targets = '[]'::jsonb,
           ai_consent = FALSE,
           ai_consent_at = NULL,
           updated_at = NOW()
       WHERE owner_id = $1`,
      [user.id]
    );

    return NextResponse.json({ ok: true, message: '已清除所有個人訓練資料與連線紀錄' });
  } catch (err) {
    return handleApiError(err);
  }
}
