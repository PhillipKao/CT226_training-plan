import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { syncCorosActivities } from '@/lib/coros-mcp';
import { addDays, getTaipeiDate, isValidYmd } from '@/lib/timezone';

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser();
    const body = (await request.json().catch(() => ({}))) as {
      startDate?: string;
      endDate?: string;
      simulateFailure?: boolean;
    };

    const endDate = body.endDate && isValidYmd(body.endDate) ? body.endDate : getTaipeiDate();
    const startDate =
      body.startDate && isValidYmd(body.startDate) ? body.startDate : addDays(endDate, -7);

    const result = await syncCorosActivities(user.id, startDate, endDate, {
      simulateFailure: Boolean(body.simulateFailure),
    });
    return NextResponse.json({ sync: result });
  } catch (err) {
    return handleApiError(err);
  }
}
