import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import {
  commitPlanImport,
  parseReferenceHtmlToZones,
  previewPlanImport,
} from '@/lib/plan-importer';
import {
  buildSyntheticDemoPlan,
  SYNTHETIC_DEMO_CONTEXT_MD,
  SYNTHETIC_DEMO_RACE_TARGETS,
  SYNTHETIC_DEMO_ZONES,
} from '@/lib/demo-data';
import { dbQuery } from '@/lib/db';

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser();
    const body = (await request.json()) as {
      mode: 'preview' | 'commit' | 'load_demo' | 'parse_reference_html' | 'commit_profile_files';
      plan?: unknown;
      planName?: string;
      contextMd?: string;
      referenceHtml?: string;
      applyReferenceHtml?: boolean;
    };

    if (body.mode === 'commit_profile_files') {
      let updatedContext = false;
      let updatedZones = false;
      if (typeof body.contextMd === 'string' && body.contextMd.trim()) {
        await dbQuery(
          `UPDATE profiles SET context_md = $1, updated_at = NOW() WHERE owner_id = $2`,
          [body.contextMd, user.id]
        );
        updatedContext = true;
      }
      if (typeof body.referenceHtml === 'string' && body.referenceHtml.trim()) {
        const zones = parseReferenceHtmlToZones(body.referenceHtml);
        await dbQuery(
          `UPDATE profiles SET training_zones = $1::jsonb, updated_at = NOW() WHERE owner_id = $2`,
          [JSON.stringify(zones), user.id]
        );
        updatedZones = true;
      }
      if (!updatedContext && !updatedZones) {
        return NextResponse.json({ error: '請至少提供 context.md 或 reference.html 內容' }, { status: 400 });
      }
      return NextResponse.json({ ok: true, updatedContext, updatedZones });
    }

    if (body.mode === 'parse_reference_html') {
      if (!body.referenceHtml || typeof body.referenceHtml !== 'string') {
        return NextResponse.json({ error: '請提供 reference.html 內容' }, { status: 400 });
      }
      const zones = parseReferenceHtmlToZones(body.referenceHtml);
      return NextResponse.json({ zones });
    }

    if (body.mode === 'load_demo') {
      const demoPlan = buildSyntheticDemoPlan('2027-01-04');
      const result = await commitPlanImport(user.id, demoPlan, '公開示範課表（合成資料）');
      await dbQuery(
        `UPDATE profiles
         SET context_md = COALESCE(context_md, $1),
             training_zones = CASE WHEN training_zones = '{}'::jsonb THEN $2::jsonb ELSE training_zones END,
             race_targets = $3::jsonb,
             updated_at = NOW()
         WHERE owner_id = $4`,
        [
          SYNTHETIC_DEMO_CONTEXT_MD,
          JSON.stringify(SYNTHETIC_DEMO_ZONES),
          JSON.stringify(SYNTHETIC_DEMO_RACE_TARGETS),
          user.id,
        ]
      );
      return NextResponse.json({
        plan: result.plan,
        preview: result.preview,
        demoLoaded: true,
      });
    }

    if (!body.plan) {
      return NextResponse.json({ error: '請提供 plan.json 資料' }, { status: 400 });
    }

    if (body.mode === 'preview') {
      const preview = await previewPlanImport(user.id, body.plan);
      const parsedZones = body.referenceHtml
        ? parseReferenceHtmlToZones(body.referenceHtml)
        : undefined;
      return NextResponse.json({ preview, parsedZones });
    }

    if (body.mode === 'commit') {
      const result = await commitPlanImport(
        user.id,
        body.plan,
        body.planName?.trim() || '個人訓練課表'
      );

      if (typeof body.contextMd === 'string') {
        await dbQuery(
          `UPDATE profiles SET context_md = $1, updated_at = NOW() WHERE owner_id = $2`,
          [body.contextMd, user.id]
        );
      }

      if (body.applyReferenceHtml && typeof body.referenceHtml === 'string' && body.referenceHtml.trim()) {
        const zones = parseReferenceHtmlToZones(body.referenceHtml);
        await dbQuery(
          `UPDATE profiles SET training_zones = $1::jsonb, updated_at = NOW() WHERE owner_id = $2`,
          [JSON.stringify(zones), user.id]
        );
      }

      return NextResponse.json({
        plan: result.plan,
        preview: result.preview,
      });
    }

    return NextResponse.json({ error: '不支援的匯入模式' }, { status: 400 });
  } catch (err) {
    return handleApiError(err);
  }
}
