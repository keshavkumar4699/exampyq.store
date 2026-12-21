import type { APIRoute } from 'astro';
import { LANGS } from '../i18n/index.ts';
import { SITE } from '../site.config.ts';

export const prerender = true;

export const GET: APIRoute = () => {
  const privatePaths = ['/api/', '/library/', '/account/', '/search/'];
  const lines = ['User-agent: *', 'Allow: /'];
  for (const path of privatePaths) {
    lines.push(`Disallow: ${path}`);
    for (const lang of LANGS) if (lang !== 'en' && path !== '/api/') lines.push(`Disallow: /${lang}${path}`);
  }
  lines.push('', `Sitemap: ${SITE.url}/sitemap.xml`, '');
  return new Response(lines.join('\n'), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
};
