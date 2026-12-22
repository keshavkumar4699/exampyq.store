// Where each paper was left open, kept in this browser only.
import { KEYS, load, save } from './store.ts';

export interface Place {
  /** File id. */
  id: string;
  page: number;
  total: number;
  at: number;
}

const MOST = 60;

/** Newest first. */
export function places(): Place[] {
  const list = load(KEYS.read);
  if (!Array.isArray(list)) return [];
  return list
    .filter((p): p is Place => typeof p?.id === 'string' && p.page >= 1 && p.total >= p.page && typeof p.at === 'number')
    .sort((a, b) => b.at - a.at);
}

export const placeOf = (id: string) => places().find((p) => p.id === id);

export function savePlace(id: string, page: number, total: number) {
  save(KEYS.read, [{ id, page, total, at: Date.now() }, ...places().filter((p) => p.id !== id)].slice(0, MOST));
}

/** On a shared computer the next person should not see what was read. */
export const forgetPlaces = () => save(KEYS.read, null);
