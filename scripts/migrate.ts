import fs from 'fs';
import path from 'path';
import { getDb } from '../src/lib/db';

async function main() {
  const db = await getDb();
  const initSql = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'migrations', '001_init.sql'),
    'utf8'
  );
  await db.exec(initSql);
  console.log(`[db:migrate] 已套用 001_init.sql（資料庫引擎：${db.kind}）`);

  if (db.kind === 'pg') {
    const rlsSql = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'migrations', '002_rls_policies.sql'),
      'utf8'
    );
    await db.exec(rlsSql);
    console.log('[db:migrate] 已套用 002_rls_policies.sql（PostgreSQL RLS 隔離策略）');
  }
  await db.close();
}

main().catch((err) => {
  console.error('[db:migrate] 失敗：', err);
  process.exit(1);
});
