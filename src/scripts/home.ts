// Home: "Continue reading" for owners. Papers left open come first, with the
// page they were left at; then bundles that were not opened yet.
import { thumb } from '../lib/cover.ts';
import { cfg, escapeHtml, nameIn, s } from './config.ts';
import { fileTitle, findFile, loadLibraryIndex, readerUrl, sittingTitle } from './library-index.ts';
import { onMe, type Me } from './me.ts';
import { places } from './reading.ts';

const box = document.querySelector('[data-continue]') as HTMLElement;
const list = box.querySelector('[data-continue-list]') as HTMLElement;
const MOST = 4;

const card = (href: string, picture: string, title: string, sub: string, filled = -1) =>
  `<li><a class="card card-link flex items-center gap-4 p-3 h-full" href="${escapeHtml(href)}">${picture}<span class="flex-1 min-w-0 leading-snug"><span class="block font-semibold">${escapeHtml(title)}</span><span class="block mt-1 text-[15px] text-ink-2">${escapeHtml(sub)}</span>${filled < 0 ? '' : `<span class="omr mt-2" style="--n:${filled}" aria-hidden="true"></span>`}</span></a></li>`;

async function render(me: Me) {
  if (!me.user || !me.owned.length) {
    box.hidden = true;
    return;
  }
  const index = await loadLibraryIndex().catch(() => null);
  if (!index) return;
  const opened = places().flatMap((p) => {
    const found = findFile(index, p.id);
    const bundleId = p.id.split('/').slice(0, 2).join('/');
    return found && me.owned.includes(bundleId) ? [{ ...found, ...p, bundleId }] : [];
  });
  const cards = opened.map((p) =>
    card(readerUrl(p.id), thumb(p.bundle.skin), sittingTitle(p.bundle, p.sitting), `${fileTitle(p.sitting, p.file)} · ${s('reader.page', { n: p.page, total: p.total })}`, Math.max(1, Math.round((10 * p.page) / p.total))),
  );
  for (const id of me.owned) {
    if (index[id] && !opened.some((p) => p.bundleId === id)) cards.push(card(`${cfg.library}#${id}`, thumb(index[id].skin), nameIn(index[id].n), s('bundle.papers', { n: index[id].s.length })));
  }
  list.innerHTML = cards.slice(0, MOST).join('');
  box.hidden = !cards.length;
}

onMe(render);
