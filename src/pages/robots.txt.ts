import type { APIRoute } from 'astro';
import { SITE } from '../site.config.ts';

export const prerender = true;

// The library, account and search pages are not blocked here: they say
// "noindex" themselves, which a search engine only sees when it may open them.
export const GET: APIRoute = () =>
  new Response(`User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE.url}/sitemap.xml\n`, {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
