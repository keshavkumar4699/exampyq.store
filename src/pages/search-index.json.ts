// The static search index, fetched by the search box on first focus.
import type { APIRoute } from 'astro';
import { LANGS, pick } from '../i18n/index.ts';
import { formatPrice, getCatalogue, paperStage } from '../lib/catalogue.ts';
import { bundlePath, examPath, sittingPath } from '../lib/paths.ts';
import type { IndexEntry, SearchIndex } from '../lib/search.ts';

export const prerender = true;

/** Names by language, keeping only those that differ from English. */
function names(make: (lang: (typeof LANGS)[number]) => string): Record<string, string> {
  const en = make('en');
  const out: Record<string, string> = { en };
  for (const lang of LANGS) {
    const value = make(lang);
    if (lang !== 'en' && value !== en) out[lang] = value;
  }
  return out;
}

export const GET: APIRoute = async () => {
  const { exams } = await getCatalogue();
  const entries: IndexEntry[] = [];
  for (const exam of exams) {
    const d = exam.data;
    entries.push({
      k: 'exam',
      id: exam.id,
      n: names((l) => pick(d.name, l)),
      a: [...new Set([...d.aliases, ...LANGS.map((l) => pick(d.full_name, l))])],
      p: d.popularity,
      u: examPath(exam.id),
      ...(exam.years && { y: [exam.years.from, exam.years.to] as [number, number] }),
      c: exam.paperCount,
      s: exam.skin,
    });
    for (const bundle of exam.bundles) {
      entries.push({
        k: 'bundle',
        id: bundle.id,
        n: names((l) => `${pick(d.name, l)} ${pick(bundle.name, l)}`),
        ...(bundle.aliases.length && { a: bundle.aliases }),
        ...(bundle.covers.length && { w: bundle.covers }),
        p: d.popularity - 1,
        u: bundlePath(bundle.id),
        ...(bundle.years && { y: [bundle.years.from, bundle.years.to] as [number, number] }),
        c: bundle.paperCount,
        l: bundle.live,
        e: exam.id,
        s: bundle.skin,
        t: names((l) => pick(bundle.name, l)),
        r: formatPrice(bundle.pricePaise),
      });
      for (const s of bundle.sittings) {
        entries.push({
          k: 'paper',
          id: `${bundle.id}/${s.slug}`,
          n: names((l) => [pick(d.name, l), s.year, paperStage(exam, bundle, l), s.label].filter(Boolean).join(' ')),
          p: d.popularity - 5,
          u: sittingPath(bundle.id, s.slug),
          y: [s.year, s.year],
          ...(s.preview.questions.length > 0 ? { f: 1 as const } : s.preview.image && { f: 2 as const }),
          e: exam.id,
        });
      }
    }
  }
  const index: SearchIndex = { v: 2, entries };
  return new Response(JSON.stringify(index), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
};
