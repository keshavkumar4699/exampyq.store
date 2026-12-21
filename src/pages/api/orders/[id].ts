// The payment sheet polls this every 2 seconds. If the webhook is late, it
// asks Razorpay itself, at most every few seconds per order.
import type { APIRoute } from 'astro';
import { fail, json } from '../../../server/http.ts';
import { POLL_CHECK_MS, checkOrder, getOrder, orderView } from '../../../server/orders.ts';
import { currentUser, env, rzpAuth } from '../../../server/runtime.ts';

export const prerender = false;

export const GET: APIRoute = async ({ request, params }) => {
  const user = await currentUser(request);
  if (!user) return fail(401, 'signed_out');
  let order = await getOrder(env.DB, params.id ?? '');
  if (!order || order.user_id !== user.id) return fail(404, 'no_such_order');
  const now = Date.now();
  const open = order.status === 'created' || order.status === 'awaiting_payment';
  if (open && now - (order.checked_at ?? order.created_at) > POLL_CHECK_MS) {
    if (await checkOrder(env.DB, rzpAuth(), order, now)) order = (await getOrder(env.DB, order.id)) ?? order;
  }
  return json(orderView(order, user));
};
