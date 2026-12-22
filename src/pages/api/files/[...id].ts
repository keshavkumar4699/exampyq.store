// A paid PDF, streamed from the private R2 bucket to its owner only.
import type { APIRoute } from 'astro';
import { bundleOfFile } from '../../../lib/paths.ts';
import { bundleHasFile } from '../../../server/catalogue.ts';
import { sendPaper } from '../../../server/files.ts';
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
  return sendPaper(env.PAPERS, id, request);
};
