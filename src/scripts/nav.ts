// Between a click and the next page: a bar at the top, a word when it takes
// long, and links that wait while the phone is offline.
import { s } from './config.ts';
import { offline, reachable } from './net.ts';
import { dismiss, toast } from './toast.ts';

const bar = document.getElementById('loading-bar');
let timers: number[] = [];
let waitingFor = '';

function stop() {
  timers.forEach(clearTimeout);
  timers = [];
  waitingFor = '';
  if (bar) bar.hidden = true;
  dismiss('nav');
}

function start(url: string) {
  stop();
  timers = [
    // Most pages are already here by then, so nothing flickers.
    window.setTimeout(() => bar && (bar.hidden = false), 150),
    window.setTimeout(() => toast({ id: 'nav', state: 'working', text: s('net.slow'), stay: true }), 5_000),
    window.setTimeout(() => {
      toast({ id: 'nav', state: 'problem', text: s('net.stuck'), action: { label: s('common.retry'), run: () => go(url) }, stay: true });
    }, 15_000),
  ];
}

/** Open a page of ours, with the bar at the top. */
export function go(url: string) {
  start(url);
  location.href = url;
}

/** Offline: stay on this page, say so, and open the link when the connection is back. */
async function hold(url: string) {
  if (await reachable()) return go(url);
  toast({ id: 'nav', state: 'waiting', text: s('net.link'), stay: true });
  waitingFor = url;
}

const isFile = (url: URL) => /\.pdf$/i.test(url.pathname) || url.pathname.startsWith('/api/');

export function watchLinks() {
  document.addEventListener('click', (e) => {
    const a = (e.target as Element).closest?.<HTMLAnchorElement>('a[href]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin) {
      // Books, courses … open beside this page: say where they are going.
      if (a.target === '_blank' && /^https?:$/.test(url.protocol)) toast({ id: 'out', state: 'done', text: s('net.other_site', { site: url.hostname.replace(/^www\./, '') }) });
      return;
    }
    // Files that were put together on this page (blob:) speak for themselves.
    if ('quiet' in a.dataset) return;
    if (a.hasAttribute('download') && !offline()) return toast({ id: 'download', state: 'done', text: s('common.download_started') });
    if ((a.target && a.target !== '_self') || isFile(url)) return;
    // A link to a place on this same page.
    if (url.hash && url.pathname === location.pathname && url.search === location.search) return;
    if (offline()) {
      e.preventDefault();
      hold(a.href);
    } else start(a.href);
  });
  document.addEventListener('submit', (e) => {
    const form = e.target as HTMLFormElement;
    if (e.defaultPrevented || form.method !== 'get') return;
    const url = new URL(form.action);
    url.search = new URLSearchParams(new FormData(form) as never).toString();
    if (offline()) {
      e.preventDefault();
      hold(url.href);
    } else start(url.href);
  });
  addEventListener('online', () => waitingFor && go(waitingFor));
  // Escape stops a page from loading, and Back can bring this page back as it was.
  addEventListener('keydown', (e) => e.key === 'Escape' && timers.length && stop());
  addEventListener('pagehide', stop);
  addEventListener('pageshow', stop);
}
