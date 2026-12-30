import { User } from './access';
import { Env, HttpError } from './util';

export type Ctx = { env: Env; req: Request; user: User; params: string[] };
type Handler = (c: Ctx) => Promise<Response>;
const routes: [string, RegExp, Handler, number][] = [];
// Fixed segments win over parameters (/api/people/duplicates before /api/people/:id), whatever the registration order.
export const on = (method: string, path: string, h: Handler) => {
  routes.push([method, new RegExp('^' + path.replace(/:[a-z]+/g, '([A-Za-z0-9_-]+)') + '$'), h, (path.match(/:/g) || []).length]);
  routes.sort((a, b) => a[3] - b[3]);
};

export async function handleApi(env: Env, req: Request, user: User, path: string) {
  for (const [m, re, h] of routes) {
    const match = req.method === m && path.match(re);
    if (match) return h({ env, req, user, params: match.slice(1) });
  }
  throw new HttpError(404, 'Not found');
}

export const parse = (s: string | null) => { try { return s ? JSON.parse(s) : {}; } catch { return {}; } };
export const str = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);

/** Keyset cursors: the last row's sort key, base64 JSON, opaque to the browser. */
export const encCursor = (v: unknown[]) => btoa(unescape(encodeURIComponent(JSON.stringify(v))));
export const decCursor = (s: string | null): any[] | null => { if (!s) return null; try { const v = JSON.parse(decodeURIComponent(escape(atob(s)))); return Array.isArray(v) ? v : null; } catch { return null; } };
export const pageSize = (p: URLSearchParams, def = 100) => Math.max(1, Math.min(200, Number(p.get('limit')) || def));
export const like = (term: string) => `%${term.replace(/[\\%_]/g, m => '\\' + m)}%`;
