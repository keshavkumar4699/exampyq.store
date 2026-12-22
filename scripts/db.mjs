#!/usr/bin/env node
// Apply the SQL files in migrations/ to the D1 database.
//   npm run db:migrate:local   local development database
//   npm run db:migrate         the real database on Cloudflare
import { cf, databaseId, placeholderId } from './cf.mjs';

const local = process.argv.includes('--local');
if (!databaseId) {
  console.error('D1_DATABASE_ID not found in cloudflare.config.ts');
  process.exit(1);
}
if (!local && placeholderId) {
  console.error('cloudflare.config.ts still has the placeholder database ID. Run `npx cf d1 create --name exampyq` and paste the ID it prints.');
  process.exit(1);
}
process.exit(cf(['d1', 'migrations', 'apply', databaseId, '--dir', 'migrations', ...(local ? ['--local'] : [])]).status ?? 1);
