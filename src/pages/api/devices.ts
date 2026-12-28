// Where this account is signed in, and signing out everywhere else.
import type { APIRoute } from 'astro';
import { fail, json, sameOrigin } from '../../server/http.ts';
import { env, getSession } from '../../server/runtime.ts';
import { closeOtherSessions, listDevices } from '../../server/session.ts';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const session = await getSession(request);
  if (!session) return fail(401, 'signed_out');
  return json({ devices: await listDevices(env.DB, session.user.id, session.sid) });
};

export const DELETE: APIRoute = async ({ request }) => {
  if (!sameOrigin(request)) return fail(403, 'bad_origin');
  const session = await getSession(request);
  if (!session) return fail(401, 'signed_out');
  await closeOtherSessions(env.DB, session.user.id, session.sid);
  return json({ ok: true });
};
