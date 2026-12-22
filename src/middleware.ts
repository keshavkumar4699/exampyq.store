// Every /api answer is JSON, also when something breaks. Pages are prebuilt
// and never run this on Cloudflare.
import { defineMiddleware } from 'astro:middleware';
import { fail } from './server/http.ts';

export const onRequest = defineMiddleware(async ({ request, url }, next) => {
  if (!url.pathname.startsWith('/api/')) return next();
  try {
    const res = await next();
    // Astro answers a missing route or method with an empty or HTML page.
    const isJson = res.headers.get('content-type')?.includes('json');
    return res.status === 404 && !isJson ? fail(404, 'not_found') : res;
  } catch (e) {
    // The webhook relies on this 500: Razorpay sends the event again later.
    console.error(`${request.method} ${url.pathname} failed:`, e);
    return fail(500, 'server_error');
  }
});
