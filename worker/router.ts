import { User } from './access';
import { Env, HttpError } from './util';

export type Ctx = { env: Env; req: Request; user: User; params: string[] };
type Handler = (c: Ctx) => Promise<Response>;
const routes: [string, RegExp, Handler, number][] = [];
// Fixed segments win over parameters (/api/people/duplicates before /api/people/:id), whatever the registration order.
export const on = (method: string, path: string, h: Handler) => {
  routes.push([method, new RegExp('^' + path.replace(/:[a-z]+/g, '([A-Za-z0-9-]+)') + '$'), h, (path.match(/:/g) || []).length]);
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
