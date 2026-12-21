// /search/?q= : results grouped into exams, bundles and free previews.
import { displayName, search, type Hit, type IndexEntry } from '../lib/search.ts';
import { api } from './api.ts';
import { cfg, escapeHtml, lp, s, setStatus } from './config.ts';
import { loadIndex } from './search-index.ts';

const input = document.getElementById('search-q') as HTMLInputElement;
const status = document.getElementById('search-status');
const results = document.querySelector('[data-search-results]') as HTMLElement;
const requestBox = document.querySelector('[data-search-request]') as HTMLElement;
const requestBtn = requestBox.querySelector('button') as HTMLButtonElement;

const years = (e: IndexEntry) => (e.y ? (e.y[0] === e.y[1] ? `${e.y[0]}` : `${e.y[0]}–${e.y[1]}`) : '');

function card(h: Hit): string {
  const e = h.entry;
  const name = escapeHtml(displayName(e, cfg.lang));
  let sub = '';
  if (e.k === 'exam') sub = [years(e), e.c ? `${e.c}` : ''].filter(Boolean).join(' · ');
  if (e.k === 'bundle') sub = e.l ? [years(e), s('bundle.papers', { n: e.c ?? 0 })].join(' · ') : s('bundle.coming_soon');
  if (e.k === 'paper') sub = s('bundle.first_free');
  const tag = e.k === 'bundle' ? `<span class="tag mb-1">${escapeHtml(s('bundle.label'))}</span>` : e.k === 'paper' ? `<span class="tag tag-free mb-1">${escapeHtml(s('common.free'))}</span>` : '';
  return `<li class="enter"><a href="${escapeHtml(lp(e.u))}" class="card p-4 flex flex-col gap-1 h-full">${tag}<span class="font-semibold">${name}</span><span class="text-[13px] text-ink-2">${escapeHtml(sub)}</span></a></li>`;
}

function section(title: string, hits: Hit[]): string {
  if (!hits.length) return '';
  return `<section><h2 class="text-[17px] font-semibold mb-2">${escapeHtml(title)}</h2><ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">${hits.map(card).join('')}</ul></section>`;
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
    return setStatus(status, 'waiting', s('search.prompt'));
  }
  setStatus(status, 'working', s('search.looking', { q }));
  let index;
  try {
    index = await loadIndex();
  } catch {
    return setStatus(status, 'problem', s('pay.error'));
  }
  const hits = search(index, q, 40);
  const exams = hits.filter((h) => h.entry.k === 'exam');
  const bundles = hits.filter((h) => h.entry.k === 'bundle');
  const papers = hits.filter((h) => h.entry.k === 'paper').slice(0, 12);
  results.innerHTML = section(s('search.exams'), exams) + section(s('search.bundles'), bundles) + section(s('search.papers'), papers);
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
    setStatus(status, 'done', s('search.found_exam', { exam: displayName(exam, cfg.lang), bundles: examBundles.length, from: exam.y[0], to: exam.y[1] }));
  } else {
    setStatus(status, 'done', s('search.found', { n: hits.length, q }));
  }
}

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
