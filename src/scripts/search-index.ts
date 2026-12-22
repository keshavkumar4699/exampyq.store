import type { IndexEntry, SearchIndex } from '../lib/search.ts';
import { s } from './config.ts';

let loading: Promise<SearchIndex> | null = null;

async function get(cache: RequestCache): Promise<SearchIndex | null> {
  const res = await fetch('/search-index.json', { cache });
  if (!res.ok) throw new Error(String(res.status));
  const index: SearchIndex = await res.json();
  return index?.v === 2 && Array.isArray(index.entries) ? index : null;
}

/** What a paper shows before paying: "First questions free", or nothing. */
export const freeNote = (e: IndexEntry) => (e.f ? s(e.f === 2 ? 'bundle.first_free_page' : 'bundle.first_free') : '');

/** The static index; the browser keeps it after the first load. */
export function loadIndex(): Promise<SearchIndex> {
  loading ??= (async () => {
    // The browser may still hold a copy from before the site was updated.
    const index = (await get('default')) ?? (await get('reload'));
    if (!index) throw new Error('unknown search index');
    return index;
  })().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}
