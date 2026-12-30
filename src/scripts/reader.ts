// /library/read/?f=<file id>: a paid paper, page by page, with the reader's
// email shown faintly over every page.
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { signIn } from './auth.ts';
import { calm, cfg, escapeHtml, lp, s, setStatus } from './config.ts';
import { Refused, download } from './download.ts';
import { filePath } from '../lib/paths.ts';
import { fileTitle, findFile, loadLibraryIndex, readerUrl, sittingTitle } from './library-index.ts';
import { cachedMe, refreshMe, signedOut } from './me.ts';
import { offline, onceOnline } from './net.ts';
import { RenderingCancelledException, openPdf } from './pdf.ts';
import { placeOf, savePlace } from './reading.ts';
import { play } from './sound.ts';
import { toast } from './toast.ts';

const $ = <T extends HTMLElement = HTMLElement>(name: string) => document.querySelector(`[data-reader-${name}]`) as T;
const status = document.getElementById('reader-status');
const pages = $('pages');
const title = $('title');
const progress = $('progress');
const size = $('size');
const signinBox = $('signin');
const again = $<HTMLButtonElement>('again');
const seeBundle = $<HTMLAnchorElement>('bundle');
const next = $('next');
const bar = $('bar');
const at = $('at');
const zoomIn = $<HTMLButtonElement>('zoom-in');
const zoomOut = $<HTMLButtonElement>('zoom-out');
const openLink = document.querySelector('[data-open-pdf]') as HTMLAnchorElement;

const fileId = new URLSearchParams(location.search).get('f') ?? '';
const exam = fileId.split('/')[0];
const fileUrl = filePath(fileId.split('/').map(encodeURIComponent).join('/'));

async function showTitle() {
  const index = await loadLibraryIndex().catch(() => null);
  const found = index && findFile(index, fileId);
  if (!found) return;
  const { bundle, sitting, file, older } = found;
  title.textContent = `${sittingTitle(bundle, sitting)} · ${fileTitle(sitting, file)}`;
  document.title = `${title.textContent} | ExamPYQ`;
  // After the last page: the answer key and solutions, then the year before.
  const before = older.flatMap((sit) => sit.files.filter((f) => f.type === file.type && f.lang === file.lang).map((f) => ({ sit, f })))[0];
  const links = [
    ...sitting.files.filter((f) => f.id !== fileId && (f.lang === file.lang || f.type === file.type)).map((f) => ({ sit: sitting, f })),
    ...(before ? [before] : []),
  ].slice(0, 4);
  next.querySelector('ul')!.innerHTML = links
    .map(({ sit, f }) => `<li><a class="row-link flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 sm:px-6 py-3.5" href="${escapeHtml(readerUrl(f.id))}"><span class="font-semibold">${escapeHtml(fileTitle(sit, f))}</span><span class="text-ink-2">${escapeHtml(sittingTitle(bundle, sit))}</span></a></li>`)
    .join('');
  next.dataset.ready = links.length ? '1' : '';
}

function showProgress(have: number, total: number) {
  const mb = (bytes: number) => (bytes / 1_048_576).toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const share = total ? have / total : 0;
  progress.hidden = false;
  progress.style.setProperty('--n', String(Math.floor(share * 10)));
  if (total) progress.setAttribute('aria-valuenow', String(Math.round(share * 100)));
  size.textContent = total ? s('reader.size', { done: mb(have), total: mb(total) }) : `${mb(have)} MB`;
}

/** The email as a faint slanted pattern over a page. */
function watermark(text: string): string {
  const width = text.length * 10 + 60;
  const height = Math.round(width * 0.42) + 60;
  const safe = text.replace(/[&<>]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><text x="10" y="${height - 20}" transform="rotate(-22 10 ${height - 20})" font-family="sans-serif" font-size="18" fill="#000" fill-opacity=".08">${safe}</text></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

// Phones run out of memory on huge pictures, so pages are drawn only near the
// screen, are thrown away when they are far from it, and never exceed this many dots.
const MAX_DOTS = 16_000_000;
const WIDEST = 900;
const ZOOMS = [1, 1.5, 2, 3];

interface View {
  n: number;
  el: HTMLElement;
  near: boolean;
  /** The width it was last drawn at, 0 when it is empty. */
  drawn: number;
  task?: RenderTask;
}

function showPages(doc: PDFDocumentProxy, aspect: number, mark: string) {
  const views: View[] = [];
  let zoom = 0;
  const pageWidth = () => Math.floor(Math.min(WIDEST, pages.clientWidth) * ZOOMS[zoom]);
  let width = pageWidth();

  async function draw(view: View) {
    const want = width;
    if (view.drawn === want) return;
    view.task?.cancel();
    view.drawn = want;
    try {
      const page = await doc.getPage(view.n);
      if (!view.near || width !== want) return;
      const base = page.getViewport({ scale: 1 });
      view.el.style.aspectRatio = `${base.width} / ${base.height}`;
      const sharp = (want / base.width) * Math.min(devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: Math.min(sharp, Math.sqrt(MAX_DOTS / (base.width * base.height))) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.className = 'block w-full h-full';
      const task = page.render({ canvas, viewport });
      view.task = task;
      await task.promise;
      const over = document.createElement('div');
      over.className = 'absolute inset-0 pointer-events-none';
      over.style.backgroundImage = mark;
      view.el.replaceChildren(canvas, over);
    } catch (e) {
      if (e instanceof RenderingCancelledException) return;
      view.drawn = 0;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn btn-line absolute top-6 left-1/2 -translate-x-1/2';
      retry.textContent = s('common.retry');
      retry.addEventListener('click', () => (retry.remove(), draw(view)));
      view.el.replaceChildren(retry);
    }
  }

  function forget(view: View) {
    view.task?.cancel();
    view.drawn = 0;
    const canvas = view.el.querySelector('canvas');
    // Safari keeps the memory until the size is zero.
    if (canvas) canvas.width = canvas.height = 0;
    view.el.replaceChildren();
  }

  const nearby = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const view = views[Number((entry.target as HTMLElement).dataset.page) - 1];
        view.near = entry.isIntersecting;
        if (view.near) draw(view);
        else if (view.drawn) forget(view);
      }
    },
    { rootMargin: '120% 0px' },
  );

  // The page that crosses the middle of the screen is the one being read.
  let current = 1;
  const middle = new IntersectionObserver(
    (entries) => {
      const entry = entries.findLast((x) => x.isIntersecting);
      if (!entry) return;
      current = Number((entry.target as HTMLElement).dataset.page);
      at.textContent = s('reader.page', { n: current, total: doc.numPages });
      savePlace(fileId, current, doc.numPages);
    },
    { rootMargin: '-45% 0px -54% 0px' },
  );

  function layout() {
    width = pageWidth();
    for (const v of views) v.el.style.width = `${width}px`;
    for (const v of views) if (v.near) draw(v);
  }

  /** Changes the size and stays on the same spot of the same page. */
  function setZoom(to: number) {
    const el = views[current - 1].el;
    const spot = (innerHeight / 2 - el.getBoundingClientRect().top) / el.offsetHeight;
    zoom = Math.max(0, Math.min(ZOOMS.length - 1, to));
    layout();
    scrollBy({ top: el.getBoundingClientRect().top + spot * el.offsetHeight - innerHeight / 2, behavior: 'instant' });
    pages.scrollLeft = (pages.scrollWidth - pages.clientWidth) / 2;
    zoomOut.disabled = zoom === 0;
    zoomIn.disabled = zoom === ZOOMS.length - 1;
  }

  for (let n = 1; n <= doc.numPages; n++) {
    const el = document.createElement('div');
    el.className = 'relative shrink-0 card bg-white!';
    el.style.width = `${width}px`;
    el.style.aspectRatio = `1 / ${aspect}`;
    el.dataset.page = String(n);
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', s('reader.page', { n, total: doc.numPages }));
    views.push({ n, el, near: false, drawn: 0 });
    pages.append(el);
  }
  const saved = placeOf(fileId);
  const goTo = (n: number, smooth = false) => views[n - 1].el.scrollIntoView({ block: 'start', behavior: smooth && !calm() ? 'smooth' : 'instant' });
  if (saved && saved.page > 1 && saved.page <= doc.numPages) {
    goTo(saved.page);
    toast({ state: 'done', text: s('reader.resumed', { n: saved.page }), action: { label: s('reader.start_over'), run: () => scrollTo({ top: 0, behavior: calm() ? 'instant' : 'smooth' }) } });
  }
  for (const v of views) {
    nearby.observe(v.el);
    middle.observe(v.el);
  }

  bar.hidden = false;
  at.textContent = s('reader.page', { n: 1, total: doc.numPages });
  zoomOut.disabled = true;
  zoomIn.addEventListener('click', () => setZoom(zoom + 1));
  zoomOut.addEventListener('click', () => setZoom(zoom - 1));
  if (next.dataset.ready) next.hidden = false;
  pages.addEventListener('contextmenu', (e) => e.preventDefault());

  // Turning the phone changes the width: draw the pages again at the new size.
  let timer = 0;
  new ResizeObserver(() => {
    clearTimeout(timer);
    timer = window.setTimeout(() => pageWidth() !== width && layout(), 150);
  }).observe(pages);
}

function problem(text: string, retry = true) {
  progress.hidden = true;
  setStatus(status, 'problem', text);
  again.hidden = !retry;
}

async function askToSignIn() {
  signedOut();
  progress.hidden = true;
  setStatus(status, 'waiting', s('reader.sign_in'));
  signinBox.hidden = false;
  try {
    await signIn(signinBox.querySelector('[data-gsi-button]'));
    signinBox.hidden = true;
    open();
  } catch (e) {
    problem((e as Error).message);
  }
}

async function open() {
  again.hidden = true;
  signinBox.hidden = true;
  if (!/^[a-z0-9-]+(\/[a-z0-9-]+){3}$/.test(fileId)) return problem(s('reader.not_found'), false);
  setStatus(status, 'working', s('reader.fetching'));
  const titled = showTitle();
  let data: Uint8Array;
  try {
    data = await download(fileUrl, {
      started: () => {
        openLink.href = `${fileUrl}?save=1`;
        openLink.hidden = false;
        setStatus(status, 'working', s('reader.fetching'));
      },
      progress: ({ have, total }) => showProgress(have, total),
      waiting: () => setStatus(status, 'waiting', s('net.offline')),
    });
  } catch (e) {
    const code = e instanceof Refused ? e.status : 0;
    if (code === 401) return askToSignIn();
    if (code === 403) {
      seeBundle.href = lp(`/${exam}/`);
      seeBundle.hidden = false;
      return problem(s('reader.no_access'), false);
    }
    if (code === 429) return problem(s('dl.limit', { email: cfg.supportEmail }), false);
    if (code === 404) return problem(s('reader.missing', { email: cfg.supportEmail }), false);
    if (offline()) {
      onceOnline(open);
      return setStatus(status, 'waiting', s('net.offline'));
    }
    return problem(s('common.error'));
  }

  setStatus(status, 'working', s('reader.opening'));
  try {
    const doc = await openPdf(data);
    const first = (await doc.getPage(1)).getViewport({ scale: 1 });
    // The address of the account that opened it, also when this browser forgot it.
    const email = cachedMe().user?.email ?? (await refreshMe()).me.user?.email ?? 'exampyq.store';
    await titled;
    showPages(doc, first.height / first.width, watermark(email));
    progress.hidden = true;
    setStatus(status, 'done', s('reader.ready', { n: doc.numPages }));
    play('page');
  } catch (e) {
    console.error(e);
    // A damaged file is ours to fix; anything else is a browser that is too old.
    const damaged = ['InvalidPDFException', 'PasswordException', 'FormatError'].includes((e as Error).name);
    problem(damaged ? s('reader.missing', { email: cfg.supportEmail }) : s('reader.cannot_show'), false);
  }
}

again.addEventListener('click', open);
open();
