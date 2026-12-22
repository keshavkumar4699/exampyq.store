import { getCollection, type CollectionEntry } from 'astro:content';
import type { Lang, Localized } from '../i18n/index.ts';
import { pick } from '../i18n/index.ts';
import { SITE } from '../site.config.ts';
import artSvg from '../assets/art.svg?raw';
import type { Skin } from './cover.ts';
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
  aliases: string[];
  covers: string[];
  pricePaise: number;
  /** Newest first. */
  sittings: Sitting[];
  years: { from: number; to: number } | null;
  paperCount: number;
  types: Set<FileType>;
  languages: Set<string>;
  /** Buyable: it has at least one paper. */
  live: boolean;
  /** Cover colours, drawing and logo. */
  skin: Skin;
}

export interface Exam {
  id: string;
  data: CollectionEntry<'exams'>['data'];
  bundles: Bundle[];
  years: { from: number; to: number } | null;
  paperCount: number;
  skin: Skin;
}

export type Category = { id: string; name: Localized; order: number; color: string; accent: string; exams: Exam[] };
export type Body = { id: string; short: string; name: Localized; logo?: string; exams: Exam[] };

export interface Catalogue {
  exams: Exam[];
  examById: Map<string, Exam>;
  bundleById: Map<string, Bundle>;
  categories: Category[];
  bodies: Body[];
  showExamples: boolean;
}

/** Example rows (example: true) are for local testing only. */
export const SHOW_EXAMPLES = import.meta.env.PUBLIC_SHOW_EXAMPLES === '1';

function yearRange(sittings: Sitting[]) {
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
  const [examEntries, bundleEntries, categoryEntries, bodyEntries] = await Promise.all([
    getCollection('exams'),
    getCollection('bundles'),
    getCollection('categories'),
    getCollection('bodies'),
  ]);

  const problems: string[] = [];
  const drawings = new Set([...artSvg.matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]));
  const drawing = (id: string, where: string) => {
    if (!drawings.has(id)) problems.push(`${where}: no drawing called "${id}" in src/assets/art.svg`);
    return id;
  };
  const categoryById = new Map(categoryEntries.map((c) => [c.id, c.data]));
  const bodyById = new Map(bodyEntries.map((b) => [b.id, b.data]));
  const examSkin = new Map<string, Skin>(
    examEntries.map(({ id, data: d }) => [
      id,
      {
        c: categoryById.get(d.category)?.color ?? '#ffc900',
        a: categoryById.get(d.category)?.accent ?? '#ffffff',
        m: drawing(d.art, `exams/${id}.yaml`),
        g: SITE.showLogos ? (d.logo ?? bodyById.get(d.body)?.logo ?? '') : '',
        i: bodyById.get(d.body)?.short ?? d.name.en.slice(0, 4),
      },
    ]),
  );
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
      if (new Set(s.files.map((f) => f.id)).size < s.files.length) problems.push(`${id}: "${s.slug}" lists the same type and language twice under files`);
    }
    const types = new Set<FileType>();
    const languages = new Set<string>();
    for (const s of sittings) for (const f of s.files) (types.add(f.type), languages.add(f.lang));
    bundleById.set(id, {
      id,
      exam: d.exam,
      stage: d.stage,
      name: d.name,
      aliases: d.aliases,
      covers: d.covers,
      pricePaise: d.price_paise,
      sittings,
      years: yearRange(sittings),
      paperCount: sittings.length,
      types,
      languages,
      live: sittings.length > 0,
      skin: { ...examSkin.get(d.exam)!, ...(d.art && { m: drawing(d.art, `bundles/${id}.yaml`) }) },
    });
  }

  const exams: Exam[] = examEntries.map((entry) => {
    const d = entry.data;
    if (RESERVED_SLUGS.has(entry.id)) problems.push(`exam id "${entry.id}" is reserved`);
    if (bodyById.has(entry.id)) problems.push(`exam id "${entry.id}" clashes with a body id`);
    if (!categoryById.has(d.category)) problems.push(`${entry.id}: unknown category "${d.category}"`);
    if (!bodyById.has(d.body)) problems.push(`${entry.id}: unknown body "${d.body}"`);
    const bundles = d.stages.map((stage) => {
      if (stage === 'syllabus') problems.push(`${entry.id}: a stage cannot be called "syllabus"`);
      const bundle = bundleById.get(`${entry.id}/${stage}`);
      if (!bundle) problems.push(`${entry.id}: missing src/data/bundles/${entry.id}/${stage}.yaml`);
      return bundle;
    }).filter((b): b is Bundle => Boolean(b));
    const all = bundles.flatMap((b) => b.sittings);
    return { id: entry.id, data: d, bundles, years: yearRange(all), paperCount: all.length, skin: examSkin.get(entry.id)! };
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

/** A body's own look, for its page and the "by SSC" rows. */
export function bodySkin(body: Body): Skin {
  return { ...body.exams[0].skin, g: SITE.showLogos ? (body.logo ?? '') : '', i: body.short };
}

/** The years a bundle covers, newest first. */
export function bundleYears(bundle: Bundle): number[] {
  return [...new Set(bundle.sittings.map((s) => s.year))];
}

/** "2015–2024", or just "2024" for a single year. */
export function yearSpan(years: { from: number; to: number } | null): string {
  if (!years) return '';
  return years.from === years.to ? String(years.from) : `${years.from}–${years.to}`;
}

/** "SSC CGL Tier 1", or "CBSE Class 12 Physics". */
export function bundleTitle(exam: Exam, bundle: Bundle, lang: Lang): string {
  return `${pick(exam.data.name, lang)} ${pick(bundle.name, lang)}`;
}

/**
 * The bundle's part in the name of a paper: "SSC CGL 2024 Tier 1 question paper".
 * Empty for an exam's only bundle: "NEET UG 2024 question paper", not "All papers".
 */
export function paperStage(exam: Exam, bundle: Bundle, lang: Lang): string {
  return exam.bundles.length > 1 ? pick(bundle.name, lang) : '';
}

export function formatPrice(paise: number): string {
  return (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}
