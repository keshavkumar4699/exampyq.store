// A small limiter kept in memory: at most `limit` calls per `windowMs` for each
// key. Every Cloudflare location counts for itself, which is enough to stop
// one browser or script from flooding a form, and it costs nothing.

export type Limiter = (key: string, now?: number) => boolean;

export function createLimiter(limit: number, windowMs: number, maxKeys = 5_000): Limiter {
  const seen = new Map<string, { count: number; until: number }>();
  /** True when this call is allowed. */
  return (key, now = Date.now()) => {
    const entry = seen.get(key);
    if (entry && entry.until > now) {
      entry.count++;
      return entry.count <= limit;
    }
    if (seen.size >= maxKeys) {
      for (const [k, v] of seen) if (v.until <= now) seen.delete(k);
      if (seen.size >= maxKeys) seen.clear();
    }
    seen.set(key, { count: 1, until: now + windowMs });
    return true;
  };
}

/** Who is calling. Many phones can share one address, so keep limits generous. */
export const callerOf = (request: Request) => request.headers.get('cf-connecting-ip') ?? 'unknown';
