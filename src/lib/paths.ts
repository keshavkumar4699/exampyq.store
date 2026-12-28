// Language-free URL paths. Wrap with langPath() from src/i18n for a language.
// These are shared by pages, the search index and client scripts.

export const examPath = (exam: string) => `/${exam}/`;
export const syllabusPath = (exam: string) => `/${exam}/syllabus/`;
/** One paper: "/cbse-10/science-2024/". partId is "<exam>/<tier, paper or subject>". */
export const sittingPath = (partId: string, slug: string) => `/${partId}-${slug}/`;
export const categoryPath = (category: string) => `/exams/${category}/`;
export const bodyPath = (body: string) => `/${body}/`;
export const readerPath = (fileId: string) => `/library/read/?f=${encodeURIComponent(fileId)}`;

/** Parts that hold something other than past papers. Every exam can have them. */
export const EXTRA_PARTS = { mocks: 'mock', notes: 'notes', books: 'book' } as const;

/** A paid file's id: "<exam>/<part>/<sitting>/<type>-<lang>". */
export const fileId = (partId: string, sitting: string, type: string, lang: string) =>
  `${partId}/${sitting}/${type}-${lang}`;

/** Where the browser gets a paid file: to read, or to save. */
export const filePath = (id: string, save = false) => `/api/files/${id}${save ? '?save=1' : ''}`;

/** Where a paid file lives in the private R2 bucket. */
export const r2KeyForFile = (id: string) => `papers/${id}.pdf`;

/** The bundle a file belongs to. A bundle is a whole exam, so its id is the exam's. */
export function bundleOfFile(id: string): string | null {
  const parts = id.split('/');
  if (parts.length !== 4 || parts.some((p) => !/^[a-z0-9-]+$/.test(p))) return null;
  return parts[0];
}

/** First-level paths that are not exam or body slugs. */
export const RESERVED_SLUGS = new Set([
  'api', 'exams', 'search', 'library', 'account', 'about', 'contact', 'privacy', 'terms',
  'refund-policy', 'delivery-policy', 'syllabus', 'previews', 'share', 'icons', 'logos', 'sitemap', 'robots',
  'en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml', '_astro',
]);
