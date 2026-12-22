// Session cookies, Google tokens and Razorpay signatures.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { describe, it } from 'node:test';
import { SignJWT, exportJWK, generateKeyPair, createLocalJWKSet } from 'jose';
import { verifyGoogleIdToken } from '../src/server/google.ts';
import { sameOrigin } from '../src/server/http.ts';
import { verifyCheckoutSignature, verifyWebhookSignature } from '../src/server/razorpay.ts';
import { SESSION_COOKIE, readCookie, sessionCookie, signSession, verifySession } from '../src/server/session.ts';

const SECRET = 'x'.repeat(64);

describe('session', () => {
  it('round-trips and expires after 30 days', async () => {
    const now = Date.UTC(2026, 0, 1);
    const token = await signSession(SECRET, { uid: 'usr_1', email: 'a@example.com', name: 'A' }, now);
    assert.deepEqual(await verifySession(SECRET, token, now + 1000), { uid: 'usr_1', email: 'a@example.com', name: 'A' });
    assert.equal(await verifySession(SECRET, token, now + 31 * 86_400_000), null);
  });

  it('rejects a tampered token or another secret', async () => {
    const token = await signSession(SECRET, { uid: 'usr_1', email: 'a@example.com', name: 'A' });
    const [h, , s] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: 'usr_2', iss: 'exampyq.store', exp: 9e9 })).toString('base64url');
    assert.equal(await verifySession(SECRET, `${h}.${forged}.${s}`), null);
    assert.equal(await verifySession('y'.repeat(64), token), null);
    assert.equal(await verifySession(SECRET, 'garbage'), null);
  });

  it('refuses a short secret', async () => {
    await assert.rejects(signSession('short', { uid: 'u', email: '', name: '' }));
  });

  it('sets a host-only, HttpOnly, Secure cookie', async () => {
    const c = sessionCookie('abc');
    assert.match(c, /^__Host-/);
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert.ok(c.includes(part), part);
    assert.equal(readCookie(`a=1; ${SESSION_COOKIE}=tok.en=; b=2`, SESSION_COOKIE), 'tok.en=');
    assert.equal(readCookie(null, SESSION_COOKIE), null);
  });
});

describe('origin check', () => {
  const req = (origin?: string) => new Request('https://exampyq.store/api/orders', { method: 'POST', headers: origin ? { origin } : {} });
  it('allows only our own origin', () => {
    assert.equal(sameOrigin(req('https://exampyq.store')), true);
    assert.equal(sameOrigin(req('https://evil.example')), false);
    assert.equal(sameOrigin(req()), false);
  });
});

describe('Google ID token', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
  const keys = createLocalJWKSet({ keys: [jwk] });
  const CLIENT = 'client-123.apps.googleusercontent.com';
  const token = (claims: Record<string, unknown>) =>
    new SignJWT({ email: 'a@example.com', email_verified: true, name: 'Asha', ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer('https://accounts.google.com')
      .setAudience(CLIENT)
      .setSubject('1234')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);

  it('accepts a valid token', async () => {
    assert.deepEqual(await verifyGoogleIdToken(await token({}), CLIENT, keys), { sub: '1234', email: 'a@example.com', name: 'Asha' });
  });
  it('rejects another audience, an unverified email or a missing client id', async () => {
    assert.equal(await verifyGoogleIdToken(await token({}), 'other-client', keys), null);
    assert.equal(await verifyGoogleIdToken(await token({ email_verified: false }), CLIENT, keys), null);
    assert.equal(await verifyGoogleIdToken(await token({}), '', keys), null);
  });
});

describe('Razorpay signatures', () => {
  it('verifies webhooks against the raw body', async () => {
    const body = JSON.stringify({ event: 'payment.captured', payload: {} });
    const sig = createHmac('sha256', 'whsec').update(body).digest('hex');
    assert.equal(await verifyWebhookSignature(body, sig, 'whsec'), true);
    assert.equal(await verifyWebhookSignature(body + ' ', sig, 'whsec'), false);
    assert.equal(await verifyWebhookSignature(body, sig, 'other'), false);
    assert.equal(await verifyWebhookSignature(body, null, 'whsec'), false);
    assert.equal(await verifyWebhookSignature(body, sig, ''), false);
  });

  it('verifies Checkout as HMAC of "order_id|payment_id"', async () => {
    const sig = createHmac('sha256', 'keysecret').update('order_1|pay_1').digest('hex');
    assert.equal(await verifyCheckoutSignature('order_1', 'pay_1', sig, 'keysecret'), true);
    assert.equal(await verifyCheckoutSignature('order_2', 'pay_1', sig, 'keysecret'), false);
    assert.equal(await verifyCheckoutSignature('order_1', 'pay_1', sig.toUpperCase(), 'keysecret'), true);
    assert.equal(await verifyCheckoutSignature('order_1', 'pay_1', '', 'keysecret'), false);
  });
});
