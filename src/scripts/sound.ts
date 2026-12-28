// Small sounds for what happens on the page: a pencil tap, a page turning, a
// bubble filled in. They are made here with the browser's own synthesiser, so
// there is nothing to download. Browsers stay silent until the first press.
import { KEYS, loadText, saveText } from './store.ts';

export type Sound = 'tap' | 'choose' | 'page' | 'open' | 'close' | 'wait' | 'step' | 'done' | 'problem' | 'celebrate';

let on = loadText(KEYS.sound) !== 'off';
let audio: AudioContext | null = null;
let noise: AudioBuffer | null = null;

export const soundsOn = () => on;

export function setSounds(value: boolean) {
  on = value;
  saveText(KEYS.sound, value ? null : 'off');
  if (value) play('done');
}

/** Only while handling a press may a browser start its sound. */
function wake() {
  if (!on) return;
  try {
    audio ??= new AudioContext({ latencyHint: 'interactive' });
    if (audio.state === 'suspended') audio.resume();
  } catch {
    on = false;
  }
}

/** One soft note. */
function note(freq: number, at: number, length: number, volume: number, type: OscillatorType = 'sine', slideTo?: number) {
  const a = audio!;
  const osc = a.createOscillator();
  const gain = a.createGain();
  const t = a.currentTime + at;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + length);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(a.destination);
  osc.start(t);
  osc.stop(t + length + 0.02);
}

/** Paper: a short breath of noise. */
function rustle(at: number, length: number, volume: number, from: number, to: number) {
  const a = audio!;
  if (!noise) {
    noise = a.createBuffer(1, a.sampleRate * 0.4, a.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const src = a.createBufferSource();
  const filter = a.createBiquadFilter();
  const gain = a.createGain();
  const t = a.currentTime + at;
  src.buffer = noise;
  filter.type = 'bandpass';
  filter.Q.value = 0.8;
  filter.frequency.setValueAtTime(from, t);
  filter.frequency.exponentialRampToValueAtTime(to, t + length);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + length * 0.3);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  src.connect(filter).connect(gain).connect(a.destination);
  src.start(t);
  src.stop(t + length + 0.02);
}

const SOUNDS: Record<Sound, () => void> = {
  tap: () => (rustle(0, 0.035, 0.09, 3200, 1800), note(520, 0, 0.05, 0.035, 'triangle')),
  choose: () => note(660, 0, 0.09, 0.05, 'triangle', 880),
  page: () => rustle(0, 0.2, 0.1, 900, 4200),
  open: () => (rustle(0, 0.16, 0.06, 700, 3000), note(392, 0.02, 0.16, 0.04, 'sine', 587)),
  close: () => (rustle(0, 0.13, 0.05, 2600, 700), note(494, 0, 0.13, 0.035, 'sine', 330)),
  wait: () => note(587, 0, 0.16, 0.04, 'sine'),
  step: () => (note(587, 0, 0.12, 0.05, 'triangle'), note(784, 0.07, 0.16, 0.05, 'triangle')),
  done: () => (note(659, 0, 0.14, 0.05, 'triangle'), note(988, 0.09, 0.26, 0.05, 'triangle')),
  problem: () => (note(311, 0, 0.16, 0.05, 'triangle'), note(233, 0.12, 0.26, 0.05, 'triangle')),
  celebrate: () => {
    [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => note(f, i * 0.105, i === 6 ? 0.9 : 0.24, 0.07, 'triangle'));
    [523, 659, 784].forEach((f) => note(f / 2, 0.63, 1, 0.045, 'sine'));
    for (let i = 0; i < 5; i++) rustle(0.55 + i * 0.13, 0.09, 0.05, 5000, 2500);
  },
};

export function play(sound: Sound) {
  if (!on || !audio || audio.state === 'closed') return;
  try {
    SOUNDS[sound]();
  } catch {}
}

const PRESSABLE = 'a[href], button, summary, label.option, label:has(> [data-sound-toggle]), label:has(> [data-theme-toggle])';

/** Every press, every sheet that opens and every choice is heard. */
export function watchSounds() {
  for (const type of ['pointerdown', 'keydown'] as const) addEventListener(type, wake, { capture: true, passive: true });
  document.addEventListener('click', (e) => {
    const el = (e.target as Element).closest?.(PRESSABLE);
    if (!el || el.closest('[aria-disabled=true], [aria-busy=true]')) return;
    if (el.matches('summary')) play('page');
    else if (el.matches('label.option, [aria-pressed]')) play('choose');
    // Opening a page of ours sounds like turning one.
    else if (el.matches('a[href]:not([download], [target=_blank], [href^="#"])')) play('page');
    else play('tap');
  }, { capture: true });
  for (const d of document.querySelectorAll('dialog')) {
    new MutationObserver(() => play(d.open ? 'open' : 'close')).observe(d, { attributeFilter: ['open'] });
  }
}
