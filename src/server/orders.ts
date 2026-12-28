// Users, orders and entitlements in D1, and the one place a bundle is unlocked.
// A payment can be confirmed three ways (webhook, Checkout signature, polling
// Razorpay); grant() is idempotent, so whichever arrives first wins.
import type { D1Database } from '@cloudflare/workers-types';
import { newId } from './http.ts';
import * as rzp from './razorpay.ts';
import type { RazorpayAuth, RzpPayment } from './razorpay.ts';

export type OrderStatus = 'created' | 'awaiting_payment' | 'paid' | 'expired' | 'failed' | 'refunded';

export interface OrderRow {
  id: string;
  user_id: string;
  bundle_id: string;
  amount_paise: number;
  status: OrderStatus;
  razorpay_order_id: string | null;
  razorpay_qr_id: string | null;
  razorpay_payment_id: string | null;
  qr_image_url: string | null;
  qr_expires_at: number | null;
  created_at: number;
  checked_at: number | null;
  paid_at: number | null;
}

export interface UserRow {
  id: string;
  google_sub: string;
  email: string;
  name: string;
  lang: string;
}

/** Unpaid orders are checked with Razorpay for this long, then expire. */
export const ORDER_TTL_MS = 30 * 60_000;
/** A UPI QR stays open for 10 minutes (plus a little slack for slow phones). */
export const QR_TTL_MS = 10 * 60_000 + 30_000;
/** How often an open payment sheet may make us ask Razorpay directly. */
export const POLL_CHECK_MS = 8_000;

// ---- Users -----------------------------------------------------------------

export async function upsertUser(
  db: D1Database,
  p: { sub: string; email: string; name: string },
  lang: string,
  now: number,
): Promise<UserRow> {
  const row = await db
    .prepare(
      `INSERT INTO users (id, google_sub, email, name, lang, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email, name = excluded.name
       RETURNING id, google_sub, email, name, lang`,
    )
    .bind(newId('usr'), p.sub, p.email, p.name, lang, now)
    .first<UserRow>();
  if (!row) throw new Error('could not save user');
  return row;
}

export async function setUserLang(db: D1Database, id: string, lang: string) {
  await db.prepare('UPDATE users SET lang = ?2 WHERE id = ?1').bind(id, lang).run();
}

export interface Me {
  user: { name: string; email: string; lang: string } | null;
  owned: string[];
  orders: Array<{ bundle_id: string; amount_paise: number; paid_at: number }>;
}

export async function getMe(db: D1Database, user: UserRow): Promise<Me> {
  const [owned, orders] = await db.batch([
    db.prepare('SELECT bundle_id FROM entitlements WHERE user_id = ?1 ORDER BY granted_at DESC').bind(user.id),
    db
      .prepare(`SELECT bundle_id, amount_paise, paid_at FROM orders WHERE user_id = ?1 AND status = 'paid' ORDER BY paid_at DESC LIMIT 100`)
      .bind(user.id),
  ]);
  return {
    user: { name: user.name, email: user.email, lang: user.lang },
    owned: (owned.results as Array<{ bundle_id: string }>).map((r) => r.bundle_id),
    orders: orders.results as Me['orders'],
  };
}

// ---- Orders ----------------------------------------------------------------

export async function owns(db: D1Database, userId: string, bundleId: string): Promise<boolean> {
  const row = await db.prepare('SELECT 1 AS ok FROM entitlements WHERE user_id = ?1 AND bundle_id = ?2').bind(userId, bundleId).first();
  return !!row;
}

export const getOrder = (db: D1Database, id: string) => db.prepare('SELECT * FROM orders WHERE id = ?1').bind(id).first<OrderRow>();

/** The newest unpaid order for this bundle that Razorpay can still be paid on. */
export const findOpenOrder = (db: D1Database, userId: string, bundleId: string, now: number) =>
  db
    .prepare(
      `SELECT * FROM orders WHERE user_id = ?1 AND bundle_id = ?2 AND status IN ('created', 'awaiting_payment')
       AND created_at > ?3 ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(userId, bundleId, now - ORDER_TTL_MS + 5 * 60_000)
    .first<OrderRow>();

/** More new orders than this in an hour is a script, not a buyer (an open order is used again). */
export const ORDERS_AN_HOUR = 20;

export async function tooManyOrders(db: D1Database, userId: string, now: number): Promise<boolean> {
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM orders WHERE user_id = ?1 AND created_at > ?2')
    .bind(userId, now - 3_600_000)
    .first<{ n: number }>();
  return (row?.n ?? 0) >= ORDERS_AN_HOUR;
}

const notesOf = (n: unknown): Record<string, string> => (n && !Array.isArray(n) && typeof n === 'object' ? (n as Record<string, string>) : {});

/**
 * Create (or reuse) an order for a bundle, with a fresh UPI QR when asked for.
 * The Razorpay order is always made so the buyer can switch to a UPI app.
 */
export async function openOrder(
  db: D1Database,
  auth: RazorpayAuth,
  o: { user: UserRow; bundleId: string; title: string; amount: number; qr: boolean; now: number },
): Promise<OrderRow> {
  let order = await findOpenOrder(db, o.user.id, o.bundleId, o.now);
  if (!order) {
    const id = newId('ord');
    const rzpOrder = await rzp.createOrder(auth, {
      amount: o.amount,
      receipt: id,
      notes: { epq_order: id, bundle: o.bundleId },
    });
    order = {
      id,
      user_id: o.user.id,
      bundle_id: o.bundleId,
      amount_paise: o.amount,
      status: 'awaiting_payment',
      razorpay_order_id: rzpOrder.id,
      razorpay_qr_id: null,
      razorpay_payment_id: null,
      qr_image_url: null,
      qr_expires_at: null,
      created_at: o.now,
      checked_at: null,
      paid_at: null,
    };
    await db
      .prepare(
        `INSERT INTO orders (id, user_id, bundle_id, amount_paise, status, razorpay_order_id, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
      )
      .bind(order.id, order.user_id, order.bundle_id, order.amount_paise, order.status, order.razorpay_order_id, order.created_at)
      .run();
  }
  // A QR needs at least a minute left on it to be worth showing.
  if (o.qr && !(order.qr_expires_at && order.qr_expires_at > o.now + 60_000)) {
    const old = order.razorpay_qr_id;
    let qr: rzp.RzpQr;
    try {
      qr = await rzp.createQr(auth, {
        amount: order.amount_paise,
        closeBy: Math.floor((o.now + QR_TTL_MS) / 1000),
        name: 'ExamPYQ',
        description: o.title,
        notes: { epq_order: order.id, bundle: order.bundle_id },
      });
    } catch (e) {
      // Razorpay turns QR codes on per account, on request. Without one, the
      // buyer can still pay this order in Razorpay's own window.
      console.error(`order ${order.id}: no QR code: ${(e as Error).message}`);
      return { ...order, qr_image_url: null, qr_expires_at: null };
    }
    order = { ...order, razorpay_qr_id: qr.id, qr_image_url: qr.image_url, qr_expires_at: o.now + QR_TTL_MS };
    await db
      .prepare('UPDATE orders SET razorpay_qr_id = ?2, qr_image_url = ?3, qr_expires_at = ?4 WHERE id = ?1')
      .bind(order.id, qr.id, qr.image_url, order.qr_expires_at)
      .run();
    // An older QR for the same order might still be open: close it so nobody pays twice.
    if (old) await rzp.closeQr(auth, old).catch(() => {});
  }
  return order;
}

export interface OrderView {
  id: string;
  status: OrderStatus;
  bundle_id: string;
  amount_paise: number;
  razorpay_order_id: string | null;
  /** `expires_in` is in milliseconds from now: the buyer's own clock may be wrong. */
  qr: { image_url: string; expires_in: number } | null;
  prefill: { name: string; email: string };
}

export function orderView(order: OrderRow, user: Pick<UserRow, 'name' | 'email'>): OrderView {
  return {
    id: order.id,
    status: order.status,
    bundle_id: order.bundle_id,
    amount_paise: order.amount_paise,
    razorpay_order_id: order.razorpay_order_id,
    qr: order.qr_image_url && order.qr_expires_at ? { image_url: order.qr_image_url, expires_in: Math.max(0, order.qr_expires_at - Date.now()) } : null,
    prefill: { name: user.name, email: user.email },
  };
}

// ---- Unlocking -------------------------------------------------------------

export type PaymentSource = 'webhook' | 'checkout' | 'reconcile';

/**
 * Mark the order paid and give its buyer the bundle, in one transaction.
 * Safe to call any number of times for the same payment. Returns true when the
 * order is paid afterwards.
 */
export async function grant(
  db: D1Database,
  orderId: string,
  payment: { id: string; amount: number; method?: string | null },
  source: PaymentSource,
  now: number,
): Promise<boolean> {
  const results = await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO payments (razorpay_payment_id, order_id, amount_paise, method, source, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      )
      .bind(payment.id, orderId, payment.amount, payment.method ?? null, source, now),
    db
      .prepare(
        // The payment has to be this order's own, and still ours: one that was
        // refunded, or that belongs to another order, unlocks nothing.
        `UPDATE orders SET status = 'paid', paid_at = ?2, razorpay_payment_id = COALESCE(razorpay_payment_id, ?3)
         WHERE id = ?1 AND status IN ('created', 'awaiting_payment', 'expired', 'failed')
           AND EXISTS (SELECT 1 FROM payments WHERE razorpay_payment_id = ?3 AND order_id = ?1 AND refunded_at IS NULL)`,
      )
      .bind(orderId, now, payment.id),
    db
      .prepare(
        `INSERT OR IGNORE INTO entitlements (user_id, bundle_id, order_id, granted_at)
         SELECT user_id, bundle_id, id, ?2 FROM orders WHERE id = ?1 AND status = 'paid'`,
      )
      .bind(orderId, now),
    db.prepare(`SELECT status, razorpay_payment_id FROM orders WHERE id = ?1`).bind(orderId),
  ]);
  const after = results[3].results[0] as { status: OrderStatus; razorpay_payment_id: string } | undefined;
  if (after?.status === 'paid' && after.razorpay_payment_id !== payment.id) {
    // A second payment for an order that was already paid (QR and UPI app both used).
    console.warn(`order ${orderId}: extra payment ${payment.id}; refund it from the Razorpay dashboard`);
  }
  return after?.status === 'paid';
}

/**
 * Act on a payment Razorpay told us about. Captured payments of the right
 * amount unlock the order; authorized ones are captured first (only happens
 * when automatic capture is off in the dashboard).
 */
export async function settlePayment(
  db: D1Database,
  auth: RazorpayAuth,
  order: Pick<OrderRow, 'id' | 'amount_paise'>,
  payment: RzpPayment,
  source: PaymentSource,
  now: number,
): Promise<boolean> {
  if (payment.amount !== order.amount_paise || payment.currency !== 'INR') {
    console.warn(`order ${order.id}: payment ${payment.id} is ${payment.amount} ${payment.currency}, expected ${order.amount_paise} INR`);
    return false;
  }
  let status = payment.status;
  if (status === 'authorized') {
    try {
      status = (await rzp.capturePayment(auth, payment.id, payment.amount)).status;
    } catch (e) {
      console.warn(`order ${order.id}: could not capture ${payment.id}: ${(e as Error).message}`);
      return false;
    }
  }
  if (status !== 'captured') return false;
  return grant(db, order.id, { id: payment.id, amount: payment.amount, method: payment.method }, source, now);
}

/**
 * The money went back: note it, and take the bundle away again unless another
 * payment still covers it. Safe to call any number of times.
 */
export async function revoke(db: D1Database, order: Pick<OrderRow, 'id' | 'user_id' | 'bundle_id'>, payment: { id: string; amount: number }, now: number): Promise<boolean> {
  const results = await db.batch([
    // Also when we never heard of the payment, so that late news of it cannot unlock anything.
    db
      .prepare(
        `INSERT INTO payments (razorpay_payment_id, order_id, amount_paise, source, created_at, refunded_at) VALUES (?1, ?2, ?3, 'webhook', ?4, ?4)
         ON CONFLICT (razorpay_payment_id) DO UPDATE SET refunded_at = COALESCE(refunded_at, excluded.refunded_at)`,
      )
      .bind(payment.id, order.id, payment.amount, now),
    db
      .prepare(
        `UPDATE orders SET status = 'refunded' WHERE id = ?1 AND status = 'paid'
           AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id = ?1 AND refunded_at IS NULL)`,
      )
      .bind(order.id),
    db
      .prepare(`DELETE FROM entitlements WHERE order_id = ?1 AND EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND status = 'refunded')`)
      .bind(order.id),
    // They may have paid for the same bundle with another order.
    db
      .prepare(
        `INSERT OR IGNORE INTO entitlements (user_id, bundle_id, order_id, granted_at)
         SELECT user_id, bundle_id, id, ?3 FROM orders WHERE user_id = ?1 AND bundle_id = ?2 AND status = 'paid' LIMIT 1`,
      )
      .bind(order.user_id, order.bundle_id, now),
    db.prepare('SELECT 1 AS ok FROM entitlements WHERE user_id = ?1 AND bundle_id = ?2').bind(order.user_id, order.bundle_id),
  ]);
  return results[4].results.length === 0;
}

/** Ask Razorpay whether an unpaid order has been paid, by UPI app or by QR. */
export async function checkOrder(db: D1Database, auth: RazorpayAuth, order: OrderRow, now: number): Promise<boolean> {
  await db.prepare('UPDATE orders SET checked_at = ?2 WHERE id = ?1').bind(order.id, now).run();
  const lists = await Promise.all([
    order.razorpay_order_id ? rzp.fetchOrderPayments(auth, order.razorpay_order_id).catch(() => []) : [],
    order.razorpay_qr_id ? rzp.fetchQrPayments(auth, order.razorpay_qr_id).catch(() => []) : [],
  ]);
  for (const p of lists.flat()) {
    if (p.status === 'captured' || p.status === 'authorized') {
      if (await settlePayment(db, auth, order, p, 'reconcile', now)) return true;
    }
  }
  return false;
}

/** The every-minute job: catch payments whose webhook never arrived, expire stale orders. */
export async function reconcile(db: D1Database, auth: RazorpayAuth, now: number, limit = 10) {
  const { results } = await db
    .prepare(
      `SELECT * FROM orders WHERE status IN ('created', 'awaiting_payment') AND created_at > ?1
       AND COALESCE(checked_at, 0) < ?2 ORDER BY COALESCE(checked_at, 0) LIMIT ?3`,
    )
    .bind(now - ORDER_TTL_MS, now - 30_000, limit)
    .all<OrderRow>();
  let paid = 0;
  for (const order of results) if (await checkOrder(db, auth, order, now)) paid++;
  const expired = await db
    .prepare(`UPDATE orders SET status = 'expired' WHERE status IN ('created', 'awaiting_payment') AND created_at <= ?1`)
    .bind(now - ORDER_TTL_MS)
    .run();
  return { checked: results.length, paid, expired: expired.meta.changes ?? 0 };
}

/** Rows nobody needs any more. Called once a day. */
export async function tidy(db: D1Database, now: number) {
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE last_seen_at < ?1').bind(now - 30 * 86_400_000),
    db.prepare('DELETE FROM downloads WHERE day < ?1').bind(Math.floor(now / 86_400_000) - 7),
  ]);
}

// ---- Webhooks --------------------------------------------------------------

interface WebhookEvent {
  event: string;
  payload: {
    payment?: { entity: RzpPayment };
    qr_code?: { entity: { id: string; notes?: Record<string, string> | [] } };
    refund?: { entity: { payment_id: string; amount: number } };
  };
}

/** The order a payment was for: noted when it arrived, or found by its Razorpay order or QR code. */
async function orderOfPayment(db: D1Database, payment: RzpPayment): Promise<OrderRow | null> {
  const known = await db
    .prepare('SELECT o.* FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.razorpay_payment_id = ?1')
    .bind(payment.id)
    .first<OrderRow>();
  if (known || !payment.order_id) return known;
  return db.prepare('SELECT * FROM orders WHERE razorpay_order_id = ?1').bind(payment.order_id).first<OrderRow>();
}

/** Returns what happened, for the log. Unknown events are fine: Razorpay only needs a 200. */
export async function handleWebhook(db: D1Database, auth: RazorpayAuth, body: WebhookEvent, now: number): Promise<string> {
  const payment = body?.payload?.payment?.entity;
  if (!payment) return `ignored ${body?.event}`;
  let order: OrderRow | null = null;
  if (body.event === 'refund.processed' || body.event === 'payment.dispute.lost') {
    // A part of the money back (a goodwill gesture) takes nothing away.
    const back = body.event === 'payment.dispute.lost' ? payment.amount : Math.max(payment.amount_refunded ?? 0, body.payload.refund?.entity.amount ?? 0);
    if (back < payment.amount) return `${body.event}: part of ${payment.id}, nothing changed`;
    order = await orderOfPayment(db, payment);
    if (!order) return `${body.event}: no order for payment ${payment.id}`;
    const locked = await revoke(db, order, payment, now);
    return `${body.event}: order ${order.id}, ${locked ? 'bundle locked again' : 'bundle still paid by another payment'}`;
  }
  if (body.event === 'qr_code.credited') {
    const qr = body.payload.qr_code?.entity;
    const ours = notesOf(qr?.notes).epq_order;
    order = ours ? await getOrder(db, ours) : null;
    if (!order && qr?.id) order = await db.prepare('SELECT * FROM orders WHERE razorpay_qr_id = ?1').bind(qr.id).first<OrderRow>();
  } else if (body.event === 'payment.captured' || body.event === 'order.paid') {
    if (payment.order_id) {
      order = await db.prepare('SELECT * FROM orders WHERE razorpay_order_id = ?1').bind(payment.order_id).first<OrderRow>();
    }
  } else {
    return `ignored ${body.event}`;
  }
  if (!order) return `${body.event}: no order for payment ${payment.id}`;
  const ok = await settlePayment(db, auth, order, payment, 'webhook', now);
  return `${body.event}: order ${order.id} ${ok ? 'paid' : 'not paid'}`;
}
