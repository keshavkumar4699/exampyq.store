import { getCollection, type CollectionEntry } from 'astro:content';
import type { Lang, Localized } from '../i18n/index.ts';
import { pick } from '../i18n/index.ts';
import { fileId, RESERVED_SLUGS } from './paths.ts';

type SittingData = CollectionEntry<'bundles'>['data']['sittings'][number];
type FileType = SittingData['files'][number]['type'];

export interface Sitting extends Omit<SittingData, 'files'> {
  bundleId: string;
  files: Array<SittingData['files'][number] & { id: string }>;
}

export interface Bundle {
  id: string;
  exam: string;
  stage: string;
  name: Localized;
  pricePaise: number;
  /** Newest first. */
  sittings: Sitting[];
  years: { from: number; to: number } | null;
  paperCount: number;
  types: Set<FileType>;
  languages: Set<string>;
  /** Buyable: it has at least one paper. */
  live: boolean;
}

export interface Exam {
  id: string;
  data: CollectionEntry<'exams'>['data'];
  bundles: Bundle[];
  years: { from: number; to: number } | null;
  paperCount: number;
}

export interface Catalogue {
  exams: Exam[];
  examById: Map<string, Exam>;
  bundleById: Map<string, Bundle>;
  categories: Array<{ id: string; name: Localized; order: number; exams: Exam[] }>;
  bodies: Array<{ id: string; short: string; name: Localized; exams: Exam[] }>;
  showExamples: boolean;
}

/** Example rows (example: true) are for local testing only. */
export const SHOW_EXAMPLES = import.meta.env.PUBLIC_SHOW_EXAMPLES === '1';

function yearRange(sittings: Sitting[]) {
  if (!sittings.length) return null;
  const years = sittings.map((s) => s.year);
  return { from: Math.min(...years), to: Math.max(...years) };
}

function sittingTime(s: Sitting): number {
  return s.held_on ? s.held_on.getTime() : Date.UTC(s.year, 0, 1);
}

let cached: Promise<Catalogue> | undefined;

export function getCatalogue(): Promise<Catalogue> {
  cached ??= build();
  return cached;
}

async function build(): Promise<Catalogue> {
  const [examEntries, bundleEntries, categoryEntries, bodyEntries] = await Promise.all([
    getCollection('exams'),
    getCollection('bundles'),
    getCollection('categories'),
    getCollection('bodies'),
  ]);

  const problems: string[] = [];
  const bundleById = new Map<string, Bundle>();

  for (const entry of bundleEntries) {
    const d = entry.data;
    const id = `${d.exam}/${d.stage}`;
    if (entry.id !== id) problems.push(`bundles/${entry.id}.yaml: exam/stage say "${id}"`);
    const sittings: Sitting[] = d.sittings
      .filter((s) => SHOW_EXAMPLES || !s.example)
      .map((s) => ({
        ...s,
        bundleId: id,
        files: s.files.map((f) => ({ ...f, id: fileId(id, s.slug, f.type, f.lang) })),
      }))
      .sort((a, b) => sittingTime(b) - sittingTime(a));
    const slugs = new Set<string>();
    for (const s of sittings) {
      if (slugs.has(s.slug)) problems.push(`${id}: sitting "${s.slug}" appears twice`);
      slugs.add(s.slug);
    }
    const types = new Set<FileType>();
    const languages = new Set<string>();
    for (const s of sittings) for (const f of s.files) (types.add(f.type), languages.add(f.lang));
    bundleById.set(id, {
      id,
      exam: d.exam,
      stage: d.stage,
      name: d.name,
      pricePaise: d.price_paise,
      sittings,
      years: yearRange(sittings),
      paperCount: sittings.length,
      types,
      languages,
      live: sittings.length > 0,
    });
  }

  const categoryIds = new Set(categoryEntries.map((c) => c.id));
  const bodyIds = new Set(bodyEntries.map((b) => b.id));

  const exams: Exam[] = examEntries.map((entry) => {
    const d = entry.data;
    if (RESERVED_SLUGS.has(entry.id)) problems.push(`exam id "${entry.id}" is reserved`);
    if (bodyIds.has(entry.id)) problems.push(`exam id "${entry.id}" clashes with a body id`);
    if (!categoryIds.has(d.category)) problems.push(`${entry.id}: unknown category "${d.category}"`);
    if (!bodyIds.has(d.body)) problems.push(`${entry.id}: unknown body "${d.body}"`);
    const bundles = d.stages.map((stage) => {
      if (stage === 'syllabus') problems.push(`${entry.id}: a stage cannot be called "syllabus"`);
      const bundle = bundleById.get(`${entry.id}/${stage}`);
      if (!bundle) problems.push(`${entry.id}: missing src/data/bundles/${entry.id}/${stage}.yaml`);
      return bundle;
    }).filter((b): b is Bundle => Boolean(b));
    const all = bundles.flatMap((b) => b.sittings);
    return { id: entry.id, data: d, bundles, years: yearRange(all), paperCount: all.length };
  });

  const examById = new Map(exams.map((e) => [e.id, e]));
  for (const b of bundleById.values()) {
    const exam = examById.get(b.exam);
    if (!exam) problems.push(`${b.id}: unknown exam "${b.exam}"`);
    else if (!exam.data.stages.includes(b.stage)) problems.push(`${b.id}: not listed in ${b.exam}.yaml stages`);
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

  return { exams, examById, bundleById, categories, bodies, showExamples: SHOW_EXAMPLES };
}

/** "SSC CGL Tier 1", or "CBSE Class 12 Physics". */
/** "2015–2024", or just "2024" for a single year. */
export function yearSpan(years: { from: number; to: number } | null): string {
  if (!years) return '';
  return years.from === years.to ? String(years.from) : `${years.from}–${years.to}`;
}

export function bundleTitle(exam: Exam, bundle: Bundle, lang: Lang): string {
  return `${pick(exam.data.name, lang)} ${pick(bundle.name, lang)}`;
}

export function formatPrice(paise: number): string {
  return (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}
