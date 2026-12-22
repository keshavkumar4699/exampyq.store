import type { D1Database, R2Bucket } from '@cloudflare/workers-types';

/** Bindings and secrets declared in cloudflare.config.ts. */
export interface Env {
  DB: D1Database;
  PAPERS: R2Bucket;
  SESSION_SECRET: string;
  RAZORPAY_KEY_SECRET: string;
  RAZORPAY_WEBHOOK_SECRET: string;
}

/** Cloudflare wants a value for every secret, so .secrets.example says "not-set" until the owner has one. */
export const secret = (value: string | undefined): string => (value && value !== 'not-set' ? value : '');
