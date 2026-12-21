import { fill } from './fill.ts';
import en from './strings/en.json';
import hi from './strings/hi.json';
import bn from './strings/bn.json';
import mr from './strings/mr.json';
import te from './strings/te.json';
import ta from './strings/ta.json';
import gu from './strings/gu.json';
import kn from './strings/kn.json';
import ml from './strings/ml.json';

import { DEFAULT_LANG, isLang, type Lang } from './langs.ts';

export { LANGS, DEFAULT_LANG, isLang, type Lang } from './langs.ts';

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

export { fill };
export type Key = keyof typeof en;
type Strings = Partial<Record<Key, string>>;

const STRINGS: Record<Lang, Strings> = { en, hi, bn, mr, te, ta, gu, kn, ml };

/** A UI string in `lang`, falling back to English. */
export function t(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  return fill(pluralKey(lang, key, vars), vars);
}

/** Use "<key>_one" when {n} is singular in this language and that string exists. */
function pluralKey(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  const strings: Strings = STRINGS[lang][key] !== undefined ? STRINGS[lang] : en;
  if (typeof vars?.n === 'number' && new Intl.PluralRules(`${lang}-IN`).select(vars.n) === 'one') {
    const one = strings[`${key}_one` as Key];
    if (one !== undefined) return one;
  }
  return strings[key] ?? en[key];
}

/** Every string with one of these prefixes, for client scripts. */
export function clientStrings(lang: Lang, prefixes: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(en) as Key[]) {
    if (prefixes.some((p) => key.startsWith(p))) out[key] = STRINGS[lang][key] ?? en[key];
  }
  return out;
}

export type Localized = { en: string } & Partial<Record<Lang, string>>;

/** A catalogue string in `lang`, falling back to English. */
export function pick(value: Localized, lang: Lang): string {
  return value[lang] ?? value.en;
}

/** `/ssc-cgl/` in Hindi is `/hi/ssc-cgl/`. Paths start and end with a slash. */
export function langPath(lang: Lang, path: string): string {
  return lang === DEFAULT_LANG ? path : `/${lang}${path}`;
}

/** Split a pathname into its language and the language-free path. */
export function splitLangPath(pathname: string): { lang: Lang; path: string } {
  const match = pathname.match(/^\/([a-z]{2})(\/.*)?$/);
  if (match && isLang(match[1]) && match[1] !== DEFAULT_LANG) {
    return { lang: match[1], path: match[2] || '/' };
  }
  return { lang: DEFAULT_LANG, path: pathname || '/' };
}

export function formatDate(lang: Lang, date: Date): string {
  return new Intl.DateTimeFormat(`${lang}-IN`, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

/** A short date for titles, e.g. "9 Sep". */
export function formatDayMonth(lang: Lang, date: Date): string {
  return new Intl.DateTimeFormat(`${lang}-IN`, {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

export function listJoin(lang: Lang, items: string[]): string {
  try {
    return new Intl.ListFormat(`${lang}-IN`, { style: 'long', type: 'conjunction' }).format(items);
  } catch {
    return items.join(', ');
  }
}
