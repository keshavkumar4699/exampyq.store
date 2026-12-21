// /library/: the bundles this account owns, with every paper ready to read.
import { bundleCover } from '../lib/cover.ts';
import { LANG_META, type Lang } from '../i18n/langs.ts';
import { signIn } from './auth.ts';
import { cfg, escapeHtml, lp, s, setStatus } from './config.ts';
import { loadLibraryIndex } from './library-index.ts';
import { refreshMe, type Me } from './me.ts';

const status = document.getElementById('library-status');
const list = document.querySelector('[data-library-list]') as HTMLElement;
const signinBox = document.querySelector('[data-library-signin]') as HTMLElement;
const empty = document.querySelector('[data-library-empty]') as HTMLElement;
const accountLink = document.querySelector('[data-account-link]') as HTMLElement;

const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat(`${cfg.lang}-IN`, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));

async function render(me: Me) {
  if (!me.user) {
    setStatus(status, 'waiting', s('library.sign_in'));
    signinBox.hidden = false;
    try {
      await signIn(signinBox.querySelector('[data-gsi-button]'));
      signinBox.hidden = true;
      setStatus(status, 'working', s('library.loading'));
      return render(await refreshMe());
    } catch (e) {
      setStatus(status, 'problem', (e as Error).message);
    }
    return;
  }
  accountLink.hidden = false;
  const index = await loadLibraryIndex().catch(() => null);
  if (!index) return setStatus(status, 'problem', s('pay.error'));
  const owned = me.owned.filter((id) => index[id]);
  if (!owned.length) {
    empty.hidden = false;
    return setStatus(status, 'done', s('library.loaded', { n: 0 }));
  }
  list.innerHTML = owned
    .map((id) => {
      const b = index[id];
      const years = b.y ? (b.y[0] === b.y[1] ? String(b.y[0]) : `${b.y[0]}–${b.y[1]}`) : '';
      const rows = b.s
        .map((sit) => {
          // Name the language only when the same document comes in more than one.
          const many = (type: string) => sit.files.filter((f) => f.type === type).length > 1;
          const files = sit.files
            .map((f) => `<a class="btn btn-line min-h-11 px-3.5" href="${escapeHtml(lp(`/library/read/?f=${encodeURIComponent(f.id)}`))}">${escapeHtml(s(`type.${f.type}`))}${many(f.type) ? ` · ${escapeHtml(LANG_META[f.lang as Lang].native)}` : ''}</a>`)
            .join('');
          const when = [sit.date && fmtDate(sit.date), sit.label].filter(Boolean).join(' · ');
          return `<li class="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 sm:px-6 py-3"><span class="display text-[22px] w-16">${sit.year}</span><span class="flex-1 min-w-[140px]">${escapeHtml(when)}</span><span class="flex flex-wrap gap-2">${files}</span></li>`;
        })
        .join('');
      const en = (names: Record<string, string>) => names[cfg.lang] ?? names.en;
      return `<li class="card enter grid md:grid-cols-[240px_minmax(0,1fr)]"><div class="hidden md:block border-r" style="background:${escapeHtml(b.skin.c)}">${bundleCover(b.skin, en(b.x), en(b.t))}</div><div><div class="p-4 sm:px-6 sm:py-5"><h2 class="display display-md"><a class="hover:underline decoration-2 underline-offset-4" href="${escapeHtml(lp(b.u))}">${escapeHtml(en(b.n))}</a></h2><p class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5"><span class="label"><span class="bubble bubble-on size-3!"></span>${escapeHtml(s('bundle.owned_note'))}</span>${escapeHtml([years, s('bundle.papers', { n: b.s.length })].filter(Boolean).join(' · '))}</p></div><ul class="rows border-t">${rows}</ul></div></li>`;
    })
    .join('');
  setStatus(status, 'done', s('library.loaded', { n: owned.length }));
}

setStatus(status, 'working', s('library.loading'));
refreshMe().then(render);
