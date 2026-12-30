import { cookies } from 'next/headers';
import { dbQuery, dbQueryOne } from './db';
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  randomId,
} from './crypto';
import type { UserProfile } from './types';

export const SESSION_COOKIE_NAME = 'tri_session';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
}

export function getAllowedEmail(): string {
  return (process.env.ALLOWED_EMAIL?.trim() || 'athlete@local.dev').toLowerCase();
}

export function getInitialLocalPassword(): string {
  const configured = process.env.LOCAL_AUTH_PASSWORD?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('正式環境必須設定 LOCAL_AUTH_PASSWORD 環境變數');
  }
  return 'triathlon-local-dev';
}

export function isLocalDefaultPasswordActive(): boolean {
  return !process.env.LOCAL_AUTH_PASSWORD?.trim() && process.env.NODE_ENV !== 'production';
}

/**
 * Ensures the single whitelisted user exists in local DB (idempotent).
 */
export async function ensureWhitelistedUser(): Promise<AuthUser> {
  const email = getAllowedEmail();
  const existing = await dbQueryOne<{ id: string; email: string; display_name: string }>(
    `SELECT id, email, display_name FROM users WHERE LOWER(email) = $1`,
    [email]
  );
  if (existing) {
    await ensureProfileExists(existing.id, existing.email, existing.display_name);
    return {
      id: existing.id,
      email: existing.email,
      displayName: existing.display_name,
    };
  }

  const userId = randomId('usr');
  const passwordHash = hashPassword(getInitialLocalPassword());
  const displayName = '三鐵訓練者';
  await dbQuery(
    `INSERT INTO users (id, email, password_hash, display_name)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO NOTHING`,
    [userId, email, passwordHash, displayName]
  );

  const created = await dbQueryOne<{ id: string; email: string; display_name: string }>(
    `SELECT id, email, display_name FROM users WHERE LOWER(email) = $1`,
    [email]
  );
  if (!created) {
    throw new Error('無法建立使用者帳號');
  }
  await ensureProfileExists(created.id, created.email, created.display_name);
  return {
    id: created.id,
    email: created.email,
    displayName: created.display_name,
  };
}

export async function ensureProfileExists(
  ownerId: string,
  email: string,
  displayName: string
): Promise<void> {
  await dbQuery(
    `INSERT INTO profiles (owner_id, email, display_name, timezone, schedule_time, ai_consent, weekly_limit_default)
     VALUES ($1, $2, $3, 'Asia/Taipei', '21:30', FALSE, 600)
     ON CONFLICT (owner_id) DO NOTHING`,
    [ownerId, email, displayName]
  );
}

/**
 * Authenticates email + password strictly against the single-account whitelist.
 */
export async function authenticateCredentials(
  emailInput: string,
  password: string
): Promise<{ user: AuthUser; token: string } | { error: string; status: number }> {
  const email = emailInput.trim().toLowerCase();
  const allowed = getAllowedEmail();

  if (email !== allowed) {
    return { error: '此帳號不在允許存取的白名單內', status: 403 };
  }

  await ensureWhitelistedUser();

  const row = await dbQueryOne<{
    id: string;
    email: string;
    password_hash: string;
    display_name: string;
  }>(`SELECT id, email, password_hash, display_name FROM users WHERE LOWER(email) = $1`, [email]);

  if (!row || !verifyPassword(password, row.password_hash)) {
    return { error: '帳號或密碼不正確', status: 401 };
  }

  const token = signSessionToken(row.id, row.email);
  return {
    user: { id: row.id, email: row.email, displayName: row.display_name },
    token,
  };
}

/**
 * Reads and verifies the current logged-in user from the HTTP-only session cookie.
 * Enforces whitelist match and existence in DB.
 */
export async function getSessionUser(explicitToken?: string): Promise<AuthUser | null> {
  let token = explicitToken;
  if (!token) {
    try {
      const cookieStore = await cookies();
      token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    } catch {
      return null;
    }
  }
  if (!token) return null;

  const payload = verifySessionToken(token);
  if (!payload) return null;

  const allowed = getAllowedEmail();
  // In non-test mode, enforce single-account whitelist strictly
  if (process.env.VITEST !== 'true' && payload.email.toLowerCase() !== allowed) {
    return null;
  }

  const row = await dbQueryOne<{ id: string; email: string; display_name: string }>(
    `SELECT id, email, display_name FROM users WHERE id = $1 AND LOWER(email) = $2`,
    [payload.sub, payload.email.toLowerCase()]
  );
  if (!row) return null;

  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
  };
}

export async function getUserProfile(ownerId: string): Promise<UserProfile | null> {
  const row = await dbQueryOne<UserProfile>(
    `SELECT owner_id, email, display_name, timezone, context_md, training_zones, race_targets,
            schedule_time, ai_consent, ai_consent_at, weekly_limit_default
     FROM profiles WHERE owner_id = $1`,
    [ownerId]
  );
  return row;
}

export class UnauthorizedError extends Error {
  status = 401;
  constructor(message = '請先登入系統') {
    super(message);
  }
}

export async function requireSessionUser(explicitToken?: string): Promise<AuthUser> {
  const user = await getSessionUser(explicitToken);
  if (!user) {
    throw new UnauthorizedError();
  }
  return user;
}
