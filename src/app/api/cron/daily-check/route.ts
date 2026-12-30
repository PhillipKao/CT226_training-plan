import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { runScheduledDailyChecks } from '@/lib/daily-job';

function verifyCronSecret(request: Request): boolean {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) {
    // Allow local dev testing only when explicitly non-production and header 'x-local-cron-test' is sent
    return (
      process.env.NODE_ENV !== 'production' &&
      request.headers.get('x-local-cron-test') === '1'
    );
  }

  const authHeader = request.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const customHeader = request.headers.get('x-cron-secret')?.trim() || '';
  const supplied = bearer || customHeader;
  if (!supplied) return false;

  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function handleCron(request: Request) {
  if (!verifyCronSecret(request)) {
    return NextResponse.json({ error: '排程驗證失敗' }, { status: 401 });
  }

  const url = new URL(request.url);
  const nowParam = url.searchParams.get('now');
  const now = nowParam && !Number.isNaN(Date.parse(nowParam)) ? new Date(nowParam) : new Date();

  const results = await runScheduledDailyChecks(now);
  return NextResponse.json({
    ok: true,
    executedAt: now.toISOString(),
    count: results.length,
    results: results.map((r) => ({
      targetDate: r.targetDate,
      outcome: r.outcome,
      syncStatus: r.syncStatus,
      message: r.message,
    })),
  });
}

export async function POST(request: Request) {
  return handleCron(request);
}

export async function GET(request: Request) {
  return handleCron(request);
}
