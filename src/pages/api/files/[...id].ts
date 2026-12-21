// A paid PDF, streamed from the private R2 bucket to its owner only.
import type { APIRoute } from 'astro';
import { bundleOfFile, r2KeyForFile } from '../../../lib/paths.ts';
import { bundleHasFile } from '../../../server/catalogue.ts';
import { fail } from '../../../server/http.ts';
import { owns } from '../../../server/orders.ts';
import { env, getSession } from '../../../server/runtime.ts';

export const prerender = false;

export const GET: APIRoute = async ({ request, params }) => {
  const session = await getSession(request);
  if (!session) return fail(401, 'signed_out');
  const id = params.id ?? '';
  const bundleId = bundleOfFile(id);
  if (!bundleId || !bundleHasFile(bundleId, id)) return fail(404, 'no_such_file');
  if (!(await owns(env.DB, session.uid, bundleId))) return fail(403, 'not_owned');
  const object = await env.PAPERS.get(r2KeyForFile(id));
  if (!object) return fail(404, 'missing_file');
  const name = id.replace(/\//g, '_') + '.pdf';
  return new Response(object.body as unknown as ReadableStream, {
    headers: {
      'content-type': 'application/pdf',
      'content-length': String(object.size),
      'content-disposition': `inline; filename="${name}"`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  });
};
