import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  authenticateCredentials,
  getAllowedEmail,
  isLocalDefaultPasswordActive,
  SESSION_COOKIE_NAME,
} from '@/lib/auth';

const loginSchema = z.object({
  email: z.string().email('請輸入有效的 Email'),
  password: z.string().min(1, '請輸入密碼'),
});

export async function GET() {
  // Public metadata for login screen only — exposes ZERO personal health data
  return NextResponse.json({
    localDevMode: isLocalDefaultPasswordActive(),
    allowedEmailHint: isLocalDefaultPasswordActive() ? getAllowedEmail() : null,
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? '登入資料格式不正確' },
        { status: 400 }
      );
    }

    const result = await authenticateCredentials(parsed.data.email, parsed.data.password);
    if ('error' in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    const response = NextResponse.json({
      user: result.user,
    });
    response.cookies.set(SESSION_COOKIE_NAME, result.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 14,
    });
    return response;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '登入失敗' },
      { status: 500 }
    );
  }
}
