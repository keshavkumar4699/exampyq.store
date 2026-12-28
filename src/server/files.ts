// Sends a paid PDF from the private R2 bucket, with the buyer's address in it.
// The caller checks first who is asking and whether they own it.
import type { D1Database, R2Bucket, R2Object, R2ObjectBody } from '@cloudflare/workers-types';
import { r2KeyForFile } from '../lib/paths.ts';
import { STAMP_BYTES, stampBytes, stampsOf } from '../lib/stamp.ts';
import { fail } from './http.ts';

/** "bytes=1000-" or "bytes=0-999": one range, which is all the reader asks for. */
export function parseRange(header: string | null): { offset: number; length?: number } | null {
  const m = header?.match(/^bytes=(\d{1,12})-(\d{0,12})$/);
  if (!m) return null;
  const offset = Number(m[1]);
  if (!m[2]) return { offset };
  const last = Number(m[2]);
  return last >= offset ? { offset, length: last - offset + 1 } : null;
}

// ---- How much one account may fetch ------------------------------------------

/** Far more than anyone reads in a day; it stops an account from being used as a public tap. */
export const FILES_A_DAY = 4_000;
const DAY = 86_400_000;

/** Counts one fetch. False when it is one too many for today. */
export async function countDownload(db: D1Database, uid: string, now: number, max = FILES_A_DAY): Promise<boolean> {
  const row = await db
    .prepare(
      `INSERT INTO downloads (user_id, day, files) VALUES (?1, ?2, 1)
       ON CONFLICT (user_id, day) DO UPDATE SET files = files + 1 RETURNING files`,
    )
    .bind(uid, Math.floor(now / DAY))
    .first<{ files: number }>();
  return (row?.files ?? 0) <= max;
}

// ---- The file ------------------------------------------------------------------

const sha = async (bytes: Uint8Array<ArrayBuffer>) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');

/** What follows the line in the file is mostly a few KB; up to this much is sent from memory. */
const SMALL_TAIL = 256 * 1024;

/**
 * Bytes `from` up to `to` of the PDF with the buyer's line in it. Everything
 * before the line goes straight from R2 to the buyer; only the little piece
 * around it passes through our code, so a big paper costs no more than a small one.
 */
function signed(bucket: R2Bucket, key: string, object: R2Object, at: number[], line: Uint8Array<ArrayBuffer>, from: number, to: number): ReadableStream {
  const first = at[0];
  const last = object.size - first <= SMALL_TAIL ? object.size : at[at.length - 1] + STAMP_BYTES;
  const read = async (a: number, b: number) => {
    const got = await bucket.get(key, { range: { offset: a, length: b - a }, onlyIf: { etagMatches: object.etag } });
    // Someone replaced the file this very second: break off, and the browser asks again.
    if (!got || !('body' in got) || !got.body) throw new Error('the file changed while it was being sent');
    return got as R2ObjectBody;
  };
  // Workers need to know the length in advance to announce it.
  const Fixed = (globalThis as { FixedLengthStream?: new (n: number) => TransformStream }).FixedLengthStream;
  const { readable, writable } = Fixed ? new Fixed(to - from) : new TransformStream();
  const straight = async (a: number, b: number) => {
    if (a < b) await ((await read(a, b)).body as unknown as ReadableStream).pipeTo(writable, { preventClose: true });
  };
  (async () => {
    await straight(from, Math.min(to, first));
    const a = Math.max(from, first);
    const b = Math.min(to, last);
    if (a < b) {
      const piece = new Uint8Array(await (await read(a, b)).arrayBuffer());
      for (const p of at) {
        const start = Math.max(p, a);
        const end = Math.min(p + STAMP_BYTES, b);
        if (start < end) piece.set(line.subarray(start - p, end - p), start - a);
      }
      const writer = writable.getWriter();
      await writer.write(piece);
      writer.releaseLock();
    }
    await straight(Math.max(from, last), to);
    await writable.close();
  })().catch((e) => writable.abort(e).catch(() => {}));
  return readable;
}

/**
 * The PDF, with an ETag so that opening a paper again costs no mobile data
 * (304), and byte ranges so that a download can carry on after the connection
 * drops. "no-cache" makes the browser ask us each time, so signing out or
 * losing a bundle takes effect at once.
 */
export async function sendPaper(bucket: R2Bucket, id: string, request: Request, buyer: { id: string; email: string }, save = false): Promise<Response> {
  const key = r2KeyForFile(id);
  const object = await bucket.head(key);
  if (!object) {
    // Someone paid for this and cannot open it: say so loudly in the log.
    console.error(`missing paper: ${key} is in the catalogue but not in R2; upload it again`);
    return fail(404, 'missing_file');
  }
  const at = stampsOf(object.httpMetadata?.contentType).filter((p) => p + STAMP_BYTES <= object.size);
  const line = stampBytes(buyer);
  // Each buyer's copy is a different file, so it has a tag of its own.
  const etag = at.length ? `"${object.etag}-${await sha(line)}"` : object.httpEtag;
  const common = { 'cache-control': 'private, no-cache', etag, 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' };

  const range = parseRange(request.headers.get('range'));
  if (range && range.offset >= object.size) {
    return new Response(null, { status: 416, headers: { ...common, 'content-range': `bytes */${object.size}` } });
  }
  // If-Range: send the rest only when it is still the same file.
  const ifRange = request.headers.get('if-range');
  const part = !!range && (!ifRange || ifRange === etag);
  const seen = request.headers.get('if-none-match')?.split(',').map((x) => x.trim().replace(/^W\//, ''));
  if (!part && seen?.includes(etag)) return new Response(null, { status: 304, headers: common });

  const start = part ? range!.offset : 0;
  const length = part ? Math.min(range!.length ?? object.size, object.size - start) : object.size;
  let body: ReadableStream;
  if (at.length) {
    body = signed(bucket, key, object, at, line, start, start + length);
  } else {
    const got = await bucket.get(key, part ? { range: { offset: start, length } } : undefined);
    if (!got) return fail(404, 'missing_file');
    body = got.body as unknown as ReadableStream;
  }
  return new Response(body, {
    status: part ? 206 : 200,
    headers: {
      ...common,
      'content-type': 'application/pdf',
      'content-length': String(length),
      'accept-ranges': 'bytes',
      ...(part && { 'content-range': `bytes ${start}-${start + length - 1}/${object.size}` }),
      'content-disposition': `${save ? 'attachment' : 'inline'}; filename="${id.replace(/\//g, '_')}.pdf"`,
      // Shown in a tab of its own; nobody else's page may frame it.
      'content-security-policy': "frame-ancestors 'self'",
    },
  });
}
