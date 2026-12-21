// /library/read/?f=<file id>: renders a paid PDF page by page with pdf.js,
// with the reader's email shown faintly over every page.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { cfg, lp, s, setStatus } from './config.ts';
import { loadLibraryIndex } from './library-index.ts';
import { cachedMe } from './me.ts';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const status = document.getElementById('reader-status');
const pages = document.querySelector('[data-reader-pages]') as HTMLElement;
const title = document.querySelector('[data-reader-title]') as HTMLElement;
const openPdf = document.querySelector('[data-open-pdf]') as HTMLAnchorElement;

const fileId = new URLSearchParams(location.search).get('f') ?? '';
const fileUrl = `/api/files/${fileId.split('/').map(encodeURIComponent).join('/')}`;

async function showTitle() {
  const [exam, stage, slug, typeLang] = fileId.split('/');
  const index = await loadLibraryIndex().catch(() => null);
  const b = index?.[`${exam}/${stage}`];
  const sitting = b?.s.find((x) => x.slug === slug);
  const file = sitting?.files.find((f) => f.id === fileId);
  if (b && sitting && file) {
    title.textContent = `${b.n[cfg.lang] ?? b.n.en} · ${sitting.year}${sitting.label ? ` · ${sitting.label}` : ''} · ${s(`type.${file.type}`)}`;
    document.title = `${title.textContent} | ExamPYQ`;
  } else if (typeLang) {
    title.textContent = fileId;
  }
}

function watermark(text: string): HTMLElement {
  const el = document.createElement('div');
  el.className = 'pointer-events-none absolute inset-0 overflow-hidden';
  el.setAttribute('aria-hidden', 'true');
  const rows = Array.from({ length: 6 }, () => `<p style="white-space:nowrap;transform:rotate(-24deg);opacity:.08;font-size:18px;margin:72px -40px;color:#000">${(text + '   ').repeat(6)}</p>`);
  el.innerHTML = rows.join('');
  return el;
}

async function main() {
  if (!/^[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+$/.test(fileId)) {
    return setStatus(status, 'problem', s('reader.not_found'));
  }
  showTitle();
  setStatus(status, 'working', s('reader.fetching'));
  const res = await fetch(fileUrl, { credentials: 'same-origin' }).catch(() => null);
  if (!res) return setStatus(status, 'problem', s('pay.error'));
  if (res.status === 401) {
    setStatus(status, 'waiting', s('library.sign_in'));
    location.href = cfg.library;
    return;
  }
  if (res.status === 403) {
    const [exam, stage] = fileId.split('/');
    setStatus(status, 'problem', s('reader.no_access'));
    const a = document.createElement('a');
    a.className = 'btn btn-primary mt-3';
    a.href = lp(`/${exam}/${stage}/`);
    a.textContent = s('bundle.label');
    pages.append(a);
    return;
  }
  if (!res.ok) return setStatus(status, 'problem', s('reader.not_found'));

  openPdf.href = fileUrl;
  openPdf.hidden = false;
  const data = new Uint8Array(await res.arrayBuffer());
  const doc = await pdfjs.getDocument({ data }).promise;
  setStatus(status, 'done', s('reader.ready', { n: doc.numPages }));

  const email = cachedMe().user?.email ?? 'exampyq.store';
  const width = Math.min(900, pages.clientWidth || 900);
  const ratio = Math.min(window.devicePixelRatio || 1, 2);

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const holder = entry.target as HTMLElement;
        observer.unobserve(holder);
        renderPage(Number(holder.dataset.page), holder);
      }
    },
    { rootMargin: '800px 0px' },
  );

  async function renderPage(n: number, holder: HTMLElement) {
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: (width / base.width) * ratio });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.style.width = '100%';
    canvas.style.height = 'auto';
    canvas.className = 'block bg-white';
    holder.replaceChildren(canvas, watermark(email));
    await page.render({ canvas, viewport }).promise;
  }

  const first = await doc.getPage(1);
  const v = first.getViewport({ scale: 1 });
  const aspect = v.height / v.width;
  for (let n = 1; n <= doc.numPages; n++) {
    const holder = document.createElement('div');
    holder.className = 'relative w-full card overflow-hidden bg-white';
    holder.style.maxWidth = `${width}px`;
    holder.style.aspectRatio = `1 / ${aspect}`;
    holder.dataset.page = String(n);
    holder.setAttribute('aria-label', s('reader.page', { n, total: doc.numPages }));
    pages.append(holder);
    observer.observe(holder);
  }
  pages.addEventListener('contextmenu', (e) => e.preventDefault());
}

main().catch(() => setStatus(status, 'problem', s('pay.error')));
