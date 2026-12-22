// Bindings and keys for code running in the Worker. Kept apart from the
// logic modules so those can be tested in Node.
import { env as cfEnv } from 'cloudflare:workers';
import { secret, type Env } from './env.ts';
import type { RazorpayAuth } from './razorpay.ts';
import { sessionFrom, type Session } from './session.ts';
import { getUser, type UserRow } from './orders.ts';

export const env = cfEnv as unknown as Env;

export const rzpAuth = (): RazorpayAuth => ({
  keyId: import.meta.env.PUBLIC_RAZORPAY_KEY_ID ?? '',
  keySecret: secret(env.RAZORPAY_KEY_SECRET),
});

export const webhookSecret = () => secret(env.RAZORPAY_WEBHOOK_SECRET);

export const googleClientId = () => import.meta.env.PUBLIC_GOOGLE_CLIENT_ID ?? '';

export const getSession = (request: Request): Promise<Session | null> => sessionFrom(request, env.SESSION_SECRET);

/** The signed-in user, or null when signed out (or the account no longer exists). */
export async function currentUser(request: Request): Promise<UserRow | null> {
  const session = await getSession(request);
  return session ? getUser(env.DB, session.uid) : null;
}
