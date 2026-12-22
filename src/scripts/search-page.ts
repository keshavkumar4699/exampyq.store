// /search/?q= : matching exams, bundles as products, then single papers.
import { bundleCover, thumb } from '../lib/cover.ts';
import { displayName, search, skinOf, type Hit, type IndexEntry, type Kind, type SearchIndex } from '../lib/search.ts';
import { tie } from '../i18n/fill.ts';
import { cfg, escapeHtml, lp, nameIn, s, setStatus, span } from './config.ts';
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

const LABEL: Record<Kind, string> = { exam: 'search.exams', bundle: 'search.bundles', paper: 'spec.papers' };
const FIRST: Record<Kind, number> = { exam: 6, bundle: 12, paper: 12 };
let shown = { ...FIRST };
let kind: Kind | null = null; // the chosen filter; null shows everything
let failed = false;

const nameOf = (e: IndexEntry) => escapeHtml(displayName(e, cfg.lang));
const hrefOf = (e: IndexEntry) => escapeHtml(lp(e.u));

function examRow(index: SearchIndex, e: IndexEntry, syllabus: boolean): string {
  const n = index.entries.filter((x) => x.k === 'bundle' && x.e === e.id).length;
  const sub = syllabus ? s('exam.syllabus') : [s('exam.bundle_count', { n }), span(e.y)].filter(Boolean).join(' · ');
  const href = syllabus ? escapeHtml(lp(`${e.u}syllabus/`)) : hrefOf(e);
  return `<li><a href="${href}" class="card card-link flex items-center gap-4 p-3 h-full">${thumb(e.s!)}<span class="flex-1 min-w-0 leading-snug"><span class="display display-sm block">${nameOf(e)}</span><span class="block mt-1 text-[15px] text-ink-2">${escapeHtml(sub)}</span></span>${syllabus ? `<span class="free">${escapeHtml(s('common.free'))}</span>` : ''}</a></li>`;
}

/** Same markup as src/components/ProductCard.astro. */
function bundleCard(index: SearchIndex, e: IndexEntry): string {
  const exam = index.entries.find((x) => x.k === 'exam' && x.id === e.e)!;
  const sub = e.l ? `${escapeHtml(span(e.y))}<span class="hidden sm:inline"> · ${escapeHtml(s('bundle.papers', { n: e.c ?? 0 }))}</span>` : escapeHtml(s('bundle.coming_soon'));
  return `<li><article class="card card-link pile flex flex-col h-full"><div class="border-b" data-cover-for="${hrefOf(e)}">${bundleCover(e.s!, displayName(exam, cfg.lang), nameIn(e.t!))}</div><div class="p-3 sm:p-4 flex-1"><h3 class="display display-sm"><a class="stretch" href="${hrefOf(e)}">${tie(nameOf(e))}</a></h3></div><div class="px-3 sm:px-4 py-3 border-t flex max-sm:flex-col sm:flex-wrap sm:items-center justify-between gap-x-3 gap-y-1"><span class="price w-fit">₹${escapeHtml(e.r!)}</span><span class="text-[15px] text-ink-2">${sub}</span></div></article></li>`;
}

function paperRow(index: SearchIndex, e: IndexEntry): string {
  return `<li><a href="${hrefOf(e)}" class="row-link flex items-center gap-4 p-3 sm:px-4">${thumb(skinOf(index, e)!)}<span class="flex-1 min-w-0 font-semibold">${nameOf(e)}</span>${e.f ? `<span class="label hidden sm:inline-flex">${escapeHtml(freeNote(e))}</span>` : ''}</a></li>`;
}

function section(k: Kind, index: SearchIndex, hits: Hit[], syllabus: boolean): string {
  if (!hits.length || (kind && kind !== k)) return '';
  const [row, list] = {
    exam: [examRow, 'grid gap-3 sm:gap-5 sm:grid-cols-2 lg:grid-cols-3'],
    bundle: [bundleCard, 'grid gap-3 sm:gap-5 grid-cols-2 md:grid-cols-3 xl:grid-cols-4'],
    paper: [paperRow, 'card rows'],
  }[k] as [typeof examRow, string];
  const more = hits.length - shown[k];
  return `<section class="mb-10"><h2 class="display display-md mb-4">${escapeHtml(s(LABEL[k]))}</h2><ul class="${list}">${hits.slice(0, shown[k]).map((h) => row(index, h.entry, syllabus)).join('')}</ul>${more > 0 ? `<button type="button" class="btn btn-line mt-5" data-more="${k}">${escapeHtml(s('common.show_more', { n: more }))}</button>` : ''}</section>`;
}

/** All · Bundles 2 · Exams 1 … shown when there is more than one kind of result. */
function filters(groups: Array<[Kind, Hit[]]>) {
  const found = groups.filter(([, hits]) => hits.length);
  if (!found.some(([k]) => k === kind)) kind = null;
  kinds.hidden = found.length < 2;
  const option = (k: Kind | null, label: string, n = 0) =>
    `<button type="button" class="option" data-kind="${k ?? ''}" aria-pressed="${k === kind}"><span class="bubble" aria-hidden="true"></span>${escapeHtml(label)}${n ? `<span class="tabular-nums">${n}</span>` : ''}</button>`;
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
  const { hits, exact, syllabus } = search(index, q);
  const of = (k: Kind) => hits.filter((h) => h.entry.k === k);
  const groups: Array<[Kind, Hit[]]> = [['exam', of('exam')], ['bundle', of('bundle')], ['paper', of('paper')]];
  filters(groups);
  // Slide in only when results first appear, not on every letter typed.
  results.classList.toggle('enter', !results.firstChild);
  results.innerHTML = groups.map(([k, list]) => section(k, index, list, syllabus)).join('');
  browse.hidden = hits.length > 0;

  requestBox.hidden = exact && hits.length > 0;
  requestBtn.disabled = hasAsked(q);
  setStatus(requestStatus, 'done', hasAsked(q) ? s('search.asked') : '');

  if (!hits.length) return setStatus(status, 'waiting', s('search.none', { q }));
  if (!exact) return setStatus(status, 'waiting', s('search.closest', { q }));
  const top = hits[0].entry;
  const exam = index.entries.find((x) => x.k === 'exam' && x.id === (top.k === 'exam' ? top.id : top.e));
  const live = index.entries.filter((x) => x.k === 'bundle' && x.e === exam?.id && x.l).length;
  if (exam?.y && live && of('exam').length === 1) setStatus(status, 'done', s('search.found_exam', { exam: displayName(exam, cfg.lang), n: live, years: span(exam.y) }));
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
