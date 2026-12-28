// Short messages in the corner: what just happened, or what the page is
// waiting for. The box is in the page from the start (Base.astro) and is a live
// region, so screen readers read each message out.
import { s, setStatus, type StatusState } from './config.ts';
import { play } from './sound.ts';
import { KEYS, load, save } from './store.ts';

export interface Message {
  state: StatusState;
  text: string;
  /** A newer message with the same id takes its place. */
  id?: string;
  action?: { label: string; href?: string; run?: () => void };
  /** Stays until it is closed or replaced. */
  stay?: boolean;
  /** When the text is in another language than the page. */
  lang?: string;
  onClose?: () => void;
}

const box = document.getElementById('toasts');
const MOST = 3;

// An open dialog makes everything outside it unusable, so messages move into it.
const place = () => {
  const home = document.querySelector('dialog[open]') ?? document.body;
  if (box && box.parentElement !== home) home.append(box);
};
const dialogs = new MutationObserver(place);
for (const d of document.querySelectorAll('dialog')) dialogs.observe(d, { attributeFilter: ['open'] });

function remove(el: Element) {
  el.setAttribute('data-out', '');
  setTimeout(() => el.remove(), 160);
}

export function dismiss(id: string) {
  box?.querySelectorAll(`[data-toast="${id}"]`).forEach(remove);
}

export function toast({ state, text, id, action, stay = false, lang, onClose }: Message) {
  if (!box) return;
  if (state !== 'working') play(state === 'waiting' ? 'wait' : state);
  const same = id ? box.querySelector(`[data-toast="${id}"]:not([data-out])`) : null;
  const el = document.createElement('div');
  el.className = 'toast';
  if (id) el.dataset.toast = id;
  if (stay) el.dataset.stay = '';
  if (lang) el.lang = lang;

  const line = document.createElement('p');
  line.className = 'status';
  setStatus(line, state, text);
  const body = document.createElement('div');
  body.className = 'flex-1 min-w-0';
  body.append(line);

  if (action) {
    const go = document.createElement(action.href ? 'a' : 'button');
    if (action.href) (go as HTMLAnchorElement).href = action.href;
    else (go as HTMLButtonElement).type = 'button';
    go.className = 'link toast-action';
    go.textContent = action.label;
    go.addEventListener('click', () => {
      remove(el);
      action.run?.();
    });
    body.append(go);
  }

  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'toast-close';
  x.setAttribute('aria-label', s('common.close'));
  x.textContent = '×';
  x.addEventListener('click', () => {
    remove(el);
    onClose?.();
  });
  el.append(body, x);

  if (same) {
    same.replaceWith(el);
    el.dataset.same = '';
  } else box.append(el);
  const old = [...box.querySelectorAll('.toast:not([data-out])')];
  if (old.length > MOST) remove(old.find((t) => t !== el && !('stay' in (t as HTMLElement).dataset)) ?? old[0]);

  if (!stay) {
    // Long enough to read, and it waits while a mouse or the keyboard is on it.
    let timer = 0;
    const wait = () => (timer = window.setTimeout(() => remove(el), action ? 10_000 : 6_000));
    const hold = () => clearTimeout(timer);
    for (const on of ['mouseenter', 'focusin']) el.addEventListener(on, hold);
    for (const off of ['mouseleave', 'focusout']) el.addEventListener(off, () => (hold(), wait()));
    wait();
  }
}

/** A message for the page that opens next, by its key so that it is in that page's language. */
export function flash(state: StatusState, key: string) {
  save(KEYS.flash, { state, key }, () => sessionStorage);
}

export function showFlash() {
  const m = load(KEYS.flash, () => sessionStorage) as { state?: StatusState; key?: string } | null;
  if (typeof m?.key !== 'string') return;
  save(KEYS.flash, null, () => sessionStorage);
  toast({ state: m.state ?? 'done', text: s(m.key) });
}
