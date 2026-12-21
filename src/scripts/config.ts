// Page config written by the Base layout (#epq-config).
import { fill } from '../i18n/fill.ts';

export interface Config {
  lang: string;
  googleClientId: string;
  razorpayKeyId: string;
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

export type StatusState = 'working' | 'waiting' | 'done' | 'problem';

/** Set a status line (one live message per step). */
export function setStatus(el: Element | null, state: StatusState, text: string) {
  if (!el) return;
  el.setAttribute('data-state', state);
  el.replaceChildren();
  if (!text) return;
  const dot = document.createElement('span');
  dot.className = 'dot';
  el.append(dot, document.createTextNode(text));
}

export const isPhone = () => matchMedia('(pointer: coarse)').matches && innerWidth < 900;

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
