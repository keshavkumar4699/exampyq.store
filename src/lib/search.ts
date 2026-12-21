// In-browser search over a small static index (/search-index.json).
// Relevance: how well the words match (exact > prefix > typo), boosted by how
// popular the exam is, like views on a video. No server, no cost.

import type { Skin } from './cover.ts';

export type Kind = 'exam' | 'bundle' | 'paper';

export interface IndexEntry {
  k: Kind;
  id: string;
  /** Display names by language; `en` is always present. */
  n: Record<string, string>;
  /** Extra words people type: aliases, full names, Hindi spellings. */
  a?: string[];
  /** Popularity 0–100. */
  p: number;
  /** Language-free path. */
  u: string;
  /** Year range [from, to] (papers: [year, year]). */
  y?: [number, number];
  /** Paper count (exams and bundles). */
  c?: number;
  /** Bundle: buyable now. Paper: belongs to a buyable bundle. */
  l?: boolean;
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
  v: 1;
  entries: IndexEntry[];
}

export interface Hit {
  entry: IndexEntry;
  score: number;
}

const NOISE = new Set([
  'previous', 'year', 'years', 'question', 'questions', 'paper', 'papers', 'pyq', 'pyqs', 'pdf',
  'download', 'free', 'with', 'answer', 'key', 'keys', 'solution', 'solutions', 'exam', 'the', 'of',
  'and', 'for', 'old', 'last', 'पिछले', 'वर्ष', 'साल', 'प्रश्न', 'पत्र', 'पेपर',
]);

/** Lower-case, fold width and accents, keep letters/digits of any script. */
export function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d"'`]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

export function tokenize(text: string): string[] {
  return normalize(text).split(' ').filter(Boolean);
}

/** Query words, without filler like "previous year papers pdf". */
export function queryTokens(query: string): string[] {
  const tokens = tokenize(query);
  const useful = tokens.filter((tk) => !NOISE.has(tk));
  return useful.length ? useful : tokens;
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

const haystackCache = new WeakMap<IndexEntry, { words: string[]; joined: string }>();

function haystack(entry: IndexEntry) {
  let hay = haystackCache.get(entry);
  if (!hay) {
    const text = [...Object.values(entry.n), ...(entry.a ?? []), entry.id.replace(/[/-]/g, ' ')].join(' ');
    const words = [...new Set(tokenize(text))];
    hay = { words, joined: ` ${words.join(' ')} ` };
    haystackCache.set(entry, hay);
  }
  return hay;
}

/** How well one query word matches an entry: 0 (no match) to 3 (exact word). */
function wordScore(token: string, words: string[], joined: string): number {
  let best = 0;
  for (const w of words) {
    if (w === token) return 3;
    if (w.startsWith(token)) best = Math.max(best, token.length >= 2 ? 2 : 1);
    else if (token.length >= 4 && editDistance(token, w, 1) <= 1) best = Math.max(best, 1.5);
  }
  // Joined words: "jeemain" or "cbse12" typed without a space.
  if (!best && token.length >= 4 && joined.replace(/ /g, '').includes(token)) best = 1.5;
  return best;
}

export function scoreEntry(entry: IndexEntry, tokens: string[]): number {
  if (!tokens.length) return 0;
  const { words, joined } = haystack(entry);
  let total = 0;
  let matched = 0;
  for (const token of tokens) {
    // A 4-digit year filters papers to that year and favours bundles that cover it.
    if (/^(19|20)\d\d$/.test(token)) {
      const year = Number(token);
      if (entry.y && year >= entry.y[0] && year <= entry.y[1]) {
        total += entry.k === 'paper' ? 3 : 1;
        matched++;
      } else if (entry.k === 'paper') {
        return 0;
      }
      continue;
    }
    const s = wordScore(token, words, joined);
    if (s > 0) {
      total += s;
      matched++;
    }
  }
  if (!matched) return 0;
  // Every word should match; a partial match ranks far lower.
  const coverage = matched / tokens.length;
  if (coverage < 1 && tokens.length > 1 && matched < tokens.length - 1) return 0;
  const kindBoost = entry.k === 'exam' ? 1.2 : entry.k === 'bundle' ? 1.1 : 1;
  const live = entry.l === false ? 0.85 : 1;
  return total * coverage * coverage * kindBoost * live * (1 + entry.p / 100);
}

export function search(index: SearchIndex, query: string, limit = 30): Hit[] {
  const tokens = queryTokens(query);
  if (!tokens.length) return [];
  const hits: Hit[] = [];
  for (const entry of index.entries) {
    const score = scoreEntry(entry, tokens);
    if (score > 0) hits.push({ entry, score });
  }
  hits.sort((a, b) => b.score - a.score || (b.entry.y?.[1] ?? 0) - (a.entry.y?.[1] ?? 0));
  return hits.slice(0, limit);
}

export function displayName(entry: IndexEntry, lang: string): string {
  return entry.n[lang] ?? entry.n.en;
}

/** The cover for a result. A paper uses the cover of the bundle it is in. */
export function skinOf(index: SearchIndex, entry: IndexEntry): Skin | undefined {
  if (entry.s) return entry.s;
  const bundleId = entry.id.slice(0, entry.id.lastIndexOf('/'));
  return index.entries.find((x) => x.k === 'bundle' && x.id === bundleId)?.s;
}
