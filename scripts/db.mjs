#!/usr/bin/env node
// Apply the SQL files in migrations/ to the D1 database.
//   node scripts/db.mjs --local   local development database
//   node scripts/db.mjs           the real database on Cloudflare
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const config = readFileSync(new URL('../cloudflare.config.ts', import.meta.url), 'utf8');
const id = config.match(/D1_DATABASE_ID = '([0-9a-f-]{36})'/)?.[1];
const local = process.argv.includes('--local');
if (!id) {
  console.error('D1_DATABASE_ID not found in cloudflare.config.ts');
  process.exit(1);
}
if (!local && id.startsWith('00000000-')) {
  console.error('cloudflare.config.ts still has the placeholder database ID. Run `npx cf d1 create exampyq` and paste the ID it prints.');
  process.exit(1);
}
const args = ['cf', 'd1', 'migrations', 'apply', id, '--dir', 'migrations', ...(local ? ['--local'] : [])];
const r = spawnSync('npx', args, { stdio: 'inherit' });
process.exit(r.status ?? 1);
