// Product covers. Pages and browser scripts both build covers here, so a
// search result or a library card looks exactly like the one on the home page.
import ART from '../assets/art.svg?url';
import { tie } from '../i18n/fill.ts';

/** How an exam or bundle looks on its cover. Short keys: this is in the search index. */
export interface Skin {
  /** Cover colour (from the category). */
  c: string;
  /** Second colour in the drawing. */
  a: string;
  /** Drawing: a <symbol> id in src/assets/art.svg. */
  m: string;
  /** Logo file in public/logos/, or '' for none. */
  g: string;
  /** Initials shown when there is no logo. */
  i: string;
}

const esc = (text: string) =>
  text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

const drawing = (id: string, cls: string) => `<svg class="${cls}" aria-hidden="true"><use href="${ART}#${id}"></use></svg>`;

const colours = (s: Skin) => `--c:${esc(s.c)};--a:${esc(s.a)}`;

/** The official logo, or the initials when there is no logo file. */
export function logo(s: Skin, alt = '', eager = false): string {
  if (!s.g) return `<span class="initials">${esc(s.i)}</span>`;
  return `<img src="/logos/${esc(s.g)}" alt="${esc(alt)}" width="96" height="96" decoding="async"${eager ? '' : ' loading="lazy"'}>`;
}

/** The front page of a question paper: logo, exam, stage and answer bubbles. */
export function paper(s: Skin, name: string, stage: string, opts: { year?: string | number; style?: string; eager?: boolean } = {}): string {
  const { year = '', style = '', eager = false } = opts;
  return `<span class="paper"${style ? ` style="${esc(style)}"` : ''}>${year ? `<em>${esc(String(year))}</em>` : ''}${logo(s, '', eager)}<b>${esc(tie(name))}</b><i>${esc(tie(stage))}</i>${drawing('omr', 'paper-omr')}</span>`;
}

const blank = (style: string, year = '') => `<span class="paper" style="${style}">${year ? `<em>${esc(year)}</em>` : ''}</span>`;

/** A bundle: a stack of papers with the drawing behind it. Fans out on hover. */
export function bundleCover(s: Skin, name: string, stage: string): string {
  return `<div class="cv cv-bundle" style="${colours(s)}" aria-hidden="true">${drawing(s.m, 'cv-art')}${blank('--n:2')}${blank('--n:1')}${paper(s, name, stage, { style: '--n:0' })}</div>`;
}

/** An exam: the logo large on its colour. */
export function examCover(s: Skin): string {
  return `<div class="cv cv-exam" style="${colours(s)}" aria-hidden="true">${drawing(s.m, 'cv-art')}<span class="tile">${logo(s)}</span></div>`;
}

/** A small square for lists, search suggestions and the payment sheet. */
export function thumb(s: Skin): string {
  return `<span class="cv-thumb" style="${colours(s)}" aria-hidden="true"><span class="tile">${logo(s)}</span></span>`;
}

/** The wide cover on a bundle's own page: one paper per year, newest in front. */
export function yearsCover(s: Skin, name: string, stage: string, years: number[]): string {
  const shown: Array<number | ''> = years.slice(0, 5);
  while (shown.length < 4) shown.push('');
  const papers = shown
    .map((year, i) => (i === 0 ? paper(s, name, stage, { year, style: `--n:0;--of:${shown.length}`, eager: true }) : blank(`--n:${i};--of:${shown.length}`, String(year))))
    .reverse()
    .join('');
  return `<div class="cv cv-years" style="${colours(s)}" aria-hidden="true">${drawing(s.m, 'cv-art')}${drawing(s.m, 'cv-art cv-art-2')}${papers}</div>`;
}

/** A, B, C … for the bubble of the category at `index`. An empty bubble after Z. */
export const letter = (index: number) => (index < 26 ? String.fromCharCode(65 + index) : '');
