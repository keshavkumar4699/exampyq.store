// Start paying for a bundle: a Razorpay order (for UPI apps) and, on
// computers, a single-use UPI QR. Reuses the buyer's open order if any.
import type { APIRoute } from 'astro';
import { getBundle, isBuyable } from '../../../server/catalogue.ts';
import { fail, json, readJson, sameOrigin } from '../../../server/http.ts';
import { findOpenOrder, openOrder, orderView, owns, tooManyOrders } from '../../../server/orders.ts';
import { RazorpayError } from '../../../server/razorpay.ts';
import { currentUser, env, rzpAuth } from '../../../server/runtime.ts';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  if (!sameOrigin(request)) return fail(403, 'bad_origin');
  const user = await currentUser(request);
  if (!user) return fail(401, 'signed_out');
  const body = await readJson<{ bundle_id?: unknown; qr?: unknown }>(request);
  const bundleId = typeof body?.bundle_id === 'string' ? body.bundle_id : '';
  const bundle = getBundle(bundleId);
  if (!bundle || !isBuyable(bundleId)) return fail(404, 'no_such_bundle');
  if (await owns(env.DB, user.id, bundleId)) return fail(409, 'already_owned');
  const now = Date.now();
  if (!(await findOpenOrder(env.DB, user.id, bundleId, now)) && (await tooManyOrders(env.DB, user.id, now))) return fail(429, 'slow_down');
  try {
    const order = await openOrder(env.DB, rzpAuth(), {
      user,
      bundleId,
      title: bundle.title,
      amount: bundle.price_paise,
      qr: body?.qr === true,
      now,
    });
    return json(orderView(order, user), 201);
  } catch (e) {
    console.error('create order failed', e instanceof RazorpayError ? `${e.status} ${e.message}` : e);
    return fail(502, 'payment_provider');
  }
};
