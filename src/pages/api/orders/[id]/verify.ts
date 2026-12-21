// Razorpay Checkout's success handler posts here. A valid signature proves
// the payment belongs to this order, so the bundle unlocks at once.
import type { APIRoute } from 'astro';
import { fail, json, readJson, sameOrigin } from '../../../../server/http.ts';
import { getOrder, grant, orderView, settlePayment } from '../../../../server/orders.ts';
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
  if (!(await verifyCheckoutSignature(rzpOrderId, paymentId, signature, env.RAZORPAY_KEY_SECRET))) return fail(400, 'bad_signature');

  const now = Date.now();
  await grant(env.DB, order.id, { id: paymentId, amount: order.amount_paise, method: 'upi' }, 'checkout', now);
  const auth = rzpAuth();
  locals.cfContext.waitUntil(
    (async () => {
      // Make sure the money is captured (only matters if auto-capture is off),
      // and close the QR so the same bundle cannot be paid for twice.
      const payment = await fetchPayment(auth, paymentId).catch(() => null);
      if (payment?.status === 'authorized') await settlePayment(env.DB, auth, order, payment, 'checkout', now);
      if (order.razorpay_qr_id) await closeQr(auth, order.razorpay_qr_id).catch(() => {});
    })(),
  );
  return json(orderView((await getOrder(env.DB, order.id)) ?? order, user));
};
