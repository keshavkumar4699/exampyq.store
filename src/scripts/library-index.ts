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
  slug: string;
  year: number;
  label: string | null;
  date: string | null;
  files: LibraryFile[];
}

export interface LibraryBundle {
  n: Record<string, string>;
  /** Exam and stage, for the cover. */
  x: Record<string, string>;
  t: Record<string, string>;
  skin: Skin;
  u: string;
  y: [number, number] | null;
  /** Newest first. */
  s: LibrarySitting[];
}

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
  const [exam, stage, slug] = id.split('/');
  const bundle = index[`${exam}/${stage}`];
  const at = bundle?.s.findIndex((x) => x.slug === slug) ?? -1;
  const file = bundle?.s[at]?.files.find((f) => f.id === id);
  return file ? { bundle, sitting: bundle.s[at], file, older: bundle.s.slice(at + 1) } : null;
}

export const readerUrl = (id: string) => lp(`/library/read/?f=${encodeURIComponent(id)}`);

/** "9 Sept 2024 · Shift 1" */
export function whenText(sit: LibrarySitting): string {
  const date = sit.date && new Intl.DateTimeFormat(`${cfg.lang}-IN`, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(sit.date));
  return [date, sit.label].filter(Boolean).join(' · ');
}

/** "SSC CGL Tier 1 · 2024 · Shift 1" */
export const sittingTitle = (b: LibraryBundle, sit: LibrarySitting) => [nameIn(b.n), sit.year, sit.label].filter(Boolean).join(' · ');

/** "Question paper", with the language when the sitting has it in more than one. */
export function fileTitle(sit: LibrarySitting, f: LibraryFile): string {
  const many = sit.files.filter((x) => x.type === f.type).length > 1;
  return many ? `${s(`type.${f.type}`)} · ${LANG_META[f.lang as Lang]?.native ?? f.lang}` : s(`type.${f.type}`);
}
