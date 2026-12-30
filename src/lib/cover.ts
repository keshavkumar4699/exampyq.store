// Notebooks and the desks they lie on. Pages and browser scripts both build
// them here, so a search result or a library card looks exactly like the one on
// the home page. The drawing itself is CSS: see "The desk" in global.css.
import { tie } from '../i18n/fill.ts';

/** How an exam looks. Short keys: this is in the search index. */
export interface Skin {
  /** The desk under its notebook (from the category). */
  c: string;
  /** The notebook's colour: red, navy, sage, pink, cream or sky. */
  n: string;
  /** Logo file in public/logos/, or '' for none. */
  g: string;
  /** Initials shown when there is no logo. */
  i: string;
}

const esc = (text: string) =>
  text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

/** The official logo, or the initials when there is no logo file. */
export function logo(s: Skin, alt = '', eager = false): string {
  if (!s.g) return `<span class="initials">${esc(s.i)}</span>`;
  return `<img src="/logos/${esc(s.g)}" alt="${esc(alt)}" width="96" height="96" decoding="async"${eager ? '' : ' loading="lazy"'}>`;
}

/** A notebook with the exam's logo and name on its label. */
export function notebook(s: Skin, name: string, opts: { style?: string; cls?: string; eager?: boolean } = {}): string {
  const { style = '', cls = '', eager = false } = opts;
  return `<span class="nb nb-${esc(s.n)}${cls && ` ${esc(cls)}`}"${style ? ` style="${esc(style)}"` : ''}><span class="nb-label">${logo(s, '', eager)}<b>${esc(tie(name))}</b></span><span class="nb-mark"></span></span>`;
}

/** An exam's bundle: its notebook, a question paper behind it, and a pencil. */
export function bundleCover(s: Skin, name: string, eager = false): string {
  return `<div class="cv" style="--c:${esc(s.c)}" aria-hidden="true"><span class="sheet"></span>${notebook(s, name, { eager })}<span class="pencil"></span></div>`;
}

/** A small square for lists, search suggestions and the payment sheet. */
export function thumb(s: Skin): string {
  return `<span class="cv-thumb" style="--c:${esc(s.c)}" aria-hidden="true"><span class="tile">${logo(s)}</span></span>`;
}

/** The same square for a book, a mock test, a course or notes on another website. */
export const LINK_COLORS: Record<string, string> = { book: '#f3c3b8', mock: '#a6c6ea', course: '#8fb39a', notes: '#ffe474', official: '#f3b13a' };

export function linkThumb(kind: string, bare = false): string {
  const draw: Record<string, string> = {
    book: '<path fill="#e5432b" d="M8 5h20v26H8z"/><path d="M13 5v26"/><path fill="#fffdf7" d="M16 11h9v6h-9z"/>',
    mock: '<circle cx="18" cy="20" r="12" fill="#fffdf7"/><path d="M18 20v-8M18 20l5 3M15 4h6M18 4v4"/>',
    course: '<rect x="4" y="7" width="28" height="21" rx="3" fill="#fffdf7"/><path fill="#e5432b" d="M15 12.5v10l8-5z"/>',
    notes: '<path fill="#fffdf7" d="M7 5h17l5 5v21H7z"/><path d="M12 14h12M12 19h12M12 24h7"/>',
    official: '<path fill="#fffdf7" d="M5 14 18 6l13 8z"/><path d="M9 17v9M15 17v9M21 17v9M27 17v9M5 30h26"/>',
  };
  const svg = `<svg viewBox="0 0 36 36" width="36" height="36" fill="none" stroke="#1b2154" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${draw[kind] ?? draw.notes}</svg>`;
  return bare ? svg : `<span class="cv-thumb" style="--c:${LINK_COLORS[kind] ?? LINK_COLORS.notes}" aria-hidden="true">${svg}</span>`;
}
