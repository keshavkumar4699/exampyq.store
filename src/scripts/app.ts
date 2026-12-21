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
    dot.className = 'grid place-items-center size-6 rounded-full bg-teal text-on-teal text-[12px] font-semibold';
    dot.textContent = initial;
    label.append(dot, document.createTextNode(' ' + s('nav.library')));
    label.className = 'inline-flex items-center gap-2';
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
    btn.classList.toggle('btn-primary', !has);
    btn.classList.toggle('btn-secondary', has);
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
