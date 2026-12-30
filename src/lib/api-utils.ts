import { NextResponse } from 'next/server';
import { UnauthorizedError } from './auth';

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof UnauthorizedError) {
    return NextResponse.json({ error: err.message }, { status: 401 });
  }
  const message = err instanceof Error ? err.message : '系統發生未預期的錯誤';
  const status = message.includes('找不到') ? 404 : 400;
  return NextResponse.json({ error: message }, { status });
}
