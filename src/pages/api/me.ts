// Who is signed in and what they own. Only called when the page needs it.
import type { APIRoute } from 'astro';
import { json } from '../../server/http.ts';
import { getMe } from '../../server/orders.ts';
import { currentUser, env } from '../../server/runtime.ts';
import { clearSessionCookie } from '../../server/session.ts';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const user = await currentUser(request);
  if (!user) return json({ user: null, owned: [], orders: [] }, 401, { 'set-cookie': clearSessionCookie() });
  return json(await getMe(env.DB, user));
};
