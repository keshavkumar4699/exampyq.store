// Stateless sign-in: a signed (HS256) 30-day token in an HttpOnly cookie.
import { SignJWT, jwtVerify } from 'jose';

export const SESSION_COOKIE = '__Host-epq_s';
export const SESSION_DAYS = 30;

export interface Session {
  uid: string;
  email: string;
  name: string;
}

function key(secret: string): Uint8Array {
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  return new TextEncoder().encode(secret);
}

export async function signSession(secret: string, session: Session, now = Date.now()): Promise<string> {
  const iat = Math.floor(now / 1000);
  return new SignJWT({ email: session.email, name: session.name })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(session.uid)
    .setIssuedAt(iat)
    .setExpirationTime(iat + SESSION_DAYS * 86_400)
    .setIssuer('exampyq.store')
    .sign(key(secret));
}

export async function verifySession(secret: string, token: string | null | undefined, now = Date.now()): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), {
      issuer: 'exampyq.store',
      algorithms: ['HS256'],
      currentDate: new Date(now),
    });
    if (typeof payload.sub !== 'string') return null;
    return { uid: payload.sub, email: String(payload.email ?? ''), name: String(payload.name ?? '') };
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

export async function sessionFrom(request: Request, secret: string): Promise<Session | null> {
  return verifySession(secret, readCookie(request.headers.get('cookie'), SESSION_COOKIE));
}
