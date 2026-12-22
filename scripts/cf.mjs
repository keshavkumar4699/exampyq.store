// Cloudflare's command-line tool, and what our scripts need from
// cloudflare.config.ts. It is started through Node itself, because Windows
// cannot start "npx" from a script.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = join(import.meta.dirname, '..');

export function node(args, options = {}) {
  return spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit', ...options });
}

export const cf = (args, options) => node([join(ROOT, 'node_modules', 'cf', 'bin', 'cf'), ...args], options);

const config = readFileSync(join(ROOT, 'cloudflare.config.ts'), 'utf8');
export const databaseId = config.match(/D1_DATABASE_ID = '([0-9a-f-]{36})'/)?.[1] ?? '';
export const bucket = config.match(/bindings\.r2\(\{\s*name:\s*'([^']+)'/)?.[1] ?? '';
/** The database ID in the repository only works on this computer. */
export const placeholderId = databaseId.startsWith('00000000-');
