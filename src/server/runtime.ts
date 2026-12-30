// Bindings and keys for code running in the Worker. Kept apart from the
// logic modules so those can be tested in Node.
import { env as cfEnv } from 'cloudflare:workers';
import { secret, type Env } from './env.ts';
import type { RazorpayAuth } from './razorpay.ts';
import { signedIn, type SignedIn } from './session.ts';
import type { UserRow } from './orders.ts';

export const env = cfEnv as unknown as Env;

export const rzpAuth = (): RazorpayAuth => ({
  keyId: import.meta.env.PUBLIC_RAZORPAY_KEY_ID ?? '',
  keySecret: secret(env.RAZORPAY_KEY_SECRET),
});

export const webhookSecret = () => secret(env.RAZORPAY_WEBHOOK_SECRET);

export const googleClientId = () => import.meta.env.PUBLIC_GOOGLE_CLIENT_ID ?? '';

/** The signed-in user and this device's sign-in, or null when signed out. */
export const getSession = (request: Request): Promise<SignedIn | null> => signedIn(env.DB, env.SESSION_SECRET, request);

export const currentUser = async (request: Request): Promise<UserRow | null> => (await getSession(request))?.user ?? null;
