// Google sign-in: verify the ID token, save the user, set the session cookie.
import type { APIRoute } from 'astro';
import { isLang } from '../../../i18n/langs.ts';
import { verifyGoogleIdToken } from '../../../server/google.ts';
import { fail, json, readJson, sameOrigin } from '../../../server/http.ts';
import { getMe, upsertUser } from '../../../server/orders.ts';
import { env, googleClientId } from '../../../server/runtime.ts';
import { sessionCookie, signSession } from '../../../server/session.ts';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  if (!sameOrigin(request)) return fail(403, 'bad_origin');
  const body = await readJson<{ credential?: unknown; lang?: unknown }>(request);
  if (typeof body?.credential !== 'string') return fail(400, 'missing_credential');
  const profile = await verifyGoogleIdToken(body.credential, googleClientId());
  if (!profile) return fail(401, 'bad_credential');
  const user = await upsertUser(env.DB, profile, isLang(body.lang) ? body.lang : 'en', Date.now());
  const token = await signSession(env.SESSION_SECRET, { uid: user.id, email: user.email, name: user.name });
  return json(await getMe(env.DB, user), 200, { 'set-cookie': sessionCookie(token) });
};
