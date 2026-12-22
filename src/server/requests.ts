// "Request this paper": what people look for and cannot find, counted in D1.
import type { D1Database } from '@cloudflare/workers-types';
import { normalize } from '../lib/search.ts';

/** Different requests kept. Counts for known ones still go up after that. */
export const MAX_REQUESTS = 20_000;

/** A request as people typed it, tidied up, or null when there is nothing to go on. */
export function cleanRequest(q: unknown): { text: string; key: string } | null {
  if (typeof q !== 'string') return null;
  const text = q.replace(/\s+/g, ' ').trim().slice(0, 120).trim();
  const key = normalize(text);
  return key.length >= 2 ? { text, key } : null;
}

/** Counts one request. Returns false when the table is full and the request is new. */
export async function saveRequest(db: D1Database, r: { text: string; key: string }, lang: string, now: number, max = MAX_REQUESTS): Promise<boolean> {
  // MAX(rowid) reads one row; COUNT(*) would read the whole table every time.
  const res = await db
    .prepare(
      `INSERT INTO paper_requests (normalised_query, sample_query, lang, count, last_requested_at)
       SELECT ?1, ?2, ?3, 1, ?4
       WHERE COALESCE((SELECT MAX(rowid) FROM paper_requests), 0) < ?5
          OR EXISTS (SELECT 1 FROM paper_requests WHERE normalised_query = ?1)
       ON CONFLICT (normalised_query) DO UPDATE SET count = count + 1, last_requested_at = excluded.last_requested_at`,
    )
    .bind(r.key, r.text, lang, now, max)
    .run();
  return (res.meta.changes ?? 0) > 0;
}
