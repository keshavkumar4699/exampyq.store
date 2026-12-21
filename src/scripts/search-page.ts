// /search/?q= : matching exams, bundles as products, then papers with a free preview.
import { bundleCover, thumb } from '../lib/cover.ts';
import { displayName, search, skinOf, type Hit, type IndexEntry, type Kind, type SearchIndex } from '../lib/search.ts';
import { tie } from '../i18n/fill.ts';
import { api } from './api.ts';
import { cfg, escapeHtml, lp, s, setStatus } from './config.ts';
import { loadIndex } from './search-index.ts';

const input = document.getElementById('search-q') as HTMLInputElement;
const status = document.getElementById('search-status');
const kinds = document.querySelector('[data-search-kinds]') as HTMLElement;
const results = document.querySelector('[data-search-results]') as HTMLElement;
const requestBox = document.querySelector('[data-search-request]') as HTMLElement;
const requestBtn = requestBox.querySelector('button') as HTMLButtonElement;
const browse = document.querySelector('[data-search-browse]') as HTMLElement;

const LABEL: Record<Kind, string> = { exam: 'search.exams', bundle: 'search.bundles', paper: 'search.papers' };
const LIMIT: Record<Kind, number> = { exam: 6, bundle: 20, paper: 12 };
let kind: Kind | null = null; // the chosen filter; null shows everything

const years = (e: IndexEntry) => (e.y ? (e.y[0] === e.y[1] ? `${e.y[0]}` : `${e.y[0]}–${e.y[1]}`) : '');
const nameOf = (e: IndexEntry) => escapeHtml(displayName(e, cfg.lang));
const hrefOf = (e: IndexEntry) => escapeHtml(lp(e.u));

function examRow(index: SearchIndex, e: IndexEntry): string {
  const n = index.entries.filter((x) => x.k === 'bundle' && x.e === e.id).length;
  const sub = [s('exam.bundle_count', { n }), years(e)].filter(Boolean).join(' · ');
  return `<li><a href="${hrefOf(e)}" class="card card-link flex items-center gap-4 p-3 h-full">${thumb(e.s!)}<span class="min-w-0 leading-snug"><span class="display display-sm block">${nameOf(e)}</span><span class="block mt-1 text-[15px] text-ink-2">${escapeHtml(sub)}</span></span></a></li>`;
}

/** Same markup as src/components/ProductCard.astro. */
function bundleCard(index: SearchIndex, e: IndexEntry): string {
  const exam = index.entries.find((x) => x.k === 'exam' && x.id === e.e)!;
  const sub = e.l ? `${escapeHtml(years(e))}<span class="hidden sm:inline"> · ${escapeHtml(s('bundle.papers', { n: e.c ?? 0 }))}</span>` : escapeHtml(s('bundle.coming_soon'));
  return `<li><article class="card card-link flex flex-col h-full"><div class="border-b" data-cover-for="${hrefOf(e)}">${bundleCover(e.s!, displayName(exam, cfg.lang), e.t![cfg.lang] ?? e.t!.en)}</div><div class="p-3 sm:p-4 flex-1"><h3 class="display display-sm"><a class="stretch" href="${hrefOf(e)}">${tie(nameOf(e))}</a></h3></div><div class="px-3 sm:px-4 py-3 border-t flex max-sm:flex-col sm:items-center justify-between gap-x-3 gap-y-1"><span class="price w-fit">₹${escapeHtml(e.r!)}</span><span class="text-[15px] text-ink-2">${sub}</span></div></article></li>`;
}

function paperRow(index: SearchIndex, e: IndexEntry): string {
  return `<li><a href="${hrefOf(e)}" class="row-link flex items-center gap-4 p-3 sm:px-4">${thumb(skinOf(index, e)!)}<span class="flex-1 min-w-0 font-semibold">${nameOf(e)}</span><span class="label hidden sm:inline-flex">${escapeHtml(s('bundle.first_free'))}</span></a></li>`;
}

function section(k: Kind, index: SearchIndex, hits: Hit[]): string {
  if (!hits.length || (kind && kind !== k)) return '';
  const [row, list] = {
    exam: [examRow, 'grid gap-3 sm:gap-5 sm:grid-cols-2 lg:grid-cols-3'],
    bundle: [bundleCard, 'grid gap-3 sm:gap-5 grid-cols-2 md:grid-cols-3 xl:grid-cols-4'],
    paper: [paperRow, 'card rows'],
  }[k] as [typeof examRow, string];
  return `<section class="mb-10"><h2 class="display display-md mb-4">${escapeHtml(s(LABEL[k]))}</h2><ul class="${list}">${hits.slice(0, LIMIT[k]).map((h) => row(index, h.entry)).join('')}</ul></section>`;
}

/** All · Bundles 2 · Exams 1 … shown when there is more than one kind of result. */
function filters(groups: Array<[Kind, Hit[]]>) {
  const found = groups.filter(([, hits]) => hits.length);
  if (!found.some(([k]) => k === kind)) kind = null;
  kinds.hidden = found.length < 2;
  const pill = (k: Kind | null, label: string, n = 0) =>
    `<button type="button" class="pill" data-kind="${k ?? ''}" aria-pressed="${k === kind}">${escapeHtml(label)}${n ? `<span class="tabular-nums">${n}</span>` : ''}</button>`;
  kinds.innerHTML = pill(null, s('common.all')) + found.map(([k, hits]) => pill(k, s(LABEL[k]), Math.min(hits.length, LIMIT[k]))).join('');
}

async function run(q: string) {
  q = q.trim();
  const url = new URL(location.href);
  if (q) url.searchParams.set('q', q);
  else url.searchParams.delete('q');
  history.replaceState(null, '', url);
  requestBox.hidden = true;
  if (!q) {
    results.innerHTML = '';
    kinds.hidden = true;
    browse.hidden = false;
    return setStatus(status, 'waiting', s('search.prompt'));
  }
  setStatus(status, 'working', s('search.looking', { q }));
  let index: SearchIndex;
  try {
    index = await loadIndex();
  } catch {
    browse.hidden = false;
    return setStatus(status, 'problem', s('pay.error'));
  }
  const hits = search(index, q, 60);
  const of = (k: Kind) => hits.filter((h) => h.entry.k === k);
  const groups: Array<[Kind, Hit[]]> = [['exam', of('exam')], ['bundle', of('bundle')], ['paper', of('paper')]];
  filters(groups);
  // Slide in only when results first appear, not on every letter typed.
  results.classList.toggle('enter', !results.firstChild);
  results.innerHTML = groups.map(([k, list]) => section(k, index, list)).join('');
  browse.hidden = hits.length > 0;
  if (!hits.length) {
    setStatus(status, 'waiting', s('search.none', { q }));
    requestBox.hidden = false;
    requestBtn.disabled = false;
    return;
  }
  const top = hits[0].entry;
  const examId = top.k === 'exam' ? top.id : top.e;
  const exam = examId ? index.entries.find((x) => x.k === 'exam' && x.id === examId) : undefined;
  const examBundles = index.entries.filter((x) => x.k === 'bundle' && x.e === examId && x.l);
  if (exam && exam.y && examBundles.length) {
    setStatus(status, 'done', s('search.found_exam', { exam: displayName(exam, cfg.lang), n: examBundles.length, from: exam.y[0], to: exam.y[1] }));
  } else {
    setStatus(status, 'done', s('search.found', { n: hits.length, q }));
  }
}

kinds.addEventListener('click', (e) => {
  const btn = (e.target as Element).closest<HTMLButtonElement>('[data-kind]');
  if (!btn) return;
  kind = (btn.dataset.kind || null) as Kind | null;
  run(input.value).then(() => kinds.querySelector<HTMLElement>('[aria-pressed=true]')?.focus());
});

requestBtn.addEventListener('click', async () => {
  requestBtn.disabled = true;
  setStatus(status, 'working', s('search.requesting'));
  const res = await api('/api/requests', { method: 'POST', body: { q: input.value.trim(), lang: cfg.lang } });
  if (res.ok) setStatus(status, 'done', s('search.requested'));
  else {
    requestBtn.disabled = false;
    setStatus(status, 'problem', s('pay.error'));
  }
});

const initial = new URLSearchParams(location.search).get('q') ?? '';
input.value = initial;
run(initial);
let timer = 0;
input.addEventListener('input', () => {
  clearTimeout(timer);
  timer = window.setTimeout(() => run(input.value), 150);
});
input.form?.addEventListener('submit', (e) => {
  e.preventDefault();
  run(input.value);
});
