// Verifies a Google Identity Services ID token (One Tap or the Google button).
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

export interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
}

export async function verifyGoogleIdToken(
  token: string,
  clientId: string,
  keys: JWTVerifyGetKey = GOOGLE_JWKS,
): Promise<GoogleProfile | null> {
  if (!token || !clientId) return null;
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: clientId,
    });
    if (typeof payload.sub !== 'string' || typeof payload.email !== 'string') return null;
    if (payload.email_verified !== true && payload.email_verified !== 'true') return null;
    const name = typeof payload.name === 'string' ? payload.name : payload.email.split('@')[0];
    return { sub: payload.sub, email: payload.email.toLowerCase(), name: name.slice(0, 120) };
  } catch {
    return null;
  }
}
