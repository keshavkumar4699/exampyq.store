import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { json, readJson, readText } from '../src/server/http.ts';
import { createLimiter } from '../src/server/limit.ts';
import { cleanRequest, saveRequest } from '../src/server/requests.ts';
import { FILES_A_DAY, countDownload, parseRange, sendPaper } from '../src/server/files.ts';
import { STAMP_BLANK, STAMP_BYTES, findStamps, stampBytes, stampText, stampedType, stampsOf } from '../src/lib/stamp.ts';
import { upsertUser } from '../src/server/orders.ts';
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
function fakeBucket(files: Record<string, { body: Uint8Array; type?: string }>) {
  const reads: string[] = [];
  const meta = (key: string) => {
    const { body, type } = files[key];
    return { key, size: body.length, etag: `${body.length}abc`, httpEtag: `"${body.length}abc"`, httpMetadata: { contentType: type } };
  };
  const bucket = {
    async head(key: string) {
      return key in files ? meta(key) : null;
    },
    async get(key: string, o?: { range?: { offset: number; length?: number }; onlyIf?: { etagMatches?: string } }) {
      if (!(key in files)) return null;
      if (o?.onlyIf?.etagMatches && o.onlyIf.etagMatches !== meta(key).etag) return meta(key);
      const { body } = files[key];
      const from = o?.range?.offset ?? 0;
      const cut = body.slice(from, o?.range?.length === undefined ? undefined : from + o.range.length);
      reads.push(`${from}+${cut.length}`);
      const res = new Response(cut);
      return { ...meta(key), body: res.body, arrayBuffer: () => res.arrayBuffer() };
    },
  };
  return { bucket: bucket as never, reads };
}

const asha = { id: 'usr_aaaaaaaaaaaa1111', email: 'asha@example.com' };
const ravi = { id: 'usr_bbbbbbbbbbbb2222', email: 'ravi@example.com' };

describe('sending a paper', () => {
  const id = 'ssc-cgl/tier-1/2024-09-09-shift-1/question-paper-en';
  const { bucket } = fakeBucket({ [`papers/${id}.pdf`]: { body: new TextEncoder().encode('0123456789') } });
  const get = (headers: Record<string, string> = {}, file = id, save = false) =>
    sendPaper(bucket, file, new Request('https://exampyq.store/', { headers }), asha, save);

  it('sends the whole file with an ETag', async () => {
    const res = await get();
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '0123456789');
    assert.equal(res.headers.get('content-length'), '10');
    assert.equal(res.headers.get('cache-control'), 'private, no-cache');
    assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.match(res.headers.get('content-disposition')!, /^inline; /);
    assert.match((await get({}, id, true)).headers.get('content-disposition')!, /^attachment; filename="[\w-]+\.pdf"$/);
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

describe("the buyer's line", () => {
  const id = 'ssc-cgl/tier-1/2024/question-paper-en';
  // A stand-in for a PDF: something before, the line, something between, its copy, something after.
  const make = (before: number, after: number) => {
    const text = `${'a'.repeat(before)}<${STAMP_BLANK}>${'b'.repeat(50)}% ${STAMP_BLANK}${'c'.repeat(after)}`;
    const body = new TextEncoder().encode(text);
    const at = findStamps(body);
    return { body, at, ...fakeBucket({ [`papers/${id}.pdf`]: { body, type: stampedType(at) } }) };
  };
  const wanted = (body: Uint8Array, at: number[], who: typeof asha) => {
    const copy = body.slice();
    for (const p of at) copy.set(stampBytes(who), p);
    return Buffer.from(copy).toString();
  };
  const send = (bucket: never, who = asha, headers: Record<string, string> = {}) => sendPaper(bucket, id, new Request('https://exampyq.store/', { headers }), who);

  it('always has the same length, whoever buys', () => {
    for (const email of ['a@b.co', 'asha@example.com', `${'x'.repeat(200)}@example.com`, 'आशा@example.com', "o'brien(1)\\@example.com"]) {
      assert.equal(stampBytes({ id: asha.id, email }).length, STAMP_BYTES, email);
      assert.match(Buffer.from(stampBytes({ id: asha.id, email })).toString(), /^[0-9a-f]+$/);
      assert.ok(stampText({ id: asha.id, email }).includes(asha.id.slice(-8)));
    }
    assert.equal(STAMP_BLANK.length, STAMP_BYTES);
  });

  it('remembers its places in the type of the file', () => {
    assert.deepEqual(stampsOf(stampedType([500, 120])), [120, 500]);
    assert.deepEqual(stampsOf('application/pdf'), []);
    assert.deepEqual(stampsOf(undefined), []);
    assert.deepEqual(stampsOf('application/pdf; stamp=1-2; x'), []);
  });

  it("puts each buyer's own address into their copy", async () => {
    for (const [before, after] of [[1000, 400], [0, 0], [50, 400_000]]) {
      const { bucket, body, at } = make(before, after);
      assert.equal(at.length, 2);
      for (const who of [asha, ravi]) {
        const res = await send(bucket, who);
        assert.equal(await res.text(), wanted(body, at, who));
        assert.equal(res.headers.get('content-length'), String(body.length));
      }
    }
  });

  it("does not answer one buyer from another buyer's copy", async () => {
    const { bucket } = make(1000, 400);
    const etag = (await send(bucket, asha)).headers.get('etag')!;
    assert.equal((await send(bucket, asha, { 'if-none-match': etag })).status, 304);
    assert.equal((await send(bucket, ravi, { 'if-none-match': etag })).status, 200);
    assert.equal((await send(bucket, ravi, { range: 'bytes=10-', 'if-range': etag })).status, 200);
  });

  it('cannot be left out by asking for the file in pieces', async () => {
    const { bucket, body, at } = make(1000, 400);
    const whole = wanted(body, at, asha);
    // Every start around the line, in steps that never fall together with it.
    for (let from = 900; from < 1700; from += 7) {
      for (const length of [1, 13, 200, 900]) {
        const to = Math.min(from + length, body.length) - 1;
        const res = await send(bucket, asha, { range: `bytes=${from}-${to}` });
        assert.equal(res.status, 206);
        assert.equal(await res.text(), whole.slice(from, to + 1), `bytes ${from}-${to}`);
      }
    }
  });

  it('keeps big papers out of memory', async () => {
    const { bucket, reads } = make(3_000_000, 1_000);
    const res = await send(bucket);
    assert.equal(reads.length <= 1, true, 'nothing is read before the buyer takes it');
    await res.arrayBuffer();
    assert.equal(reads.length, 2);
    assert.match(reads[0], /^0\+3000001$/);
    assert.ok(Number(reads[1].split('+')[1]) < 10_000);
  });
});

describe('files a day', () => {
  it('counts for each person and each day', async () => {
    const db = createD1() as any;
    const uid = (await upsertUser(db, { sub: 'g', email: 'a@example.com', name: '' }, 'en', 1)).id;
    const now = Date.UTC(2026, 0, 1, 12);
    for (const ok of [true, true, false]) assert.equal(await countDownload(db, uid, now, 2), ok);
    assert.equal(await countDownload(db, uid, now + 86_400_000, 2), true);
    assert.ok(FILES_A_DAY >= 1000, 'someone downloading a whole bundle several times must not hit it');
  });
});
