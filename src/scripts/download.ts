// Downloads a paper piece by piece, so that the page can show how far it is and
// carry on from the same place when the connection drops.
import { offline, whenOnline } from './net.ts';

/** The server answered, but not with the file. */
export class Refused extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`status ${status}`);
    this.status = status;
  }
}

class SlowDown extends Error {}

export interface Progress {
  have: number;
  /** 0 when the server did not say. */
  total: number;
}

const TRIES = 5;
/** No data for this long counts as a dropped connection. */
const SILENCE = 25_000;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function download(url: string, on: { started: () => void; progress: (p: Progress) => void; waiting: () => void }, cancel?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  let parts: Uint8Array[] = [];
  let have = 0;
  let total = 0;
  let etag = '';
  for (let failed = 0; ; ) {
    const before = have;
    const stop = new AbortController();
    let quiet = setTimeout(() => stop.abort(), SILENCE);
    try {
      const res = await fetch(url, {
        credentials: 'same-origin',
        headers: have ? { range: `bytes=${have}-`, 'if-range': etag } : {},
        signal: cancel ? AbortSignal.any([stop.signal, cancel]) : stop.signal,
      });
      // Cloudflare asks a fast reader to slow down with a page of its own; our
      // own "that is enough for today" is JSON, and final.
      if (res.status === 429 && !res.headers.get('content-type')?.includes('json')) throw new SlowDown();
      if (!res.ok || !res.body) throw new Refused(res.status);
      if (res.status !== 206) {
        // A new download, or the file changed in the meantime: from the start.
        parts = [];
        have = 0;
      }
      etag = res.headers.get('etag') ?? '';
      const length = Number(res.headers.get('content-length'));
      total = length ? have + length : 0;
      on.started();
      on.progress({ have, total });
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        clearTimeout(quiet);
        quiet = setTimeout(() => stop.abort(), SILENCE);
        parts.push(value);
        have += value.byteLength;
        on.progress({ have, total });
      }
      if (total && have < total) throw new Error('cut short');
      const all = new Uint8Array(have);
      let at = 0;
      for (const p of parts) {
        all.set(p, at);
        at += p.byteLength;
      }
      return all;
    } catch (e) {
      if (cancel?.aborted) throw e;
      // 5xx may pass; other refusals will not.
      if (e instanceof Refused && e.status < 500) throw e;
      if (have > before) failed = 0;
      if (++failed >= TRIES && !offline()) throw e;
      if (offline()) {
        on.waiting();
        await whenOnline();
        failed = 0;
      }
      await pause(e instanceof SlowDown ? 11_000 : Math.min(8_000, 500 * 2 ** failed));
    } finally {
      clearTimeout(quiet);
    }
  }
}
