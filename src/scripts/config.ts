// Page config written by the Base layout (#epq-config).
import { fill } from '../i18n/fill.ts';

export interface Config {
  lang: string;
  googleClientId: string;
  razorpayKeyId: string;
  supportEmail: string;
  home: string;
  library: string;
  strings: Record<string, string>;
}

const el = document.getElementById('epq-config');
export const cfg: Config = el ? JSON.parse(el.textContent || '{}') : ({ lang: 'en', strings: {} } as Config);

/** A UI string for this page's language. */
export function s(key: string, vars?: Record<string, string | number>): string {
  if (typeof vars?.n === 'number' && new Intl.PluralRules(`${cfg.lang}-IN`).select(vars.n) === 'one') {
    const one = cfg.strings[`${key}_one`];
    if (one !== undefined) return fill(one, vars);
  }
  return fill(cfg.strings[key] ?? key, vars);
}

/** /hi + path for Hindi pages, path for English. */
export function lp(path: string): string {
  return cfg.lang === 'en' ? path : `/${cfg.lang}${path}`;
}

/** The name for this page's language, or the English one. */
export const nameIn = (names: Record<string, string>) => names[cfg.lang] ?? names.en;

/** "2015–2024", or "2024" for a single year. */
export const span = (y?: [number, number] | null) => (y ? (y[0] === y[1] ? `${y[0]}` : `${y[0]}–${y[1]}`) : '');

export const rupees = (paise: number) => (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export type StatusState = 'working' | 'waiting' | 'done' | 'problem';

/** Set a status line (one live message per step). */
export function setStatus(el: Element | null, state: StatusState, text: string) {
  if (!el) return;
  el.setAttribute('data-state', state);
  el.replaceChildren();
  if (!text) return;
  const dot = document.createElement('span');
  dot.className = 'dot';
  const words = document.createElement('span');
  words.textContent = text;
  el.append(dot, words);
}

/** A button that is doing something: it pulses and cannot be pressed twice. */
export function busy(btn: Element | null, on: boolean) {
  if (on) btn?.setAttribute('aria-busy', 'true');
  else btn?.removeAttribute('aria-busy');
}

export const isPhone = () => matchMedia('(pointer: coarse)').matches && innerWidth < 900;

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
