// Sends a paid PDF from the private R2 bucket. The caller checks ownership first.
import type { R2Bucket, R2ObjectBody } from '@cloudflare/workers-types';
import { r2KeyForFile } from '../lib/paths.ts';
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

/**
 * The PDF, with an ETag so that opening a paper again costs no mobile data
 * (304), and byte ranges so that a download can carry on after the connection
 * drops. "no-cache" makes the browser ask us each time, so signing out or
 * losing a bundle takes effect at once.
 */
export async function sendPaper(bucket: R2Bucket, id: string, request: Request): Promise<Response> {
  const key = r2KeyForFile(id);
  const range = parseRange(request.headers.get('range'));
  const seen = request.headers.get('if-none-match');
  const ifRange = request.headers.get('if-range');

  let object: R2ObjectBody | null = null;
  let part = false;
  if (range) {
    const found = await bucket.head(key);
    if (found && range.offset >= found.size) {
      return new Response(null, { status: 416, headers: { 'content-range': `bytes */${found.size}`, 'cache-control': 'private, no-cache' } });
    }
    // If-Range: send the rest only when it is still the same file.
    part = !!found && (!ifRange || ifRange === found.httpEtag);
  }
  if (part) {
    object = await bucket.get(key, { range: range! });
  } else {
    const got = await bucket.get(key, seen ? { onlyIf: { etagDoesNotMatch: seen.replace(/^W\//, '').replace(/"/g, '') } } : undefined);
    if (got && !('body' in got && got.body)) {
      return new Response(null, { status: 304, headers: { etag: got.httpEtag, 'cache-control': 'private, no-cache' } });
    }
    object = got as R2ObjectBody | null;
  }
  if (!object) {
    // Someone paid for this and cannot open it: say so loudly in the log.
    console.error(`missing paper: ${key} is in the catalogue but not in R2; upload it again`);
    return fail(404, 'missing_file');
  }

  const start = part ? range!.offset : 0;
  const length = part ? Math.min(range!.length ?? object.size, object.size - start) : object.size;
  return new Response(object.body as unknown as ReadableStream, {
    status: part ? 206 : 200,
    headers: {
      'content-type': 'application/pdf',
      'content-length': String(length),
      ...(part && { 'content-range': `bytes ${start}-${start + length - 1}/${object.size}` }),
      'content-disposition': `inline; filename="${id.replace(/\//g, '_')}.pdf"`,
      etag: object.httpEtag,
      'cache-control': 'private, no-cache',
      'x-content-type-options': 'nosniff',
      // Shown in a tab of its own; nobody else's page may frame it.
      'content-security-policy': "frame-ancestors 'self'",
    },
  });
}
