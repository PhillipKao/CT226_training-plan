import fs from 'fs';
import path from 'path';

const FORBIDDEN_PATHS = [
  /^\.env$/,
  /^\.env\.(?!example$).+/,
  /^data\//,
  /^private\//,
  /^exports\//,
  /\.pgdata$/,
  /\.sqlite3?$/,
  /\.export\.json$/,
  /\.backup\.json$/,
];

const IGNORE_DIRS = new Set(['node_modules', '.next', 'data', '.git', 'playwright-report', 'test-results']);

function walk(dir, base = '') {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(full, rel));
    } else {
      results.push({ rel, full });
    }
  }
  return results;
}

const files = walk(process.cwd());
const violations = [];

for (const f of files) {
  if (FORBIDDEN_PATHS.some((re) => re.test(f.rel))) {
    violations.push(`禁止提交的檔案：${f.rel}`);
  }
}

if (violations.length > 0) {
  console.error('❌ 隱私檢查未通過：');
  for (const v of violations) console.error('  -', v);
  process.exit(1);
}
console.log(`✅ 隱私安全檢查通過（已掃描 ${files.length} 個專案檔案，未發現敏感檔案）`);
