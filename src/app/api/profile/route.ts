import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserProfile, requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { dbQuery } from '@/lib/db';

const patchProfileSchema = z.object({
  display_name: z.string().min(1).max(80).optional(),
  timezone: z.string().min(1).max(60).optional(),
  context_md: z.string().max(15000).nullable().optional(),
  training_zones: z.record(z.unknown()).optional(),
  race_targets: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        date: z.string(),
        type: z.enum(['marathon', 'triathlon', 'other']),
        goalText: z.string().optional(),
      })
    )
    .optional(),
  schedule_time: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, '排程時間須為 HH:MM（24小時制）')
    .optional(),
  ai_consent: z.boolean().optional(),
  weekly_limit_default: z.number().int().min(60).max(1800).optional(),
});

export async function GET() {
  try {
    const user = await requireSessionUser();
    const profile = await getUserProfile(user.id);
    return NextResponse.json({
      profile,
      aiConfigured: Boolean(process.env.AI_API_KEY?.trim()),
      aiProvider: process.env.AI_PROVIDER?.trim() || 'none',
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireSessionUser();
    const body = await request.json();
    const parsed = patchProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? '設定欄位格式無效' },
        { status: 400 }
      );
    }

    const current = await getUserProfile(user.id);
    if (!current) {
      return NextResponse.json({ error: '找不到個人檔案' }, { status: 404 });
    }

    const d = parsed.data;
    const nextAiConsent = d.ai_consent !== undefined ? d.ai_consent : current.ai_consent;
    const nextAiConsentAt =
      d.ai_consent !== undefined
        ? d.ai_consent
          ? new Date().toISOString()
          : null
        : current.ai_consent_at;

    await dbQuery(
      `UPDATE profiles
       SET display_name = $1,
           timezone = $2,
           context_md = $3,
           training_zones = $4::jsonb,
           race_targets = $5::jsonb,
           schedule_time = $6,
           ai_consent = $7,
           ai_consent_at = $8,
           weekly_limit_default = $9,
           updated_at = NOW()
       WHERE owner_id = $10`,
      [
        d.display_name ?? current.display_name,
        d.timezone ?? current.timezone,
        d.context_md !== undefined ? d.context_md : current.context_md,
        JSON.stringify(d.training_zones ?? current.training_zones ?? {}),
        JSON.stringify(d.race_targets ?? current.race_targets ?? []),
        d.schedule_time ?? current.schedule_time,
        nextAiConsent,
        nextAiConsentAt,
        d.weekly_limit_default ?? current.weekly_limit_default,
        user.id,
      ]
    );

    const updated = await getUserProfile(user.id);
    return NextResponse.json({ profile: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
