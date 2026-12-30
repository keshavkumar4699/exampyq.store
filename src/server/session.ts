// Sign-in: a signed (HS256) 30-day token in an HttpOnly cookie, and a row in the
// database for each device. The token alone is not enough: it stops working the
// moment its row is gone, so signing out is final, and one account cannot be
// used on more than SITE.maxDevices devices at a time.
import type { D1Database } from '@cloudflare/workers-types';
import { SignJWT, jwtVerify } from 'jose';
import { SITE } from '../site.config.ts';
import { newId } from './http.ts';
import type { UserRow } from './orders.ts';

export const SESSION_COOKIE = '__Host-epq_s';
export const SESSION_DAYS = 30;
const DAY = 86_400_000;
/** "Last used" is written at most this often, to save database writes. */
const SEEN_EVERY = 30 * 60_000;

export interface Token {
  uid: string;
  sid: string;
}

function key(secret: string): Uint8Array {
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  return new TextEncoder().encode(secret);
}

export async function signSession(secret: string, token: Token, now = Date.now()): Promise<string> {
  const iat = Math.floor(now / 1000);
  return new SignJWT({ sid: token.sid })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(token.uid)
    .setIssuedAt(iat)
    .setExpirationTime(iat + SESSION_DAYS * 86_400)
    .setIssuer('exampyq.store')
    .sign(key(secret));
}

export async function verifySession(secret: string, token: string | null | undefined, now = Date.now()): Promise<Token | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), {
      issuer: 'exampyq.store',
      algorithms: ['HS256'],
      currentDate: new Date(now),
    });
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') return null;
    return { uid: payload.sub, sid: payload.sid };
  } catch {
    return null;
  }
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return rest.join('=');
  }
  return null;
}

export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_DAYS * 86_400}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

export interface SignedIn {
  user: UserRow;
  sid: string;
}

/** Who is asking, or null: no cookie, a forged or old one, or a device that was signed out. */
export async function signedIn(db: D1Database, secret: string, request: Request, now = Date.now()): Promise<SignedIn | null> {
  const token = await verifySession(secret, readCookie(request.headers.get('cookie'), SESSION_COOKIE), now);
  if (!token) return null;
  const row = await db
    .prepare(
      `SELECT u.id, u.google_sub, u.email, u.name, u.lang, s.last_seen_at FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ?1 AND s.user_id = ?2`,
    )
    .bind(token.sid, token.uid)
    .first<UserRow & { last_seen_at: number }>();
  if (!row) return null;
  const { last_seen_at, ...user } = row;
  if (now - last_seen_at > SEEN_EVERY) await db.prepare('UPDATE sessions SET last_seen_at = ?2 WHERE id = ?1').bind(token.sid, now).run();
  return { user, sid: token.sid };
}

// ---- Devices ---------------------------------------------------------------

/** "Chrome on Android", from the browser's own description of itself. */
export function deviceName(userAgent: string | null): string {
  const ua = userAgent ?? '';
  const browser = [
    ['Edge', /\bEdgA?\//], ['Samsung Internet', /SamsungBrowser\//], ['Opera', /\bOPR\//], ['Firefox', /Firefox\/|FxiOS\//],
    ['Chrome', /Chrome\/|CriOS\//], ['Safari', /Safari\//],
  ].find(([, re]) => (re as RegExp).test(ua))?.[0];
  const system = [
    ['Android', /Android/], ['iPhone', /iPhone/], ['iPad', /iPad/], ['Windows', /Windows/], ['Mac', /Mac OS X/], ['ChromeOS', /CrOS/], ['Linux', /Linux/],
  ].find(([, re]) => (re as RegExp).test(ua))?.[0];
  return browser && system ? `${browser} on ${system}` : String(browser ?? system ?? 'Browser');
}

/** Signs this device in. When that is one too many, the one unused for longest is signed out. */
export async function openSession(db: D1Database, uid: string, device: string, now: number, max: number = SITE.maxDevices): Promise<string> {
  const sid = newId('ses');
  await db.batch([
    db.prepare('INSERT INTO sessions (id, user_id, device, created_at, last_seen_at) VALUES (?1, ?2, ?3, ?4, ?4)').bind(sid, uid, device, now),
    db
      .prepare(
        `DELETE FROM sessions WHERE user_id = ?1 AND (last_seen_at < ?4 OR id NOT IN (
           SELECT id FROM sessions WHERE user_id = ?1 ORDER BY id = ?2 DESC, last_seen_at DESC LIMIT ?3))`,
      )
      .bind(uid, sid, max, now - SESSION_DAYS * DAY),
  ]);
  return sid;
}

export async function closeSession(db: D1Database, sid: string) {
  await db.prepare('DELETE FROM sessions WHERE id = ?1').bind(sid).run();
}

export async function closeOtherSessions(db: D1Database, uid: string, sid: string) {
  await db.prepare('DELETE FROM sessions WHERE user_id = ?1 AND id <> ?2').bind(uid, sid).run();
}

export interface Device {
  name: string;
  last_seen: number;
  here: boolean;
}

export async function listDevices(db: D1Database, uid: string, sid: string): Promise<Device[]> {
  const { results } = await db
    .prepare('SELECT id, device, last_seen_at FROM sessions WHERE user_id = ?1 ORDER BY id = ?2 DESC, last_seen_at DESC')
    .bind(uid, sid)
    .all<{ id: string; device: string; last_seen_at: number }>();
  return results.map((r) => ({ name: r.device, last_seen: r.last_seen_at, here: r.id === sid }));
}
