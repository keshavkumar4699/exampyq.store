// Orders, payments and unlocking, against the real migration SQL.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  ORDERS_AN_HOUR,
  ORDER_TTL_MS,
  QR_TTL_MS,
  getMe,
  getOrder,
  grant,
  handleWebhook,
  openOrder,
  orderView,
  owns,
  reconcile,
  settlePayment,
  tidy,
  tooManyOrders,
  upsertUser,
} from '../src/server/orders.ts';
import { createD1 } from './helpers/d1.mjs';
import { fakeRazorpay } from './helpers/fake-razorpay.mjs';

const NOW = Date.UTC(2026, 11, 21, 10, 0, 0);
const BUNDLE = 'ssc-cgl';
let db: any;
let user: any;

const payment = (over: Record<string, unknown> = {}) => ({
  id: 'pay_1',
  entity: 'payment',
  amount: 10000,
  currency: 'INR',
  status: 'captured',
  order_id: 'order_rzp1',
  method: 'upi',
  created_at: NOW / 1000,
  ...over,
});

function rzpRoutes(extra: Record<string, (body: any) => unknown> = {}) {
  let n = 0;
  return fakeRazorpay({
    'POST /orders': (b: any) => ({ id: `order_rzp${++n}`, amount: b.amount, currency: 'INR', status: 'created' }),
    'POST /payments/qr_codes': () => ({ id: `qr_${++n}`, image_url: `https://rzp.io/qr/${n}.png`, status: 'active', close_by: 0 }),
    ...extra,
  });
}

beforeEach(async () => {
  db = createD1();
  user = await upsertUser(db, { sub: 'google-1', email: 'a@example.com', name: 'Asha' }, 'hi', NOW);
});

describe('users', () => {
  it('upserts by Google account and keeps the first language', async () => {
    const again = await upsertUser(db, { sub: 'google-1', email: 'new@example.com', name: 'Asha K' }, 'ta', NOW + 1);
    assert.equal(again.id, user.id);
    assert.equal(again.email, 'new@example.com');
    assert.equal(again.lang, 'hi');
  });
});

describe('openOrder', () => {
  it('creates a Razorpay order and a QR for exactly the bundle price', async () => {
    const { auth, calls } = rzpRoutes();
    const order = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 'SSC CGL Tier 1', amount: 10000, qr: true, now: NOW });
    assert.equal(order.status, 'awaiting_payment');
    assert.equal(calls[0].path, '/orders');
    assert.equal(calls[0].body.amount, 10000);
    assert.equal(calls[0].body.currency, 'INR');
    assert.equal(calls[0].body.notes.epq_order, order.id);
    const qr = calls[1].body;
    assert.equal(qr.type, 'upi_qr');
    assert.equal(qr.usage, 'single_use');
    assert.equal(qr.fixed_amount, true);
    assert.equal(qr.payment_amount, 10000);
    assert.equal(qr.close_by, Math.floor((NOW + QR_TTL_MS) / 1000));
    assert.match(calls[0].auth, /^Basic /);
    const saved = await getOrder(db, order.id);
    assert.equal(saved?.razorpay_qr_id, order.razorpay_qr_id);
  });

  it('reuses an open order, and replaces a QR that is about to expire', async () => {
    const { auth, calls } = rzpRoutes({ 'POST /payments/qr_codes/qr_2/close': () => ({ id: 'qr_2', status: 'closed' }) });
    const first = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: true, now: NOW });
    const same = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: true, now: NOW + 60_000 });
    assert.equal(same.id, first.id);
    assert.equal(same.razorpay_qr_id, first.razorpay_qr_id);
    assert.equal(calls.length, 2, 'no new Razorpay calls while the QR is fresh');
    const later = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: true, now: NOW + QR_TTL_MS });
    assert.equal(later.id, first.id);
    assert.notEqual(later.razorpay_qr_id, first.razorpay_qr_id);
    assert.ok(calls.some((c) => c.path === '/payments/qr_codes/qr_2/close'), 'old QR closed');
  });

  it('can still be paid when Razorpay makes no QR code', async () => {
    const { auth } = rzpRoutes({
      'POST /payments/qr_codes': () => {
        throw new Error('UPI QR is not enabled for this account');
      },
    });
    const order = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: true, now: NOW });
    assert.equal(order.razorpay_order_id, 'order_rzp1');
    assert.equal(orderView(order, user).qr, null);
    assert.equal((await getOrder(db, order.id))?.status, 'awaiting_payment');
  });

  it('starts a new order once the old one is near expiry', async () => {
    const { auth } = rzpRoutes();
    const first = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: false, now: NOW });
    const next = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: false, now: NOW + ORDER_TTL_MS });
    assert.notEqual(next.id, first.id);
  });
});

describe('grant', () => {
  it('unlocks once, however many times it is confirmed', async () => {
    const { auth } = rzpRoutes();
    const order = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: false, now: NOW });
    assert.equal(await grant(db, order.id, { id: 'pay_1', amount: 10000 }, 'webhook', NOW), true);
    assert.equal(await grant(db, order.id, { id: 'pay_1', amount: 10000 }, 'checkout', NOW + 5), true);
    assert.equal(await owns(db, user.id, BUNDLE), true);
    const me = await getMe(db, user);
    assert.deepEqual(me.owned, [BUNDLE]);
    assert.equal(me.orders.length, 1);
    const n = db.raw.prepare('SELECT count(*) AS n FROM entitlements').get().n;
    assert.equal(n, 1);
    // A second, different payment is recorded (for a refund) but changes nothing else.
    await grant(db, order.id, { id: 'pay_2', amount: 10000 }, 'webhook', NOW + 10);
    assert.equal(db.raw.prepare('SELECT count(*) AS n FROM payments').get().n, 2);
    assert.equal((await getOrder(db, order.id))?.razorpay_payment_id, 'pay_1');
  });

  it('still unlocks an order that had expired (late payment)', async () => {
    const { auth } = rzpRoutes();
    const order = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: false, now: NOW });
    db.raw.prepare(`UPDATE orders SET status = 'expired' WHERE id = ?`).run(order.id);
    assert.equal(await grant(db, order.id, { id: 'pay_late', amount: 10000 }, 'webhook', NOW), true);
    assert.equal(await owns(db, user.id, BUNDLE), true);
  });
});

describe('settlePayment', () => {
  it('ignores a payment of the wrong amount or currency', async () => {
    const { auth } = rzpRoutes();
    const order = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: false, now: NOW });
    assert.equal(await settlePayment(db, auth, order, payment({ amount: 100 }) as any, 'webhook', NOW), false);
    assert.equal(await settlePayment(db, auth, order, payment({ currency: 'USD' }) as any, 'webhook', NOW), false);
    assert.equal(await owns(db, user.id, BUNDLE), false);
  });

  it('captures an authorized payment before unlocking', async () => {
    const { auth, calls } = rzpRoutes({ 'POST /payments/pay_1/capture': () => payment({ status: 'captured' }) });
    const order = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: false, now: NOW });
    assert.equal(await settlePayment(db, auth, order, payment({ status: 'authorized' }) as any, 'reconcile', NOW), true);
    assert.ok(calls.some((c) => c.path === '/payments/pay_1/capture' && c.body.amount === 10000));
  });

  it('does not unlock a failed payment', async () => {
    const { auth } = rzpRoutes();
    const order = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: false, now: NOW });
    assert.equal(await settlePayment(db, auth, order, payment({ status: 'failed' }) as any, 'webhook', NOW), false);
  });
});

describe('handleWebhook', () => {
  it('unlocks on payment.captured for our Razorpay order', async () => {
    const { auth } = rzpRoutes();
    const order = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: false, now: NOW });
    const out = await handleWebhook(db, auth, { event: 'payment.captured', payload: { payment: { entity: payment({ order_id: order.razorpay_order_id }) as any } } }, NOW);
    assert.match(out, /paid/);
    assert.equal(await owns(db, user.id, BUNDLE), true);
  });

  it('unlocks on qr_code.credited using the order id in the QR notes', async () => {
    const { auth } = rzpRoutes();
    const order = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: true, now: NOW });
    await handleWebhook(
      db,
      auth,
      {
        event: 'qr_code.credited',
        payload: {
          qr_code: { entity: { id: order.razorpay_qr_id!, notes: { epq_order: order.id } } },
          payment: { entity: payment({ id: 'pay_qr', order_id: null }) as any },
        },
      },
      NOW,
    );
    assert.equal(await owns(db, user.id, BUNDLE), true);
  });

  it('ignores other events and unknown orders', async () => {
    const { auth } = rzpRoutes();
    assert.match(await handleWebhook(db, auth, { event: 'refund.created', payload: { payment: { entity: payment() as any } } }, NOW), /ignored/);
    assert.match(await handleWebhook(db, auth, { event: 'payment.captured', payload: { payment: { entity: payment({ order_id: 'order_other' }) as any } } }, NOW), /no order/);
  });
});

describe('money that went back', () => {
  const captured = (id: string, order: any) => ({ event: 'payment.captured', payload: { payment: { entity: payment({ id, order_id: order.razorpay_order_id }) as any } } });
  const refund = (id: string, order: any, amount = 10000) => ({
    event: 'refund.processed',
    payload: { payment: { entity: payment({ id, order_id: order.razorpay_order_id, amount_refunded: amount, status: 'captured' }) as any }, refund: { entity: { payment_id: id, amount } } },
  });
  const start = async (now = NOW) => {
    const { auth } = rzpRoutes();
    return { auth, order: await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: false, now }) };
  };

  it('locks the bundle again after a full refund, and nothing old opens it', async () => {
    const { auth, order } = await start();
    await handleWebhook(db, auth, captured('pay_1', order), NOW);
    assert.equal(await owns(db, user.id, BUNDLE), true);
    assert.match(await handleWebhook(db, auth, refund('pay_1', order), NOW + 1), /locked again/);
    assert.equal(await owns(db, user.id, BUNDLE), false);
    assert.equal((await getOrder(db, order.id))?.status, 'refunded');
    assert.deepEqual((await getMe(db, user)).orders, []);
    // Razorpay may send old news again, and so may someone with a copy of it.
    await handleWebhook(db, auth, captured('pay_1', order), NOW + 2);
    assert.equal(await grant(db, order.id, { id: 'pay_1', amount: 10000 }, 'checkout', NOW + 3), false);
    assert.match(await handleWebhook(db, auth, refund('pay_1', order), NOW + 4), /locked again/);
    assert.equal(await owns(db, user.id, BUNDLE), false);
  });

  it('a refund that is heard of before its payment keeps the bundle locked', async () => {
    const { auth, order } = await start();
    await handleWebhook(db, auth, refund('pay_1', order), NOW);
    await handleWebhook(db, auth, captured('pay_1', order), NOW + 1);
    assert.equal(await owns(db, user.id, BUNDLE), false);
  });

  it('gives back a payment made twice and keeps the bundle open', async () => {
    const { auth, order } = await start();
    await handleWebhook(db, auth, captured('pay_1', order), NOW);
    await handleWebhook(db, auth, captured('pay_2', order), NOW);
    assert.match(await handleWebhook(db, auth, refund('pay_2', order), NOW + 1), /still paid/);
    assert.equal(await owns(db, user.id, BUNDLE), true);
    await handleWebhook(db, auth, refund('pay_1', order), NOW + 2);
    assert.equal(await owns(db, user.id, BUNDLE), false);
  });

  it('a part of the money back takes nothing away; a lost dispute does', async () => {
    const { auth, order } = await start();
    await handleWebhook(db, auth, captured('pay_1', order), NOW);
    assert.match(await handleWebhook(db, auth, refund('pay_1', order, 5000), NOW), /nothing changed/);
    assert.equal(await owns(db, user.id, BUNDLE), true);
    await handleWebhook(db, auth, { event: 'payment.dispute.lost', payload: { payment: { entity: payment({ order_id: order.razorpay_order_id }) as any } } }, NOW);
    assert.equal(await owns(db, user.id, BUNDLE), false);
  });

  it('can be bought again after a refund', async () => {
    const first = await start();
    await handleWebhook(db, first.auth, captured('pay_1', first.order), NOW);
    await handleWebhook(db, first.auth, refund('pay_1', first.order), NOW);
    const auth = fakeRazorpay({ 'POST /orders': (b: any) => ({ id: 'order_again', amount: b.amount, currency: 'INR', status: 'created' }) }).auth;
    const order = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: false, now: NOW + 1000 });
    assert.notEqual(order.id, first.order.id);
    await handleWebhook(db, auth, captured('pay_2', order), NOW + 2000);
    assert.equal(await owns(db, user.id, BUNDLE), true);
  });
});

describe('payments that are not what they claim', () => {
  it('one payment cannot unlock two orders', async () => {
    const { auth } = rzpRoutes();
    const other = await upsertUser(db, { sub: 'google-2', email: 'b@example.com', name: 'B' }, 'en', NOW);
    const mine = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: false, now: NOW });
    const theirs = await openOrder(db, auth, { user: other, bundleId: 'neet-ug', title: 't', amount: 10000, qr: false, now: NOW });
    assert.equal(await settlePayment(db, auth, mine, payment() as any, 'checkout', NOW), true);
    assert.equal(await settlePayment(db, auth, theirs, payment() as any, 'checkout', NOW), false);
    assert.equal(await owns(db, other.id, 'neet-ug'), false);
  });

  it('buying one bundle opens that one only, for that buyer only', async () => {
    const { auth } = rzpRoutes();
    const other = await upsertUser(db, { sub: 'google-2', email: 'b@example.com', name: 'B' }, 'en', NOW);
    const order = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: false, now: NOW });
    await settlePayment(db, auth, order, payment() as any, 'webhook', NOW);
    assert.deepEqual(await Promise.all([owns(db, user.id, BUNDLE), owns(db, user.id, 'neet-ug'), owns(db, other.id, BUNDLE)]), [true, false, false]);
  });
});

describe('housekeeping', () => {
  it('stops someone who opens orders without end', async () => {
    const { auth } = rzpRoutes();
    for (let i = 0; i < ORDERS_AN_HOUR; i++) {
      assert.equal(await tooManyOrders(db, user.id, NOW), false);
      await openOrder(db, auth, { user, bundleId: `exam-${i}`, title: 't', amount: 10000, qr: false, now: NOW });
    }
    assert.equal(await tooManyOrders(db, user.id, NOW), true);
    assert.equal(await tooManyOrders(db, user.id, NOW + 3_600_001), false);
  });

  it('clears old sign-ins and counters', async () => {
    const day = 86_400_000;
    db.raw.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)').run('old', user.id, '', 0, NOW - 31 * day, 'new', user.id, '', 0, NOW - day);
    db.raw.prepare('INSERT INTO downloads VALUES (?, ?, 1), (?, ?, 1)').run(user.id, NOW / day - 20, user.id, Math.floor(NOW / day));
    await tidy(db, NOW);
    assert.deepEqual(db.raw.prepare('SELECT id FROM sessions').all().map((r: any) => r.id), ['new']);
    assert.equal(db.raw.prepare('SELECT count(*) AS n FROM downloads').get().n, 1);
  });
});

describe('reconcile', () => {
  it('finds a QR payment whose webhook never came, and expires stale orders', async () => {
    const { auth } = rzpRoutes({
      'GET /orders/order_rzp1/payments': () => ({ items: [] }),
      'GET /payments/qr_codes/qr_2/payments': () => ({ items: [payment({ id: 'pay_qr', order_id: null })] }),
      'GET /orders/order_rzp3/payments': () => ({ items: [] }),
    });
    const paid = await openOrder(db, auth, { user, bundleId: BUNDLE, title: 't', amount: 10000, qr: true, now: NOW });
    const other = await upsertUser(db, { sub: 'google-2', email: 'b@example.com', name: 'B' }, 'en', NOW);
    const stale = await openOrder(db, auth, { user: other, bundleId: BUNDLE, title: 't', amount: 10000, qr: false, now: NOW - ORDER_TTL_MS - 1 });

    const r = await reconcile(db, auth, NOW + 60_000);
    assert.equal(r.paid, 1);
    assert.equal(r.expired, 1);
    assert.equal((await getOrder(db, paid.id))?.status, 'paid');
    assert.equal((await getOrder(db, stale.id))?.status, 'expired');
    // Checked orders wait 30 s before being asked about again.
    assert.equal((await reconcile(db, auth, NOW + 70_000)).checked, 0);
  });
});
