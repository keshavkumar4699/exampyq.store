// Google sign-in (One Tap and the Google button). The ID token goes to
// /api/auth/google, which sets a signed 30-day cookie.
import { api } from './api.ts';
import { cfg, s } from './config.ts';
import { setMe, signedOut, type Me } from './me.ts';
import { offline } from './net.ts';
import { forgetPlaces } from './reading.ts';

declare global {
  interface Window {
    google?: any;
  }
}

let gisLoading: Promise<void> | null = null;

function loadGis(): Promise<void> {
  gisLoading ??= new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve();
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoading = null;
      reject(new Error('gis'));
    };
    document.head.append(script);
  });
  return gisLoading;
}

let waiting: Array<{ resolve: (me: Me) => void; reject: (e: Error) => void }> = [];
let initialized = false;

async function onCredential(response: { credential: string }) {
  const res = await api<Me>('/api/auth/google', { method: 'POST', body: { credential: response.credential, lang: cfg.lang } });
  const pending = waiting;
  waiting = [];
  if (res.ok) {
    setMe(res.data);
    for (const p of pending) p.resolve(res.data);
  } else {
    for (const p of pending) p.reject(new Error(s('auth.failed')));
  }
}

/**
 * Sign in. Shows One Tap and, if `container` is given, the Google button in it.
 * Resolves once the server has set the session cookie.
 */
export async function signIn(container?: Element | null): Promise<Me> {
  if (!cfg.googleClientId) throw new Error(s('auth.not_ready'));
  // Google's button takes a moment to arrive: say so where it will appear.
  if (container && !container.childElementCount) container.textContent = s('auth.opening');
  try {
    await loadGis();
  } catch {
    container?.replaceChildren();
    throw new Error(s(offline() ? 'net.offline' : 'auth.blocked'));
  }
  const id = window.google.accounts.id;
  if (!initialized) {
    id.initialize({
      client_id: cfg.googleClientId,
      callback: onCredential,
      auto_select: true,
      cancel_on_tap_outside: false,
      use_fedcm_for_prompt: true,
      itp_support: true,
      context: 'signin',
    });
    initialized = true;
  }
  const done = new Promise<Me>((resolve, reject) => waiting.push({ resolve, reject }));
  if (container) {
    container.replaceChildren();
    id.renderButton(container, {
      theme: document.documentElement.classList.contains('dark') ? 'filled_black' : 'outline',
      size: 'large',
      shape: 'pill',
      text: 'continue_with',
      locale: cfg.lang,
      width: Math.min(320, container.clientWidth || 320),
    });
  }
  id.prompt();
  return done;
}

/** False when the server could not be reached: the cookie is still there, so say so. */
export async function signOut(): Promise<boolean> {
  const res = await api('/api/auth/logout', { method: 'POST', body: {} });
  if (!res.ok) return false;
  try {
    window.google?.accounts?.id?.disableAutoSelect();
  } catch {}
  forgetPlaces();
  signedOut();
  return true;
}
