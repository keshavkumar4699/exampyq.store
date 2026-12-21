// "Request this paper": counts what people search for and cannot find.
import type { APIRoute } from 'astro';
import { isLang } from '../../i18n/langs.ts';
import { normalize } from '../../lib/search.ts';
import { fail, json, readJson, sameOrigin } from '../../server/http.ts';
import { env } from '../../server/runtime.ts';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  if (!sameOrigin(request)) return fail(403, 'bad_origin');
  const body = await readJson<{ q?: unknown; lang?: unknown }>(request, 1_024);
  const q = typeof body?.q === 'string' ? body.q.trim().slice(0, 120) : '';
  const key = normalize(q);
  if (key.length < 2) return fail(400, 'empty');
  await env.DB.prepare(
    `INSERT INTO paper_requests (normalised_query, sample_query, lang, count, last_requested_at) VALUES (?1, ?2, ?3, 1, ?4)
     ON CONFLICT (normalised_query) DO UPDATE SET count = count + 1, last_requested_at = excluded.last_requested_at`,
  )
    .bind(key, q, isLang(body?.lang) ? body.lang : 'en', Date.now())
    .run();
  return json({ ok: true });
};
