// Razorpay Checkout's success handler posts here. A valid signature proves that
// the payment belongs to this order; whether the money has really arrived is
// asked from Razorpay itself, and only then the bundle unlocks.
import type { APIRoute } from 'astro';
import { fail, json, readJson, sameOrigin } from '../../../../server/http.ts';
import { getOrder, orderView, settlePayment } from '../../../../server/orders.ts';
import { closeQr, fetchPayment, verifyCheckoutSignature } from '../../../../server/razorpay.ts';
import { currentUser, env, rzpAuth } from '../../../../server/runtime.ts';

export const prerender = false;

export const POST: APIRoute = async ({ request, params, locals }) => {
  if (!sameOrigin(request)) return fail(403, 'bad_origin');
  const user = await currentUser(request);
  if (!user) return fail(401, 'signed_out');
  const order = await getOrder(env.DB, params.id ?? '');
  if (!order || order.user_id !== user.id) return fail(404, 'no_such_order');
  const body = await readJson<Record<string, unknown>>(request);
  const paymentId = String(body?.razorpay_payment_id ?? '');
  const rzpOrderId = String(body?.razorpay_order_id ?? '');
  const signature = String(body?.razorpay_signature ?? '');
  if (rzpOrderId !== order.razorpay_order_id) return fail(400, 'order_mismatch');
  const auth = rzpAuth();
  if (!(await verifyCheckoutSignature(rzpOrderId, paymentId, signature, auth.keySecret))) return fail(400, 'bad_signature');

  // If Razorpay does not answer now, the order stays open: the payment sheet
  // keeps asking, and the webhook and the every-minute check also settle it.
  const payment = await fetchPayment(auth, paymentId).catch(() => null);
  if (payment && payment.order_id === order.razorpay_order_id && (await settlePayment(env.DB, auth, order, payment, 'checkout', Date.now()))) {
    // Close the QR so that the same bundle cannot be paid for twice.
    if (order.razorpay_qr_id) locals.cfContext.waitUntil(closeQr(auth, order.razorpay_qr_id).catch(() => {}));
  }
  return json(orderView((await getOrder(env.DB, order.id)) ?? order, user));
};
