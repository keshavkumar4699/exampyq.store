import type { APIRoute } from 'astro';
import { fail, json, sameOrigin } from '../../../server/http.ts';
import { clearSessionCookie } from '../../../server/session.ts';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  if (!sameOrigin(request)) return fail(403, 'bad_origin');
  return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie() });
};
