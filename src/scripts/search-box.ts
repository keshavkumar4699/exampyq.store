// Suggestions under every search box: type → instant matches from the static index.
import { displayName, search, type Hit } from '../lib/search.ts';
import { cfg, escapeHtml, lp, s } from './config.ts';
import { loadIndex } from './search-index.ts';

function meta(hit: Hit): string {
  const e = hit.entry;
  const years = e.y ? (e.y[0] === e.y[1] ? String(e.y[0]) : `${e.y[0]}–${e.y[1]}`) : '';
  if (e.k === 'exam') return [years, s('search.exams')].filter(Boolean).join(' · ');
  if (e.k === 'bundle') return e.l ? [s('bundle.label'), years].filter(Boolean).join(' · ') : s('bundle.coming_soon');
  return s('search.papers');
}

for (const form of document.querySelectorAll<HTMLFormElement>('[data-search-box]')) {
  const input = form.querySelector('input')!;
  // The search page shows full results instead of suggestions.
  if (input.id === 'search-q') continue;
  const list = form.querySelector('[role=listbox]') as HTMLUListElement;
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
    if (!hits.length) return close();
    list.innerHTML = hits
      .map((h, i) => `<li role="option" id="${list.id}-${i}" aria-selected="${i === active}" class="px-4 py-2 cursor-pointer aria-selected:bg-surface-tint hover:bg-surface-tint">
        <a href="${escapeHtml(lp(h.entry.u))}" class="block" tabindex="-1">
          <span class="block font-medium">${escapeHtml(displayName(h.entry, cfg.lang))}</span>
          <span class="block text-[13px] text-ink-2">${escapeHtml(meta(h))}</span>
        </a></li>`)
      .join('');
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (active >= 0) input.setAttribute('aria-activedescendant', `${list.id}-${active}`);
  };

  const update = async () => {
    const q = input.value.trim();
    if (!q) {
      hits = [];
      return close();
    }
    try {
      const index = await loadIndex();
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
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + hits.length + 1) % (hits.length + 1);
      if (active === hits.length) active = -1;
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
