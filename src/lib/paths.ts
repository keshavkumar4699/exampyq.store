// Language-free URL paths. Wrap with langPath() from src/i18n for a language.
// These are shared by pages, the search index and client scripts.

export const examPath = (exam: string) => `/${exam}/`;
export const syllabusPath = (exam: string) => `/${exam}/syllabus/`;
/** bundleId is "<exam>/<stage>", so the bundle page is /<exam>/<stage>/. */
export const bundlePath = (bundleId: string) => `/${bundleId}/`;
export const sittingPath = (bundleId: string, slug: string) => `/${bundleId}/${slug}/`;
export const categoryPath = (category: string) => `/exams/${category}/`;
export const bodyPath = (body: string) => `/${body}/`;
export const readerPath = (fileId: string) => `/library/read/?f=${encodeURIComponent(fileId)}`;

/** A paid file's id: "<exam>/<stage>/<sitting>/<type>-<lang>". */
export const fileId = (bundleId: string, sitting: string, type: string, lang: string) =>
  `${bundleId}/${sitting}/${type}-${lang}`;

/** Where a paid file lives in the private R2 bucket. */
export const r2KeyForFile = (id: string) => `papers/${id}.pdf`;

/** The bundle a file belongs to: its first two path segments. */
export function bundleOfFile(id: string): string | null {
  const parts = id.split('/');
  if (parts.length !== 4 || parts.some((p) => !/^[a-z0-9-]+$/.test(p))) return null;
  return `${parts[0]}/${parts[1]}`;
}

/** First-level paths that are not exam or body slugs. */
export const RESERVED_SLUGS = new Set([
  'api', 'exams', 'search', 'library', 'account', 'about', 'contact', 'privacy', 'terms',
  'refund-policy', 'delivery-policy', 'syllabus', 'previews', 'share', 'icons', 'logos', 'sitemap', 'robots',
  'en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml', '_astro',
]);
