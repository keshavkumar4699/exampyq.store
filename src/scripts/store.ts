// What this browser remembers. Private windows and strict settings can block
// storage, and anyone can edit it, so nothing here throws or trusts its shape.

export const KEYS = {
  me: 'epq.me',
  lang: 'epq.lang',
  theme: 'epq.theme',
  /** Where each paper was left open. */
  read: 'epq.read',
  /** Papers already requested. */
  asked: 'epq.asked',
  /** The language that was offered and turned down. */
  offer: 'epq.offer',
  /** "off" when the sounds are switched off. */
  sound: 'epq.sound',
  /** A message for the next page (session only). */
  flash: 'epq.flash',
} as const;

export function load(key: string, from: () => Storage = () => localStorage): unknown {
  try {
    const raw = from().getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

export function save(key: string, value: unknown, to: () => Storage = () => localStorage) {
  try {
    if (value === null) to().removeItem(key);
    else to().setItem(key, JSON.stringify(value));
  } catch {}
}

/** Plain text values ("hi", "dark"), which the theme script in the page head also reads. */
export function loadText(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function saveText(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
}
