// "Download everything": fetches every paper of a bundle, three at a time, puts
// them into one ZIP sorted by year, and saves it. A slip in the corner says how
// far it is; it can be stopped, and it survives a dropped connection.
import { filePath } from '../lib/paths.ts';
import { cfg, nameIn, s, setStatus } from './config.ts';
import { Refused, download } from './download.ts';
import { allFiles, loadLibraryIndex, savedName } from './library-index.ts';
import { signedOut } from './me.ts';
import { play } from './sound.ts';
import { dismiss, toast } from './toast.ts';
import { Zip } from './zip.ts';

const AT_ONCE = 3;
/** Phones run out of room with bigger ones: a large bundle comes as several ZIPs. */
const LARGEST = 200 * 1_048_576;

let running: { id: string; stop: () => void } | null = null;
const stay = (e: BeforeUnloadEvent) => e.preventDefault();

function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.dataset.quiet = '';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

/** The slip. Outside the live region: numbers read out all the time are noise. */
function slip(title: string, stop: () => void) {
  const el = document.createElement('section');
  el.className = 'toast dl-slip';
  el.setAttribute('aria-label', s('dl.all'));
  el.innerHTML = `<div class="flex-1 min-w-0 pr-3"><p class="font-bold"></p><p class="status mt-1 text-[15px]"></p><div class="meter mt-2.5" role="progressbar" aria-valuemin="0" aria-valuemax="100"></div><p class="mt-2.5 flex items-center justify-between gap-3 text-[14px] text-ink-2"><span></span><button type="button" class="link font-bold text-ink min-h-8"></button></p></div>`;
  const [name, line] = el.querySelectorAll('p');
  const meter = el.querySelector('.meter') as HTMLElement;
  name.textContent = title;
  meter.setAttribute('aria-label', title);
  el.querySelector('span')!.textContent = s('dl.keep');
  const btn = el.querySelector('button')!;
  btn.textContent = s('dl.stop');
  btn.addEventListener('click', stop);
  document.body.append(el);
  // Messages stack above the slip.
  const room = document.documentElement.style;
  room.setProperty('--slip', `${el.offsetHeight + 12}px`);
  return {
    say: (state: 'working' | 'waiting', text: string) => setStatus(line, state, text),
    share: (value: number) => {
      meter.style.setProperty('--share', String(value));
      meter.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    },
    close: () => {
      el.remove();
      room.removeProperty('--slip');
    },
  };
}

export async function downloadAll(id: string) {
  if (running) return toast({ id: 'dl', state: 'waiting', text: s('dl.busy') });
  let stopped = false;
  running = { id, stop: () => (stopped = true) };
  let index;
  try {
    index = await loadLibraryIndex();
  } catch {
    running = null;
    return toast({ id: 'dl', state: 'problem', text: s('common.error'), action: { label: s('common.retry'), run: () => downloadAll(id) } });
  }
  const bundle = index[id];
  const files = bundle ? allFiles(bundle) : [];
  if (!files.length) {
    running = null;
    return toast({ id: 'dl', state: 'waiting', text: s('bundle.coming_soon') });
  }

  const title = nameIn(bundle.n);
  const total = files.length;
  const abort = new AbortController();
  const box = slip(title, () => (abort.abort(), running?.stop()));
  addEventListener('beforeunload', stay);
  dismiss('dl');
  box.say('working', s('dl.preparing'));
  play('step');

  let zip = new Zip();
  let made = 0;
  let done = 0;
  let bytes = 0;
  let failed = 0;
  let refused = 0;
  const partial = new Map<number, number>();
  const mb = () => ((bytes + [...partial.values()].reduce((a, b) => a + b, 0)) / 1_048_576).toLocaleString('en-IN', { maximumFractionDigits: 1 });
  const show = () => {
    box.say('working', s('dl.progress', { done, total, size: mb() }));
    box.share(done / total);
  };
  const file = (n: number | '') => `ExamPYQ ${bundle.n.en}${n && ` ${n}`}.zip`.replace(/[\\/:*?"<>|]/g, '-');
  const flush = (last: boolean) => {
    if (!zip.count) return;
    made++;
    save(zip.finish(), file(last && made === 1 ? '' : made));
    zip = new Zip();
  };

  let next = 0;
  const worker = async () => {
    while (next < total && !stopped && !refused) {
      const at = next++;
      const f = files[at];
      try {
        const data = await download(filePath(f.file.id), {
          started: () => {},
          progress: ({ have }) => (partial.set(at, have), show()),
          waiting: () => box.say('waiting', s('net.offline')),
        }, abort.signal);
        partial.delete(at);
        if (stopped) return;
        if (zip.count && zip.size + data.length > LARGEST) flush(false);
        zip.add(`${bundle.n.en}/${f.sitting.year}/${savedName(bundle, f.sitting, f.file)}`, data);
        bytes += data.length;
        done++;
        show();
      } catch (e) {
        partial.delete(at);
        if (stopped) return;
        if (e instanceof Refused && [401, 403, 429].includes(e.status)) refused = e.status;
        else failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, total) }, worker));

  removeEventListener('beforeunload', stay);
  box.close();
  running = null;
  if (stopped) return toast({ id: 'dl', state: 'waiting', text: s('dl.stopped'), action: { label: s('dl.again'), run: () => downloadAll(id) } });
  // Whatever arrived is saved, also when something went wrong after it.
  flush(true);
  if (refused === 401) signedOut();
  if (refused) return toast({ id: 'dl', state: 'problem', text: s(refused === 429 ? 'dl.limit' : refused === 401 ? 'library.sign_in' : 'reader.no_access', { email: cfg.supportEmail }), stay: true });
  if (failed) return toast({ id: 'dl', state: 'problem', text: s('dl.failed', { n: failed }), action: { label: s('common.retry'), run: () => downloadAll(id) }, stay: true });
  toast({ id: 'dl', state: 'done', text: made > 1 ? s('dl.done_many', { n: made }) : s('dl.done', { name: file('') }), stay: true });
}
