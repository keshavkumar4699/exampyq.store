export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export const fail = (status: number, error: string) => json({ error }, status);

/**
 * State-changing requests must come from our own pages. Cookies are
 * SameSite=Lax as well; this blocks the rest (e.g. cross-site fetch with JSON).
 */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  return origin === new URL(request.url).origin;
}

/** Parse a small JSON body. Returns null for bad or oversized input. */
export async function readJson<T = Record<string, unknown>>(request: Request, maxBytes = 8_192): Promise<T | null> {
  const text = await request.text();
  if (text.length > maxBytes) return null;
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? (value as T) : null;
  } catch {
    return null;
  }
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}
