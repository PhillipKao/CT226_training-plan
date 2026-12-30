import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { disconnectCoros, startCorosOAuthFlow } from '@/lib/coros-mcp';

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser();
    const body = (await request.json().catch(() => ({}))) as { action?: 'connect' | 'disconnect' };

    if (body.action === 'disconnect') {
      await disconnectCoros(user.id);
      return NextResponse.json({ ok: true, disconnected: true });
    }

    const res = await startCorosOAuthFlow(user.id);
    if (res.error) {
      return NextResponse.json({ error: res.error }, { status: 400 });
    }
    return NextResponse.json({ authorizeUrl: res.authorizeUrl });
  } catch (err) {
    return handleApiError(err);
  }
}
