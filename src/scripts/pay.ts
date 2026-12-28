// The ₹100 buy flow in the payment sheet:
// sign in → create order → pay by UPI (QR on computers, UPI app on phones)
// → confirmed (webhook, Checkout signature or the reconciliation job) → unlocked.
import { api } from './api.ts';
import { signIn } from './auth.ts';
import { busy, cfg, isPhone, s, setStatus } from './config.ts';
import { cachedMe, refreshMe, setMe, signedOut } from './me.ts';
import { offline, onceOnline } from './net.ts';
import { play } from './sound.ts';
import { toast } from './toast.ts';

interface BundleRef {
  id: string;
  title: string;
  price: string;
}

interface OrderView {
  id: string;
  status: 'created' | 'awaiting_payment' | 'paid' | 'expired' | 'failed' | 'refunded';
  bundle_id: string;
  amount_paise: number;
  razorpay_order_id: string;
  qr: { image_url: string; expires_in: number } | null;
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
const qrTime = $('[data-qr-time]');
const upiBtn = $<HTMLButtonElement>('[data-upi-app]');
const showQrBtn = $<HTMLButtonElement>('[data-show-qr]');
const actions = $('[data-pay-actions]');
const retryBtn = $<HTMLButtonElement>('[data-retry]');
const congrats = $('[data-pay-congrats]');
const prize = $('[data-pay-prize]');
const openLink = $<HTMLAnchorElement>('[data-open-bundle]');
const downloadBtn = $<HTMLButtonElement>('[data-download-all]');
const info = $('[data-pay-info]');
const orderNo = $('[data-pay-order]');

/** The notebook they just bought: the one that is on this page already. */
const bundleNotebook = (id: string, title: string) =>
  [...document.querySelectorAll('.nb')].find((n) => n.closest('article, [data-pick], main')?.querySelector(`[data-buy="${CSS.escape(id)}"]`) && n.querySelector('b')?.textContent?.replace(/[\u00a0\u200b]/g, ' ').trim() === title.replace(/[\u00a0\u200b]/g, ' ').trim())?.outerHTML ?? '';

/** What is going on behind this step and what comes next, in plain words. */
const explain = (key: string | null) => (info.textContent = key ? s(key, { price: bundle.price }) : '');

let bundle: BundleRef;
let order: OrderView | null = null;
let run = 0; // increments on every open/close so stale async work stops
let pollTimer = 0;
let tickTimer = 0;
let pollFrom = 0;
/** A QR was shown or a UPI app opened, so money may be on its way. */
let couldHavePaid = false;
let cancelRetry: (() => void) | null = null;
/** Razorpay's window, while it is open. Ours steps aside then: a modal dialog
 *  makes everything outside it unusable, Razorpay's window included. */
let razorpay: { open(): void; close(): void; on(event: string, fn: () => void): void } | null = null;

type Step = 'order' | 'payment' | 'confirmed' | 'unlocked';
const STEPS: Step[] = ['order', 'payment', 'confirmed', 'unlocked'];

let stepsDone = 0;

function step(current: Step | null, doneUpTo: number) {
  if (doneUpTo > stepsDone && doneUpTo < STEPS.length) play('step');
  stepsDone = doneUpTo;
  STEPS.forEach((id, i) => {
    const li = sheet.querySelector(`[data-step=${id}]`)!;
    li.setAttribute('data-state', i < doneUpTo ? 'done' : id === current ? 'active' : 'todo');
    if (id === current) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
}

function comeBack() {
  const theirs = razorpay;
  razorpay = null;
  if (!sheet.open) sheet.showModal();
  // Does nothing when it has already closed itself.
  theirs?.close();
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

/** Says what went wrong. Offline, it carries on by itself once the connection is back. */
function problem(text: string, again: () => void, label = s('common.retry')) {
  cancelRetry?.();
  cancelRetry = null;
  if (offline()) {
    const myRun = run;
    setStatus(status, 'waiting', s('net.offline'));
    cancelRetry = onceOnline(() => myRun === run && again());
    return retry(null);
  }
  setStatus(status, 'problem', text);
  explain(null);
  play('problem');
  retry(label, again);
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
  couldHavePaid = false;
  run++;
  stopTimers();
  $('[data-pay-title]').textContent = s('pay.title', { bundle: ref.title });
  $('[data-pay-price]').textContent = `₹${ref.price}`;
  upiBtn.textContent = s('pay.upi_app', { price: ref.price });
  qrImg.alt = s('pay.qr_alt', { price: ref.price });
  openLink.href = `${cfg.library}#${ref.id}`;
  downloadBtn.dataset.downloadAll = ref.id;
  orderNo.textContent = '';
  explain(null);
  stepsDone = 0;
  step('order', 0);
  show(null);
  retry(null);
  comeBack();
  start(run);
}

sheet.addEventListener('close', () => {
  if (razorpay || sheet.open) return;
  run++;
  stopTimers();
  if (order && couldHavePaid && (order.status === 'created' || order.status === 'awaiting_payment')) follow(order.id, bundle);
});

async function start(myRun: number) {
  // The shop can be open before Razorpay is switched on.
  if (!cfg.razorpayKeyId) return setStatus(status, 'waiting', s('pay.not_ready'));
  let me = cachedMe();
  if (!me.user) {
    show('signin');
    setStatus(status, 'waiting', s('pay.sign_in_first'));
    explain('pay.info_signin');
    try {
      me = await signIn($('[data-gsi-button]'));
    } catch (e) {
      if (myRun !== run) return;
      return problem((e as Error).message || s('auth.failed'), () => openPay(bundle));
    }
    if (myRun !== run) return;
    setStatus(status, 'done', s('auth.signed_in', { name: me.user?.name || me.user?.email || '' }));
    play('step');
  }
  if (me.owned.includes(bundle.id)) return finished(true);
  await createOrder(myRun);
}

async function createOrder(myRun: number) {
  show(null);
  retry(null);
  step('order', 0);
  setStatus(status, 'working', s('pay.creating'));
  explain('pay.info_order');
  const wantQr = !isPhone();
  const res = await api<OrderView>('/api/orders', { method: 'POST', body: { bundle_id: bundle.id, qr: wantQr } });
  if (myRun !== run) return;
  if (res.status === 409) {
    await refreshMe();
    return finished(true);
  }
  if (res.status === 401) {
    signedOut();
    return start(myRun);
  }
  if (res.status === 429) return problem(s('common.too_many'), () => createOrder(run));
  if (!res.ok) return problem(s('common.error'), () => createOrder(run));
  order = res.data;
  step('payment', 1);
  // Handy when writing to support.
  orderNo.textContent = s('pay.order_no', { id: order.razorpay_order_id });
  // The celebration is fetched now, so that it starts the moment they have paid.
  import('./celebrate.ts').then((m) => m.prepare()).catch(() => {});
  show('pay');
  showQrBtn.hidden = wantQr;
  if (order.qr) showQr(order.qr);
  else {
    qrWrap.hidden = true;
    setStatus(status, 'waiting', s('pay.waiting'));
    explain('pay.info_app');
  }
  pollFrom = Date.now();
  poll(myRun);
}

function showQr(qr: { image_url: string; expires_in: number }) {
  // Counted from now, so that a wrong clock on this device does not matter.
  const end = Date.now() + qr.expires_in;
  qrImg.src = qr.image_url;
  qrWrap.hidden = false;
  showQrBtn.hidden = true;
  couldHavePaid = true;
  clearInterval(tickTimer);
  setStatus(status, 'waiting', s('pay.scan'));
  explain('pay.info_scan');
  const tick = () => {
    const left = end - Date.now();
    if (left > 0) {
      qrTime.textContent = s('pay.time_left', { time: mmss(left) });
      return;
    }
    clearInterval(tickTimer);
    qrWrap.hidden = true;
    problem(s('pay.expired'), () => createOrder(run), s('pay.new_qr'));
  };
  tick();
  tickTimer = window.setInterval(tick, 1000);
}

qrImg.addEventListener('error', () => {
  if (!sheet.open || qrWrap.hidden) return;
  const src = qrImg.src;
  clearInterval(tickTimer);
  qrWrap.hidden = true;
  problem(s('pay.qr_failed'), () => {
    retry(null);
    if (!order?.qr) return createOrder(run);
    qrImg.removeAttribute('src');
    showQr({ ...order.qr, image_url: src });
  });
});

// Phones: ask for a QR anyway (to scan from another phone).
showQrBtn.addEventListener('click', makeQr);

async function makeQr() {
  const myRun = run;
  busy(showQrBtn, true);
  retry(null);
  setStatus(status, 'working', s('pay.creating'));
  const res = await api<OrderView>('/api/orders', { method: 'POST', body: { bundle_id: bundle.id, qr: true } });
  busy(showQrBtn, false);
  if (myRun !== run) return;
  if (!res.ok || !res.data.qr) return problem(s('common.error'), makeQr);
  order = res.data;
  showQr(res.data.qr);
}

upiBtn.addEventListener('click', () => openCheckout(run));

async function openCheckout(myRun: number) {
  if (!order) return;
  busy(upiBtn, true);
  retry(null);
  try {
    await loadCheckout();
  } catch {
    if (myRun === run) problem(s('pay.app_failed'), () => openCheckout(run));
    return;
  } finally {
    busy(upiBtn, false);
  }
  if (myRun !== run) return;
  couldHavePaid = true;
  const me = cachedMe();
  const theirs: NonNullable<typeof razorpay> = new (window as any).Razorpay({
    key: cfg.razorpayKeyId,
    order_id: order.razorpay_order_id,
    amount: order.amount_paise,
    currency: 'INR',
    name: 'ExamPYQ',
    description: bundle.title,
    prefill: { name: me.user?.name, email: me.user?.email },
    theme: { color: '#1b2154' },
    config: {
      display: {
        blocks: { upi: { name: 'UPI', instruments: [{ method: 'upi' }] } },
        sequence: ['block.upi'],
        preferences: { show_default_blocks: false },
      },
    },
    handler: async (r: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
      if (myRun !== run || !order) return;
      comeBack();
      setStatus(status, 'working', s('pay.received', { price: bundle.price }));
      step('confirmed', 2);
      const res = await api<OrderView>(`/api/orders/${order.id}/verify`, { method: 'POST', body: r });
      if (myRun !== run) return;
      if (res.ok && res.data.status === 'paid') paid(myRun);
      // Otherwise keep polling: the webhook or the reconciliation job will confirm it.
    },
    modal: {
      ondismiss: () => {
        if (myRun !== run || !razorpay) return;
        comeBack();
        if (qrWrap.hidden) setStatus(status, 'waiting', s('pay.waiting'));
      },
    },
  });
  theirs.on('payment.failed', () => {
    if (myRun === run) setStatus(status, 'problem', s('pay.failed'));
  });
  razorpay = theirs;
  sheet.close();
  theirs.open();
}

let checkoutLoading: Promise<void> | null = null;
function loadCheckout(): Promise<void> {
  checkoutLoading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve();
    script.onerror = () => {
      checkoutLoading = null;
      script.remove();
      reject(new Error('checkout'));
    };
    document.head.append(script);
  });
  return checkoutLoading;
}

/** Every 2 seconds at first, then every 5, and not for ever: a sheet left open costs requests. */
const FAST = 3 * 60_000;
const LONGEST = 20 * 60_000;

function poll(myRun: number, wait = Date.now() - pollFrom < FAST ? 2_000 : 5_000) {
  clearTimeout(pollTimer);
  pollTimer = window.setTimeout(() => check(myRun), wait);
}

async function check(myRun: number) {
  if (myRun !== run || !order) return;
  if (document.hidden) return poll(myRun);
  if (Date.now() - pollFrom > LONGEST) return gaveUp();
  const res = await api<OrderView>(`/api/orders/${order.id}`);
  if (myRun !== run) return;
  if (res.status === 401) {
    // Signed out in another tab.
    signedOut();
    return openPay(bundle);
  }
  if (res.ok) {
    const now = res.data.status;
    if (now === 'paid') return paid(myRun);
    if (now === 'expired' || now === 'refunded') return gaveUp();
    if (now === 'failed' && order.status !== 'failed') setStatus(status, 'problem', s('pay.failed'));
    order = { ...order, status: now };
  }
  poll(myRun);
}

function gaveUp() {
  stopTimers();
  comeBack();
  show(null);
  problem(s('pay.timed_out'), () => createOrder(run));
}

// Back from the UPI app: look at once instead of at the next turn.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && (sheet.open || razorpay) && order && !panels.pay.hidden) poll(run, 0);
});

/** Shows the bundle as owned at once; the server has the last word. */
async function own(id: string) {
  const me = cachedMe();
  if (!me.owned.includes(id)) setMe({ ...me, owned: [id, ...me.owned] });
  await refreshMe();
}

async function paid(myRun: number) {
  if (order?.status === 'paid') return; // two answers can arrive together
  stopTimers();
  comeBack();
  if (order) order = { ...order, status: 'paid' };
  show(null);
  retry(null);
  step('confirmed', 2);
  setStatus(status, 'working', s('pay.received', { price: bundle.price }));
  explain('pay.info_confirm');
  await new Promise((r) => setTimeout(r, 900));
  if (myRun !== run) return;
  step('unlocked', 3);
  setStatus(status, 'working', s('pay.unlocking'));
  explain('pay.info_unlock');
  await own(bundle.id);
  if (myRun !== run) return;
  finished(false);
}

function finished(already: boolean) {
  stopTimers();
  step(null, 4);
  show('done');
  retry(null);
  panels.done.toggleAttribute('data-new', !already);
  congrats.hidden = already;
  prize.innerHTML = already ? '' : bundleNotebook(bundle.id, bundle.title);
  setStatus(status, 'done', already ? s('pay.already') : s('pay.done', { bundle: bundle.title }));
  explain('pay.info_done');
  if (already) play('done');
  else import('./celebrate.ts').then((m) => m.celebrate(sheet)).catch(() => {});
}

/** The sheet was closed while a payment may be on its way: keep looking for a while and tell them here. */
async function follow(orderId: string, b: BundleRef) {
  toast({ id: 'pay', state: 'waiting', text: s('pay.closed') });
  for (const until = Date.now() + 3 * 60_000; Date.now() < until; ) {
    await new Promise((r) => setTimeout(r, 5_000));
    // The sheet is open for the same bundle again: it does the talking.
    if (sheet.open && bundle.id === b.id) return;
    if (document.hidden) continue;
    const res = await api<OrderView>(`/api/orders/${orderId}`);
    if (res.status === 401 || res.status === 404) return;
    if (res.data?.status === 'paid') {
      await own(b.id);
      toast({ id: 'pay', state: 'done', text: s('pay.done', { bundle: b.title }), action: { label: s('pay.open'), href: `${cfg.library}#${b.id}` }, stay: true });
      return;
    }
  }
}
