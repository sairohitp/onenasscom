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
    const fallback = res.status === 429 ? 'Too many requests. Wait a minute and try again.' : res.status >= 500 ? 'The server could not finish this. Try again; if it keeps failing, check the Status page.' : 'Something went wrong. Try again.';
    throw new ApiError(res.status, data?.error || fallback, data?.code, data);
  }
  return data as T;
}
export const post = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });
export const patch = <T = any>(path: string, body: unknown, ifMatch?: number) => api<T>(path, { method: 'PATCH', body, ifMatch });
export const put = <T = any>(path: string, body: unknown) => api<T>(path, { method: 'PUT', body });
export const del = <T = any>(path: string) => api<T>(path, { method: 'DELETE' });

/** Uploads one file to the FILES bucket; `owner` says what it belongs to. */
export async function upload(file: File, owner: string, ownerId = '', folder = '') {
  const q = new URLSearchParams({ owner, name: file.name, ...(ownerId ? { owner_id: ownerId } : {}), ...(folder ? { folder } : {}) });
  const res = await fetch(`/api/files?${q}`, { method: 'POST', credentials: 'same-origin', headers: { 'x-csrf': csrf, 'content-type': file.type || 'application/octet-stream' }, body: file });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error || 'The upload failed. Try again.', data?.code);
  return data as { id: string; name: string; size: number; type: string };
}
