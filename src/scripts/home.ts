// Home: "Continue reading" for signed-in owners, from the cached account state.
import { cfg, escapeHtml, s } from './config.ts';
import { loadLibraryIndex } from './library-index.ts';
import { cachedMe } from './me.ts';
import { thumb } from '../lib/cover.ts';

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
          return `<li><a class="card card-link flex items-center gap-4 p-3 h-full" href="${escapeHtml(cfg.library)}">${thumb(b.skin)}<span class="min-w-0 leading-snug"><span class="block font-semibold">${escapeHtml(b.n[cfg.lang] ?? b.n.en)}</span><span class="link">${escapeHtml(s('library.read'))}</span></span></a></li>`;
        })
        .join('');
      box.hidden = false;
    })
    .catch(() => {});
}
