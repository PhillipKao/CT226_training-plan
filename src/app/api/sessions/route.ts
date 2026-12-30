import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { addExtraSessionForDate } from '@/lib/reschedule';
import { isValidYmd } from '@/lib/timezone';

const addSessionSchema = z.object({
  date: z.string().refine(isValidYmd, '請提供有效日期 YYYY-MM-DD'),
  type: z.enum(['pool', 'open_water', 'bike', 'run', 'brick_run', 'strength']),
  minutes: z.number().int().min(1, '計畫分鐘至少為 1 分').max(720),
  description: z.string().min(1, '請輸入課表內容').max(200),
  slot: z.enum(['morning', 'evening', 'flexible', 'after_bike']).optional(),
  optional: z.boolean().optional(),
  allowOverLimit: z.boolean().optional(),
  reason: z.string().max(300).optional(),
});

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser();
    const body = await request.json();
    const parsed = addSessionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? '新增課程欄位無效' },
        { status: 400 }
      );
    }

    const result = await addExtraSessionForDate({
      ownerId: user.id,
      ...parsed.data,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
