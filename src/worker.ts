// Worker entrypoint: Astro serves /api/* (pages are static assets), and a
// one-minute cron catches Razorpay payments whose webhook did not arrive.
import { handle } from '@astrojs/cloudflare/handler';
import type { ExecutionContext, ScheduledController } from '@cloudflare/workers-types';
import { secret, type Env } from './server/env.ts';
import { reconcile, tidy } from './server/orders.ts';

export default {
  fetch: handle,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    const at = new Date(controller.scheduledTime);
    // 3:07 in the morning in India.
    if (at.getUTCHours() === 21 && at.getUTCMinutes() === 37) ctx.waitUntil(tidy(env.DB, at.getTime()).catch((e) => console.error('tidy failed:', e)));
    const auth = { keyId: import.meta.env.PUBLIC_RAZORPAY_KEY_ID ?? '', keySecret: secret(env.RAZORPAY_KEY_SECRET) };
    if (!auth.keyId || !auth.keySecret) return;
    ctx.waitUntil(
      reconcile(env.DB, auth, Date.now())
        .then((r) => {
          if (r.checked || r.expired) console.log(`reconcile: checked ${r.checked}, paid ${r.paid}, expired ${r.expired}`);
        })
        // The next run, a minute later, picks up where this one failed.
        .catch((e) => console.error('reconcile failed:', e)),
    );
  },
};
