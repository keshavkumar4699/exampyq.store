import { getCollection, type CollectionEntry } from 'astro:content';
import type { Lang, Localized } from '../i18n/index.ts';
import { pick, t } from '../i18n/index.ts';
import { SITE } from '../site.config.ts';
import type { Skin } from './cover.ts';
import { EXTRA_PARTS, fileId, RESERVED_SLUGS, sittingPath } from './paths.ts';

type SittingData = CollectionEntry<'parts'>['data']['sittings'][number];
export type FileType = SittingData['files'][number]['type'];
type Years = { from: number; to: number } | null;

export interface Sitting extends Omit<SittingData, 'files'> {
  partId: string;
  files: Array<SittingData['files'][number] & { id: string }>;
}

/** The papers of one tier or subject. Only how they are filed: an exam is always shown and sold whole. */
export interface Part {
  id: string;
  exam: string;
  part: string;
  /** What it holds: past papers, or mocks, notes or books. */
  kind: 'papers' | 'mock' | 'notes' | 'book';
  name: Localized;
  aliases: string[];
  covers: string[];
  /** Newest first. */
  sittings: Sitting[];
  years: Years;
}

export type Resource = CollectionEntry<'resources'>['data'] & { id: string };

/** An exam. It is also the bundle: ₹100 buys every file of every part. */
export interface Exam {
  id: string;
  data: CollectionEntry<'exams'>['data'];
  pricePaise: number;
  /** Past papers, by tier, paper or subject. */
  parts: Part[];
  /** Mocks, notes and books in the bundle. */
  extras: Part[];
  /** Links to books, mock tests, courses and official sites. */
  resources: Resource[];
  years: Years;
  paperCount: number;
  /** Every PDF in the bundle. */
  fileCount: number;
  types: Set<FileType>;
  languages: Set<string>;
  /** Buyable: it has at least one file. */
  live: boolean;
  /** Notebook, desk colour and logo. */
  skin: Skin;
}

export type Category = { id: string; name: Localized; order: number; color: string; exams: Exam[] };
export type Body = { id: string; short: string; name: Localized; logo?: string; exams: Exam[] };

export interface Catalogue {
  exams: Exam[];
  examById: Map<string, Exam>;
  partById: Map<string, Part>;
  categories: Category[];
  bodies: Body[];
  showExamples: boolean;
}

/** Example rows (example: true) are for local testing only. */
export const SHOW_EXAMPLES = import.meta.env.PUBLIC_SHOW_EXAMPLES === '1';

function yearRange(sittings: Sitting[]): Years {
  if (!sittings.length) return null;
  const years = sittings.map((s) => s.year);
  return { from: Math.min(...years), to: Math.max(...years) };
}

/** When it was held; papers without a date sort by year. */
export function sittingTime(s: Sitting): number {
  return s.held_on ? s.held_on.getTime() : Date.UTC(s.year, 0, 1);
}

let cached: Promise<Catalogue> | undefined;

export function getCatalogue(): Promise<Catalogue> {
  cached ??= build();
  return cached;
}

async function build(): Promise<Catalogue> {
  const [examEntries, partEntries, resourceEntries, categoryEntries, bodyEntries] = await Promise.all([
    getCollection('exams'),
    getCollection('parts'),
    getCollection('resources'),
    getCollection('categories'),
    getCollection('bodies'),
  ]);

  const problems: string[] = [];
  const categoryById = new Map(categoryEntries.map((c) => [c.id, c.data]));
  const bodyById = new Map(bodyEntries.map((b) => [b.id, b.data]));
  const examSkin = new Map<string, Skin>(
    examEntries.map(({ id, data: d }) => [
      id,
      {
        c: categoryById.get(d.category)?.color ?? '#f3b13a',
        n: d.cover,
        g: SITE.showLogos ? (d.logo ?? bodyById.get(d.body)?.logo ?? '') : '',
        i: bodyById.get(d.body)?.short ?? d.name.en.slice(0, 4),
      },
    ]),
  );
  const partById = new Map<string, Part>();

  for (const entry of partEntries) {
    const d = entry.data;
    const id = `${d.exam}/${d.part}`;
    if (entry.id !== id) problems.push(`papers/${entry.id}.yaml: exam/part say "${id}"`);
    const sittings: Sitting[] = d.sittings
      .filter((s) => SHOW_EXAMPLES || !s.example)
      .map((s) => ({
        ...s,
        partId: id,
        files: s.files.map((f) => ({ ...f, id: fileId(id, s.slug, f.type, f.lang) })),
      }))
      .sort((a, b) => sittingTime(b) - sittingTime(a));
    const slugs = new Set<string>();
    for (const s of sittings) {
      if (slugs.has(s.slug)) problems.push(`${id}: sitting "${s.slug}" appears twice`);
      slugs.add(s.slug);
      if (new Set(s.files.map((f) => f.id)).size < s.files.length) problems.push(`${id}: "${s.slug}" lists the same type and language twice under files`);
    }
    partById.set(id, {
      id,
      exam: d.exam,
      part: d.part,
      kind: EXTRA_PARTS[d.part as keyof typeof EXTRA_PARTS] ?? 'papers',
      name: d.name,
      aliases: d.aliases,
      covers: d.covers,
      sittings,
      years: yearRange(sittings),
    });
  }

  const exams: Exam[] = examEntries.map((entry) => {
    const d = entry.data;
    if (RESERVED_SLUGS.has(entry.id)) problems.push(`exam id "${entry.id}" is reserved`);
    if (bodyById.has(entry.id)) problems.push(`exam id "${entry.id}" clashes with a body id`);
    if (!categoryById.has(d.category)) problems.push(`${entry.id}: unknown category "${d.category}"`);
    if (!bodyById.has(d.body)) problems.push(`${entry.id}: unknown body "${d.body}"`);
    const parts = d.parts.map((name) => {
      if (name === 'syllabus' || name in EXTRA_PARTS) problems.push(`${entry.id}: a part of the exam cannot be called "${name}"`);
      const part = partById.get(`${entry.id}/${name}`);
      if (!part) problems.push(`${entry.id}: missing src/data/papers/${entry.id}/${name}.yaml`);
      return part;
    }).filter((p): p is Part => Boolean(p));
    const extras = Object.keys(EXTRA_PARTS).map((name) => partById.get(`${entry.id}/${name}`)).filter((p): p is Part => Boolean(p?.sittings.length));
    const papers = parts.flatMap((p) => p.sittings);
    // Two papers must not share an address: /<exam>/<tier or subject>-<sitting>/.
    const addresses = parts.flatMap((p) => p.sittings.map((x) => sittingPath(p.id, x.slug)));
    for (const a of new Set(addresses)) if (addresses.filter((x) => x === a).length > 1) problems.push(`two papers have the address ${a}`);
    const files = [...parts, ...extras].flatMap((p) => p.sittings.flatMap((s) => s.files));
    return {
      id: entry.id,
      data: d,
      pricePaise: d.price_paise,
      parts,
      extras,
      resources: resourceEntries.filter((r) => r.data.exams.includes(entry.id)).map((r) => ({ id: r.id, ...r.data })),
      years: yearRange(papers),
      paperCount: papers.length,
      fileCount: files.length,
      types: new Set(files.map((f) => f.type)),
      languages: new Set(files.map((f) => f.lang)),
      live: files.length > 0,
      skin: examSkin.get(entry.id)!,
    };
  });

  const examById = new Map(exams.map((e) => [e.id, e]));
  for (const p of partById.values()) {
    const exam = examById.get(p.exam);
    if (!exam) problems.push(`${p.id}: unknown exam "${p.exam}"`);
    else if (p.kind === 'papers' && !exam.data.parts.includes(p.part)) problems.push(`${p.id}: not listed in ${p.exam}.yaml parts`);
  }
  for (const r of resourceEntries) {
    for (const e of r.data.exams) if (!examById.has(e)) problems.push(`resources.yaml, ${r.id}: unknown exam "${e}"`);
  }
  for (const e of exams) {
    for (const r of e.data.related) if (!examById.has(r)) problems.push(`${e.id}: unknown related exam "${r}"`);
  }
  if (problems.length) {
    throw new Error(`Catalogue problems:\n- ${problems.join('\n- ')}`);
  }

  const byPopularity = (a: Exam, b: Exam) => b.data.popularity - a.data.popularity;
  exams.sort(byPopularity);

  const categories = categoryEntries
    .map((c) => ({ id: c.id, ...c.data, exams: exams.filter((e) => e.data.category === c.id) }))
    .sort((a, b) => a.order - b.order);
  const bodies = bodyEntries.map((b) => ({
    id: b.id,
    ...b.data,
    exams: exams.filter((e) => e.data.body === b.id),
  }));

  return { exams, examById, partById, categories, bodies, showExamples: SHOW_EXAMPLES };
}

/** A body's own look, for its page and the "by SSC" rows. */
export function bodySkin(body: Body): Skin {
  return { ...body.exams[0].skin, g: SITE.showLogos ? (body.logo ?? '') : '', i: body.short };
}

/** The years an exam or a part covers, newest first. */
export function yearsOf(sittings: Sitting[]): number[] {
  return [...new Set(sittings.map((s) => s.year))].sort((a, b) => b - a);
}

/** "2015–2024", or just "2024" for a single year. */
export function yearSpan(years: Years): string {
  if (!years) return '';
  return years.from === years.to ? String(years.from) : `${years.from}–${years.to}`;
}

export const RESOURCE_KINDS = ['book', 'mock', 'course', 'notes', 'official'] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

export const resourcesOf = (exam: Exam, kind: ResourceKind) => exam.resources.filter((r) => r.kind === kind);

/** "Syllabus · 6 books · 4 mock tests": what an exam's page has beside its papers. */
export function insideLine(lang: Lang, exam: Exam): string {
  const some = (['book', 'mock', 'course'] as const).map((kind) => [kind, resourcesOf(exam, kind).length] as const).filter(([, n]) => n);
  return [t(lang, 'exam.syllabus'), ...some.map(([kind, n]) => t(lang, `count.${kind}`, { n }).replaceAll(' ', '\u00a0'))].join(' · ');
}

/**
 * The tier or subject in the name of a paper: "SSC CGL 2024 Tier 1 question paper".
 * Empty when the exam has only one kind of paper: "NEET UG 2024 question paper".
 */
export function paperPart(exam: Exam, part: Part, lang: Lang): string {
  return exam.parts.length > 1 || part.kind !== 'papers' ? pick(part.name, lang) : '';
}

/** Every past paper of the exam, whatever its tier or subject: newest year first. */
export function papersByYear(exam: Exam): Array<{ year: number; papers: Array<{ part: Part; sitting: Sitting }> }> {
  const all = exam.parts.flatMap((part) => part.sittings.map((sitting) => ({ part, sitting })));
  return yearsOf(all.map((p) => p.sitting)).map((year) => ({ year, papers: all.filter((p) => p.sitting.year === year) }));
}

export function formatPrice(paise: number): string {
  return (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}
