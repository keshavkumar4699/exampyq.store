// 404: guesses the exam from the words in the address, e.g. /ssc-cgl-tier1-2023/.
import { bundleCover } from '../lib/cover.ts';
import { displayName, search } from '../lib/search.ts';
import { cfg, escapeHtml, lp } from './config.ts';
import { loadIndex } from './search-index.ts';

const box = document.querySelector('[data-not-found]') as HTMLElement;
let words = '';
try {
  words = decodeURIComponent(location.pathname);
} catch {}
words = words.replace(/^\/[a-z]{2}\//, '/').replace(/\.\w+$/, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().slice(0, 80);

if (words) {
  loadIndex()
    .then((index) => {
      const found = search(index, words).hits.map((h) => h.entry).filter((e) => e.k === 'exam').slice(0, 4);
      if (!found.length) return;
      box.querySelector('ul')!.innerHTML = found
        .map((e) => `<li><a class="card card-link block h-full" href="${escapeHtml(lp(e.u))}"><span class="block border-b">${bundleCover(e.s!, displayName(e, cfg.lang))}</span><span class="display display-sm block p-3 sm:p-4">${escapeHtml(displayName(e, cfg.lang))}</span></a></li>`)
        .join('');
      box.hidden = false;
    })
    .catch(() => {});
}
const input = document.querySelector<HTMLInputElement>('[data-search-box] input');
if (input && words && !input.value) input.value = words;
