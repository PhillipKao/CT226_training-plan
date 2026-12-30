import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { revertChange } from '@/lib/reschedule';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    const { id } = await context.params;
    const result = await revertChange(user.id, id);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
