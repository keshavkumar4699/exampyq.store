// Suggestions under the search box: type → instant matches from the static index.
import { thumb } from '../lib/cover.ts';
import { displayName, search, skinOf, type Hit, type SearchIndex } from '../lib/search.ts';
import { cfg, escapeHtml, lp, s } from './config.ts';
import { loadIndex } from './search-index.ts';

function meta(hit: Hit): string {
  const e = hit.entry;
  const years = e.y ? (e.y[0] === e.y[1] ? String(e.y[0]) : `${e.y[0]}–${e.y[1]}`) : '';
  if (e.k === 'exam') return [s('search.exams'), years].filter(Boolean).join(' · ');
  if (e.k === 'bundle') return e.l ? [s('bundle.label'), years].filter(Boolean).join(' · ') : s('bundle.coming_soon');
  return s('search.papers');
}

for (const form of document.querySelectorAll<HTMLFormElement>('[data-search-box]')) {
  const input = form.querySelector('input')!;
  // The search page shows full results instead of suggestions.
  if (input.id === 'search-q') continue;
  const list = form.querySelector('[role=listbox]') as HTMLUListElement;
  let index: SearchIndex | null = null;
  let hits: Hit[] = [];
  let active = -1;
  let timer = 0;

  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  };

  const render = () => {
    if (!hits.length || !index) return close();
    list.innerHTML = hits
      .map((h, i) => {
        const skin = skinOf(index!, h.entry);
        return `<li role="option" id="${list.id}-${i}" aria-selected="${i === active}" class="row-link aria-selected:bg-wash">
        <a href="${escapeHtml(lp(h.entry.u))}" class="flex items-center gap-4 px-3 py-2.5" tabindex="-1">
          ${skin ? thumb(skin) : ''}
          <span class="flex-1 min-w-0 leading-snug"><span class="block font-semibold">${escapeHtml(displayName(h.entry, cfg.lang))}</span><span class="block text-[15px] text-ink-2">${escapeHtml(meta(h))}</span></span>
          ${h.entry.r ? `<span class="price">₹${escapeHtml(h.entry.r)}</span>` : ''}
        </a></li>`;
      })
      .join('');
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (active >= 0) {
      input.setAttribute('aria-activedescendant', `${list.id}-${active}`);
      list.children[active].scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };

  const update = async () => {
    const q = input.value.trim();
    if (!q) {
      hits = [];
      return close();
    }
    try {
      index = await loadIndex();
      hits = search(index, q, 8);
      active = -1;
      render();
    } catch {
      close();
    }
  };

  input.addEventListener('focus', () => {
    loadIndex().catch(() => {});
    if (input.value.trim()) update();
  });
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(update, 60);
  });
  input.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      // -1 is "nothing chosen": Enter then searches for the typed words.
      const n = hits.length + 1;
      active = ((active + 1 + (e.key === 'ArrowDown' ? 1 : -1) + n) % n) - 1;
      render();
    } else if (e.key === 'Escape') {
      close();
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      location.href = lp(hits[active].entry.u);
    }
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  list.addEventListener('mousedown', (e) => e.preventDefault());
}
