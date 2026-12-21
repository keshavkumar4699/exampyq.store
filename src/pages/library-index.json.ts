// What the library and reader need to show owned bundles: titles and files.
// File ids are not secret; /api/files checks ownership on every request.
import type { APIRoute } from 'astro';
import { LANGS, pick, type Lang } from '../i18n/index.ts';
import { bundleTitle, getCatalogue } from '../lib/catalogue.ts';
import { bundlePath } from '../lib/paths.ts';

export const prerender = true;

export const GET: APIRoute = async () => {
  const c = await getCatalogue();
  const bundles: Record<string, unknown> = {};
  for (const exam of c.exams) {
    for (const b of exam.bundles) {
      const names = (make: (lang: Lang) => string) => Object.fromEntries(LANGS.map((lang) => [lang, make(lang)]));
      bundles[b.id] = {
        n: names((lang) => bundleTitle(exam, b, lang)),
        x: names((lang) => pick(exam.data.name, lang)),
        t: names((lang) => pick(b.name, lang)),
        skin: b.skin,
        u: bundlePath(b.id),
        y: b.years ? [b.years.from, b.years.to] : null,
        s: b.sittings.map((s) => ({
          slug: s.slug,
          year: s.year,
          label: s.label ?? null,
          date: s.held_on ? s.held_on.toISOString().slice(0, 10) : null,
          files: s.files.map((f) => ({ id: f.id, type: f.type, lang: f.lang, pages: f.pages ?? null })),
        })),
      };
    }
  }
  return new Response(JSON.stringify({ v: 1, bundles }), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
};
