// The few Razorpay calls ExamPYQ needs, with WebCrypto signatures.
// Docs: https://razorpay.com/docs/api/ (Orders, QR Codes, Payments, Webhooks).

const API = 'https://api.razorpay.com/v1';

export interface RazorpayAuth {
  keyId: string;
  keySecret: string;
  /** For tests. */
  fetch?: typeof fetch;
}

export interface RzpPayment {
  id: string;
  entity: 'payment';
  amount: number;
  /** Paise given back so far. */
  amount_refunded?: number;
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  order_id: string | null;
  method?: string;
  notes?: Record<string, string> | [];
  created_at: number;
}

export interface RzpOrder {
  id: string;
  amount: number;
  currency: string;
  status: 'created' | 'attempted' | 'paid';
}

export interface RzpQr {
  id: string;
  image_url: string;
  status: 'active' | 'closed';
  close_by: number;
  notes?: Record<string, string> | [];
}

export class RazorpayError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(auth: RazorpayAuth, method: string, path: string, body?: unknown): Promise<T> {
  if (!auth.keyId || !auth.keySecret) throw new RazorpayError(0, 'Razorpay keys are not set');
  const res = await (auth.fetch ?? fetch)(`${API}${path}`, {
    method,
    headers: {
      authorization: `Basic ${btoa(`${auth.keyId}:${auth.keySecret}`)}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as any;
  if (!res.ok) throw new RazorpayError(res.status, data?.error?.description ?? `Razorpay ${method} ${path} failed`);
  return data as T;
}

export function createOrder(auth: RazorpayAuth, o: { amount: number; receipt: string; notes: Record<string, string> }) {
  return call<RzpOrder>(auth, 'POST', '/orders', { amount: o.amount, currency: 'INR', receipt: o.receipt, notes: o.notes });
}

/** A single-use UPI QR for exactly `amount` paise that closes itself at `closeBy` (Unix seconds). */
export function createQr(
  auth: RazorpayAuth,
  q: { amount: number; closeBy: number; name: string; description: string; notes: Record<string, string> },
) {
  return call<RzpQr>(auth, 'POST', '/payments/qr_codes', {
    type: 'upi_qr',
    name: q.name.slice(0, 40),
    usage: 'single_use',
    fixed_amount: true,
    payment_amount: q.amount,
    description: q.description.slice(0, 120),
    close_by: q.closeBy,
    notes: q.notes,
  });
}

export function closeQr(auth: RazorpayAuth, qrId: string) {
  return call<RzpQr>(auth, 'POST', `/payments/qr_codes/${encodeURIComponent(qrId)}/close`);
}

export async function fetchOrderPayments(auth: RazorpayAuth, orderId: string): Promise<RzpPayment[]> {
  const r = await call<{ items: RzpPayment[] }>(auth, 'GET', `/orders/${encodeURIComponent(orderId)}/payments`);
  return r.items ?? [];
}

export async function fetchQrPayments(auth: RazorpayAuth, qrId: string): Promise<RzpPayment[]> {
  const r = await call<{ items: RzpPayment[] }>(auth, 'GET', `/payments/qr_codes/${encodeURIComponent(qrId)}/payments`);
  return r.items ?? [];
}

export function fetchPayment(auth: RazorpayAuth, paymentId: string) {
  return call<RzpPayment>(auth, 'GET', `/payments/${encodeURIComponent(paymentId)}`);
}

/** Only needed if automatic capture is off in the Razorpay dashboard. */
export function capturePayment(auth: RazorpayAuth, paymentId: string, amount: number) {
  return call<RzpPayment>(auth, 'POST', `/payments/${encodeURIComponent(paymentId)}/capture`, { amount, currency: 'INR' });
}

// ---- Signatures -----------------------------------------------------------

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}

function equal(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** X-Razorpay-Signature: HMAC-SHA256 of the raw request body with the webhook secret. */
export async function verifyWebhookSignature(rawBody: string, signature: string | null, webhookSecret: string): Promise<boolean> {
  if (!signature || !webhookSecret) return false;
  return equal(await hmacHex(webhookSecret, rawBody), signature.trim().toLowerCase());
}

/** Checkout handler: HMAC-SHA256 of "<order_id>|<payment_id>" with the key secret. */
export async function verifyCheckoutSignature(orderId: string, paymentId: string, signature: string, keySecret: string): Promise<boolean> {
  if (!orderId || !paymentId || !signature || !keySecret) return false;
  return equal(await hmacHex(keySecret, `${orderId}|${paymentId}`), signature.trim().toLowerCase());
}

/** For tests and for building test webhooks. */
export const _hmacHex = hmacHex;
