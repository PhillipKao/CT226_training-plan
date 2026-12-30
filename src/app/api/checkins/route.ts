import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { dbQuery, dbQueryOne } from '@/lib/db';
import { randomId } from '@/lib/crypto';
import { isValidYmd } from '@/lib/timezone';
import type { DailyCheckinRecord } from '@/lib/types';

const checkinSchema = z.object({
  date: z.string().refine(isValidYmd, '請提供有效日期 YYYY-MM-DD'),
  rest_checked: z.boolean().optional(),
  sleep_hours: z.number().min(0).max(24).nullable().optional(),
  fatigue: z.number().int().min(1).max(5).nullable().optional(),
  pain_area: z.string().max(120).nullable().optional(),
  pain_affects_form: z.boolean().nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});

export async function PUT(request: Request) {
  try {
    const user = await requireSessionUser();
    const body = await request.json();
    const parsed = checkinSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? '每日回報格式不正確' },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const existing = await dbQueryOne<DailyCheckinRecord>(
      `SELECT * FROM daily_checkins WHERE owner_id = $1 AND date = $2`,
      [user.id, d.date]
    );

    if (!existing) {
      const id = randomId('chk');
      await dbQuery(
        `INSERT INTO daily_checkins (
           id, owner_id, date, rest_checked, sleep_hours, fatigue, pain_area, pain_affects_form, notes
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          id,
          user.id,
          d.date,
          d.rest_checked ?? false,
          d.sleep_hours ?? null,
          d.fatigue ?? null,
          d.pain_area ?? null,
          d.pain_affects_form ?? null,
          d.notes ?? null,
        ]
      );
    } else {
      await dbQuery(
        `UPDATE daily_checkins
         SET rest_checked = $1,
             sleep_hours = $2,
             fatigue = $3,
             pain_area = $4,
             pain_affects_form = $5,
             notes = $6,
             updated_at = NOW()
         WHERE id = $7 AND owner_id = $8`,
        [
          d.rest_checked !== undefined ? d.rest_checked : existing.rest_checked,
          d.sleep_hours !== undefined ? d.sleep_hours : existing.sleep_hours,
          d.fatigue !== undefined ? d.fatigue : existing.fatigue,
          d.pain_area !== undefined ? d.pain_area : existing.pain_area,
          d.pain_affects_form !== undefined ? d.pain_affects_form : existing.pain_affects_form,
          d.notes !== undefined ? d.notes : existing.notes,
          existing.id,
          user.id,
        ]
      );
    }

    const saved = await dbQueryOne<DailyCheckinRecord>(
      `SELECT * FROM daily_checkins WHERE owner_id = $1 AND date = $2`,
      [user.id, d.date]
    );
    return NextResponse.json({ checkin: saved });
  } catch (err) {
    return handleApiError(err);
  }
}
