import type { APIRoute } from 'astro';
import { SITE } from '../site.config.ts';
import { sitemapTypes } from '../lib/sitemap.ts';

export const prerender = true;

export const GET: APIRoute = async () => {
  const items = (await sitemapTypes()).map((type) => `<sitemap><loc>${SITE.url}/sitemaps/${type}.xml</loc></sitemap>`).join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${items}</sitemapindex>`;
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8' } });
};
