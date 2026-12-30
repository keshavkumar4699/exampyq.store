import type { Skin } from '../lib/cover.ts';
import { LANG_META, type Lang } from '../i18n/langs.ts';
import { cfg, lp, nameIn, s } from './config.ts';

export interface LibraryFile {
  id: string;
  type: string;
  lang: string;
  pages: number | null;
}

export interface LibrarySitting {
  /** "<exam>/<tier or subject>". */
  p: string;
  slug: string;
  year: number;
  label: string | null;
  date: string | null;
  files: LibraryFile[];
}

export interface LibraryBundle {
  n: Record<string, string>;
  skin: Skin;
  u: string;
  y: [number, number] | null;
  /** How many question papers; `s` also has mocks, notes and books. */
  c: number;
  /** "Science", "Tier 1", "Mock tests" …, by the sitting's `p`. */
  p: Record<string, Record<string, string>>;
  /** Every paper of the exam, newest first. */
  s: LibrarySitting[];
}

/** By exam: an exam is one bundle. */
export type LibraryIndex = Record<string, LibraryBundle>;

let loading: Promise<LibraryIndex> | null = null;

export function loadLibraryIndex(): Promise<LibraryIndex> {
  loading ??= fetch('/library-index.json')
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    })
    .then((d) => {
      if (!d?.bundles) throw new Error('unknown library index');
      return d.bundles as LibraryIndex;
    })
    .catch((e) => {
      loading = null;
      throw e;
    });
  return loading;
}

/** Finds one file with the sitting and bundle around it. */
export function findFile(index: LibraryIndex, id: string) {
  const [exam, part, slug] = id.split('/');
  const bundle = index[exam];
  const same = bundle?.s.filter((x) => x.p === `${exam}/${part}`) ?? [];
  const at = same.findIndex((x) => x.slug === slug);
  const file = same[at]?.files.find((f) => f.id === id);
  return file ? { bundle, sitting: same[at], file, older: same.slice(at + 1) } : null;
}

export const readerUrl = (id: string) => lp(`/library/read/?f=${encodeURIComponent(id)}`);

/** "9 Sept 2024 · Shift 1" */
export function whenText(sit: LibrarySitting): string {
  const date = sit.date && new Intl.DateTimeFormat(`${cfg.lang}-IN`, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(sit.date));
  return [date, sit.label].filter(Boolean).join(' · ');
}

/** "Science", or nothing when all papers of the exam are of one kind. */
export const partName = (b: LibraryBundle, sit: LibrarySitting) => (b.p[sit.p] ? nameIn(b.p[sit.p]) : '');

/** "SSC CGL · 2024 · Tier 1 · Shift 1" */
export const sittingTitle = (b: LibraryBundle, sit: LibrarySitting) => [nameIn(b.n), sit.year, partName(b, sit), sit.label].filter(Boolean).join(' · ');

export const allFiles = (b: LibraryBundle) => b.s.flatMap((sitting) => sitting.files.map((file) => ({ sitting, file })));

/** What a saved paper is called: "SSC CGL 2024 Tier 1 Shift 1 - question paper (hi).pdf". English, so every device can show it. */
export function savedName(b: LibraryBundle, sit: LibrarySitting, f: LibraryFile): string {
  const about = [b.n.en, sit.year, b.p[sit.p]?.en, sit.date && !sit.label ? sit.date : '', sit.label && sit.date ? `${sit.date} ${sit.label}` : sit.label].filter(Boolean).join(' ');
  return `${about} - ${f.type.replaceAll('-', ' ')}${f.lang === 'en' ? '' : ` (${f.lang})`}.pdf`.replace(/[\\/:*?"<>|]/g, '-');
}

/** "Question paper", with the language when the sitting has it in more than one. */
export function fileTitle(sit: LibrarySitting, f: LibraryFile): string {
  const many = sit.files.filter((x) => x.type === f.type).length > 1;
  return many ? `${s(`type.${f.type}`)} · ${LANG_META[f.lang as Lang]?.native ?? f.lang}` : s(`type.${f.type}`);
}
