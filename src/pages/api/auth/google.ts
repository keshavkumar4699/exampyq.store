// Google sign-in: verify the ID token, save the user, set the session cookie.
import type { APIRoute } from 'astro';
import { isLang } from '../../../i18n/langs.ts';
import { verifyGoogleIdToken } from '../../../server/google.ts';
import { fail, json, readJson, sameOrigin } from '../../../server/http.ts';
import { callerOf, createLimiter } from '../../../server/limit.ts';
import { getMe, upsertUser } from '../../../server/orders.ts';
import { env, googleClientId } from '../../../server/runtime.ts';
import { deviceName, openSession, sessionCookie, signSession } from '../../../server/session.ts';

export const prerender = false;

// Whole hostels share one address, so this only stops floods.
const allowed = createLimiter(200, 10 * 60_000);

export const POST: APIRoute = async ({ request }) => {
  if (!sameOrigin(request)) return fail(403, 'bad_origin');
  if (!allowed(callerOf(request))) return fail(429, 'slow_down');
  const body = await readJson<{ credential?: unknown; lang?: unknown }>(request);
  if (typeof body?.credential !== 'string') return fail(400, 'missing_credential');
  const profile = await verifyGoogleIdToken(body.credential, googleClientId());
  if (!profile) return fail(401, 'bad_credential');
  const now = Date.now();
  const user = await upsertUser(env.DB, profile, isLang(body.lang) ? body.lang : 'en', now);
  const sid = await openSession(env.DB, user.id, deviceName(request.headers.get('user-agent')), now);
  const token = await signSession(env.SESSION_SECRET, { uid: user.id, sid }, now);
  return json(await getMe(env.DB, user), 200, { 'set-cookie': sessionCookie(token) });
};
