import fs from 'fs';
import path from 'path';
import type { Pool as PgPool } from 'pg';
import type { PGlite as PGliteClient } from '@electric-sql/pglite';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbAdapter {
  kind: 'pg' | 'pglite';
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

const globalForDb = globalThis as unknown as {
  __triDbPromise?: Promise<DbAdapter>;
  __triDbInstance?: DbAdapter;
};

function loadInitMigrationSql(): string {
  const candidates = [
    path.join(process.cwd(), 'supabase', 'migrations', '001_init.sql'),
    path.join(process.cwd(), 'app', 'supabase', 'migrations', '001_init.sql'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return fs.readFileSync(p, 'utf8');
    }
  }
  throw new Error('找不到資料庫初始化腳本 supabase/migrations/001_init.sql');
}

async function createDbAdapter(): Promise<DbAdapter> {
  const dbUrl = process.env.DATABASE_URL?.trim() || '';

  if (dbUrl.startsWith('postgres://') || dbUrl.startsWith('postgresql://')) {
    const { Pool } = await import('pg');
    const pool: PgPool = new Pool({
      connectionString: dbUrl,
      ssl: dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1')
        ? false
        : { rejectUnauthorized: false },
    });

    const adapter: DbAdapter = {
      kind: 'pg',
      async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
        const res = await pool.query(sql, params);
        return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
      },
      async exec(sql: string): Promise<void> {
        await pool.query(sql);
      },
      async close(): Promise<void> {
        await pool.end();
      },
    };

    if (process.env.AUTO_MIGRATE !== 'false') {
      await adapter.exec(loadInitMigrationSql());
      await adapter.exec(
        'ALTER TABLE oauth_connections ADD COLUMN IF NOT EXISTS dynamic_client_enc TEXT;'
      );
    }
    return adapter;
  }

  // Embedded PostgreSQL (PGlite) for zero-dependency local dev and isolated unit tests
  const { PGlite } = await import('@electric-sql/pglite');
  const useMemory =
    dbUrl === 'memory' ||
    process.env.PGLITE_MEMORY === '1' ||
    process.env.VITEST === 'true';

  let pglite: PGliteClient;
  if (useMemory) {
    pglite = new PGlite();
  } else {
    const rawPath = dbUrl.startsWith('pglite://')
      ? dbUrl.slice('pglite://'.length)
      : path.join(process.cwd(), 'data', 'triathlon.pgdata');
    const resolvedDir = path.isAbsolute(rawPath) ? rawPath : path.resolve(process.cwd(), rawPath);
    fs.mkdirSync(path.dirname(resolvedDir), { recursive: true });
    pglite = new PGlite(resolvedDir);
  }

  await pglite.waitReady;

  const adapter: DbAdapter = {
    kind: 'pglite',
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const res = await pglite.query(sql, params);
      return { rows: res.rows as T[], rowCount: res.affectedRows ?? res.rows.length };
    },
    async exec(sql: string): Promise<void> {
      await pglite.exec(sql);
    },
    async close(): Promise<void> {
      await pglite.close();
    },
  };

  await adapter.exec(loadInitMigrationSql());
  await adapter.exec(
    'ALTER TABLE oauth_connections ADD COLUMN IF NOT EXISTS dynamic_client_enc TEXT;'
  );
  return adapter;
}

export async function getDb(): Promise<DbAdapter> {
  if (globalForDb.__triDbInstance) {
    return globalForDb.__triDbInstance;
  }
  if (!globalForDb.__triDbPromise) {
    globalForDb.__triDbPromise = createDbAdapter().then((inst) => {
      globalForDb.__triDbInstance = inst;
      return inst;
    });
  }
  return globalForDb.__triDbPromise;
}

export async function dbQuery<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  const db = await getDb();
  return db.query<T>(sql, params);
}

export async function dbQueryOne<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  const res = await dbQuery<T>(sql, params);
  return res.rows[0] ?? null;
}

export async function resetDbForTests(): Promise<void> {
  if (globalForDb.__triDbInstance) {
    await globalForDb.__triDbInstance.close();
  }
  globalForDb.__triDbInstance = undefined;
  globalForDb.__triDbPromise = undefined;
}
