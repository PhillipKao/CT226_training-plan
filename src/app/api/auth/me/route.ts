import { NextResponse } from 'next/server';
import { getUserProfile, requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { dbQueryOne } from '@/lib/db';

export async function GET() {
  try {
    const user = await requireSessionUser();
    const profile = await getUserProfile(user.id);
    const activePlan = await dbQueryOne<{
      id: string;
      name: string;
      start_date: string;
      end_date: string;
      imported_at: string;
    }>(
      `SELECT id, name, start_date, end_date, imported_at
       FROM plans WHERE owner_id = $1 AND is_active = TRUE ORDER BY imported_at DESC LIMIT 1`,
      [user.id]
    );

    return NextResponse.json({
      user,
      profile,
      activePlan,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
