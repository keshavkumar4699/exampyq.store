// Astro writes only the English 404 page as 404.html. Cloudflare answers a
// missing address with the nearest 404.html, so each language needs its own:
// hi/404/index.html becomes hi/404.html.
import { existsSync, readdirSync, renameSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export default function language404() {
  return {
    name: 'exampyq:language-404',
    hooks: {
      'astro:build:done': ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const done = [];
        for (const lang of readdirSync(root)) {
          const page = join(root, lang, '404', 'index.html');
          if (!existsSync(page)) continue;
          renameSync(page, join(root, lang, '404.html'));
          rmdirSync(join(root, lang, '404'));
          done.push(lang);
        }
        logger.info(`missing-page notices: en ${done.join(' ')}`);
      },
    },
  };
}
