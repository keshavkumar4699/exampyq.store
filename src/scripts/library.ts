// /library/: the bundles this account owns, with every paper ready to read.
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
          const files = sit.files
            .map((f) => `<a class="chip" href="${escapeHtml(lp(`/library/read/?f=${encodeURIComponent(f.id)}`))}">${escapeHtml(s(`type.${f.type}`))}${f.lang !== 'en' ? ` · ${escapeHtml(f.lang.toUpperCase())}` : ''}</a>`)
            .join('');
          const when = [sit.date && fmtDate(sit.date), sit.label].filter(Boolean).join(' · ');
          return `<li class="flex flex-wrap items-center gap-2 px-4 py-3"><span class="font-semibold w-12">${sit.year}</span><span class="text-[13px] text-ink-2 flex-1 min-w-[120px]">${escapeHtml(when)}</span><span class="flex flex-wrap gap-2">${files}</span></li>`;
        })
        .join('');
      return `<li class="card enter"><div class="p-4 flex items-center justify-between gap-3"><div><a class="font-semibold text-[17px] hover:text-teal" href="${escapeHtml(lp(b.u))}">${escapeHtml(b.n[cfg.lang] ?? b.n.en)}</a><p class="text-[13px] text-ink-2">${escapeHtml(years)} · ${escapeHtml(s('bundle.papers', { n: b.s.length }))}</p></div><span class="tag">${escapeHtml(s('bundle.owned_note'))}</span></div><ul class="divide-y divide-hairline border-t border-hairline">${rows}</ul></li>`;
    })
    .join('');
  setStatus(status, 'done', s('library.loaded', { n: owned.length }));
}

setStatus(status, 'working', s('library.loading'));
refreshMe().then(render);
