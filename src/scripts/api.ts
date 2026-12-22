export interface ApiResult<T> {
  ok: boolean;
  /** 0 when the server could not be reached. */
  status: number;
  /** null when there was no JSON in the answer. */
  data: T;
}

/** Long enough for a slow phone connection, short enough not to leave anyone hanging. */
const PATIENCE = 30_000;

/** JSON request to our own /api. Never throws: network errors come back as status 0. */
export async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<ApiResult<T>> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), PATIENCE);
  try {
    const res = await fetch(path, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      headers: init.body === undefined ? { accept: 'application/json' } : { 'content-type': 'application/json', accept: 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: stop.signal,
    });
    const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
    return { ok: res.ok && data !== null, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null as T };
  } finally {
    clearTimeout(timer);
  }
}
