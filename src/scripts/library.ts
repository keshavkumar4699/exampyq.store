// /library/: the bundles this account owns, with every paper ready to read.
import { bundleCover } from '../lib/cover.ts';
import { signIn } from './auth.ts';
import { calm, escapeHtml, lp, nameIn, s, setStatus, span } from './config.ts';
import { fileTitle, loadLibraryIndex, readerUrl, whenText, type LibraryBundle, type LibraryIndex, type LibrarySitting } from './library-index.ts';
import { cachedMe, onMe, refreshMe, type Me } from './me.ts';
import { offline, onceOnline } from './net.ts';
import { places, type Place } from './reading.ts';

const $ = (name: string) => document.querySelector(`[data-library-${name}]`) as HTMLElement;
const status = document.getElementById('library-status');
const list = $('list');
const signinBox = $('signin');
const empty = $('empty');
const missing = $('missing');
const again = $('again') as HTMLButtonElement;
const waiting = $('waiting');
const accountLink = document.querySelector('[data-account-link]') as HTMLElement;

/** Papers shown before "Show all". */
const FIRST = 8;

function fileButton(sit: LibrarySitting, f: LibrarySitting['files'][number], read: Map<string, Place>): string {
  const at = read.get(f.id);
  // A paper that was opened shows how far: the bubble fills as on an answer sheet.
  const place = at ? `<span class="text-ink-2 tabular-nums">${at.page}/${at.total}</span>` : '';
  const label = at ? ` aria-label="${escapeHtml(`${fileTitle(sit, f)}, ${s('reader.page', { n: at.page, total: at.total })}`)}"` : '';
  return `<a class="btn btn-line min-h-11 px-3.5" href="${escapeHtml(readerUrl(f.id))}"${label}>${escapeHtml(fileTitle(sit, f))}${place}</a>`;
}

function sittingRow(sit: LibrarySitting, read: Map<string, Place>): string {
  return `<li class="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 sm:px-6 py-3"><span class="display text-[22px] w-16">${sit.year}</span><span class="flex-1 min-w-[140px]">${escapeHtml(whenText(sit))}</span><span class="flex flex-wrap gap-2">${sit.files.map((f) => fileButton(sit, f, read)).join('')}</span></li>`;
}

function bundleCard(id: string, b: LibraryBundle, read: Map<string, Place>): string {
  const rows = b.s.map((sit) => sittingRow(sit, read));
  const rest = rows.slice(FIRST);
  const more = rest.length
    ? `<details class="border-t"><summary class="row-link px-4 sm:px-6 py-3 font-semibold">${escapeHtml(s('common.show_more', { n: rest.length }))}</summary><ul class="rows border-t">${rest.join('')}</ul></details>`
    : '';
  const papers = rows.length ? `<ul class="rows border-t">${rows.slice(0, FIRST).join('')}</ul>${more}` : `<p class="px-4 sm:px-6 py-4 border-t">${escapeHtml(s('bundle.coming_soon'))}</p>`;
  return `<li id="${escapeHtml(id)}" class="card enter grid md:grid-cols-[240px_minmax(0,1fr)]"><div class="hidden md:block border-r" style="background:${escapeHtml(b.skin.c)}">${bundleCover(b.skin, nameIn(b.x), nameIn(b.t))}</div><div><div class="p-4 sm:px-6 sm:py-5"><h2 class="display display-md"><a class="hover:underline decoration-2 underline-offset-4" href="${escapeHtml(lp(b.u))}">${escapeHtml(nameIn(b.n))}</a></h2><p class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5"><span class="label"><span class="bubble bubble-on size-3!"></span>${escapeHtml(s('bundle.owned_note'))}</span>${escapeHtml([span(b.y), s('bundle.papers', { n: b.s.length })].filter(Boolean).join(' · '))}</p></div>${papers}</div></li>`;
}

/** After buying, "Open bundle" lands on that bundle. */
function goToBundle() {
  const card = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (!card || !list.contains(card)) return;
  card.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
  card.classList.add('shadow-hard');
}

let drawn = '';

function show(me: Me, index: LibraryIndex) {
  // Coming back from the reader changes how far each paper is.
  const key = JSON.stringify([me.owned, places().map((p) => [p.id, p.page])]);
  const owned = me.owned.filter((id) => index[id]);
  const lost = me.owned.length - owned.length;
  if (key !== drawn) {
    const read = new Map(places().map((p) => [p.id, p]));
    list.innerHTML = owned.map((id) => bundleCard(id, index[id], read)).join('');
    if (!drawn) goToBundle();
    drawn = key;
  }
  empty.hidden = me.owned.length > 0;
  missing.hidden = lost === 0;
  setStatus(status, 'done', s('library.loaded', { n: owned.length }));
}

function hideAll() {
  for (const el of [signinBox, empty, missing, again, waiting, accountLink]) el.hidden = true;
}

function problem(text: string) {
  hideAll();
  setStatus(status, offline() ? 'waiting' : 'problem', offline() ? s('net.offline') : text);
  if (offline()) onceOnline(open);
  else again.hidden = false;
}

async function askToSignIn() {
  hideAll();
  list.replaceChildren();
  drawn = '';
  setStatus(status, 'waiting', s('library.sign_in'));
  signinBox.hidden = false;
  try {
    await signIn(signinBox.querySelector('[data-gsi-button]'));
  } catch (e) {
    // Signed in some other way meanwhile (another tab)? Then all is well.
    if (cachedMe().user) return;
    setStatus(status, 'problem', (e as Error).message);
    again.hidden = false;
  }
}

async function render(me: Me) {
  if (!me.user) return askToSignIn();
  hideAll();
  if (!drawn) waiting.hidden = false;
  try {
    show(me, await loadLibraryIndex());
    waiting.hidden = true;
    accountLink.hidden = false;
  } catch {
    problem(s('common.error'));
  }
}

async function open() {
  again.hidden = true;
  if (!drawn) waiting.hidden = false;
  setStatus(status, 'working', s('library.loading'));
  const { me, ok } = await refreshMe();
  // Without an answer, show what this browser remembers rather than "sign in".
  if (!ok && !me.user) return problem(s('common.error'));
  if (!ok) await render(me);
}

let started = false;
onMe((me) => started && render(me));
started = true;
again.addEventListener('click', open);
addEventListener('hashchange', goToBundle);
open();
