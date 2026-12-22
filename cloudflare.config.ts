import { bindings, defineConfig, triggers } from 'cf/config';

// The D1 database ID printed by `npx cf d1 create exampyq` (IDs are not secret).
// The placeholder works for local development; replace it before deploying.
// scripts/db.mjs reads it from here, so keep it on one line.
export const D1_DATABASE_ID = '00000000-0000-4000-8000-000000000001';

// Everything here fits Cloudflare's free plans: Workers (100k requests/day),
// static assets (free, unlimited), D1 (5 GB) and R2 (10 GB, free egress).
export default defineConfig({
  worker: {
    name: 'exampyq',
    compatibilityDate: '2026-12-01',
    // Custom entrypoint: Astro's fetch handler plus the payment reconciliation cron.
    entrypoint: './src/worker.ts',
    domains: ['exampyq.store'],
    triggers: [triggers.scheduled({ schedule: '* * * * *' })],
    // Only /api/* runs the Worker. Pages, missing pages and bots' guesses such as
    // /wp-login.php are answered from static files, which are free and unlimited.
    assets: { notFoundHandling: '404-page', runWorkerFirst: ['/api/*'] },
    // Keep every log line: a lost payment error is one nobody can look up.
    observability: { enabled: true, headSamplingRate: 1 },
    env: {
      DB: bindings.d1({ name: 'exampyq', id: D1_DATABASE_ID }),
      PAPERS: bindings.r2({ name: 'exampyq-papers' }),
      SESSION_SECRET: bindings.secret(),
      RAZORPAY_KEY_SECRET: bindings.secret(),
      RAZORPAY_WEBHOOK_SECRET: bindings.secret(),
    },
  },
});
