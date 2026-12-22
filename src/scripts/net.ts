// Online or not, and doing things again once the connection is back.
import { s } from './config.ts';
import { dismiss, toast } from './toast.ts';

export const offline = () => navigator.onLine === false;

/** Some computers say "offline" when they are not, so ask the site itself. */
export async function reachable(): Promise<boolean> {
  try {
    return (await fetch('/favicon.svg', { method: 'HEAD', cache: 'no-store' })).ok;
  } catch {
    return false;
  }
}

/** Resolves at once when online, otherwise when the connection is back. */
export function whenOnline(): Promise<void> {
  if (!offline()) return Promise.resolve();
  return new Promise((resolve) => addEventListener('online', () => resolve(), { once: true }));
}

/** Runs `fn` once, the next time the connection comes back. Returns a way to call it off. */
export function onceOnline(fn: () => void): () => void {
  addEventListener('online', fn, { once: true });
  return () => removeEventListener('online', fn);
}

export const sayOffline = () => toast({ id: 'net', state: 'waiting', text: s('net.offline'), stay: true });

export function watchConnection() {
  addEventListener('offline', sayOffline);
  addEventListener('online', () => {
    dismiss('net');
    toast({ id: 'net', state: 'done', text: s('net.online') });
  });
  if (offline()) reachable().then((ok) => ok || sayOffline());
}
