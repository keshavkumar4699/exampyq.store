// In-browser search over a small static index (/search-index.json).
// Relevance: how well the words match (exact > prefix > typo), boosted by how
// popular the exam is, like views on a video. No server, no cost.

import type { Skin } from './cover.ts';
import { NOISE, PAPER_WORDS, SOFT, SYLLABUS, YEAR_WORDS, fold } from './search-words.ts';

export type Kind = 'exam' | 'bundle' | 'paper';

export interface IndexEntry {
  k: Kind;
  id: string;
  /** Display names by language; `en` is always present. */
  n: Record<string, string>;
  /** Extra words people type: aliases, full names, other scripts. Bundles and
   *  papers also match their exam's words, so those are not repeated here. */
  a?: string[];
  /** Subjects inside a bundle ("neet biology"). They match, but count for less. */
  w?: string[];
  /** Popularity 0–100. */
  p: number;
  /** Language-free path. */
  u: string;
  /** Year range [from, to] (papers: [year, year]). */
  y?: [number, number];
  /** Paper count (exams and bundles). */
  c?: number;
  /** Bundle: buyable now. */
  l?: boolean;
  /** Paper: what can be read without paying. 1: its first questions. 2: its first page. */
  f?: 1 | 2;
  /** Parent exam id (bundles and papers). */
  e?: string;
  /** Cover (exams and bundles; a paper uses its bundle's). */
  s?: Skin;
  /** Stage name by language, printed on the cover (bundles). */
  t?: Record<string, string>;
  /** Price in rupees (bundles). */
  r?: string;
}

export interface SearchIndex {
  v: 2;
  entries: IndexEntry[];
}

export interface Hit {
  entry: IndexEntry;
  score: number;
}

export interface Results {
  /** Best first. */
  hits: Hit[];
  /** False when nothing matches every word and these are only the closest. */
  exact: boolean;
  /** They asked for a syllabus: link exams to their syllabus page. */
  syllabus: boolean;
}

/** Where the digits 0 to 9 start in each script. */
const ZEROS = [0x966, 0x9e6, 0xae6, 0xbe6, 0xc66, 0xce6, 0xd66];

/** Lower-case; one spelling per letter; ordinary digits; letters and digits of any script. */
export function normalize(text: string): string {
  return fold(text)
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d"'`]/g, '')
    .replace(/[०-९০-৯૦-૯௦-௯౦-౯೦-೯൦-൯]/g, (c) => {
      const code = c.codePointAt(0)!;
      return String(code - ZEROS.filter((z) => z <= code).at(-1)!);
    })
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

/** "10th", "10वीं" and "10ನೇ" all mean 10. */
const ORDINAL = new RegExp(`^(\\d{1,2})(?:${['st', 'nd', 'rd', 'th', 'वीं', 'वी', 'वां', 'वा', 'वें', 'ম', 'তম', 'వ', 'ஆம்', 'ம்', 'வது', 'મું', 'મી', 'મા', 'ನೇ', 'ആം', 'ാം'].join('|')})$`);

export function tokenize(text: string): string[] {
  return normalize(text)
    // "neet2024"
    .replace(/(\p{L}\p{M}*)((?:19|20)\d\d)(?= |$)/gu, '$1 $2')
    .split(' ')
    .filter(Boolean)
    .map((w) => w.match(ORDINAL)?.[1] ?? w);
}

const isYear = (t: string) => /^(19|20)\d\d$/.test(t);
const isNumber = (t: string) => /^\d{1,2}$/.test(t);

/** Query words, without filler like "previous year papers pdf" or "last 10 years". */
export function queryTokens(query: string): string[] {
  const tokens = tokenize(query);
  return tokens.filter((t, i) => {
    const next = tokens[i + 1] ?? '';
    if (isNumber(t) && YEAR_WORDS.has(next)) return false;
    // "paper" says nothing, but "paper 2" does.
    if (PAPER_WORDS.has(t) && isNumber(next) && !YEAR_WORDS.has(tokens[i + 2] ?? '')) return true;
    return !NOISE.has(t) && !SYLLABUS.has(t);
  });
}

/**
 * Edit distance where a swapped pair of letters ("mian" for "main") counts as
 * one edit, stopping early once it exceeds `max`.
 */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, before[j - 2] + 1);
      cur.push(value);
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > max) return max + 1;
    before = prev;
    prev = cur;
  }
  return prev[b.length];
}

/** An entry with everything it can be found by, worked out once per index. */
interface Prepared {
  entry: IndexEntry;
  words: string[];
  weak: string[];
  /** Names and aliases without spaces: "jeemain", "cbse12". */
  joins: string[];
  /** Names and aliases, each between " | ", to look up neighbouring words. */
  text: string;
}

const preparedCache = new WeakMap<SearchIndex, Prepared[]>();

const parentId = (e: IndexEntry) => e.id.slice(0, e.id.lastIndexOf('/'));

function prepare(index: SearchIndex): Prepared[] {
  let all = preparedCache.get(index);
  if (!all) {
    const byId = new Map(index.entries.map((e) => [`${e.k}:${e.id}`, e]));
    const own = (e?: IndexEntry) => (e ? [...Object.values(e.n), ...(e.a ?? [])] : []);
    all = index.entries.map((entry) => {
      const exam = byId.get(`exam:${entry.e}`);
      const bundle = entry.k === 'paper' ? byId.get(`bundle:${parentId(entry)}`) : undefined;
      const phrases = [...new Set([...own(entry), ...(bundle?.a ?? []), ...own(exam), entry.id.replace(/[/-]/g, ' ')].map((p) => tokenize(p).join(' ')))];
      return {
        entry,
        words: [...new Set(phrases.flatMap((p) => p.split(' ')))],
        weak: [...new Set((bundle ?? entry).w?.flatMap(tokenize))],
        joins: phrases.map((p) => p.replaceAll(' ', '')),
        text: ` ${phrases.join(' | ')} `,
      };
    });
    preparedCache.set(index, all);
  }
  return all;
}

/** How well a typed word matches a known one: 0 (no) to 3 (the same word). */
function wordMatch(token: string, word: string): number {
  if (word === token) return 3;
  if (word.startsWith(token)) return token.length >= 2 ? 2 : 1;
  const slack = token.length >= 8 ? 2 : token.length >= 4 ? 1 : 0;
  return slack && editDistance(token, word, slack) <= slack ? 1.5 : 0;
}

/** Looks one typed word up in an entry. Remembers each known word's result, so big indexes stay fast. */
function matcher(token: string, prev: string | undefined): (p: Prepared) => number {
  if (isNumber(token)) {
    const follows = prev && !/\d/.test(prev) ? prev : null;
    const other = follows && new RegExp(` ${follows} \\d`);
    return (p) => {
      if (!p.words.includes(token)) return 0;
      if (follows && p.text.includes(` ${follows} ${token} `)) return 3;
      // "tier 2" must not match "Tier 1 … Shift 2".
      return other && other.test(p.text) ? 0 : 2;
    };
  }
  const known = new Map<string, number>();
  const score = (word: string, fn: () => number) => {
    let v = known.get(word);
    if (v === undefined) known.set(word, (v = fn()));
    return v;
  };
  const inWords = (words: string[]) => words.reduce((best, w) => Math.max(best, score(w, () => wordMatch(token, w))), 0);
  return (p) => {
    const best = inWords(p.words);
    if (best) return best;
    // Words typed without a space: "jeemain", "cbse12", "sscgl".
    if (token.length >= 4) {
      const joined = p.joins.reduce(
        (b, j) => Math.max(b, score(`+${j}`, () => (j.startsWith(token) ? 2 : token.length >= 5 && editDistance(token, j, 1) <= 1 ? 1.5 : 0))),
        0,
      );
      if (joined) return joined;
    }
    return inWords(p.weak) / 2;
  };
}

const KIND_BOOST: Record<Kind, number> = { exam: 1.2, bundle: 1.1, paper: 1 };
const boost = (e: IndexEntry) => KIND_BOOST[e.k] * (e.l === false ? 0.85 : 1) * (1 + e.p / 100);

const byScore = (a: Hit, b: Hit) => b.score - a.score || (b.entry.y?.[1] ?? 0) - (a.entry.y?.[1] ?? 0);

/** Adds the exam and bundle that a result belongs to, just after it. */
function withParents(hits: Hit[], all: Prepared[]): Hit[] {
  const byId = new Map(all.map((p) => [`${p.entry.k}:${p.entry.id}`, p.entry]));
  const out = new Map(hits.map((h) => [h.entry, h.score]));
  for (const { entry, score } of hits) {
    const parents = [entry.k === 'paper' && byId.get(`bundle:${parentId(entry)}`), entry.e && byId.get(`exam:${entry.e}`)];
    for (const parent of parents) {
      if (parent && (out.get(parent) ?? 0) < score * 0.99) out.set(parent, score * 0.99);
    }
  }
  return [...out].map(([entry, score]) => ({ entry, score })).sort(byScore);
}

export function search(index: SearchIndex, query: string): Results {
  const typed = tokenize(query);
  const syllabus = typed.some((t) => SYLLABUS.has(t));
  if (!typed.length) return { hits: [], exact: true, syllabus };
  const all = prepare(index);
  const tokens = queryTokens(query);
  // "previous year papers": no exam named yet, so show them all.
  if (!tokens.length) {
    const exams = index.entries.filter((e) => e.k === 'exam').map((entry) => ({ entry, score: entry.p }));
    return { hits: exams.sort(byScore), exact: true, syllabus };
  }

  // "2015 to 2024" is a range.
  const typedYears = tokens.filter(isYear).map(Number);
  const years = typedYears.length ? [Math.min(...typedYears), Math.max(...typedYears)] : null;
  const inYears = (e: IndexEntry) => !!years && !!e.y && e.y[1] >= years[0] && e.y[0] <= years[1];

  /** Entries that match every word. */
  const full = (words: string[]): Hit[] => {
    const matchers = words.map((w, i) => (isYear(w) ? null : matcher(w, words[i - 1]))).filter((m) => m !== null);
    const hits: Hit[] = [];
    for (const p of all) {
      if (years && !inYears(p.entry)) continue;
      let total = years ? (p.entry.k === 'paper' ? 3 : 1) : 0;
      const ok = matchers.every((m) => {
        const s = m(p);
        total += s;
        return s > 0;
      });
      if (ok) hits.push({ entry: p.entry, score: total * boost(p.entry) });
    }
    return hits;
  };

  let hits = full(tokens);
  if (!hits.length) {
    // "ssc cgl paper in hindi": the language is a wish, not a name.
    const named = tokens.filter((t) => !SOFT.has(t));
    if (named.length && named.length < tokens.length) hits = full(named);
  }
  if (hits.length) return { hits: withParents(hits, all), exact: true, syllabus };

  // Nothing matches every word: offer what matches the most of them, as long as
  // one of them is a real word ("1" or "a" alone says nothing).
  const words = tokens.filter((t) => !isYear(t));
  const loose = words.map((t, i) => {
    const match = matcher(t, words[i - 1]);
    const small = isNumber(t) || t.length < 2;
    return (p: Prepared) => {
      const s = match(p);
      return { s, value: s ? (small ? 0.25 : 1) : 0, real: !small && (s >= 3 || (s > 0 && t.length >= 3)) };
    };
  });
  const near = all.flatMap((p) => {
    const found = loose.map((fn) => fn(p));
    if (!found.some((f) => f.real)) return [];
    const value = found.reduce((sum, f) => sum + f.value, inYears(p.entry) ? 0.5 : 0);
    return [{ entry: p.entry, value, score: found.reduce((sum, f) => sum + f.s, 0) * boost(p.entry) }];
  });
  const most = (list: typeof near) => list.reduce((m, x) => Math.max(m, x.value), 0);
  const papers = near.filter((x) => x.entry.k === 'paper');
  const others = near.filter((x) => x.entry.k !== 'paper');
  // Single papers only when they match more than their exam does.
  const best = most(papers) > most(others) ? papers : others;
  const closest = best.filter((x) => x.value === most(best)).sort(byScore).slice(0, 8);
  return { hits: withParents(closest, all), exact: false, syllabus };
}

export function displayName(entry: IndexEntry, lang: string): string {
  return entry.n[lang] ?? entry.n.en;
}

/** The cover for a result. A paper uses the cover of the bundle it is in. */
export function skinOf(index: SearchIndex, entry: IndexEntry): Skin | undefined {
  return entry.s ?? index.entries.find((x) => x.k === 'bundle' && x.id === parentId(entry))?.s;
}
