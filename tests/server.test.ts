import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { json, readJson, readText } from '../src/server/http.ts';
import { createLimiter } from '../src/server/limit.ts';
import { cleanRequest, saveRequest } from '../src/server/requests.ts';
import { parseRange, sendPaper } from '../src/server/files.ts';
import { createD1 } from './helpers/d1.mjs';

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request('https://exampyq.store/api/x', { method: 'POST', body, headers, duplex: 'half' } as RequestInit);

describe('reading request bodies', () => {
  it('reads small bodies, in any script', async () => {
    assert.equal(await readText(post('नीट 2024'), 100), 'नीट 2024');
    assert.equal(await readText(new Request('https://exampyq.store/api/x', { method: 'POST' }), 100), '');
  });
  it('refuses a large body without reading it to the end', async () => {
    let sent = 0;
    const endless = new ReadableStream({
      pull(c) {
        sent += 1024;
        c.enqueue(new Uint8Array(1024));
      },
    });
    assert.equal(await readText(post(endless as unknown as BodyInit), 8_192), null);
    assert.ok(sent < 64 * 1024, `read ${sent} bytes`);
    assert.equal(await readText(post('x', { 'content-length': '999999' }), 8_192), null);
  });
  it('accepts JSON objects only', async () => {
    assert.deepEqual(await readJson(post('{"q":"ssc"}')), { q: 'ssc' });
    for (const bad of ['', '[]', '1', 'null', '"x"', '{', '{"a":']) assert.equal(await readJson(post(bad)), null, bad);
  });
  it('sends JSON that is never cached or sniffed', () => {
    const { headers } = json({ ok: true });
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
  });
});

describe('limiter', () => {
  it('allows a burst, then waits for the window to pass', () => {
    const allowed = createLimiter(3, 1_000);
    assert.deepEqual([1, 2, 3, 4].map(() => allowed('a', 0)), [true, true, true, false]);
    assert.equal(allowed('b', 0), true, 'other callers are not affected');
    assert.equal(allowed('a', 1_000), true);
  });
  it('never remembers more callers than it should', () => {
    const allowed = createLimiter(1, 1_000, 10);
    for (let i = 0; i < 100; i++) assert.equal(allowed(`caller ${i}`, 0), true);
  });
});

describe('paper requests', () => {
  it('tidies what people type and ignores what says nothing', () => {
    assert.deepEqual(cleanRequest('  SSC   GD\n2024 '), { text: 'SSC GD 2024', key: 'ssc gd 2024' });
    assert.equal(cleanRequest('?'), null);
    assert.equal(cleanRequest('a'), null);
    assert.equal(cleanRequest(12), null);
    assert.equal(cleanRequest('x'.repeat(500))!.text.length, 120);
    assert.equal(cleanRequest('बिहार पुलिस')!.key, 'बिहार पुलिस');
  });
  it('counts repeats and stops growing at the limit', async () => {
    const db = createD1() as any;
    const ask = (q: string, now = 1) => saveRequest(db, cleanRequest(q)!, 'en', now, 2);
    assert.equal(await ask('SSC GD'), true);
    assert.equal(await ask('ssc-gd!', 5), true, 'the same request, typed differently');
    assert.equal(await ask('CTET'), true);
    assert.equal(await ask('Bihar Police'), false, 'full: a new one is dropped');
    assert.equal(await ask('ctet'), true, 'a known one still counts');
    const { results } = await db.prepare('SELECT normalised_query AS q, sample_query AS s, count, last_requested_at AS at FROM paper_requests ORDER BY q').all();
    assert.deepEqual(results.map((r: object) => ({ ...r })), [
      { q: 'ctet', s: 'CTET', count: 2, at: 1 },
      { q: 'ssc gd', s: 'SSC GD', count: 2, at: 5 },
    ]);
  });
});

/** Behaves like R2 for the calls sendPaper makes. */
function fakeBucket(files: Record<string, string>) {
  const meta = (body: string) => ({ size: body.length, httpEtag: `"${body.length}abc"` });
  return {
    async head(key: string) {
      return key in files ? meta(files[key]) : null;
    },
    async get(key: string, o?: { range?: { offset: number; length?: number }; onlyIf?: { etagDoesNotMatch: string } }) {
      if (!(key in files)) return null;
      const body = files[key];
      if (o?.onlyIf && `"${o.onlyIf.etagDoesNotMatch}"` === meta(body).httpEtag) return meta(body);
      const cut = o?.range ? body.slice(o.range.offset, o.range.length ? o.range.offset + o.range.length : undefined) : body;
      return { ...meta(body), body: new Response(cut).body };
    },
  } as never;
}

describe('sending a paper', () => {
  const id = 'ssc-cgl/tier-1/2024-09-09-shift-1/question-paper-en';
  const bucket = fakeBucket({ [`papers/${id}.pdf`]: '0123456789' });
  const get = (headers: Record<string, string> = {}, file = id) => sendPaper(bucket, file, new Request('https://exampyq.store/', { headers }));

  it('sends the whole file with an ETag', async () => {
    const res = await get();
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '0123456789');
    assert.equal(res.headers.get('content-length'), '10');
    assert.equal(res.headers.get('cache-control'), 'private, no-cache');
    assert.ok(res.headers.get('etag'));
  });
  it('sends nothing again when the browser already has it', async () => {
    const etag = (await get()).headers.get('etag')!;
    for (const seen of [etag, `W/${etag}`]) {
      const res = await get({ 'if-none-match': seen });
      assert.equal(res.status, 304);
      assert.equal(await res.text(), '');
    }
    assert.equal((await get({ 'if-none-match': '"old"' })).status, 200);
  });
  it('carries on a download from where it stopped', async () => {
    const etag = (await get()).headers.get('etag')!;
    const res = await get({ range: 'bytes=4-', 'if-range': etag });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get('content-range'), 'bytes 4-9/10');
    assert.equal(res.headers.get('content-length'), '6');
    assert.equal(await res.text(), '456789');
    const middle = await get({ range: 'bytes=2-4' });
    assert.equal(middle.headers.get('content-range'), 'bytes 2-4/10');
    assert.equal(await middle.text(), '234');
  });
  it('starts over when the file has changed since', async () => {
    const res = await get({ range: 'bytes=4-', 'if-range': '"old"' });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '0123456789');
  });
  it('answers odd requests without failing', async () => {
    assert.equal((await get({ range: 'bytes=50-' })).status, 416);
    assert.equal((await get({ range: 'bytes=-5' })).status, 200);
    assert.equal((await get({ range: 'bytes=5-2' })).status, 200);
    assert.equal(parseRange('items=0-1'), null);
    const errors: unknown[] = [];
    const { error } = console;
    console.error = (m) => errors.push(m);
    try {
      assert.equal((await get({}, 'ssc-cgl/tier-1/gone/question-paper-en')).status, 404);
    } finally {
      console.error = error;
    }
    assert.match(String(errors[0]), /missing paper: papers\/ssc-cgl\/tier-1\/gone/);
  });
});
