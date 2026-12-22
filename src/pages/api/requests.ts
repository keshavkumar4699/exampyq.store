// "Request this paper": counts what people search for and cannot find.
import type { APIRoute } from 'astro';
import { isLang } from '../../i18n/langs.ts';
import { fail, json, readJson, sameOrigin } from '../../server/http.ts';
import { callerOf, createLimiter } from '../../server/limit.ts';
import { cleanRequest, saveRequest } from '../../server/requests.ts';
import { env } from '../../server/runtime.ts';

export const prerender = false;

const allowed = createLimiter(20, 10 * 60_000);

export const POST: APIRoute = async ({ request }) => {
  if (!sameOrigin(request)) return fail(403, 'bad_origin');
  if (!allowed(callerOf(request))) return fail(429, 'slow_down');
  const body = await readJson<{ q?: unknown; lang?: unknown }>(request, 2_048);
  const asked = cleanRequest(body?.q);
  if (!asked) return fail(400, 'too_short');
  const saved = await saveRequest(env.DB, asked, isLang(body?.lang) ? body.lang : 'en', Date.now());
  if (!saved) console.warn('paper_requests is full: read it, then delete old rows');
  return json({ ok: true });
};
