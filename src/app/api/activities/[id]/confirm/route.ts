import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { confirmActivityAction } from '@/lib/activity-sync';

const confirmSchema = z.object({
  action: z.enum(['link_session', 'unmatched_load', 'commute_offset', 'ignore']),
  sessionId: z.string().nullable().optional(),
  markSessionCompleted: z.boolean().optional(),
  multisportCountMode: z.enum(['split', 'whole']).optional(),
  notes: z.string().max(300).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    const { id } = await context.params;
    const body = await request.json();
    const parsed = confirmSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? '確認活動參數無效' },
        { status: 400 }
      );
    }

    const result = await confirmActivityAction({
      ownerId: user.id,
      activityId: id,
      ...parsed.data,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
