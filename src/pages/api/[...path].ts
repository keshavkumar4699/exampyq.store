// Anything under /api/ that does not exist.
import type { APIRoute } from 'astro';
import { fail } from '../../server/http.ts';

export const prerender = false;

export const ALL: APIRoute = () => fail(404, 'not_found');
