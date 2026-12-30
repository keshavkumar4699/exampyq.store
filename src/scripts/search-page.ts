// /search/?q= : matching exams with their bundle, single papers, and links to
// books, mock tests and courses.
import { bundleCover, linkThumb, thumb } from '../lib/cover.ts';
import { displayName, search, skinOf, target, type Hit, type IndexEntry, type Kind, type Results, type SearchIndex } from '../lib/search.ts';
import { tie } from '../i18n/fill.ts';
import { cfg, escapeHtml, lp, s, setStatus, span } from './config.ts';
import { offline } from './net.ts';
import { ask, hasAsked } from './request.ts';
import { freeNote, loadIndex } from './search-index.ts';

const input = document.getElementById('search-q') as HTMLInputElement;
const status = document.getElementById('search-status');
const kinds = document.querySelector('[data-search-kinds]') as HTMLElement;
const waiting = document.querySelector('[data-search-waiting]') as HTMLElement;
const results = document.querySelector('[data-search-results]') as HTMLElement;
const again = document.querySelector('[data-search-again]') as HTMLButtonElement;
const requestBox = document.querySelector('[data-search-request]') as HTMLElement;
const requestBtn = requestBox.querySelector('button') as HTMLButtonElement;
const requestStatus = requestBox.querySelector('[data-request-status]');
const browse = document.querySelector('[data-search-browse]') as HTMLElement;
const pageTitle = document.title;

const LABEL: Record<Kind, string> = { exam: 'search.exams', paper: 'spec.papers', link: 'search.links' };
const FIRST: Record<Kind, number> = { exam: 8, paper: 12, link: 9 };
let shown = { ...FIRST };
let kind: Kind | null = null; // the chosen filter; null shows everything
let failed = false;

const nameOf = (e: IndexEntry) => escapeHtml(displayName(e, cfg.lang));
const hrefOf = (e: IndexEntry) => escapeHtml(lp(e.u));

/** "Syllabus · 6 books · 4 mock tests" */
function inside(e: IndexEntry): string {
  const some = (['book', 'mock', 'course'] as const).filter((k) => e.h?.[k]).map((k) => s(`count.${k}`, { n: e.h![k]! }).replaceAll(' ', '\u00a0'));
  return [s('exam.syllabus'), ...some].join(' · ');
}

/** Same markup as src/components/BundleCard.astro, which can be bought from here too. */
function examCard(_: SearchIndex, e: IndexEntry, asked: Results): string {
  const name = displayName(e, cfg.lang);
  const href = escapeHtml(lp(target(e, asked)));
  const label = e.l ? s('bundle.papers', { n: e.c ?? 0 }) : s('bundle.coming_soon');
  const price = e.l
    ? `<span class="price">₹${escapeHtml(e.r!)}</span><button type="button" class="btn btn-solid btn-sm above" data-buy="${escapeHtml(e.id)}" data-title="${escapeHtml(name)}" data-price="${escapeHtml(e.r!)}" data-small aria-label="${escapeHtml(`${s('bundle.buy_short')}: ${name}`)}">${escapeHtml(s('bundle.buy_short'))}</button>`
    : `<span class="free">${escapeHtml(s('common.free'))}</span><span class="btn btn-solid btn-sm" aria-hidden="true">${escapeHtml(s('common.open'))}</span>`;
  return `<li><article class="card card-link pile flex flex-col h-full"><div class="relative border-b" data-cover-for="${href}">${bundleCover(e.s!, name)}<span class="label absolute top-2.5 left-2.5 sm:top-3 sm:left-3 max-sm:text-[12px] max-sm:px-2 ${e.l ? 'label-red' : 'label-dark'}">${escapeHtml(label)}</span></div><div class="px-3 pt-3 sm:px-4 sm:pt-4 flex-1"><h3 class="display display-sm"><a class="stretch" href="${href}">${tie(escapeHtml(name))}</a></h3><p class="mt-1.5 text-[14px] leading-snug text-ink-2">${escapeHtml(asked.syllabus ? s('exam.syllabus') : inside(e))}</p></div><div class="px-3 sm:px-4 pt-3 pb-3.5 sm:pb-4 flex flex-wrap items-center justify-between gap-2">${price}</div></article></li>`;
}

/** A book, a mock test, a course: opens on the other website at once. */
function linkRow(_: SearchIndex, e: IndexEntry): string {
  return `<li><a href="${escapeHtml(e.u)}" target="_blank" rel="noopener nofollow" class="card card-link flex items-center gap-4 p-3 h-full">${linkThumb(e.x!)}<span class="flex-1 min-w-0 leading-snug" lang="en"><span class="block font-semibold">${escapeHtml(e.n.en)}</span><span class="block mt-0.5 text-[14px] text-ink-2">${escapeHtml(e.a?.[0] ?? '')}</span></span>${e.g ? `<span class="free">${escapeHtml(s('common.free'))}</span>` : ''}</a></li>`;
}

function paperRow(index: SearchIndex, e: IndexEntry): string {
  return `<li><a href="${hrefOf(e)}" class="row-link flex items-center gap-4 p-3 sm:px-4">${thumb(skinOf(index, e)!)}<span class="flex-1 min-w-0 font-semibold">${nameOf(e)}</span>${e.f ? `<span class="label hidden sm:inline-flex">${escapeHtml(freeNote(e))}</span>` : ''}</a></li>`;
}

function section(k: Kind, index: SearchIndex, hits: Hit[], asked: Results): string {
  if (!hits.length || (kind && kind !== k)) return '';
  const [row, list] = {
    exam: [examCard, 'grid gap-3 sm:gap-6 grid-cols-2 md:grid-cols-3 xl:grid-cols-4'],
    paper: [paperRow, 'card rows'],
    link: [linkRow, 'grid gap-3 sm:gap-4 sm:grid-cols-2 lg:grid-cols-3'],
  }[k] as [typeof examCard, string];
  const more = hits.length - shown[k];
  return `<section class="mb-10"><h2 class="display display-md mb-4">${escapeHtml(s(LABEL[k]))}</h2><ul class="${list}">${hits.slice(0, shown[k]).map((h) => row(index, h.entry, asked)).join('')}</ul>${more > 0 ? `<button type="button" class="btn btn-line mt-5" data-more="${k}">${escapeHtml(s('common.show_more', { n: more }))}</button>` : ''}</section>`;
}

/** All · Exams 1 · Papers 12 … shown when there is more than one kind of result. */
function filters(groups: Array<[Kind, Hit[]]>) {
  const found = groups.filter(([, hits]) => hits.length);
  if (!found.some(([k]) => k === kind)) kind = null;
  kinds.hidden = found.length < 2;
  const option = (k: Kind | null, label: string, n = 0) =>
    `<button type="button" class="option" data-kind="${k ?? ''}" aria-pressed="${k === kind}">${escapeHtml(label)}${n ? `<span class="tabular-nums font-normal opacity-80">${n}</span>` : ''}</button>`;
  kinds.innerHTML = option(null, s('common.all')) + found.map(([k, hits]) => option(k, s(LABEL[k]), hits.length)).join('');
}

/** Keeps the address in step, so that sharing it or coming back shows the same results. */
function remember(q: string) {
  const url = new URL(location.href);
  if (q === (url.searchParams.get('q') ?? '')) return;
  if (q) url.searchParams.set('q', q);
  else url.searchParams.delete('q');
  try {
    history.replaceState(null, '', url);
  } catch {
    // Safari allows only so many changes in half a minute; the next one catches up.
  }
}

function clear() {
  waiting.hidden = true;
  results.replaceChildren();
  kinds.hidden = true;
  requestBox.hidden = true;
  again.hidden = true;
  browse.hidden = false;
}

async function run(q = input.value.trim()) {
  remember(q);
  document.title = q ? `${q} · ${pageTitle}` : pageTitle;
  if (!q) {
    clear();
    return setStatus(status, 'waiting', s('search.prompt'));
  }
  const slow = window.setTimeout(() => {
    setStatus(status, 'working', s('search.looking', { q }));
    waiting.hidden = Boolean(results.firstChild);
  }, 150);
  let index: SearchIndex;
  try {
    index = await loadIndex();
  } catch {
    failed = true;
    if (input.value.trim() !== q) return;
    clear();
    again.hidden = false;
    return setStatus(status, 'problem', s(offline() ? 'net.offline' : 'search.failed'));
  } finally {
    clearTimeout(slow);
  }
  failed = false;
  again.hidden = true;
  // More was typed while the index was on its way: the newest search answers.
  if (input.value.trim() !== q) return;

  waiting.hidden = true;
  const found = search(index, q);
  const { hits, exact, want } = found;
  const of = (k: Kind) => hits.filter((h) => h.entry.k === k);
  // "jee main books": the books come first.
  const order: Kind[] = want ? ['link', 'exam', 'paper'] : ['exam', 'paper', 'link'];
  const groups = order.map((k): [Kind, Hit[]] => [k, of(k)]);
  filters(groups);
  // Slide in only when results first appear, not on every letter typed.
  results.classList.toggle('enter', !results.firstChild);
  // One exam: its notebook on the left, everything else beside it.
  results.classList.toggle('one-exam', order[0] === 'exam' && of('exam').length === 1 && groups.some(([k, list]) => k !== 'exam' && list.length) && !kind);
  results.innerHTML = groups.map(([k, list]) => section(k, index, list, found)).join('');
  // Bundles that they own already say so.
  dispatchEvent(new Event('epq:drawn'));
  browse.hidden = hits.length > 0;

  requestBox.hidden = exact && hits.length > 0;
  requestBtn.disabled = hasAsked(q);
  setStatus(requestStatus, 'done', hasAsked(q) ? s('search.asked') : '');

  if (!hits.length) return setStatus(status, 'waiting', s('search.none', { q }));
  if (!exact) return setStatus(status, 'waiting', s('search.closest', { q }));
  const top = hits[0].entry;
  const exam = index.entries.find((x) => x.k === 'exam' && x.id === (top.k === 'exam' ? top.id : top.e));
  if (exam?.y && exam.l && !want && of('exam').length === 1) setStatus(status, 'done', s('search.found_exam', { exam: displayName(exam, cfg.lang), n: exam.c ?? 0, years: span(exam.y) }));
  else setStatus(status, 'done', s('search.found', { n: hits.length, q }));
}

kinds.addEventListener('click', async (e) => {
  const btn = (e.target as Element).closest<HTMLButtonElement>('[data-kind]');
  if (!btn) return;
  kind = (btn.dataset.kind || null) as Kind | null;
  await run();
  kinds.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
});

results.addEventListener('click', async (e) => {
  const btn = (e.target as Element).closest<HTMLButtonElement>('[data-more]');
  if (!btn) return;
  const k = btn.dataset.more as Kind;
  const from = shown[k];
  shown[k] += 48;
  const at = [...results.querySelectorAll('section')].indexOf(btn.closest('section')!);
  await run();
  // The keyboard carries on from the first new row.
  results.querySelectorAll('section')[at]?.querySelectorAll<HTMLElement>('li a')[from]?.focus({ preventScroll: true });
});

requestBtn.addEventListener('click', () => ask(input.value.trim(), requestBtn, requestStatus));
again.addEventListener('click', () => run());
addEventListener('online', () => failed && run());

input.value = (new URLSearchParams(location.search).get('q') ?? '').slice(0, input.maxLength > 0 ? input.maxLength : 100);
run();
let timer = 0;
input.addEventListener('input', () => {
  shown = { ...FIRST };
  clearTimeout(timer);
  timer = window.setTimeout(run, 150);
});
input.form?.addEventListener('submit', (e) => {
  e.preventDefault();
  clearTimeout(timer);
  run();
  // Puts the phone keyboard away so that the results show.
  if (matchMedia('(pointer: coarse)').matches) input.blur();
});
