// Save the interface language chosen on /account/.
import type { APIRoute } from 'astro';
import { isLang } from '../../i18n/langs.ts';
import { fail, json, readJson, sameOrigin } from '../../server/http.ts';
import { setUserLang } from '../../server/orders.ts';
import { currentUser, env } from '../../server/runtime.ts';

export const prerender = false;

export const PUT: APIRoute = async ({ request }) => {
  if (!sameOrigin(request)) return fail(403, 'bad_origin');
  const user = await currentUser(request);
  if (!user) return fail(401, 'signed_out');
  const body = await readJson<{ lang?: unknown }>(request);
  if (!isLang(body?.lang)) return fail(400, 'bad_lang');
  await setUserLang(env.DB, user.id, body.lang);
  return json({ ok: true });
};
