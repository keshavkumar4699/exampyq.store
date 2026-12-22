// Who is signed in, and which bundles they own. Kept in this browser so that
// static pages can show the right button without calling the Worker.
import { api } from './api.ts';
import { KEYS, load, save } from './store.ts';

export interface Me {
  user: { name: string; email: string; lang: string } | null;
  owned: string[];
  orders?: Array<{ bundle_id: string; amount_paise: number; paid_at: number }>;
}

const nobody = (): Me => ({ user: null, owned: [] });

/** Anything can be in storage: an older version's data, or something half written. */
function tidy(value: unknown): Me {
  const me = value as Partial<Me> | null;
  if (typeof me?.user?.email !== 'string') return nobody();
  const { name, email, lang } = me.user;
  return {
    user: { name: typeof name === 'string' ? name : '', email, lang: typeof lang === 'string' ? lang : 'en' },
    owned: Array.isArray(me.owned) ? me.owned.filter((id) => typeof id === 'string') : [],
    orders: Array.isArray(me.orders) ? me.orders.filter((o) => typeof o?.bundle_id === 'string') : [],
  };
}

const listeners = new Set<(me: Me) => void>();
/** For browsers that block storage. */
let current: Me | null = null;

export function cachedMe(): Me {
  return current ?? tidy(load(KEYS.me));
}

export function setMe(value: Me) {
  const me = tidy(value);
  save(KEYS.me, me.user ? me : null);
  // Read from storage when it works, so that all tabs agree.
  current = me.user && !load(KEYS.me) ? me : null;
  for (const fn of listeners) fn(me);
}

export function onMe(fn: (me: Me) => void) {
  listeners.add(fn);
  fn(cachedMe());
}

const changed = () => {
  for (const fn of listeners) fn(cachedMe());
};
// Signed in or out in another tab, or this page was brought back with Back.
addEventListener('storage', (e) => (e.key === KEYS.me || e.key === null) && changed());
addEventListener('pageshow', (e) => e.persisted && changed());

let inflight: Promise<{ me: Me; ok: boolean }> | null = null;

/**
 * Ask the server. Only call where it matters: it costs a Worker request.
 * `ok` is false when it could not be reached and `me` is what we knew before.
 */
export function refreshMe(): Promise<{ me: Me; ok: boolean }> {
  inflight ??= api<Me>('/api/me').then((res) => {
    inflight = null;
    if (res.status === 401) setMe(nobody());
    else if (res.ok && res.data) setMe(res.data);
    else return { me: cachedMe(), ok: false };
    return { me: cachedMe(), ok: true };
  });
  return inflight;
}

export const signedOut = () => setMe(nobody());
