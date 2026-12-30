// A paid PDF, streamed from the private R2 bucket to its owner only.
import type { APIRoute } from 'astro';
import { bundleOfFile } from '../../../lib/paths.ts';
import { bundleHasFile } from '../../../server/catalogue.ts';
import { countDownload, sendPaper } from '../../../server/files.ts';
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
  // Checked on every request, in the database: nothing the browser says about
  // itself counts, and a refund or a sign-out works from the next file on.
  if (!(await owns(env.DB, session.user.id, bundleId))) return fail(403, 'not_owned');
  if (!(await countDownload(env.DB, session.user.id, Date.now()))) {
    console.warn(`user ${session.user.id} fetched too many files today`);
    return fail(429, 'too_many_files');
  }
  return sendPaper(env.PAPERS, id, request, session.user, new URL(request.url).searchParams.get('save') === '1');
};
