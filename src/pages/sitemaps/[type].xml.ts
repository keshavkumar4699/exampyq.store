import type { APIRoute, GetStaticPaths } from 'astro';
import { sitemapTypes, sitemapXml, type SitemapType } from '../../lib/sitemap.ts';

export const prerender = true;

export const getStaticPaths = (async () => (await sitemapTypes()).map((type) => ({ params: { type } }))) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ params }) => {
  const xml = await sitemapXml(params.type as SitemapType);
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8' } });
};
