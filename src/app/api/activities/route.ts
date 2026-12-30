import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { dbQuery } from '@/lib/db';
import {
  ingestActivities,
  parseActivityCsv,
  previewIncomingActivities,
  type IncomingActivityInput,
} from '@/lib/activity-sync';
import type { ActivityLogRecord, MatchRecord, SessionRecord } from '@/lib/types';

export async function GET() {
  try {
    const user = await requireSessionUser();
    const [activitiesRes, matchesRes, sessionsRes] = await Promise.all([
      dbQuery<ActivityLogRecord>(
        `SELECT * FROM activity_logs WHERE owner_id = $1 ORDER BY activity_date DESC, created_at DESC LIMIT 200`,
        [user.id]
      ),
      dbQuery<MatchRecord>(`SELECT * FROM matches WHERE owner_id = $1`, [user.id]),
      dbQuery<SessionRecord>(
        `SELECT * FROM sessions WHERE owner_id = $1 ORDER BY date DESC, sort_order`,
        [user.id]
      ),
    ]);

    return NextResponse.json({
      activities: activitiesRes.rows,
      matches: matchesRes.rows,
      sessions: sessionsRes.rows,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser();
    const body = (await request.json()) as {
      mode: 'csv_preview' | 'csv_import' | 'manual';
      csvText?: string;
      activity?: IncomingActivityInput;
    };

    if (body.mode === 'csv_preview' || body.mode === 'csv_import') {
      if (!body.csvText || typeof body.csvText !== 'string') {
        return NextResponse.json({ error: '請提供 CSV 內容' }, { status: 400 });
      }
      const parsed = parseActivityCsv(body.csvText);
      if (parsed.errors.length > 0 && parsed.rows.length === 0) {
        return NextResponse.json({ error: parsed.errors.join('；'), errors: parsed.errors }, { status: 400 });
      }

      if (body.mode === 'csv_preview') {
        const preview = await previewIncomingActivities(user.id, 'csv', parsed.rows);
        return NextResponse.json({ preview, errors: parsed.errors });
      }

      const result = await ingestActivities(user.id, 'csv', parsed.rows);
      return NextResponse.json({ result, errors: parsed.errors });
    }

    if (body.mode === 'manual' && body.activity) {
      const result = await ingestActivities(user.id, 'manual', [body.activity]);
      return NextResponse.json({ result });
    }

    return NextResponse.json({ error: '不支援的活動操作模式' }, { status: 400 });
  } catch (err) {
    return handleApiError(err);
  }
}
