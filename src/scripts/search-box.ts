// Suggestions under the search box: type → instant matches from the static
// index. The list always says something: looking, nothing found, or not loaded.
import { linkThumb, thumb } from '../lib/cover.ts';
import { displayName, search, skinOf, target, type Hit, type Results, type SearchIndex } from '../lib/search.ts';
import { cfg, escapeHtml, lp, s, setStatus, span, type StatusState } from './config.ts';
import { go } from './nav.ts';
import { freeNote, loadIndex } from './search-index.ts';

const SHOWN = 7;

function meta(hit: Hit, asked: Results): string {
  const e = hit.entry;
  if (e.k === 'link') return [s(`kind.${e.x}`), e.a?.[0]].filter(Boolean).join(' · ');
  if (e.k === 'paper') return freeNote(e) || s('type.question-paper');
  if (asked.syllabus) return s('exam.syllabus');
  if (asked.want && e.h?.[asked.want]) return s(`count.${asked.want}`, { n: e.h[asked.want]! });
  return e.l ? [s('bundle.papers', { n: e.c ?? 0 }), span(e.y)].filter(Boolean).join(' · ') : s('bundle.coming_soon');
}

for (const form of document.querySelectorAll<HTMLFormElement>('[data-search-box]')) {
  const input = form.querySelector('input')!;
  // The search page shows full results instead of suggestions.
  if (input.id === 'search-q') continue;
  const list = form.querySelector('[role=listbox]') as HTMLUListElement;
  const live = form.querySelector('[data-search-live]') as HTMLElement;
  let active = -1;
  let timer = 0;
  let leaving = 0;
  let failed = false;

  const links = () => [...list.querySelectorAll<HTMLAnchorElement>('a[href]')];

  const open = (html: string) => {
    list.innerHTML = html;
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    mark(-1);
  };

  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    mark(-1);
  };

  /** Highlights one row; -1 is "nothing chosen", and Enter then searches for the typed words. */
  const mark = (i: number) => {
    active = i;
    links().forEach((a, n) => {
      a.setAttribute('aria-selected', String(n === i));
      if (n === i) a.scrollIntoView({ block: 'nearest' });
    });
    if (i < 0) input.removeAttribute('aria-activedescendant');
    else input.setAttribute('aria-activedescendant', links()[i].id);
  };

  /** One line in place of results. */
  const say = (state: StatusState, text: string) => {
    open('<li role="option" aria-disabled="true" aria-selected="false" class="px-4 py-3"><p class="status"></p></li>');
    setStatus(list.querySelector('.status'), state, text);
  };

  const row = (i: number, href: string, inner: string, out = false) =>
    `<li role="presentation"><a role="option" id="${list.id}-${i}" aria-selected="false" tabindex="-1" href="${escapeHtml(href)}"${out ? ' target="_blank" rel="noopener nofollow"' : ''} class="row-link aria-selected:bg-wash flex items-center gap-4 px-3 py-2.5 min-h-12">${inner}</a></li>`;

  const show = (index: SearchIndex, q: string, found: Results) => {
    const { hits, exact, syllabus } = found;
    const all = `${lp('/search/')}?q=${encodeURIComponent(q)}`;
    if (!hits.length) {
      live.textContent = s('search.none', { q });
      return open(row(0, all, `<span class="status">${escapeHtml(s('search.none', { q }))}</span>`));
    }
    const note = exact ? '' : `<li role="option" aria-disabled="true" aria-selected="false" class="px-4 py-2 text-[15px] text-ink-2">${escapeHtml(s('search.closest', { q }))}</li>`;
    const rows = hits.slice(0, SHOWN).map((h, i) => {
      const e = h.entry;
      const skin = skinOf(index, e);
      const href = e.k === 'link' ? e.u : lp(target(e, found));
      const free = (e.k === 'exam' && syllabus) || e.g ? `<span class="free">${escapeHtml(s('common.free'))}</span>` : '';
      const price = e.r && e.l && !syllabus ? `<span class="price">₹${escapeHtml(e.r)}</span>` : free;
      return row(i, href, `${e.k === 'link' ? linkThumb(e.x!) : skin ? thumb(skin) : ''}<span class="flex-1 min-w-0 leading-snug"><span class="block font-semibold">${escapeHtml(displayName(e, cfg.lang))}</span><span class="block text-[15px] text-ink-2">${escapeHtml(meta(h, found))}</span></span>${price}`, e.k === 'link');
    });
    open(note + rows.join('') + row(rows.length, all, `<span class="link">${escapeHtml(s('search.all', { q }))}</span>`));
    live.textContent = exact ? s('search.found', { n: hits.length, q }) : s('search.closest', { q });
  };

  const update = async () => {
    const q = input.value.trim();
    if (!q) return close();
    // Only when the index is not here yet, which is once per visit.
    const slow = window.setTimeout(() => say('working', s('search.looking', { q })), 250);
    const current = () => input.value.trim() === q && document.activeElement === input;
    try {
      const index = await loadIndex();
      failed = false;
      clearTimeout(slow);
      if (current()) show(index, q, search(index, q));
    } catch {
      failed = true;
      clearTimeout(slow);
      if (current()) say('problem', s('search.failed'));
    }
  };

  input.addEventListener('focus', () => {
    clearTimeout(leaving);
    loadIndex().catch(() => {});
    if (input.value.trim()) update();
  });
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(update, 60);
  });
  input.addEventListener('keydown', (e) => {
    // Enter also accepts a word in Indian-language keyboards: leave that alone.
    if (e.isComposing || list.hidden) return;
    const n = links().length + 1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      mark(((active + 1 + (e.key === 'ArrowDown' ? 1 : -1) + n) % n) - 1);
    } else if (e.key === 'Escape') {
      close();
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      const a = links()[active];
      if (a.target) a.click();
      else go(a.href);
    }
  });
  input.addEventListener('blur', () => (leaving = window.setTimeout(close, 150)));
  // An empty search would open an empty page.
  form.addEventListener('submit', (e) => input.value.trim() || e.preventDefault());
  list.addEventListener('mousedown', (e) => e.preventDefault());
  addEventListener('online', () => failed && document.activeElement === input && update());
}
