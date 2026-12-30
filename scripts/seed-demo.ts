import { ensureWhitelistedUser } from '../src/lib/auth';
import { commitPlanImport } from '../src/lib/plan-importer';
import {
  buildSyntheticDemoPlan,
  SYNTHETIC_DEMO_CONTEXT_MD,
  SYNTHETIC_DEMO_RACE_TARGETS,
  SYNTHETIC_DEMO_ZONES,
} from '../src/lib/demo-data';
import { dbQuery, getDb } from '../src/lib/db';

async function main() {
  const user = await ensureWhitelistedUser();
  const demoPlan = buildSyntheticDemoPlan('2027-01-04');
  await commitPlanImport(user.id, demoPlan, '公開示範課表（合成資料）');
  await dbQuery(
    `UPDATE profiles
     SET context_md = $1,
         training_zones = $2::jsonb,
         race_targets = $3::jsonb,
         updated_at = NOW()
     WHERE owner_id = $4`,
    [
      SYNTHETIC_DEMO_CONTEXT_MD,
      JSON.stringify(SYNTHETIC_DEMO_ZONES),
      JSON.stringify(SYNTHETIC_DEMO_RACE_TARGETS),
      user.id,
    ]
  );
  console.log(`[db:seed-demo] 已為 ${user.email} 匯入合成示範課表（4 週、28 天）。`);
  const db = await getDb();
  await db.close();
}

main().catch((err) => {
  console.error('[db:seed-demo] 失敗：', err);
  process.exit(1);
});
