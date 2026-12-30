import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { completeCorosOAuthCallback } from '@/lib/coros-mcp';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || url.origin;

  if (error) {
    return NextResponse.redirect(
      `${appUrl}/sync?coros_error=${encodeURIComponent(error)}`
    );
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.redirect(`${appUrl}/login?next=/sync`);
  }

  if (!code || !state) {
    return NextResponse.redirect(
      `${appUrl}/sync?coros_error=${encodeURIComponent('缺少授權碼或 state')}`
    );
  }

  const res = await completeCorosOAuthCallback(user.id, code, state);
  if (!res.ok) {
    return NextResponse.redirect(
      `${appUrl}/sync?coros_error=${encodeURIComponent(res.error ?? '授權失敗')}`
    );
  }

  return NextResponse.redirect(`${appUrl}/sync?coros_connected=1`);
}
