// "Request this paper": on bundles without papers, and on the search page.
import { normalize } from '../lib/search.ts';
import { api } from './api.ts';
import { busy, cfg, s, setStatus } from './config.ts';
import { offline, onceOnline } from './net.ts';
import { play } from './sound.ts';
import { KEYS, load, save } from './store.ts';

const asked = (): string[] => {
  const list = load(KEYS.asked);
  return Array.isArray(list) ? list.filter((q) => typeof q === 'string') : [];
};

export const hasAsked = (q: string) => asked().includes(normalize(q));

/** Sends one request and says how it went. Returns true when it is counted. */
export async function ask(q: string, btn: HTMLButtonElement, status: Element | null): Promise<boolean> {
  const key = normalize(q);
  if (hasAsked(q)) {
    btn.disabled = true;
    setStatus(status, 'done', s('search.asked'));
    return true;
  }
  busy(btn, true);
  setStatus(status, 'working', s('search.requesting'));
  const res = await api('/api/requests', { method: 'POST', body: { q, lang: cfg.lang } });
  busy(btn, false);
  if (res.ok) {
    save(KEYS.asked, [key, ...asked()].slice(0, 100));
    btn.disabled = true;
    setStatus(status, 'done', s('search.requested'));
    play('done');
    return true;
  }
  if (res.status === 0 && offline()) {
    setStatus(status, 'waiting', s('net.offline'));
    onceOnline(() => ask(q, btn, status));
  } else {
    setStatus(status, 'problem', s(res.status === 429 ? 'common.too_many' : res.status === 400 ? 'search.type_more' : 'common.error'));
  }
  return false;
}

for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-request-paper][data-query]')) {
  const status = btn.parentElement?.querySelector('[data-request-status]') ?? null;
  const q = btn.dataset.query!;
  if (hasAsked(q)) {
    btn.disabled = true;
    setStatus(status, 'done', s('search.asked'));
  }
  btn.addEventListener('click', () => ask(q, btn, status));
}

// The request form at the end of the home page: they type what is missing.
for (const form of document.querySelectorAll<HTMLFormElement>('[data-request-form]')) {
  const input = form.querySelector('input')!;
  const btn = form.querySelector('button')!;
  const status = form.querySelector('[data-request-status]');
  input.addEventListener('input', () => ((btn.disabled = false), setStatus(status, 'done', '')));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (q.length < 2) return setStatus(status, 'problem', s('search.type_more'));
    ask(q, btn, status);
  });
}
