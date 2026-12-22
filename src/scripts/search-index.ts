import type { SearchIndex } from '../lib/search.ts';

let loading: Promise<SearchIndex> | null = null;

/** The static index; the browser keeps it after the first load. */
export function loadIndex(): Promise<SearchIndex> {
  loading ??= fetch('/search-index.json')
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    })
    .then((index: SearchIndex) => {
      // An old copy from before an update has another shape.
      if (index?.v !== 2 || !Array.isArray(index.entries)) throw new Error('unknown search index');
      return index;
    })
    .catch((e) => {
      loading = null;
      throw e;
    });
  return loading;
}
