// The ₹100 buy flow in the payment sheet:
// sign in → create order → pay by UPI (QR on computers, UPI app on phones)
// → confirmed (webhook, Checkout signature or the reconciliation job) → unlocked.
import { api } from './api.ts';
import { signIn } from './auth.ts';
import { cfg, isPhone, s, setStatus } from './config.ts';
import { cachedMe, refreshMe, setMe } from './me.ts';

interface BundleRef {
  id: string;
  title: string;
  price: string;
  href: string;
}

interface OrderView {
  id: string;
  status: 'created' | 'awaiting_payment' | 'paid' | 'expired' | 'failed' | 'refunded';
  bundle_id: string;
  amount_paise: number;
  razorpay_order_id: string;
  qr: { image_url: string; expires_at: number } | null;
  prefill?: { name?: string; email?: string };
}

const sheet = document.getElementById('pay-sheet') as HTMLDialogElement;
const $ = <T extends Element = HTMLElement>(sel: string) => sheet.querySelector(sel) as T;
const status = $('#pay-status');
const panels = {
  signin: $('[data-panel=signin]'),
  pay: $('[data-panel=pay]'),
  done: $('[data-panel=done]'),
};
const qrWrap = $('[data-qr-wrap]');
const qrImg = $<HTMLImageElement>('[data-qr]');
const upiBtn = $<HTMLButtonElement>('[data-upi-app]');
const showQrBtn = $<HTMLButtonElement>('[data-show-qr]');
const actions = $('[data-pay-actions]');
const retryBtn = $<HTMLButtonElement>('[data-retry]');
const openLink = $<HTMLAnchorElement>('[data-open-bundle]');

let bundle: BundleRef;
let order: OrderView | null = null;
let run = 0; // increments on every open/close so stale async work stops
let pollTimer = 0;
let tickTimer = 0;

type Step = 'order' | 'payment' | 'confirmed' | 'unlocked';
const STEPS: Step[] = ['order', 'payment', 'confirmed', 'unlocked'];

function step(current: Step | null, doneUpTo: number) {
  STEPS.forEach((id, i) => {
    const li = sheet.querySelector(`[data-step=${id}]`)!;
    li.setAttribute('data-state', i < doneUpTo ? 'done' : id === current ? 'active' : 'todo');
  });
}

function show(panel: keyof typeof panels | null) {
  for (const [name, el] of Object.entries(panels)) el.hidden = name !== panel;
}

function retry(label: string | null, fn?: () => void) {
  actions.hidden = !label;
  if (label) {
    retryBtn.textContent = label;
    retryBtn.onclick = fn ?? null;
  }
}

function stopTimers() {
  clearTimeout(pollTimer);
  clearInterval(tickTimer);
}

const mmss = (ms: number) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

export function openPay(ref: BundleRef) {
  bundle = ref;
  order = null;
  run++;
  stopTimers();
  $('[data-pay-title]').textContent = s('pay.title', { bundle: ref.title });
  $('[data-pay-price]').textContent = `₹${ref.price}`;
  upiBtn.textContent = s('pay.upi_app', { price: ref.price });
  openLink.href = cfg.library;
  step('order', 0);
  show(null);
  retry(null);
  if (!sheet.open) sheet.showModal();
  start(run);
}

sheet.addEventListener('close', () => {
  run++;
  stopTimers();
});

async function start(myRun: number) {
  let me = cachedMe();
  if (!me.user) {
    show('signin');
    setStatus(status, 'waiting', s('pay.sign_in_first'));
    try {
      me = await signIn($('[data-gsi-button]'));
    } catch (e) {
      if (myRun !== run) return;
      setStatus(status, 'problem', (e as Error).message || s('auth.failed'));
      retry(s('pay.retry'), () => openPay(bundle));
      return;
    }
    if (myRun !== run) return;
    setStatus(status, 'done', s('auth.signed_in', { name: me.user?.name ?? '' }));
  }
  if (me.owned.includes(bundle.id)) return finished(true);
  await createOrder(myRun);
}

async function createOrder(myRun: number) {
  show(null);
  retry(null);
  step('order', 0);
  setStatus(status, 'working', s('pay.creating'));
  const wantQr = !isPhone();
  const res = await api<OrderView>('/api/orders', { method: 'POST', body: { bundle_id: bundle.id, qr: wantQr } });
  if (myRun !== run) return;
  if (res.status === 409) {
    await refreshMe();
    return finished(true);
  }
  if (res.status === 401) {
    setMe({ user: null, owned: [] });
    return start(myRun);
  }
  if (!res.ok) {
    setStatus(status, 'problem', s('pay.error'));
    return retry(s('pay.retry'), () => createOrder(run));
  }
  order = res.data;
  step('payment', 1);
  show('pay');
  showQrBtn.hidden = wantQr;
  if (order.qr) showQr(order.qr);
  else {
    qrWrap.hidden = true;
    setStatus(status, 'waiting', s('pay.waiting', { time: '' }).replace(/ · $/, ''));
  }
  poll(myRun);
}

function showQr(qr: { image_url: string; expires_at: number }) {
  qrImg.src = qr.image_url;
  qrWrap.hidden = false;
  showQrBtn.hidden = true;
  clearInterval(tickTimer);
  const tick = () => {
    const left = qr.expires_at * 1000 - Date.now();
    if (left <= 0) {
      clearInterval(tickTimer);
      qrWrap.hidden = true;
      setStatus(status, 'problem', s('pay.expired'));
      retry(s('pay.new_qr'), () => createOrder(run));
      return;
    }
    setStatus(status, 'waiting', s('pay.scan', { time: mmss(left) }));
  };
  tick();
  tickTimer = window.setInterval(tick, 1000);
}

// Phones: ask for a QR anyway (to scan from another phone) by creating a fresh order with one.
showQrBtn.addEventListener('click', async () => {
  const myRun = run;
  setStatus(status, 'working', s('pay.creating'));
  const res = await api<OrderView>('/api/orders', { method: 'POST', body: { bundle_id: bundle.id, qr: true } });
  if (myRun !== run || !res.ok) return;
  order = res.data;
  if (order.qr) showQr(order.qr);
});

upiBtn.addEventListener('click', () => openCheckout(run));

async function openCheckout(myRun: number) {
  if (!order) return;
  try {
    await loadCheckout();
  } catch {
    setStatus(status, 'problem', s('pay.error'));
    return;
  }
  const me = cachedMe();
  const rzp = new (window as any).Razorpay({
    key: cfg.razorpayKeyId,
    order_id: order.razorpay_order_id,
    amount: order.amount_paise,
    currency: 'INR',
    name: 'ExamPYQ',
    description: bundle.title,
    prefill: { name: me.user?.name, email: me.user?.email },
    theme: { color: '#016a71' },
    config: {
      display: {
        blocks: { upi: { name: 'UPI', instruments: [{ method: 'upi' }] } },
        sequence: ['block.upi'],
        preferences: { show_default_blocks: false },
      },
    },
    handler: async (r: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
      if (myRun !== run || !order) return;
      setStatus(status, 'working', s('pay.received', { price: bundle.price }));
      step('confirmed', 2);
      const res = await api<OrderView>(`/api/orders/${order.id}/verify`, { method: 'POST', body: r });
      if (myRun !== run) return;
      if (res.ok && res.data.status === 'paid') paid(myRun);
      // Otherwise keep polling: the webhook or the reconciliation job will confirm it.
    },
    modal: {
      ondismiss: () => {
        if (myRun === run && order?.status !== 'paid' && !order?.qr) setStatus(status, 'waiting', s('pay.waiting', { time: '' }).replace(/ · $/, ''));
      },
    },
  });
  rzp.on('payment.failed', () => {
    if (myRun === run) setStatus(status, 'problem', s('pay.failed'));
  });
  rzp.open();
}

let checkoutLoading: Promise<void> | null = null;
function loadCheckout(): Promise<void> {
  checkoutLoading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve();
    script.onerror = () => {
      checkoutLoading = null;
      reject(new Error('checkout'));
    };
    document.head.append(script);
  });
  return checkoutLoading;
}

function poll(myRun: number) {
  clearTimeout(pollTimer);
  pollTimer = window.setTimeout(async () => {
    if (myRun !== run || !order) return;
    if (document.hidden) return poll(myRun);
    const res = await api<OrderView>(`/api/orders/${order.id}`);
    if (myRun !== run) return;
    if (res.ok) {
      order = { ...order, status: res.data.status };
      if (res.data.status === 'paid') return paid(myRun);
      if (res.data.status === 'failed') setStatus(status, 'problem', s('pay.failed'));
    }
    poll(myRun);
  }, 2000);
}

async function paid(myRun: number) {
  stopTimers();
  show(null);
  qrWrap.hidden = true;
  step('confirmed', 2);
  setStatus(status, 'working', s('pay.received', { price: bundle.price }));
  await new Promise((r) => setTimeout(r, 500));
  if (myRun !== run) return;
  step('unlocked', 3);
  setStatus(status, 'working', s('pay.unlocking'));
  const me = cachedMe();
  if (!me.owned.includes(bundle.id)) setMe({ ...me, owned: [...me.owned, bundle.id] });
  await refreshMe();
  if (myRun !== run) return;
  finished(false);
}

function finished(already: boolean) {
  stopTimers();
  step(null, 4);
  show('done');
  retry(null);
  setStatus(status, 'done', already ? s('pay.already') : s('pay.done', { bundle: bundle.title }));
}
