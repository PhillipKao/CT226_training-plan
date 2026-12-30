import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { dbQuery, dbQueryOne } from '@/lib/db';
import {
  deleteCustomSession,
  editSessionPlanContent,
  validateAndRescheduleSession,
} from '@/lib/reschedule';
import { isValidYmd } from '@/lib/timezone';
import type { SessionRecord } from '@/lib/types';

const patchSessionSchema = z.object({
  status: z.enum(['pending', 'completed', 'partial', 'skipped', 'rescheduled']).optional(),
  status_reason: z.string().max(300).nullable().optional(),
  actual_minutes: z.number().int().min(0).max(1440).nullable().optional(),
  actual_distance_m: z.number().int().min(0).max(300000).nullable().optional(),
  rpe: z.number().int().min(1).max(10).nullable().optional(),
  avg_hr: z.number().int().min(30).max(240).nullable().optional(),
  avg_power: z.number().int().min(0).max(1500).nullable().optional(),
  fueling: z.string().max(300).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

const rescheduleSchema = z.object({
  mode: z.literal('reschedule').optional(),
  targetDate: z.string().refine(isValidYmd, '請提供有效的目標日期 YYYY-MM-DD'),
  newMinutes: z.number().int().min(0).max(720).optional(),
  newDescription: z.string().min(1).max(200).optional(),
  reason: z.string().max(300).optional(),
});

const editContentSchema = z.object({
  mode: z.literal('edit'),
  minutes: z.number().int().min(0).max(720),
  description: z.string().min(1, '課表內容不可為空').max(200),
  slot: z.enum(['morning', 'evening', 'flexible', 'after_bike']).optional(),
  reason: z.string().max(300).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    const { id } = await context.params;
    const body = await request.json();
    const parsed = patchSessionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? '更新欄位格式無效' },
        { status: 400 }
      );
    }

    const existing = await dbQueryOne<SessionRecord>(
      `SELECT * FROM sessions WHERE id = $1 AND owner_id = $2`,
      [id, user.id]
    );
    if (!existing) {
      return NextResponse.json({ error: '找不到此課程或無權限修改' }, { status: 404 });
    }

    const d = parsed.data;
    const nextStatus = d.status ?? existing.status;
    // IMPORTANT: single-tap checking NEVER auto-fills actual_minutes!
    const nextCompletedAt =
      nextStatus === 'completed' || nextStatus === 'partial'
        ? existing.completed_at ?? new Date().toISOString()
        : nextStatus === 'pending'
          ? null
          : existing.completed_at;

    await dbQuery(
      `UPDATE sessions
       SET status = $1,
           status_reason = $2,
           completed_at = $3,
           actual_minutes = $4,
           actual_distance_m = $5,
           rpe = $6,
           avg_hr = $7,
           avg_power = $8,
           fueling = $9,
           notes = $10,
           updated_at = NOW()
       WHERE id = $11 AND owner_id = $12`,
      [
        nextStatus,
        d.status_reason !== undefined ? d.status_reason : existing.status_reason,
        nextCompletedAt,
        d.actual_minutes !== undefined ? d.actual_minutes : existing.actual_minutes,
        d.actual_distance_m !== undefined ? d.actual_distance_m : existing.actual_distance_m,
        d.rpe !== undefined ? d.rpe : existing.rpe,
        d.avg_hr !== undefined ? d.avg_hr : existing.avg_hr,
        d.avg_power !== undefined ? d.avg_power : existing.avg_power,
        d.fueling !== undefined ? d.fueling : existing.fueling,
        d.notes !== undefined ? d.notes : existing.notes,
        id,
        user.id,
      ]
    );

    const updated = await dbQueryOne<SessionRecord>(
      `SELECT * FROM sessions WHERE id = $1 AND owner_id = $2`,
      [id, user.id]
    );
    return NextResponse.json({ session: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    const { id } = await context.params;
    const body = (await request.json()) as { mode?: string };

    if (body.mode === 'edit') {
      const parsed = editContentSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? '課表調整資料無效' },
          { status: 400 }
        );
      }
      const result = await editSessionPlanContent({
        ownerId: user.id,
        sessionId: id,
        minutes: parsed.data.minutes,
        description: parsed.data.description,
        slot: parsed.data.slot,
        reason: parsed.data.reason,
      });
      return NextResponse.json(result);
    }

    const parsed = rescheduleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? '改期資料無效' },
        { status: 400 }
      );
    }

    const result = await validateAndRescheduleSession({
      ownerId: user.id,
      sessionId: id,
      ...parsed.data,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    const { id } = await context.params;
    const result = await deleteCustomSession(user.id, id);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
