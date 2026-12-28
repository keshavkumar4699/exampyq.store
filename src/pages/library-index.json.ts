// What the library and reader need to show owned bundles: titles and files.
// File ids are not secret; /api/files checks ownership on every request.
import type { APIRoute } from 'astro';
import { LANGS, pick, type Lang } from '../i18n/index.ts';
import { getCatalogue, paperPart, papersByYear } from '../lib/catalogue.ts';
import { examPath } from '../lib/paths.ts';

export const prerender = true;

export const GET: APIRoute = async () => {
  const c = await getCatalogue();
  const names = (make: (lang: Lang) => string) => Object.fromEntries(LANGS.map((lang) => [lang, make(lang)]).filter(([lang, name]) => lang === 'en' || name !== make('en')));
  const bundles = Object.fromEntries(
    c.exams.map((exam) => {
      const papers = papersByYear(exam).flatMap((y) => y.papers);
      const extras = exam.extras.flatMap((part) => part.sittings.map((sitting) => ({ part, sitting })));
      return [
        exam.id,
        {
          n: names((lang) => pick(exam.data.name, lang)),
          skin: exam.skin,
          u: examPath(exam.id),
          y: exam.years ? [exam.years.from, exam.years.to] : null,
          c: exam.paperCount,
          // "Science", "Tier 1", "Mock tests" … written on each paper.
          p: Object.fromEntries([...exam.parts, ...exam.extras].filter((p) => p.sittings.length && paperPart(exam, p, 'en')).map((p) => [p.id, names((lang) => paperPart(exam, p, lang))])),
          s: [...papers, ...extras].map(({ part, sitting: s }) => ({
            p: part.id,
            slug: s.slug,
            year: s.year,
            label: s.label ?? null,
            date: s.held_on ? s.held_on.toISOString().slice(0, 10) : null,
            files: s.files.map((f) => ({ id: f.id, type: f.type, lang: f.lang, pages: f.pages ?? null })),
          })),
        },
      ];
    }),
  );
  return new Response(JSON.stringify({ v: 2, bundles }), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
};
