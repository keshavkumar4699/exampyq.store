// Runs on every page. Page-specific code is loaded only where it is needed.
import { busy, cfg, s } from './config.ts';
import { cachedMe, onMe, refreshMe, type Me } from './me.ts';
import { go, watchLinks } from './nav.ts';
import { offline, onceOnline, sayOffline, watchConnection } from './net.ts';
import { KEYS, loadText, saveText } from './store.ts';
import { flash, showFlash, toast } from './toast.ts';

/**
 * Loads a page's code. When that fails the page says so instead of doing
 * nothing: either the connection dropped, or the site was updated since this
 * page was opened and the old file is gone.
 */
async function part<T>(get: () => Promise<T>): Promise<T | null> {
  try {
    return await get();
  } catch {
    if (offline()) {
      sayOffline();
      onceOnline(() => location.reload());
    } else toast({ id: 'part', state: 'problem', text: s('common.updated'), action: { label: s('common.reload'), run: () => location.reload() }, stay: true });
    return null;
  }
}

// Dialogs close with their button, Escape, or a press on the dark area around
// them. A press that starts inside (selecting text) and ends outside does not count.
let pressed: EventTarget | null = null;
addEventListener('pointerdown', (e) => (pressed = e.target), { capture: true, passive: true });
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('click', (e) => {
    if ((e.target === d && pressed === d) || (e.target as Element).closest('[data-close]')) d.close();
  });
}

// Language: a sheet with all nine, and one friendly offer to people whose
// phone uses another of our languages. Nobody is ever sent there on their own.
const langSheet = document.getElementById('lang-sheet') as HTMLDialogElement | null;
document.querySelectorAll('[data-open-lang]').forEach((b) => b.addEventListener('click', () => langSheet?.showModal()));
document.querySelectorAll<HTMLAnchorElement>('[data-set-lang]').forEach((a) =>
  a.addEventListener('click', () => choose(a.dataset.setLang!)),
);

function choose(lang: string) {
  saveText(KEYS.lang, lang);
  saveText(KEYS.offer, null);
  if (lang !== cfg.lang) flash('done', 'lang.changed');
}

function offerLanguage() {
  if (document.querySelector('dialog[open]')) return void setTimeout(offerLanguage, 1_500);
  const saved = loadText(KEYS.lang);
  const theirs = (navigator.languages ?? [navigator.language]).map((l) => l.slice(0, 2).toLowerCase());
  if (saved ? saved === cfg.lang : theirs.includes(cfg.lang)) return;
  const link = [saved, ...theirs].map((l) => l && langSheet?.querySelector<HTMLAnchorElement>(`[data-set-lang="${CSS.escape(l)}"][data-offer]`)).find(Boolean);
  if (!link) return;
  const lang = link.dataset.setLang!;
  if (loadText(KEYS.offer) === lang) return;
  toast({
    id: 'lang',
    state: 'waiting',
    text: link.dataset.offer!,
    lang,
    stay: true,
    action: { label: link.dataset.offerGo!, run: () => (choose(lang), go(link.href)) },
    onClose: () => saveText(KEYS.offer, lang),
  });
}

// The header gets a rule under it once the page scrolls beneath it.
const header = document.querySelector('[data-header]');
const strip = document.querySelector('[data-strip]');
if (header && strip) {
  new IntersectionObserver(([entry]) => header.toggleAttribute('data-stuck', !entry.isIntersecting), { rootMargin: '-96px 0px 0px' }).observe(strip);
}

// On phones the category you are in may be off to the right: bring it into view.
const pills = strip?.querySelector('ul');
const here = strip?.querySelector('[aria-current]')?.getBoundingClientRect();
if (pills && here && here.right > innerWidth) pills.scrollLeft = here.left - (innerWidth - here.width) / 2;

// Opening a bundle: the cover you clicked grows into the cover on its page.
let clicked: Element | null = null;
document.addEventListener('click', (e) => {
  const href = (e.target as Element).closest('a')?.getAttribute('href');
  clicked = href ? document.querySelector(`[data-cover-for="${CSS.escape(href)}"]`) : null;
});
addEventListener('pageswap', () => clicked && ((clicked as HTMLElement).style.viewTransitionName = 'cover'));
addEventListener('pageshow', () => clicked && ((clicked as HTMLElement).style.viewTransitionName = ''));

const themeToggle = document.querySelector<HTMLInputElement>('[data-theme-toggle]');
if (themeToggle) {
  themeToggle.checked = document.documentElement.classList.contains('dark');
  themeToggle.addEventListener('change', () => {
    document.documentElement.classList.toggle('dark', themeToggle.checked);
    saveText(KEYS.theme, themeToggle.checked ? 'dark' : 'light');
  });
}

function renderAccount(me: Me) {
  const label = document.querySelector('[data-account-label]');
  if (!label) return;
  label.classList.toggle('with-initial', !!me.user);
  if (!me.user) {
    label.textContent = s('nav.sign_in');
    return;
  }
  const dot = document.createElement('span');
  dot.className = 'grid max-[350px]:hidden place-items-center size-6 shrink-0 rounded-full bg-on-solid text-solid text-[13px] font-bold';
  dot.setAttribute('aria-hidden', 'true');
  dot.textContent = ([...(me.user.name || me.user.email).trim()][0] ?? '?').toUpperCase();
  const text = document.createElement('span');
  text.className = 'truncate leading-normal';
  text.textContent = s('nav.library');
  label.replaceChildren(dot, text);
}

// Buy buttons become "Open in library" for owned bundles; paper pages unlock their files.
function renderOwnership(me: Me) {
  const owned = new Set(me.owned);
  document.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((btn) => {
    const has = owned.has(btn.dataset.buy!);
    if (has === !!btn.dataset.owned) return;
    btn.dataset.owned = has ? '1' : '';
    btn.dataset.label ??= btn.textContent ?? '';
    btn.textContent = has ? s('bundle.owned') : btn.dataset.label;
    btn.classList.toggle('btn-buy', !has);
    btn.classList.toggle('btn-line', has);
  });
  // The price and the "unlock" words make way for "You own this bundle".
  document.querySelectorAll<HTMLElement>('[data-if-owned]').forEach((el) => (el.hidden = !owned.has(el.dataset.ifOwned!)));
  document.querySelectorAll<HTMLElement>('[data-unless-owned]').forEach((el) => (el.hidden = owned.has(el.dataset.unlessOwned!)));
  document.querySelectorAll<HTMLElement>('[data-file]').forEach((row) => {
    const has = owned.has(row.dataset.bundle!);
    row.querySelector('[data-locked]')?.toggleAttribute('hidden', has);
    row.querySelector('[data-unlocked]')?.toggleAttribute('hidden', !has);
  });
}

onMe((me) => {
  renderAccount(me);
  renderOwnership(me);
});

// Ask the server only when we think someone is signed in and the page shows
// ownership, so anonymous visits never touch the Worker.
if (cachedMe().user && document.querySelector('[data-buy], [data-file]')) refreshMe();

document.addEventListener('click', async (e) => {
  const buy = (e.target as Element).closest<HTMLButtonElement>('[data-buy]');
  if (!buy) return;
  if (buy.dataset.owned) return go(`${cfg.library}#${buy.dataset.buy}`);
  // On a slow connection the payment code takes a moment to arrive.
  busy(buy, true);
  const pay = await part(() => import('./pay.ts'));
  busy(buy, false);
  pay?.openPay({ id: buy.dataset.buy!, title: buy.dataset.title!, price: buy.dataset.price! });
});

// The payment code follows by itself, so that Buy answers at once, even when
// the connection has dropped by then.
if (document.querySelector('[data-buy]')) setTimeout(() => import('./pay.ts').catch(() => {}), 2_000);

watchLinks();
watchConnection();
showFlash();
setTimeout(offerLanguage, 1_500);

const has = (selector: string) => document.querySelector(selector) !== null;
if (has('[data-search-box]')) part(() => import('./search-box.ts'));
if (has('[data-search-results]')) part(() => import('./search-page.ts'));
else if (has('[data-request-paper]')) part(() => import('./request.ts'));
if (has('[data-library-list]')) part(() => import('./library.ts'));
if (has('[data-reader-pages]')) part(() => import('./reader.ts'));
if (has('[data-account-body]')) part(() => import('./account.ts'));
if (has('[data-continue]')) part(() => import('./home.ts'));
if (has('[data-carousel]')) part(() => import('./carousel.ts'));
if (has('[data-not-found]')) part(() => import('./not-found.ts'));
