// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import tailwindcss from '@tailwindcss/vite';
import catalogueIndex from './integrations/catalogue-index.mjs';

// Pages are prebuilt HTML served as free static assets. Only /api/* runs in
// the Worker (sign-in, orders, Razorpay webhook, paid files).
export default defineConfig({
  site: 'https://exampyq.store',
  output: 'static',
  trailingSlash: 'ignore',
  build: { format: 'directory' },
  compressHTML: true,
  // No server sessions: sign-in is a signed cookie, so no KV namespace is needed.
  session: false,
  // Static pages prerender in Node; only the API runs in workerd.
  adapter: cloudflare({ imageService: 'passthrough', prerenderEnvironment: 'node' }),
  integrations: [catalogueIndex()],
  prefetch: { prefetchAll: false, defaultStrategy: 'hover' },
  vite: { plugins: [tailwindcss()] },
});
