import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { decideCoachProposal } from '@/lib/coach-engine';

const decideSchema = z.object({
  decision: z.enum(['accept', 'keep']),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    const { id } = await context.params;
    const body = await request.json();
    const parsed = decideSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: '決策參數必須為 accept 或 keep' }, { status: 400 });
    }

    const result = await decideCoachProposal({
      ownerId: user.id,
      reviewId: id,
      decision: parsed.data.decision,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
