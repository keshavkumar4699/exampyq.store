// The celebration after a purchase. The player and the animation are fetched
// only now; if they do not arrive the purchase is not held up by them.
import file from '../assets/lottie/congratulations.json?url';
import { calm } from './config.ts';
import { play } from './sound.ts';

/** Fetch it while the payment is on its way, so that it can start at once. */
let ready: Promise<{ player: typeof import('lottie-web').default; data: unknown }> | null = null;
export function prepare() {
  if (calm()) return;
  ready ??= Promise.all([import('lottie-web/build/player/lottie_light.min.js'), fetch(file).then((r) => r.json())]).then(([m, data]) => ({ player: m.default, data }));
  ready.catch(() => (ready = null));
}

export async function celebrate(over: Element = document.body) {
  play('celebrate');
  navigator.vibrate?.([30, 60, 30]);
  if (calm()) return;
  prepare();
  const got = await Promise.race([ready!.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 4_000))]);
  if (!got) return;
  const box = document.createElement('div');
  box.className = 'confetti';
  box.setAttribute('aria-hidden', 'true');
  over.append(box);
  try {
    const anim = got.player.loadAnimation({
      container: box,
      renderer: 'svg',
      loop: false,
      autoplay: true,
      animationData: structuredClone(got.data),
      rendererSettings: { preserveAspectRatio: 'xMidYMid slice' },
    });
    const end = () => {
      anim.destroy();
      box.remove();
    };
    anim.addEventListener('complete', end);
    setTimeout(() => box.isConnected && end(), 6_000);
  } catch {
    box.remove();
  }
}
