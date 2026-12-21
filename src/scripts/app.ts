// Runs on every page. Page-specific code is loaded only where it is needed.
import { cfg, s } from './config.ts';
import { cachedMe, onMe, refreshMe, type Me } from './me.ts';

// Header: language sheet, theme toggle, account button.
const langSheet = document.getElementById('lang-sheet') as HTMLDialogElement | null;
document.querySelectorAll('[data-open-lang]').forEach((b) => b.addEventListener('click', () => langSheet?.showModal()));
document.querySelectorAll('dialog').forEach((d) => {
  d.addEventListener('click', (e) => {
    // Close on backdrop click or a [data-close] button.
    if (e.target === d || (e.target as Element).closest('[data-close]')) d.close();
  });
});
document.querySelectorAll<HTMLAnchorElement>('[data-set-lang]').forEach((a) =>
  a.addEventListener('click', () => {
    try {
      localStorage.setItem('epq.lang', a.dataset.setLang!);
    } catch {}
  }),
);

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
    try {
      localStorage.setItem('epq.theme', themeToggle.checked ? 'dark' : 'light');
    } catch {}
  });
}

function renderAccount(me: Me) {
  const label = document.querySelector('[data-account-label]');
  if (!label) return;
  if (me.user) {
    const initial = (me.user.name || me.user.email || '?').trim().charAt(0).toUpperCase();
    label.innerHTML = '';
    const dot = document.createElement('span');
    dot.className = 'grid place-items-center size-6 rounded-full bg-on-solid text-solid text-[13px] font-bold';
    dot.textContent = initial;
    label.append(dot, document.createTextNode(' ' + s('nav.library')));
    label.className = 'inline-flex items-center gap-2 min-w-0';
  } else {
    label.textContent = s('nav.sign_in');
  }
}

// Buy buttons become "Open in library" for owned bundles; paper pages unlock their files.
function renderOwnership(me: Me) {
  const owned = new Set(me.owned);
  document.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((btn) => {
    const has = owned.has(btn.dataset.buy!);
    btn.dataset.owned = has ? '1' : '';
    btn.textContent = has ? s('bundle.owned') : s('bundle.buy', { price: btn.dataset.price! });
    btn.classList.toggle('btn-buy', !has);
    btn.classList.toggle('btn-line', has);
  });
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
  e.preventDefault();
  if (buy.dataset.owned) {
    location.href = cfg.library;
    return;
  }
  const { openPay } = await import('./pay.ts');
  openPay({ id: buy.dataset.buy!, title: buy.dataset.title!, price: buy.dataset.price!, href: buy.dataset.href! });
});

if (document.querySelector('[data-search-box]')) import('./search-box.ts');
if (document.querySelector('[data-search-results]')) import('./search-page.ts');
if (document.querySelector('[data-request-paper]') && !document.querySelector('[data-search-results]')) import('./request.ts');
if (document.querySelector('[data-library-list]')) import('./library.ts');
if (document.querySelector('[data-reader-pages]')) import('./reader.ts');
if (document.querySelector('[data-account-body]')) import('./account.ts');
if (document.querySelector('[data-continue]')) import('./home.ts');
if (document.querySelector('[data-carousel]')) import('./carousel.ts');
