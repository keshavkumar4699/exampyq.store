// What is set up and what is not, in plain words. Open /api/health after a
// deploy, or point a free uptime monitor at it (it answers 503 when the
// database or the paper storage cannot be reached). It never shows a secret.
import type { APIRoute } from 'astro';
import { json } from '../../server/http.ts';
import { env, googleClientId, rzpAuth, webhookSecret } from '../../server/runtime.ts';

export const prerender = false;

const works = async (what: string, fn: () => Promise<unknown>) => {
  try {
    await fn();
    return 'ok';
  } catch (e) {
    console.error(`health: ${what}:`, e);
    return 'problem';
  }
};

export const GET: APIRoute = async () => {
  const { keyId, keySecret } = rzpAuth();
  const [database, papers] = await Promise.all([
    // Reading a table also proves that the migrations have run.
    works('database', () => env.DB.prepare('SELECT id FROM orders LIMIT 1').first()),
    works('papers', () => env.PAPERS.head('papers/health-check.pdf')),
  ]);
  const parts = {
    database,
    papers,
    sign_in: googleClientId() && (env.SESSION_SECRET ?? '').length >= 32 ? 'ok' : 'not set up',
    payments: keyId && keySecret ? (keyId.startsWith('rzp_test_') ? 'test mode' : 'ok') : 'not set up',
    payment_webhook: webhookSecret() ? 'ok' : 'not set up',
  };
  const up = database === 'ok' && papers === 'ok';
  return json({ ready: Object.values(parts).every((v) => v === 'ok'), ...parts }, up ? 200 : 503);
};
