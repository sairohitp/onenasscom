import { handleApi, publicCatalog, publicHome, publicProgram } from './api';
import { requireSpace } from './access';
import { currentUser, handleAuth } from './auth';
import { handleUnsubscribe, processCampaigns } from './mail';
import { Env, HttpError, json } from './util';

export { Room } from './room';

// Applied to every response the Worker produces; static files get the same set from public/_headers.
const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'cross-origin-opener-policy': 'same-origin',
  'x-frame-options': 'DENY',
};

function secure(res: Response) {
  if (res.status === 101) return res;
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) r.headers.set(k, v);
  return r;
}

const sameOrigin = (req: Request) => req.headers.get('origin') === new URL(req.url).origin;
const APPLICANT_PATHS = /^\/api\/(me|portal\/.+)$/;

async function api(env: Env, req: Request, path: string) {
  const program = path.match(/^\/api\/portal\/program\/([A-Za-z0-9]{1,8})$/);
  const catalog = path.match(/^\/api\/public\/r\/([A-Za-z0-9]{1,8})$/);
  if (req.method === 'GET' && (program || catalog || path === '/api/public/home')) {
    if (env.API_LIMIT && !(await env.API_LIMIT.limit({ key: 'ip:' + (req.headers.get('cf-connecting-ip') || 'local') })).success) throw new HttpError(429, 'Too many requests. Slow down for a moment.');
    return program ? publicProgram(env, program[1]) : catalog ? publicCatalog(env, catalog[1]) : publicHome(env);
  }

  const user = await currentUser(env, req);
  if (!user) throw new HttpError(401, 'Please sign in');
  if (req.method !== 'GET' && (!sameOrigin(req) || req.headers.get('x-csrf') !== user.csrf)) throw new HttpError(403, 'Request blocked. Reload the page and try again.');
  if (env.API_LIMIT && !(await env.API_LIMIT.limit({ key: user.id })).success) throw new HttpError(429, 'Too many requests. Slow down for a moment.');
  if (user.role === 'applicant' && !APPLICANT_PATHS.test(path)) throw new HttpError(403, 'Not available');

  const live = path.match(/^\/api\/spaces\/([0-9a-f-]{36})\/live$/);
  if (live) {
    await requireSpace(env, user, live[1], 'view');
    if (!sameOrigin(req)) throw new HttpError(403, 'Cross-site connection refused');
    return env.ROOMS.get(env.ROOMS.idFromName(live[1])).fetch(req);
  }
  return handleApi(env, req, user, path);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const path = new URL(req.url).pathname;
    try {
      if (path.startsWith('/api/')) return secure(await api(env, req, path));
      if (path.startsWith('/u/')) return secure(await handleUnsubscribe(env, req, path));
      if (path.startsWith('/auth/')) {
        if (req.method === 'POST' && !sameOrigin(req)) throw new HttpError(403, 'Request blocked');
        if (req.method === 'POST' && env.AUTH_LIMIT && !(await env.AUTH_LIMIT.limit({ key: req.headers.get('cf-connecting-ip') || 'local' })).success)
          throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
        return secure(await handleAuth(env, req, path));
      }
      return secure(new Response('Not found', { status: 404 }));
    } catch (e) {
      const known = e instanceof HttpError;
      if (!known) console.error('unhandled', path, e);
      const status = known ? e.status : 500, message = known ? e.message : 'Something went wrong. Please try again.';
      // Browser navigations during sign-in land back on the sign-in page with the reason.
      if (req.method === 'GET' && path.startsWith('/auth/')) return secure(Response.redirect(`${new URL(req.url).origin}/login?error=${encodeURIComponent(message)}`, 302));
      return secure(json({ error: message }, status));
    }
  },

  async scheduled(_: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(processCampaigns(env));
  },
} satisfies ExportedHandler<Env>;
