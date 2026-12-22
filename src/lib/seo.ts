// schema.org structured data, as planned in the design doc's SEO section.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { langPath, LANG_META, type Lang } from '../i18n/index.ts';
import { SITE } from '../site.config.ts';

const abs = (lang: Lang, path: string) => SITE.url + langPath(lang, path);

export const SHARE_DEFAULT = '/share/exampyq.png';

/** The exam's own share picture, or the general one for exams that have none yet. */
export const sharePicture = (exam: string) =>
  existsSync(join(process.cwd(), 'public', 'share', `${exam}.png`)) ? `/share/${exam}.png` : SHARE_DEFAULT;

export function organizationLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE.name,
    url: SITE.url,
    logo: `${SITE.url}/icons/icon-512.png`,
    ...(SITE.supportEmail && {
      contactPoint: { '@type': 'ContactPoint', email: SITE.supportEmail, contactType: 'customer support' },
    }),
  };
}

export function websiteLd(lang: Lang) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE.name,
    url: abs(lang, '/'),
    inLanguage: LANG_META[lang].hreflang,
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${abs(lang, '/search/')}?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };
}

export function breadcrumbLd(lang: Lang, items: Array<{ name: string; path: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: abs(lang, item.path),
    })),
  };
}

export function faqLd(items: Array<{ q: string; a: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  };
}

export function itemListLd(lang: Lang, items: Array<{ name: string; path: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      url: abs(lang, item.path),
    })),
  };
}

export function productLd(lang: Lang, p: { name: string; description: string; path: string; sku: string; image: string; pricePaise: number }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.name,
    description: p.description,
    sku: p.sku,
    image: SITE.url + p.image,
    brand: { '@type': 'Brand', name: SITE.name },
    offers: {
      '@type': 'Offer',
      url: abs(lang, p.path),
      price: (p.pricePaise / 100).toFixed(2),
      priceCurrency: 'INR',
      availability: 'https://schema.org/InStock',
      seller: { '@type': 'Organization', name: SITE.name },
    },
  };
}
