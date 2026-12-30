import { handleApi, publicCatalog, publicHome, publicProgram } from './api';
import { requireRead, unlockEvent } from './privacy';
import './programs';
import './directory';
import './intel';
import './profile';
import './account';
import { publicForm, submitForm } from './forms';
import { paymentReturn, publicBanner, publicEvent } from './events';
import { runUpgrade } from './upgrade';
import { requireSpace } from './access';
import { currentUser, handleAuth } from './auth';
import { handleTracking, handleUnsubscribe, processAnnouncements, processCampaigns } from './mail';
import './comms';
import './startups';
import './funding';
import { publicSupport } from './tools';
import './mentoring';
import './learning';
import './insights';
import './assistant';
import './deals';
import './reports';
import { eventWidget, verifyCertificate } from './event-extras';
import { apiV1, applyRetention, health, publicPage } from './platform';
import { publicMentors, publicStartups } from './public-directory';
import { publicAsk } from './commerce';
import { personalIcal, processEventMessages, publicIcal, publicPersonPhoto, publicSchedule } from './agenda';
import { publicCalendar } from './setup';
import { logVisit } from './pipeline';
import { Env, HttpError, json } from './util';

export { Room } from './room';

// Applied to every response the Worker produces; static files get the same set from public/_headers.
const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
  'strict-transport-security': 'max-age=31536000; includeSubDomains; preload',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'cross-origin-opener-policy': 'same-origin',
  'x-frame-options': 'SAMEORIGIN',
};

function secure(res: Response) {
  if (res.status === 101) return res;
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) r.headers.set(k, v);
  return r;
}

function framable(res: Response) {
  const r = secure(res);
  r.headers.set('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors *");
  r.headers.delete('x-frame-options');
  r.headers.delete('cross-origin-opener-policy');
  return r;
}

const CODES: Record<number, string> = { 400: 'bad_request', 401: 'unauthenticated', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 412: 'stale', 413: 'too_large', 415: 'unsupported_media_type', 429: 'rate_limited', 500: 'server_error', 503: 'unavailable' };
// D1's own wording when the Workers Free plan's daily row read or write limit is used up (resets at 00:00 UTC).
/** Minutes past midnight in India (UTC+5:30). */
const ist = () => { const d = new Date(Date.now() + 330 * 60_000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const D1_LIMIT = /exceeded D1's free tier daily row (read|write) limit/i;
const sameOrigin = (req: Request) => req.headers.get('origin') === new URL(req.url).origin;
// Founders and mentors also reach their own startup and mentoring records; each route checks ownership itself.
const ID = '[0-9a-f-]{36}';
const APPLICANT_PATHS = new RegExp(`^/api/(me(/.+)?|portal/.+|files(/${ID})?|items/${ID}/(startup|milestones|tickets|connects|files|funding-requests)|milestones/${ID}|tickets/${ID}(/replies|/status)?`
  + `|relationships/${ID}/(wall|meetings)|mentoring-meetings/${ID}(/feedback)?|organizations/${ID}/claim)$`);

async function api(env: Env, req: Request, path: string) {
  const program = path.match(/^\/api\/portal\/program\/([A-Za-z0-9]{1,8})$/);
  const catalog = path.match(/^\/api\/public\/r\/([A-Za-z0-9]{1,8})$/);
  if (req.method === 'GET' && (program || catalog || path === '/api/public/home')) {
    if (env.API_LIMIT && !(await env.API_LIMIT.limit({ key: 'ip:' + (req.headers.get('cf-connecting-ip') || 'local') })).success) throw new HttpError(429, 'Too many requests. Slow down for a moment.');
    if (program) {
      const sp = await env.DB.prepare("SELECT id FROM spaces WHERE key = ? AND kind = 'program'").bind(program[1].toUpperCase()).first<any>();
      await logVisit(env, sp?.id ?? null, new URL(req.url).searchParams.get('ref'));
    }
    return program ? publicProgram(env, program[1]) : catalog ? publicCatalog(env, catalog[1]) : publicHome(env);
  }

  // The public calendar: off unless the superadmin publishes it.
  if (path === '/api/public/calendar' && req.method === 'GET') {
    const ip = req.headers.get('cf-connecting-ip') || 'local';
    if (env.API_LIMIT && !(await env.API_LIMIT.limit({ key: 'ip:' + ip })).success) throw new HttpError(429, 'Too many requests. Slow down for a moment.');
    return publicCalendar(env, req);
  }

  // Public mentor and startup directories: off unless the superadmin publishes them; consented entries only.
  if ((path === '/api/public/directory/mentors' || path === '/api/public/directory/startups') && req.method === 'GET') {
    const ip = req.headers.get('cf-connecting-ip') || 'local';
    if (env.API_LIMIT && !(await env.API_LIMIT.limit({ key: 'ip:' + ip })).success) throw new HttpError(429, 'Too many requests. Slow down for a moment.');
    return path.endsWith('/mentors') ? publicMentors(env, req) : publicStartups(env, req);
  }

  // Forms and events: open to everyone; a signed-in person is recognised when present.
  const form = path.match(/^\/api\/public\/form\/([0-9a-f-]{36})(\/submit)?$/), event = path.match(/^\/api\/public\/event\/([0-9a-f-]{36})(\/banner|\/header|\/footer|\/schedule|\/ical|\/unlock|\/person\/[0-9a-f-]{36})?$/);
  if (form || event) {
    const ip = req.headers.get('cf-connecting-ip') || 'local';
    if (env.API_LIMIT && !(await env.API_LIMIT.limit({ key: 'ip:' + ip })).success) throw new HttpError(429, 'Too many requests. Slow down for a moment.');
    if (event && req.method === 'GET') {
      const part = event[2] ?? '';
      if (part === '/banner' || part === '/header' || part === '/footer') return publicBanner(env, event[1], part.slice(1) as 'banner' | 'header' | 'footer');
      // The schedule, its calendar feed and speaker photos follow the event's privacy level (S:16.4.2).
      if (part === '/schedule' || part === '/ical' || part.startsWith('/person/')) {
        const ev = await env.DB.prepare('SELECT id, visibility, privacy, view_password FROM events WHERE id = ?').bind(event[1]).first<any>();
        if (ev) await requireRead(env, ev, part === '/ical' ? null : await currentUser(env, req), req);
      }
      if (part === '/schedule') return publicSchedule(env, event[1], await currentUser(env, req));
      if (part === '/ical') return publicIcal(env, event[1]);
      if (part.startsWith('/person/')) return publicPersonPhoto(env, event[1], part.slice(8));
      return publicEvent(env, event[1], await currentUser(env, req), new URL(req.url).searchParams.get('ref') ?? '', req);
    }
    if (event && event[2] === '/unlock' && req.method === 'POST') {
      if (!sameOrigin(req)) throw new HttpError(403, 'Request blocked. Reload the page and try again.');
      return unlockEvent(env, req, event[1]);
    }
    const who = await currentUser(env, req);
    if (form && !form[2] && req.method === 'GET') {
      const f = await env.DB.prepare("SELECT space_id FROM forms WHERE id = ? AND type = 'application'").bind(form[1]).first<any>();
      await logVisit(env, f?.space_id ?? null, new URL(req.url).searchParams.get('ref'));
      return publicForm(env, form[1], who);
    }
    if (form && form[2] && req.method === 'POST') {
      if (!sameOrigin(req) || (who && req.headers.get('x-csrf') !== who.csrf)) throw new HttpError(403, 'Request blocked. Reload the page and try again.');
      if (!who && env.AUTH_LIMIT && !(await env.AUTH_LIMIT.limit({ key: 'form:' + ip })).success) throw new HttpError(429, 'Too many submissions. Wait a minute and try again.');
      return submitForm(env, req, form[1], who);
    }
    throw new HttpError(405, 'Method not allowed');
  }

  // The API door for other systems: personal access tokens, 30 requests a minute each.
  if (path.startsWith('/api/v1/')) return apiV1(env, req, path);
  if (path === '/api/health' && req.method === 'GET') return health(env);
  const sitePage = path.match(/^\/api\/public\/page\/([a-z0-9-]{1,60})$/);
  if (sitePage && req.method === 'GET') {
    if (env.API_LIMIT && !(await env.API_LIMIT.limit({ key: 'ip:' + (req.headers.get('cf-connecting-ip') || 'local') })).success) throw new HttpError(429, 'Too many requests. Slow down for a moment.');
    return publicPage(env, sitePage[1]);
  }

  // Anyone holding a certificate's link can confirm what it states.
  const verify = path.match(/^\/api\/public\/verify\/([0-9a-f-]{36}\.[0-9a-f]{20})$/);
  if (verify && req.method === 'GET') {
    if (env.API_LIMIT && !(await env.API_LIMIT.limit({ key: 'ip:' + (req.headers.get('cf-connecting-ip') || 'local') })).success) throw new HttpError(429, 'Too many requests. Slow down for a moment.');
    return verifyCertificate(env, verify[1]);
  }

  // Ask the organiser or report an issue from a public event page: no account needed; rate limited per address.
  const ask = path.match(/^\/api\/public\/event\/([0-9a-f-]{36})\/ask$/);
  if (ask) {
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
    const who = await currentUser(env, req), ip = req.headers.get('cf-connecting-ip') || 'local';
    if (!sameOrigin(req) || (who && req.headers.get('x-csrf') !== who.csrf)) throw new HttpError(403, 'Request blocked. Reload the page and try again.');
    if (env.AUTH_LIMIT && !(await env.AUTH_LIMIT.limit({ key: 'ask:' + ip })).success) throw new HttpError(429, 'Too many requests. Wait a minute and try again.');
    return publicAsk(env, req, ask[1], who);
  }

  // The public support form (FR-GEN-06): no account needed; rate limited per address.
  if (path === '/api/public/support') {
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
    const who = await currentUser(env, req), ip = req.headers.get('cf-connecting-ip') || 'local';
    if (!sameOrigin(req) || (who && req.headers.get('x-csrf') !== who.csrf)) throw new HttpError(403, 'Request blocked. Reload the page and try again.');
    if (env.AUTH_LIMIT && !(await env.AUTH_LIMIT.limit({ key: 'support:' + ip })).success) throw new HttpError(429, 'Too many requests. Wait a minute and try again.');
    return publicSupport(env, req, who);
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
      if (path.startsWith('/m/') && req.method === 'GET') return secure(await handleTracking(env, req, path));
      if (path === '/pay/return' && req.method === 'GET') return secure(await paymentReturn(env, req));
      if (path.startsWith('/cal/') && req.method === 'GET') return secure(await personalIcal(env, path));
      // The registration widget is made to sit in other sites' pages, so it alone may be framed anywhere.
      const widget = path.match(/^\/w\/([0-9a-f-]{36})$/);
      if (widget && req.method === 'GET') return framable(await eventWidget(env, req, widget[1]));
      if (path.startsWith('/auth/')) {
        if (req.method === 'POST' && !sameOrigin(req)) throw new HttpError(403, 'Request blocked');
        if (req.method === 'POST' && env.AUTH_LIMIT && !(await env.AUTH_LIMIT.limit({ key: req.headers.get('cf-connecting-ip') || 'local' })).success)
          throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
        return secure(await handleAuth(env, req, path));
      }
      return secure(new Response('Not found', { status: 404 }));
    } catch (e) {
      const known = e instanceof HttpError, limit = !known && D1_LIMIT.test(String((e as any)?.message));
      if (!known) console.error('unhandled', path, String((e as any)?.message), e);
      const status = known ? e.status : limit ? 503 : 500;
      const message = known ? e.message : limit ? `onenasscom has reached its daily database limit and cannot load or save data until it resets at 05:30 IST${ist() < 330 ? '' : ' tomorrow'}. Nothing saved earlier is lost.` : 'Something went wrong. Please try again.';
      // Browser navigations during sign-in land back on the sign-in page with the reason.
      if (req.method === 'GET' && path.startsWith('/auth/')) return secure(Response.redirect(`${new URL(req.url).origin}/login?error=${encodeURIComponent(message)}`, 302));
      return secure(json({ error: message, code: CODES[status] || 'error' }, status));
    }
  },

  async scheduled(_: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(processCampaigns(env));
    ctx.waitUntil(processAnnouncements(env));
    ctx.waitUntil(processEventMessages(env).catch(e => console.error('event messages failed', String(e?.message))));
    ctx.waitUntil(applyRetention(env, ist()).catch(e => console.error('retention failed', String(e?.message))));
    ctx.waitUntil(runUpgrade(env).catch(e => console.error('upgrade step failed', String(e?.message), e)));
  },
} satisfies ExportedHandler<Env>;
