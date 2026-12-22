// The Content-Security-Policy in public/_headers allows our inline scripts by
// their fingerprint. This works the fingerprints out from the built pages, so
// that changing a script can never lock it out.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLACE = '{inline-scripts}';
/** Cloudflare ignores longer lines. */
const LONGEST = 2_000;

/** Fingerprints of the inline scripts in a page. JSON blocks are data, not scripts. */
export function inlineScripts(html) {
  const found = new Set();
  for (const [, attrs, code] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/\bsrc\s*=/.test(attrs) || /type\s*=\s*["']?application\//.test(attrs) || !code) continue;
    found.add(`'sha256-${createHash('sha256').update(code).digest('base64')}'`);
  }
  return found;
}

/** Puts the fingerprints into the policy line of the _headers file. */
export function fillPolicy(headers, scripts) {
  let filled = false;
  const done = headers.split('\n').map((line) => {
    if (!line.trim().startsWith('Content-Security-Policy:') || !line.includes(` ${PLACE}`)) return line;
    filled = true;
    return line.replace(` ${PLACE}`, [...scripts].map((hash) => ` ${hash}`).join(''));
  });
  if (!filled) throw new Error(`The Content-Security-Policy in public/_headers has no ${PLACE}`);
  const long = done.find((line) => line.length > LONGEST);
  if (long) throw new Error(`A line in _headers is longer than ${LONGEST} characters: ${long.trim().slice(0, 60)}…`);
  return done.join('\n');
}

export default function csp() {
  return {
    name: 'exampyq:csp',
    hooks: {
      'astro:build:done': ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const file = join(root, '_headers');
        const scripts = new Set();
        for (const name of readdirSync(root, { recursive: true })) {
          if (name.endsWith('.html')) for (const hash of inlineScripts(readFileSync(join(root, name), 'utf8'))) scripts.add(hash);
        }
        writeFileSync(file, fillPolicy(readFileSync(file, 'utf8'), scripts));
        logger.info(`content security policy: ${scripts.size} inline script${scripts.size === 1 ? '' : 's'}`);
      },
    },
  };
}
