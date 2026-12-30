// Session cookies, Google tokens and Razorpay signatures.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { describe, it } from 'node:test';
import { SignJWT, exportJWK, generateKeyPair, createLocalJWKSet } from 'jose';
import { verifyGoogleIdToken } from '../src/server/google.ts';
import { sameOrigin } from '../src/server/http.ts';
import { verifyCheckoutSignature, verifyWebhookSignature } from '../src/server/razorpay.ts';
import { upsertUser } from '../src/server/orders.ts';
import {
  SESSION_COOKIE, closeOtherSessions, closeSession, deviceName, listDevices, openSession, readCookie, sessionCookie, signSession, signedIn, verifySession,
} from '../src/server/session.ts';
import { createD1 } from './helpers/d1.mjs';

const SECRET = 'x'.repeat(64);

describe('session', () => {
  it('round-trips and expires after 30 days', async () => {
    const now = Date.UTC(2026, 0, 1);
    const token = await signSession(SECRET, { uid: 'usr_1', sid: 'ses_1' }, now);
    assert.deepEqual(await verifySession(SECRET, token, now + 1000), { uid: 'usr_1', sid: 'ses_1' });
    assert.equal(await verifySession(SECRET, token, now + 31 * 86_400_000), null);
  });

  it('rejects a tampered token or another secret', async () => {
    const token = await signSession(SECRET, { uid: 'usr_1', sid: 'ses_1' });
    const [h, , s] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: 'usr_2', sid: 'ses_1', iss: 'exampyq.store', exp: 9e9 })).toString('base64url');
    assert.equal(await verifySession(SECRET, `${h}.${forged}.${s}`), null);
    assert.equal(await verifySession('y'.repeat(64), token), null);
    assert.equal(await verifySession(SECRET, 'garbage'), null);
    // "alg": "none" is the oldest trick there is.
    const none = Buffer.from('{"alg":"none"}').toString('base64url');
    for (const end of ['', s]) assert.equal(await verifySession(SECRET, `${none}.${forged}.${end}`), null);
  });

  it('refuses a short secret', async () => {
    await assert.rejects(signSession('short', { uid: 'u', sid: 's' }));
  });

  it('sets a host-only, HttpOnly, Secure cookie', async () => {
    const c = sessionCookie('abc');
    assert.match(c, /^__Host-/);
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert.ok(c.includes(part), part);
    assert.equal(readCookie(`a=1; ${SESSION_COOKIE}=tok.en=; b=2`, SESSION_COOKIE), 'tok.en=');
    assert.equal(readCookie(null, SESSION_COOKIE), null);
  });
});

describe('devices', () => {
  const NOW = Date.UTC(2026, 0, 1);
  const setUp = async () => {
    const db = createD1() as any;
    const user = await upsertUser(db, { sub: 'g1', email: 'a@example.com', name: 'A' }, 'en', NOW);
    const signIn = async (name: string, at: number, uid = user.id) => {
      const sid = await openSession(db, uid, name, at);
      const cookie = `${SESSION_COOKIE}=${await signSession(SECRET, { uid, sid }, at)}`;
      return { sid, who: (now = at) => signedIn(db, SECRET, new Request('https://exampyq.store/', { headers: { cookie } }), now) };
    };
    return { db, user, signIn };
  };

  it('a sign-in works until it is signed out, and a copied cookie stops with it', async () => {
    const { db, user, signIn } = await setUp();
    const phone = await signIn('Phone', NOW);
    assert.equal((await phone.who())?.user.id, user.id);
    await closeSession(db, phone.sid);
    assert.equal(await phone.who(), null);
  });

  it('one more device than allowed signs out the one unused for longest', async () => {
    const { db, user, signIn } = await setUp();
    const all = [];
    for (let i = 0; i < 3; i++) all.push(await signIn(`Device ${i}`, NOW + i));
    // The first one is in use, so it is not the one that has to go.
    assert.ok(await all[0].who(NOW + 3_600_000));
    all.push(await signIn('Device 3', NOW + 3_700_000));
    assert.deepEqual(await Promise.all(all.map(async (d) => !!(await d.who(NOW + 3_700_001)))), [true, false, true, true]);
    assert.deepEqual((await listDevices(db, user.id, all[3].sid)).map((d) => [d.name, d.here]), [['Device 3', true], ['Device 2', false], ['Device 0', false]]);
    await closeOtherSessions(db, user.id, all[3].sid);
    assert.deepEqual(await Promise.all(all.map(async (d) => !!(await d.who(NOW + 3_700_002)))), [false, false, false, true]);
  });

  it("one person's sign-ins never touch another's", async () => {
    const { db, signIn } = await setUp();
    const other = await upsertUser(db, { sub: 'g2', email: 'b@example.com', name: 'B' }, 'en', NOW);
    const theirs = await signIn('Theirs', NOW, other.id);
    for (let i = 1; i < 5; i++) await signIn(`Mine ${i}`, NOW + i);
    assert.equal((await theirs.who(NOW + 9))?.user.email, 'b@example.com');
    // A token that names someone else's sign-in is no one's.
    const mixed = await signSession(SECRET, { uid: (await signIn('Mine', NOW + 9))!.sid, sid: theirs.sid }, NOW);
    assert.equal(await signedIn(db, SECRET, new Request('https://exampyq.store/', { headers: { cookie: `${SESSION_COOKIE}=${mixed}` } }), NOW + 10), null);
  });

  it('names a device the way its owner would', () => {
    const chrome = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
    assert.equal(deviceName(chrome), 'Chrome on Android');
    assert.equal(deviceName(`${chrome} EdgA/140.0`), 'Edge on Android');
    assert.equal(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'), 'Safari on iPhone');
    assert.equal(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0'), 'Firefox on Windows');
    assert.equal(deviceName(null), 'Browser');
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
