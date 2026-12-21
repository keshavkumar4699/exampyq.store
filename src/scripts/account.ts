// /account/: email, interface language, theme, purchases, sign out.
import { api } from './api.ts';
import { signIn, signOut } from './auth.ts';
import { cfg, escapeHtml, s, setStatus } from './config.ts';
import { loadLibraryIndex } from './library-index.ts';
import { refreshMe, type Me } from './me.ts';

const status = document.getElementById('account-status');
const body = document.querySelector('[data-account-body]') as HTMLElement;
const signinBox = document.querySelector('[data-account-signin]') as HTMLElement;

async function render(me: Me) {
  if (!me.user) {
    setStatus(status, 'waiting', s('library.sign_in'));
    signinBox.hidden = false;
    try {
      await signIn(signinBox.querySelector('[data-gsi-button]'));
      signinBox.hidden = true;
      return render(await refreshMe());
    } catch (e) {
      setStatus(status, 'problem', (e as Error).message);
    }
    return;
  }
  setStatus(status, 'done', s('auth.signed_in', { name: me.user.name || me.user.email }));
  body.hidden = false;
  body.querySelector('[data-account-email]')!.textContent = me.user.email;
  const index = await loadLibraryIndex().catch(() => ({}) as Record<string, any>);
  const fmt = (ms: number) => new Intl.DateTimeFormat(`${cfg.lang}-IN`, { dateStyle: 'medium' }).format(new Date(ms));
  body.querySelector('[data-account-purchases]')!.innerHTML = (me.orders ?? [])
    .map((o) => `<li class="flex flex-wrap justify-between gap-x-4 gap-y-1"><span class="font-semibold">${escapeHtml(index[o.bundle_id]?.n?.[cfg.lang] ?? index[o.bundle_id]?.n?.en ?? o.bundle_id)}</span><span class="text-ink-2">₹${o.amount_paise / 100} · ${fmt(o.paid_at)}</span></li>`)
    .join('') || `<li class="text-ink-2">${escapeHtml(s('library.empty'))}</li>`;
}

const select = document.querySelector('[data-account-lang]') as HTMLSelectElement;
select.addEventListener('change', async () => {
  const lang = select.value;
  setStatus(status, 'working', s('common.loading'));
  try {
    localStorage.setItem('epq.lang', lang);
  } catch {}
  await api('/api/profile', { method: 'PUT', body: { lang } });
  location.href = lang === 'en' ? '/account/' : `/${lang}/account/`;
});

const saved = (() => {
  try {
    return localStorage.getItem('epq.theme') ?? 'system';
  } catch {
    return 'system';
  }
})();
for (const radio of document.querySelectorAll<HTMLInputElement>('[data-theme-choice]')) {
  radio.checked = radio.value === saved;
  radio.addEventListener('change', () => {
    const dark = radio.value === 'dark' || (radio.value === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    try {
      if (radio.value === 'system') localStorage.removeItem('epq.theme');
      else localStorage.setItem('epq.theme', radio.value);
    } catch {}
    setStatus(status, 'done', s('account.saved'));
  });
}

document.querySelector('[data-sign-out]')!.addEventListener('click', async () => {
  setStatus(status, 'working', s('common.loading'));
  await signOut();
  setStatus(status, 'done', s('auth.signed_out'));
  body.hidden = true;
  location.href = cfg.home;
});

setStatus(status, 'working', s('common.loading'));
refreshMe().then(render);
