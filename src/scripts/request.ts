// "Request this paper" on bundles that have no papers yet.
import { api } from './api.ts';
import { cfg, s, setStatus } from './config.ts';

for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-request-paper]')) {
  const status = btn.parentElement?.querySelector('[data-request-status]') ?? null;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    setStatus(status, 'working', s('search.requesting'));
    const res = await api('/api/requests', { method: 'POST', body: { q: btn.dataset.query, lang: cfg.lang } });
    if (res.ok) setStatus(status, 'done', s('search.requested'));
    else {
      btn.disabled = false;
      setStatus(status, 'problem', s('pay.error'));
    }
  });
}
