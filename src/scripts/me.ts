// Who is signed in, and which bundles they own. Cached in localStorage so
// static pages can show the right button without calling the Worker.
import { api } from './api.ts';

export interface Me {
  user: { name: string; email: string; lang: string } | null;
  owned: string[];
  orders?: Array<{ bundle_id: string; amount_paise: number; paid_at: number }>;
}

const KEY = 'epq.me';
const listeners = new Set<(me: Me) => void>();

export function cachedMe(): Me {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { user: null, owned: [] };
}

export function setMe(me: Me) {
  try {
    if (me.user) localStorage.setItem(KEY, JSON.stringify(me));
    else localStorage.removeItem(KEY);
  } catch {}
  for (const fn of listeners) fn(me);
}

export function onMe(fn: (me: Me) => void) {
  listeners.add(fn);
  fn(cachedMe());
}

let inflight: Promise<Me> | null = null;

/** Ask the server. Only call where it matters: it costs a Worker request. */
export function refreshMe(): Promise<Me> {
  inflight ??= api<Me>('/api/me').then((res) => {
    inflight = null;
    if (res.status === 401) {
      setMe({ user: null, owned: [] });
      return cachedMe();
    }
    if (!res.ok) return cachedMe();
    setMe(res.data);
    return res.data;
  });
  return inflight;
}

export function owns(bundleId: string): boolean {
  return cachedMe().owned.includes(bundleId);
}
