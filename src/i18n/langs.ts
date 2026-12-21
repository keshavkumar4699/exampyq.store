// The language list and names alone, so the Worker and the browser scripts can
// use them without bundling every translation.

/** The 9 launch languages. English lives at the site root; the rest under /<lang>/. */
export const LANGS = ['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'en';

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (LANGS as readonly string[]).includes(value);
}

export const LANG_META: Record<Lang, { native: string; english: string; hreflang: string }> = {
  en: { native: 'English', english: 'English', hreflang: 'en-IN' },
  hi: { native: 'हिन्दी', english: 'Hindi', hreflang: 'hi-IN' },
  bn: { native: 'বাংলা', english: 'Bengali', hreflang: 'bn-IN' },
  mr: { native: 'मराठी', english: 'Marathi', hreflang: 'mr-IN' },
  te: { native: 'తెలుగు', english: 'Telugu', hreflang: 'te-IN' },
  ta: { native: 'தமிழ்', english: 'Tamil', hreflang: 'ta-IN' },
  gu: { native: 'ગુજરાતી', english: 'Gujarati', hreflang: 'gu-IN' },
  kn: { native: 'ಕನ್ನಡ', english: 'Kannada', hreflang: 'kn-IN' },
  ml: { native: 'മലയാളം', english: 'Malayalam', hreflang: 'ml-IN' },
};
