// The static search index, fetched by the search box on first focus.
import type { APIRoute } from 'astro';
import { LANGS, pick } from '../i18n/index.ts';
import { formatPrice, getCatalogue, paperPart, resourcesOf } from '../lib/catalogue.ts';
import { examPath, sittingPath } from '../lib/paths.ts';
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
  const parts: SearchIndex['parts'] = {};
  for (const exam of exams) {
    const d = exam.data;
    const has = Object.fromEntries((['book', 'mock', 'course', 'notes'] as const).map((k) => [k, resourcesOf(exam, k).length]).filter(([, n]) => n));
    entries.push({
      k: 'exam',
      id: exam.id,
      n: names((l) => pick(d.name, l)),
      a: [...new Set([...d.aliases, ...LANGS.map((l) => pick(d.full_name, l))])],
      w: [...new Set(exam.parts.flatMap((p) => [...LANGS.map((l) => paperPart(exam, p, l)), ...p.aliases, ...p.covers]))].filter(Boolean),
      p: d.popularity,
      u: examPath(exam.id),
      ...(exam.years && { y: [exam.years.from, exam.years.to] as [number, number] }),
      c: exam.paperCount,
      l: exam.live,
      s: exam.skin,
      r: formatPrice(exam.pricePaise),
      h: has,
    });
    for (const part of exam.parts) {
      if (!part.sittings.length) continue;
      parts[part.id] = { ...(part.aliases.length && { a: part.aliases }), ...(part.covers.length && { w: part.covers }) };
      for (const s of part.sittings) {
        entries.push({
          k: 'paper',
          id: `${part.id}/${s.slug}`,
          n: names((l) => [pick(d.name, l), s.year, paperPart(exam, part, l), s.label].filter(Boolean).join(' ')),
          p: d.popularity - 5,
          u: sittingPath(part.id, s.slug),
          y: [s.year, s.year],
          ...(s.preview.questions.length > 0 ? { f: 1 as const } : s.preview.image && { f: 2 as const }),
          e: exam.id,
        });
      }
    }
  }
  const links = new Map(exams.flatMap((e) => e.resources.map((r) => [r.id, r] as const)));
  for (const r of links.values()) {
    const theirs = exams.filter((e) => r.exams.includes(e.id));
    entries.push({
      k: 'link',
      id: r.id,
      n: { en: r.title },
      a: [r.by],
      p: Math.max(...theirs.map((e) => e.data.popularity)) - 10,
      u: r.url,
      e: theirs.map((e) => e.id),
      x: r.kind,
      ...(r.free && { g: 1 as const }),
    });
  }
  const index: SearchIndex = { v: 3, entries, parts };
  return new Response(JSON.stringify(index), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
};
