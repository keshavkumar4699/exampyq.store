// Home: "Continue reading" for signed-in owners, from the cached account state.
import { cfg, escapeHtml, s } from './config.ts';
import { loadLibraryIndex } from './library-index.ts';
import { cachedMe } from './me.ts';

const me = cachedMe();
const box = document.querySelector('[data-continue]') as HTMLElement;
if (me.user && me.owned.length) {
  loadLibraryIndex()
    .then((index) => {
      const items = me.owned.filter((id) => index[id]).slice(0, 4);
      if (!items.length) return;
      box.querySelector('[data-continue-list]')!.innerHTML = items
        .map((id) => {
          const b = index[id];
          return `<li><a class="card p-4 flex items-center justify-between gap-3" href="${escapeHtml(cfg.library)}"><span class="font-semibold">${escapeHtml(b.n[cfg.lang] ?? b.n.en)}</span><span class="tag">${escapeHtml(s('library.read'))}</span></a></li>`;
        })
        .join('');
      box.hidden = false;
    })
    .catch(() => {});
}
