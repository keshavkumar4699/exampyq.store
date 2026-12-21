import type { D1Database, R2Bucket } from '@cloudflare/workers-types';

/** Bindings and secrets declared in cloudflare.config.ts. */
export interface Env {
  DB: D1Database;
  PAPERS: R2Bucket;
  SESSION_SECRET: string;
  RAZORPAY_KEY_SECRET: string;
  RAZORPAY_WEBHOOK_SECRET: string;
}
