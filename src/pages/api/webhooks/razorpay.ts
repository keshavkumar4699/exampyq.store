// Razorpay webhook (payment.captured, order.paid, qr_code.credited).
// Set it up in the Razorpay dashboard: URL https://exampyq.store/api/webhooks/razorpay
import type { APIRoute } from 'astro';
import { fail, json, readText } from '../../../server/http.ts';
import { handleWebhook } from '../../../server/orders.ts';
import { verifyWebhookSignature } from '../../../server/razorpay.ts';
import { env, rzpAuth, webhookSecret } from '../../../server/runtime.ts';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const raw = await readText(request, 256_000);
  if (raw === null) return fail(413, 'too_large');
  const ok = await verifyWebhookSignature(raw, request.headers.get('x-razorpay-signature'), webhookSecret());
  if (!ok) return fail(400, 'bad_signature');
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return fail(400, 'bad_json');
  }
  const result = await handleWebhook(env.DB, rzpAuth(), event, Date.now());
  console.log(`webhook ${result}`);
  return json({ ok: true });
};
