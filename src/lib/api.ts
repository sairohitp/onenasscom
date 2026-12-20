let csrf = '';
export const setCsrf = (t: string) => { csrf = t; };

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public data?: any) { super(message); }
}

type Opts = { method?: string; body?: unknown; ifMatch?: number | string; signal?: AbortSignal };

/** One fetch wrapper for the whole app. A 401 on a signed-in page sends the person to sign in once, instead of toasting. */
export async function api<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const method = opts.method || 'GET';
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    signal: opts.signal ?? AbortSignal.timeout(30_000),
    headers: {
      ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(method !== 'GET' ? { 'x-csrf': csrf } : {}),
      ...(opts.ifMatch !== undefined ? { 'if-match': `"${opts.ifMatch}"` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = res.status === 204 ? null : res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/me') && !path.startsWith('/api/public')) dispatchEvent(new CustomEvent('unauthenticated'));
    throw new ApiError(res.status, data?.error || 'Something went wrong. Try again.', data?.code, data);
  }
  return data as T;
}
export const post = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });
export const patch = <T = any>(path: string, body: unknown, ifMatch?: number) => api<T>(path, { method: 'PATCH', body, ifMatch });
export const put = <T = any>(path: string, body: unknown) => api<T>(path, { method: 'PUT', body });
export const del = <T = any>(path: string) => api<T>(path, { method: 'DELETE' });
