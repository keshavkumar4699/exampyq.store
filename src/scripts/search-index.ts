import type { SearchIndex } from '../lib/search.ts';

let loading: Promise<SearchIndex> | null = null;

/** The static index; the browser caches it after the first load. */
export function loadIndex(): Promise<SearchIndex> {
  loading ??= fetch('/search-index.json')
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    })
    .catch((e) => {
      loading = null;
      throw e;
    });
  return loading;
}
