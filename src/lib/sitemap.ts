import { LANGS, LANG_META, langPath } from '../i18n/index.ts';
import { SITE } from '../site.config.ts';
import { getCatalogue } from './catalogue.ts';
import { bodyPath, bundlePath, categoryPath, examPath, sittingPath, syllabusPath } from './paths.ts';

/** One sitemap per page type; every language is listed with hreflang alternates. */
export const SITEMAP_TYPES = ['pages', 'exams', 'bundles', 'papers'] as const;
export type SitemapType = (typeof SITEMAP_TYPES)[number];

export async function sitemapPaths(type: SitemapType): Promise<string[]> {
  const c = await getCatalogue();
  switch (type) {
    case 'pages':
      return [
        '/',
        '/exams/',
        ...c.categories.filter((x) => x.exams.length).map((x) => categoryPath(x.id)),
        ...c.bodies.filter((x) => x.exams.length).map((x) => bodyPath(x.id)),
      ];
    case 'exams':
      return c.exams.flatMap((e) => [examPath(e.id), syllabusPath(e.id)]);
    case 'bundles':
      // Bundles without papers yet are noindex, so they stay out of the sitemap.
      return [...c.bundleById.values()].filter((b) => b.live).map((b) => bundlePath(b.id));
    case 'papers':
      return [...c.bundleById.values()].flatMap((b) => b.sittings.map((s) => sittingPath(b.id, s.slug)));
  }
}

/** The types that have something in them: an empty sitemap is an error to search engines. */
export async function sitemapTypes(): Promise<SitemapType[]> {
  const sizes = await Promise.all(SITEMAP_TYPES.map(async (type) => (await sitemapPaths(type)).length));
  return SITEMAP_TYPES.filter((_, i) => sizes[i] > 0);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export async function sitemapXml(type: SitemapType): Promise<string> {
  const paths = await sitemapPaths(type);
  const urls: string[] = [];
  for (const path of paths) {
    const alternates =
      LANGS.map((l) => `<xhtml:link rel="alternate" hreflang="${LANG_META[l].hreflang}" href="${esc(SITE.url + langPath(l, path))}"/>`).join('') +
      `<xhtml:link rel="alternate" hreflang="x-default" href="${esc(SITE.url + path)}"/>`;
    for (const lang of LANGS) {
      urls.push(`<url><loc>${esc(SITE.url + langPath(lang, path))}</loc>${alternates}</url>`);
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join('')}</urlset>`;
}
