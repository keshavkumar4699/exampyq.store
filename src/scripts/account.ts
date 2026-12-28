// /account/: email, interface language, theme, purchases, sign out.
import { api } from './api.ts';
import { signIn, signOut } from './auth.ts';
import { busy, cfg, escapeHtml, nameIn, rupees, s, setStatus } from './config.ts';
import { loadLibraryIndex, type LibraryIndex } from './library-index.ts';
import { cachedMe, onMe, refreshMe, type Me } from './me.ts';
import { go } from './nav.ts';
import { offline, onceOnline } from './net.ts';
import { KEYS, loadText, saveText } from './store.ts';
import { flash } from './toast.ts';

const status = document.getElementById('account-status');
const body = document.querySelector('[data-account-body]') as HTMLElement;
const signinBox = document.querySelector('[data-account-signin]') as HTMLElement;
const again = document.querySelector('[data-account-again]') as HTMLButtonElement;
let leaving = false;

async function askToSignIn() {
  body.hidden = true;
  signinBox.hidden = false;
  setStatus(status, 'waiting', s('account.sign_in'));
  try {
    await signIn(signinBox.querySelector('[data-gsi-button]'));
  } catch (e) {
    if (cachedMe().user) return;
    setStatus(status, 'problem', (e as Error).message);
    again.hidden = false;
  }
}

async function render(me: Me) {
  if (leaving) return;
  again.hidden = true;
  if (!me.user) return askToSignIn();
  signinBox.hidden = true;
  body.hidden = false;
  setStatus(status, 'done', s('auth.signed_in', { name: me.user.name || me.user.email }));
  body.querySelector('[data-account-email]')!.textContent = me.user.email;
  showDevices();
  const index = await loadLibraryIndex().catch(() => ({}) as LibraryIndex);
  const when = new Intl.DateTimeFormat(`${cfg.lang}-IN`, { dateStyle: 'medium' });
  const rows = (me.orders ?? []).map((o) => {
    const name = index[o.bundle_id] ? nameIn(index[o.bundle_id].n) : o.bundle_id;
    return `<li class="flex flex-wrap justify-between gap-x-4 gap-y-1"><span class="font-semibold">${escapeHtml(name)}</span><span class="text-ink-2">₹${rupees(o.amount_paise)} · ${escapeHtml(when.format(new Date(o.paid_at)))}</span></li>`;
  });
  body.querySelector('[data-account-purchases]')!.innerHTML = rows.join('') || `<li class="text-ink-2">${escapeHtml(s('library.empty'))}</li>`;
}

async function open() {
  again.hidden = true;
  setStatus(status, 'working', s('common.loading'));
  const { me, ok } = await refreshMe();
  if (ok) return;
  if (me.user) return render(me);
  setStatus(status, offline() ? 'waiting' : 'problem', s(offline() ? 'net.offline' : 'common.error'));
  if (offline()) onceOnline(open);
  else again.hidden = false;
}

const select = document.querySelector('[data-account-lang]') as HTMLSelectElement;
select.addEventListener('change', async () => {
  const lang = select.value;
  select.disabled = true;
  setStatus(status, 'working', s('account.saving'));
  saveText(KEYS.lang, lang);
  const res = await api('/api/profile', { method: 'PUT', body: { lang } });
  flash(res.ok ? 'done' : 'problem', res.ok ? 'lang.changed' : 'account.lang_failed');
  go(lang === 'en' ? '/account/' : `/${lang}/account/`);
});

// Where this account is signed in. The oldest device is signed out by itself
// when there are too many, and "Sign out on the others" does it at once.
const devices = body.querySelector('[data-account-devices]') as HTMLElement;
const others = body.querySelector('[data-sign-out-others]') as HTMLButtonElement;

async function showDevices() {
  const res = await api<{ devices: Array<{ name: string; last_seen: number; here: boolean }> }>('/api/devices');
  if (!res.ok) return;
  const when = new Intl.DateTimeFormat(`${cfg.lang}-IN`, { dateStyle: 'medium', timeStyle: 'short' });
  devices.innerHTML = res.data.devices
    .map((d) => `<li class="flex flex-wrap justify-between gap-x-4 gap-y-1"><span class="font-semibold" lang="en">${escapeHtml(d.name)}</span><span class="text-ink-2">${escapeHtml(d.here ? s('account.this_device') : s('account.last_used', { when: when.format(new Date(d.last_seen)) }))}</span></li>`)
    .join('');
  others.hidden = res.data.devices.length < 2;
}

others.addEventListener('click', async () => {
  busy(others, true);
  const res = await api('/api/devices', { method: 'DELETE' });
  busy(others, false);
  setStatus(status, res.ok ? 'done' : 'problem', s(res.ok ? 'account.others_out' : 'common.error'));
  showDevices();
});

const saved = loadText(KEYS.theme) ?? 'system';
for (const radio of document.querySelectorAll<HTMLInputElement>('[data-theme-choice]')) {
  radio.checked = radio.value === saved;
  radio.addEventListener('change', () => {
    const dark = radio.value === 'dark' || (radio.value === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    const footer = document.querySelector<HTMLInputElement>('[data-theme-toggle]');
    if (footer) footer.checked = dark;
    saveText(KEYS.theme, radio.value === 'system' ? null : radio.value);
    setStatus(status, 'done', s('account.saved'));
  });
}

const out = document.querySelector('[data-sign-out]') as HTMLButtonElement;
out.addEventListener('click', async () => {
  busy(out, true);
  setStatus(status, 'working', s('auth.signing_out'));
  leaving = true;
  if (await signOut()) {
    body.hidden = true;
    flash('done', 'auth.signed_out');
    go(cfg.home);
  } else {
    leaving = false;
    busy(out, false);
    setStatus(status, 'problem', s('auth.sign_out_failed'));
  }
});

let started = false;
onMe((me) => started && render(me));
started = true;
again.addEventListener('click', open);
open();
