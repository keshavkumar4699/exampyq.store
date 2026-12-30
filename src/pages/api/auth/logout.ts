// Signs this device out, for good: its cookie would not work even if someone had copied it.
import type { APIRoute } from 'astro';
import { fail, json, sameOrigin } from '../../../server/http.ts';
import { env, getSession } from '../../../server/runtime.ts';
import { clearSessionCookie, closeSession } from '../../../server/session.ts';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  if (!sameOrigin(request)) return fail(403, 'bad_origin');
  const session = await getSession(request);
  if (session) await closeSession(env.DB, session.sid);
  return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie() });
};
