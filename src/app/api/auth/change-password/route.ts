import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUser, SESSION_COOKIE_NAME } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { dbQuery, dbQueryOne } from '@/lib/db';
import { hashPassword, signSessionToken, verifyPassword } from '@/lib/crypto';

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, '請輸入目前密碼'),
  newPassword: z.string().min(8, '新密碼長度至少需 8 個字元').max(128),
});

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser();
    const body = await request.json();
    const parsed = changePasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? '密碼格式不正確' },
        { status: 400 }
      );
    }

    const row = await dbQueryOne<{ id: string; email: string; password_hash: string }>(
      `SELECT id, email, password_hash FROM users WHERE id = $1`,
      [user.id]
    );
    if (!row || !verifyPassword(parsed.data.currentPassword, row.password_hash)) {
      return NextResponse.json({ error: '目前密碼不正確' }, { status: 401 });
    }

    const newHash = hashPassword(parsed.data.newPassword);
    await dbQuery(
      `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
      [newHash, user.id]
    );

    const freshToken = signSessionToken(row.id, row.email);
    const response = NextResponse.json({ ok: true, message: '登入密碼已成功更新' });
    response.cookies.set(SESSION_COOKIE_NAME, freshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 14,
    });
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
