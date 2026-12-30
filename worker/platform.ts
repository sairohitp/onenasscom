import { isAdmin, requireAdmin, requireOwner, requireStaff, User } from './access';
import { notifyUsers } from './comms';
import { handleApi, on, str } from './router';
import { readSettings } from './setup';
import { deliver } from './webhooks';
import { audit, body, Env, HttpError, json, now, randomToken, sha256, uid } from './util';

// Platform features of wave 6 (feature repository: setup.api, setup.domains, tools.resources, account.privacy,
// nfr.reliability): personal access tokens and the /api/v1 door, registered apps, webhooks, custom domains and the
// public menu, shared resources, the person's own data and account deletion, data retention and the health check.

// ---------------------------------------------------------------------------------------------- personal access tokens

const TOKEN_PREFIX = 'onk_';
on('GET', '/api/me/tokens', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare('SELECT id, name, scope, hint, created_at, last_used_at, revoked_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC LIMIT 20').bind(user.id).all();
  return json({ tokens: results });
});
/** A new token is shown once. It replaces (revokes) every earlier token of the same person. */
on('POST', '/api/me/tokens', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req), name = str(b.name, 80) || 'API token', scope = b.scope === 'write' ? 'write' : 'read';
  const token = TOKEN_PREFIX + randomToken(24), t = now();
  await env.DB.batch([
    env.DB.prepare('UPDATE api_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(t, user.id),
    env.DB.prepare('INSERT INTO api_tokens (id,user_id,name,scope,hash,hint,created_at) VALUES (?,?,?,?,?,?,?)').bind(uid(), user.id, name, scope, await sha256(token), token.slice(-4), t),
  ]);
  await audit(env, req, user.id, 'api.token_created', name, { scope, hint: token.slice(-4) });
  return json({ token, scope });
});
on('DELETE', '/api/me/tokens/:id', async ({ env, req, user, params: [id] }) => {
  const r = await env.DB.prepare('UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL').bind(now(), id, user.id).run();
  if (!r.meta.changes) throw new HttpError(404, 'Token not found');
  await audit(env, req, user.id, 'api.token_revoked', id);
  return json({ ok: true });
});

// The /api/v1 door. Each public method maps onto the app's own route, so the same checks and validation apply; a token
// acts as its owner. Read-only tokens may only read, and never see email addresses.
type V1 = { method: string; re: RegExp; to: (m: RegExpMatchArray) => string; write?: boolean };
const ID = '([0-9a-f-]{36})';
const V1_ROUTES: V1[] = [
  { method: 'GET', re: /^\/api\/v1\/events$/, to: () => '/api/events' },
  { method: 'GET', re: new RegExp(`^/api/v1/events/${ID}/agenda$`), to: m => `/api/events/${m[1]}/agenda` },
  { method: 'POST', re: new RegExp(`^/api/v1/events/${ID}/sessions$`), to: m => `/api/events/${m[1]}/sessions`, write: true },
  { method: 'PATCH', re: new RegExp(`^/api/v1/sessions/${ID}$`), to: m => `/api/sessions/${m[1]}`, write: true },
  { method: 'DELETE', re: new RegExp(`^/api/v1/sessions/${ID}$`), to: m => `/api/sessions/${m[1]}`, write: true },
  { method: 'POST', re: new RegExp(`^/api/v1/events/${ID}/people$`), to: m => `/api/events/${m[1]}/people`, write: true },
  { method: 'PATCH', re: new RegExp(`^/api/v1/people/${ID}$`), to: m => `/api/event-people/${m[1]}`, write: true },
  { method: 'DELETE', re: new RegExp(`^/api/v1/people/${ID}$`), to: m => `/api/event-people/${m[1]}`, write: true },
];
export const noEmails = (v: any): any => Array.isArray(v) ? v.map(noEmails) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).filter(([k]) => !/email/i.test(k)).map(([k, x]) => [k, noEmails(x)])) : v;

export async function apiV1(env: Env, req: Request, path: string) {
  const m = (req.headers.get('authorization') || '').match(/^Bearer\s+(onk_[A-Za-z0-9_-]{20,64})$/);
  if (!m) throw new HttpError(401, 'Send a personal access token as: Authorization: Bearer onk_...');
  const row = await env.DB.prepare(`SELECT t.id, t.scope, t.last_used_at, u.id AS uid, u.email, u.name, u.role, u.disabled FROM api_tokens t JOIN users u ON u.id = t.user_id
    WHERE t.hash = ? AND t.revoked_at IS NULL`).bind(await sha256(m[1])).first<any>();
  if (!row || row.disabled || row.role === 'applicant') throw new HttpError(401, 'This token is not valid or has been revoked');
  if (env.API_KEY_LIMIT && !(await env.API_KEY_LIMIT.limit({ key: row.id })).success) throw new HttpError(429, 'Up to 30 requests a minute per token. Wait a moment.');
  if (!row.last_used_at || row.last_used_at < now() - 300_000) await env.DB.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').bind(now(), row.id).run();
  const user: User = { id: row.uid, email: row.email, name: row.name, role: row.role, csrf: '' };
  const write = row.scope === 'write';
  let res: Response;
  if (path === '/api/v1/me' && req.method === 'GET') res = json({ id: user.id, name: user.name, role: user.role, scope: row.scope, ...(write ? { email: user.email } : {}) });
  else if (path === '/api/v1/me/agenda' && req.method === 'GET') {
    const { results } = await env.DB.prepare(`SELECT s.id, s.event_id, e.title AS event, s.title, s.starts_at, s.ends_at, e.timezone, v.name AS room, a.status FROM event_session_attendees a
      JOIN event_sessions s ON s.id = a.session_id JOIN events e ON e.id = s.event_id LEFT JOIN event_venues v ON v.id = s.venue_id
      WHERE a.user_id = ? AND a.status IN ('going','waitlist','checked_in') AND s.status = 'published' ORDER BY s.starts_at LIMIT 500`).bind(user.id).all();
    res = json({ sessions: results });
  } else {
    const r = new RegExp(`^/api/v1/events/${ID}/registrations$`).exec(path);
    if (r && req.method === 'GET') {
      requireStaff(user);
      const { results } = await env.DB.prepare(`SELECT r.id, r.name, r.email, r.organization, r.status, r.source, r.created_at, r.checked_in_at, t.name AS ticket FROM registrations r
        JOIN ticket_types t ON t.id = r.ticket_type_id WHERE r.event_id = ? ORDER BY r.created_at LIMIT 5000`).bind(r[1]).all();
      res = json({ registrations: results });
    } else {
      const route = V1_ROUTES.find(x => x.method === req.method && x.re.test(path));
      if (!route) throw new HttpError(404, 'No such API method. See Account, API access, for the list.');
      if (route.write && !write) throw new HttpError(403, 'This token is read-only');
      const inner = new Request(new URL(route.to(path.match(route.re)!), req.url), { method: req.method, headers: req.headers, body: req.method === 'GET' || req.method === 'DELETE' ? undefined : await req.text() });
      res = await handleApi(env, inner, user, new URL(inner.url).pathname);
    }
  }
  if (write || !(res.headers.get('content-type') || '').includes('json')) return res;
  return json(noEmails(await res.json()), res.status);
}

// ---------------------------------------------------------------------------------------------- registered apps

const HTTPS = /^https:\/\/[^\s<>"]+$/i;
on('GET', '/api/settings/apps', async ({ env, user }) => {
  requireAdmin(user);
  const { results } = await env.DB.prepare('SELECT a.*, u.name AS creator FROM api_apps a LEFT JOIN users u ON u.id = a.created_by ORDER BY a.created_at DESC').all();
  return json({ apps: results });
});
const cleanApp = (b: any) => {
  const a = { name: str(b.name, 80), callback_url: str(b.callback_url, 500), logo_url: str(b.logo_url, 500), description: str(b.description, 500) };
  if (!a.name) throw new HttpError(400, 'Name the app');
  if (!HTTPS.test(a.callback_url)) throw new HttpError(400, 'The callback URL must start with https://');
  if (a.logo_url && !HTTPS.test(a.logo_url)) throw new HttpError(400, 'The logo link must start with https://');
  return a;
};
on('POST', '/api/settings/apps', async ({ env, req, user }) => {
  requireAdmin(user);
  const a = cleanApp(await body(req)), id = uid();
  await env.DB.prepare('INSERT INTO api_apps (id,name,callback_url,logo_url,description,created_by,created_at) VALUES (?,?,?,?,?,?,?)').bind(id, a.name, a.callback_url, a.logo_url, a.description, user.id, now()).run();
  await audit(env, req, user.id, 'api.app_registered', a.name);
  return json({ id });
});
on('PATCH', '/api/settings/apps/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const a = cleanApp(await body(req));
  const r = await env.DB.prepare('UPDATE api_apps SET name = ?, callback_url = ?, logo_url = ?, description = ? WHERE id = ?').bind(a.name, a.callback_url, a.logo_url, a.description, id).run();
  if (!r.meta.changes) throw new HttpError(404, 'App not found');
  return json({ ok: true });
});
on('DELETE', '/api/settings/apps/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  await env.DB.prepare('DELETE FROM api_apps WHERE id = ?').bind(id).run();
  await audit(env, req, user.id, 'api.app_removed', id);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- webhooks

on('GET', '/api/settings/webhooks', async ({ env, user }) => {
  requireAdmin(user);
  const { results } = await env.DB.prepare(`SELECT w.id, w.url, w.event_id, e.title AS event, w.active, w.created_at, w.last_status, w.last_at, w.failures FROM webhooks w
    LEFT JOIN events e ON e.id = w.event_id ORDER BY w.created_at DESC`).all();
  const { results: log } = await env.DB.prepare('SELECT webhook_id, topic, status, error, at FROM webhook_deliveries ORDER BY id DESC LIMIT 100').all();
  return json({ webhooks: results, deliveries: log });
});
on('POST', '/api/settings/webhooks', async ({ env, req, user }) => {
  requireAdmin(user);
  const b = await body(req), url = str(b.url, 500), eventId = str(b.event_id, 40) || null;
  if (!HTTPS.test(url)) throw new HttpError(400, 'The webhook URL must start with https://');
  if (/^https:\/\/(localhost|127\.|10\.|192\.168\.|169\.254\.|\[)/i.test(url)) throw new HttpError(400, 'Use a public address for the webhook');
  if (eventId && !await env.DB.prepare('SELECT 1 FROM events WHERE id = ?').bind(eventId).first()) throw new HttpError(400, 'Choose an event, or every event');
  if ((await env.DB.prepare('SELECT COUNT(*) AS n FROM webhooks').first<any>()).n >= 20) throw new HttpError(409, 'Up to 20 webhooks');
  const id = uid(), secret = 'whsec_' + randomToken(24);
  await env.DB.prepare('INSERT INTO webhooks (id,url,event_id,secret,created_by,created_at) VALUES (?,?,?,?,?,?)').bind(id, url, eventId, secret, user.id, now()).run();
  await audit(env, req, user.id, 'api.webhook_added', new URL(url).host);
  return json({ id, secret });
});
on('PATCH', '/api/settings/webhooks/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const b = await body(req);
  await env.DB.prepare('UPDATE webhooks SET active = ?, failures = CASE WHEN ? = 1 THEN 0 ELSE failures END WHERE id = ?').bind(b.active ? 1 : 0, b.active ? 1 : 0, id).run();
  return json({ ok: true });
});
on('DELETE', '/api/settings/webhooks/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  await env.DB.prepare('DELETE FROM webhooks WHERE id = ?').bind(id).run();
  await audit(env, req, user.id, 'api.webhook_removed', id);
  return json({ ok: true });
});
on('POST', '/api/settings/webhooks/:id/test', async ({ env, user, params: [id] }) => {
  requireAdmin(user);
  const h = await env.DB.prepare('SELECT id, url, secret FROM webhooks WHERE id = ?').bind(id).first<any>();
  if (!h) throw new HttpError(404, 'Webhook not found');
  return json(await deliver(env, h, 'ping', { message: 'A test delivery from onenasscom' }));
});

// ---------------------------------------------------------------------------------------------- custom domains

const HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
on('GET', '/api/settings/domains', async ({ env, user }) => {
  requireAdmin(user);
  const { results } = await env.DB.prepare('SELECT * FROM site_domains ORDER BY is_primary DESC, created_at').all<any>();
  return json({ domains: results.map(d => ({ ...d, record: { type: 'TXT', name: `_onenasscom.${d.hostname}`, value: `onenasscom-verify=${d.token}` }, target: new URL(env.APP_ORIGIN).host })) });
});
on('POST', '/api/settings/domains', async ({ env, req, user }) => {
  requireOwner(user);
  const b = await body(req), hostname = str(b.hostname, 253).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!HOST.test(hostname)) throw new HttpError(400, 'Enter a domain such as events.nasscom.in');
  if (hostname === new URL(env.APP_ORIGIN).host) throw new HttpError(400, 'That is the main address already');
  if (await env.DB.prepare('SELECT 1 FROM site_domains WHERE hostname = ?').bind(hostname).first()) throw new HttpError(409, 'That domain is already listed');
  await env.DB.prepare('INSERT INTO site_domains (id,hostname,title,token,created_by,created_at) VALUES (?,?,?,?,?,?)').bind(uid(), hostname, str(b.title, 80), randomToken(18), user.id, now()).run();
  await audit(env, req, user.id, 'site.domain_added', hostname);
  return json({ ok: true });
});
/** Looks the TXT record up over DNS-over-HTTPS and marks the domain verified when it matches. */
on('POST', '/api/settings/domains/:id/verify', async ({ env, req, user, params: [id] }) => {
  requireOwner(user);
  const d = await env.DB.prepare('SELECT * FROM site_domains WHERE id = ?').bind(id).first<any>();
  if (!d) throw new HttpError(404, 'Domain not found');
  let found = false;
  try {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent('_onenasscom.' + d.hostname)}&type=TXT`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000) });
    const data: any = await res.json();
    found = (data.Answer ?? []).some((a: any) => String(a.data).replace(/"/g, '').trim() === `onenasscom-verify=${d.token}`);
  } catch { throw new HttpError(502, 'The DNS lookup did not answer. Try again in a minute.'); }
  const t = now();
  await env.DB.prepare('UPDATE site_domains SET status = ?, checked_at = ?, verified_at = CASE WHEN ? THEN COALESCE(verified_at, ?) ELSE verified_at END WHERE id = ?').bind(found ? 'verified' : 'failed', t, found ? 1 : 0, t, id).run();
  if (found) await audit(env, req, user.id, 'site.domain_verified', d.hostname);
  return json({ verified: found });
});
on('PATCH', '/api/settings/domains/:id', async ({ env, req, user, params: [id] }) => {
  requireOwner(user);
  const b = await body(req), d = await env.DB.prepare('SELECT * FROM site_domains WHERE id = ?').bind(id).first<any>();
  if (!d) throw new HttpError(404, 'Domain not found');
  if (b.is_primary && d.status !== 'verified') throw new HttpError(409, 'Verify the domain before making it the primary one');
  await env.DB.batch([
    ...(b.is_primary ? [env.DB.prepare('UPDATE site_domains SET is_primary = 0')] : []),
    env.DB.prepare('UPDATE site_domains SET title = ?, is_primary = ? WHERE id = ?').bind('title' in b ? str(b.title, 80) : d.title, b.is_primary ? 1 : 'is_primary' in b ? 0 : d.is_primary, id),
  ]);
  return json({ ok: true });
});
on('DELETE', '/api/settings/domains/:id', async ({ env, req, user, params: [id] }) => {
  requireOwner(user);
  const d = await env.DB.prepare('SELECT hostname FROM site_domains WHERE id = ?').bind(id).first<any>();
  if (!d) throw new HttpError(404, 'Domain not found');
  const b = await body(req).catch(() => ({} as any));
  if (str(b.confirm, 253).toLowerCase() !== d.hostname) throw new HttpError(400, `Type ${d.hostname} to confirm`);
  await env.DB.prepare('DELETE FROM site_domains WHERE id = ?').bind(id).run();
  await audit(env, req, user.id, 'site.domain_removed', d.hostname);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- public menu and pages

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
on('GET', '/api/settings/pages', async ({ env, user }) => {
  requireAdmin(user);
  const { results } = await env.DB.prepare('SELECT id, slug, title, body, updated_at FROM site_pages ORDER BY title').all();
  return json({ pages: results });
});
const cleanSitePage = (b: any) => {
  const p = { slug: str(b.slug, 60).toLowerCase(), title: str(b.title, 30), body: str(b.body, 50000) };
  if (!p.title) throw new HttpError(400, 'Give the page a title of up to 30 characters');
  if (!SLUG.test(p.slug)) throw new HttpError(400, 'The address is lowercase letters, digits and hyphens, such as about-us');
  return p;
};
on('POST', '/api/settings/pages', async ({ env, req, user }) => {
  requireAdmin(user);
  const p = cleanSitePage(await body(req)), t = now();
  if (await env.DB.prepare('SELECT 1 FROM site_pages WHERE slug = ?').bind(p.slug).first()) throw new HttpError(409, 'Another page uses that address');
  await env.DB.prepare('INSERT INTO site_pages (id,slug,title,body,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?)').bind(uid(), p.slug, p.title, p.body, user.id, t, t).run();
  return json({ ok: true });
});
on('PATCH', '/api/settings/pages/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const p = cleanSitePage(await body(req));
  if (await env.DB.prepare('SELECT 1 FROM site_pages WHERE slug = ? AND id != ?').bind(p.slug, id).first()) throw new HttpError(409, 'Another page uses that address');
  await env.DB.prepare('UPDATE site_pages SET slug = ?, title = ?, body = ?, updated_at = ? WHERE id = ?').bind(p.slug, p.title, p.body, now(), id).run();
  return json({ ok: true });
});
on('DELETE', '/api/settings/pages/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const p = await env.DB.prepare('SELECT title, slug FROM site_pages WHERE id = ?').bind(id).first<any>();
  if (!p) throw new HttpError(404, 'Page not found');
  const b = await body(req).catch(() => ({} as any));
  if (str(b.confirm, 60) !== p.title) throw new HttpError(400, `Type ${p.title} to confirm`);
  await env.DB.prepare('DELETE FROM site_pages WHERE id = ?').bind(id).run();
  await audit(env, req, user.id, 'site.page_removed', p.title);
  return json({ ok: true });
});
export async function publicPage(env: Env, slug: string) {
  const p = await env.DB.prepare('SELECT title, body, updated_at FROM site_pages WHERE slug = ?').bind(slug.toLowerCase()).first();
  if (!p) throw new HttpError(404, 'Page not found');
  return json(p, 200, { 'cache-control': 'public, max-age=120' });
}

// ---------------------------------------------------------------------------------------------- resources

const AUDIENCE = ['staff', 'founders', 'everyone'];
on('GET', '/api/resources', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`SELECT r.*, u.name AS creator, f.name AS file_name FROM resources r LEFT JOIN users u ON u.id = r.created_by LEFT JOIN files f ON f.id = r.file_id
    ORDER BY r.category, r.title LIMIT 2000`).all();
  return json({ resources: results });
});
on('GET', '/api/portal/resources', async ({ env }) => {
  const { results } = await env.DB.prepare(`SELECT r.id, r.title, r.description, r.category, r.url, r.file_id, f.name AS file_name, r.updated_at FROM resources r LEFT JOIN files f ON f.id = r.file_id
    WHERE r.audience IN ('founders','everyone') ORDER BY r.category, r.title LIMIT 2000`).all();
  return json({ resources: results });
});
async function cleanResource(env: Env, b: any) {
  const r = { title: str(b.title, 160), description: str(b.description, 1000), category: str(b.category, 60), url: str(b.url, 800), file_id: str(b.file_id, 40) || null,
    audience: AUDIENCE.includes(b.audience) ? b.audience : 'staff' };
  if (!r.title) throw new HttpError(400, 'Give the resource a title');
  if (!r.url && !r.file_id) throw new HttpError(400, 'Add a link or upload a file');
  if (r.url && !HTTPS.test(r.url)) throw new HttpError(400, 'The link must start with https://');
  if (r.file_id && !await env.DB.prepare("SELECT 1 FROM files WHERE id = ? AND owner_kind = 'resource'").bind(r.file_id).first()) throw new HttpError(400, 'Upload the file again');
  return r;
}
on('POST', '/api/resources', async ({ env, req, user }) => {
  requireStaff(user);
  const r = await cleanResource(env, await body(req)), id = uid(), t = now();
  await env.DB.prepare('INSERT INTO resources (id,title,description,category,url,file_id,audience,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(id, r.title, r.description, r.category, r.url, r.file_id, r.audience, user.id, t, t).run();
  return json({ id });
});
async function ownResource(env: Env, user: User, id: string) {
  const r = await env.DB.prepare('SELECT * FROM resources WHERE id = ?').bind(id).first<any>();
  if (!r) throw new HttpError(404, 'Resource not found');
  if (r.created_by !== user.id && !isAdmin(user)) throw new HttpError(403, 'Only the person who added it or an admin can change it');
  return r;
}
on('PATCH', '/api/resources/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  await ownResource(env, user, id);
  const r = await cleanResource(env, await body(req));
  await env.DB.prepare('UPDATE resources SET title=?, description=?, category=?, url=?, file_id=?, audience=?, updated_at=? WHERE id=?')
    .bind(r.title, r.description, r.category, r.url, r.file_id, r.audience, now(), id).run();
  return json({ ok: true });
});
on('DELETE', '/api/resources/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const r = await ownResource(env, user, id);
  await env.DB.prepare('DELETE FROM resources WHERE id = ?').bind(id).run();
  await audit(env, req, user.id, 'resource.delete', r.title);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- my data

/** Everything onenasscom holds about the signed-in person, as one JSON file. */
on('GET', '/api/me/export', async ({ env, req, user }) => {
  const q = (sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).all().then(r => r.results);
  const email = user.email.toLowerCase();
  const data = {
    exported_at: new Date().toISOString(),
    account: await env.DB.prepare('SELECT id, email, name, role, roles, time_zone, prefs, created_at FROM users WHERE id = ?').bind(user.id).first(),
    preferences: await q('SELECT key, value, updated_at FROM user_prefs WHERE user_id = ?', user.id),
    sign_ins: await q('SELECT method, ua, ip, at FROM logins WHERE user_id = ? ORDER BY at DESC LIMIT 500', user.id),
    applications_and_records: await q('SELECT i.id, s.name AS space, i.title, i.data, i.created_at, i.updated_at FROM items i JOIN spaces s ON s.id = i.space_id WHERE i.applicant_id = ? LIMIT 2000', user.id),
    event_orders: await q('SELECT o.number, e.title AS event, o.status, o.total, o.created_at FROM orders o JOIN events e ON e.id = o.event_id WHERE o.user_id = ? OR o.buyer_email = ? LIMIT 2000', user.id, email),
    event_tickets: await q("SELECT e.title AS event, r.name, r.email, r.status, r.created_at, r.checked_in_at FROM registrations r JOIN events e ON e.id = r.event_id WHERE r.user_id = ? OR lower(r.email) = ? LIMIT 2000", user.id, email),
    event_profiles: await q('SELECT e.title AS event, p.* FROM event_profiles p JOIN events e ON e.id = p.event_id WHERE p.user_id = ?', user.id),
    session_places: await q('SELECT s.title, a.status, a.at FROM event_session_attendees a JOIN event_sessions s ON s.id = a.session_id WHERE a.user_id = ? LIMIT 2000', user.id),
    session_ratings: await q('SELECT s.title, f.rating, f.comment, f.at FROM session_feedback f JOIN event_sessions s ON s.id = f.session_id WHERE f.user_id = ?', user.id),
    chat_messages: await q('SELECT e.title AS event, c.body, c.at FROM event_chat c JOIN events e ON e.id = c.event_id WHERE c.user_id = ? AND c.removed_by IS NULL LIMIT 2000', user.id),
    notifications: await q('SELECT kind, title, body, at FROM notifications WHERE user_id = ? ORDER BY at DESC LIMIT 1000', user.id),
    assistant_chats: await q('SELECT c.title, m.role, m.text, m.created_at FROM assistant_chats c JOIN assistant_messages m ON m.chat_id = c.id WHERE c.user_id = ? ORDER BY m.created_at LIMIT 5000', user.id).catch(() => []),
    deletion_requests: await q('SELECT reason, status, note, requested_at, decided_at FROM deletion_requests WHERE user_id = ?', user.id),
  };
  await audit(env, req, user.id, 'account.export', user.email);
  return new Response(JSON.stringify(data, null, 2), { headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="onenasscom-my-data.json"`, 'cache-control': 'no-store' } });
});

on('GET', '/api/me/deletion', async ({ env, user }) => {
  const r = await env.DB.prepare("SELECT id, reason, status, note, requested_at, decided_at FROM deletion_requests WHERE user_id = ? ORDER BY requested_at DESC LIMIT 1").bind(user.id).first();
  const s = await readSettings(env) as any;
  return json({ request: r ?? null, retention: s.retention });
});
on('POST', '/api/me/deletion', async ({ env, req, user }) => {
  if (user.role === 'owner') throw new HttpError(409, 'The superadmin account cannot be deleted. Hand the role to someone else first.');
  if (await env.DB.prepare("SELECT 1 FROM deletion_requests WHERE user_id = ? AND status = 'requested'").bind(user.id).first()) throw new HttpError(409, 'Your request is already with the admins');
  await env.DB.prepare('INSERT INTO deletion_requests (id,user_id,email,name,reason,requested_at) VALUES (?,?,?,?,?,?)').bind(uid(), user.id, user.email, user.name, str((await body(req)).reason, 1000), now()).run();
  const { results } = await env.DB.prepare("SELECT id FROM users WHERE role IN ('owner','admin') AND disabled = 0").all<any>();
  await notifyUsers(env, results.map(r => r.id), { kind: 'system', title: `${user.name} asked to delete their account`, body: 'Review it under Setup, Privacy requests.', link: '/setup/privacy' });
  await audit(env, req, user.id, 'account.deletion_requested', user.email);
  return json({ ok: true });
});
on('DELETE', '/api/me/deletion', async ({ env, user }) => {
  await env.DB.prepare("UPDATE deletion_requests SET status = 'withdrawn', decided_at = ? WHERE user_id = ? AND status = 'requested'").bind(now(), user.id).run();
  return json({ ok: true });
});

on('GET', '/api/settings/deletion-requests', async ({ env, user }) => {
  requireAdmin(user);
  const { results } = await env.DB.prepare('SELECT d.*, u.name AS decider FROM deletion_requests d LEFT JOIN users u ON u.id = d.decided_by ORDER BY d.status = \'requested\' DESC, d.requested_at DESC LIMIT 500').all();
  return json({ requests: results });
});
/** Carrying out a request: the account is switched off and its personal details removed. Paid orders keep the buyer's
 * name and email because tax records must; free tickets, profiles, chats, preferences and tokens go. */
on('POST', '/api/settings/deletion-requests/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const b = await body(req), d = await env.DB.prepare("SELECT * FROM deletion_requests WHERE id = ? AND status = 'requested'").bind(id).first<any>();
  if (!d) throw new HttpError(404, 'No open request with that id');
  const t = now(), note = str(b.note, 1000);
  if (b.action === 'decline') {
    if (!note) throw new HttpError(400, 'Give the reason for declining');
    await env.DB.prepare("UPDATE deletion_requests SET status = 'declined', note = ?, decided_by = ?, decided_at = ? WHERE id = ?").bind(note, user.id, t, id).run();
    await notifyUsers(env, [d.user_id], { kind: 'system', title: 'Your account deletion request was declined', body: note, link: '/account?tab=data' });
    await audit(env, req, user.id, 'account.deletion_declined', d.email);
    return json({ ok: true });
  }
  const target = await env.DB.prepare('SELECT role FROM users WHERE id = ?').bind(d.user_id).first<any>();
  if (target?.role === 'owner') throw new HttpError(409, 'The superadmin account cannot be deleted');
  const gone = `deleted-${d.user_id.slice(0, 8)}@deleted.invalid`;
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET name = 'Deleted user', email = ?, disabled = 1, roles = '[]', prefs = '{}', password_hash = NULL, totp_secret = NULL, totp_pending = NULL, totp_on = 0, recovery = '[]' WHERE id = ?").bind(gone, d.user_id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(d.user_id),
    env.DB.prepare('DELETE FROM user_prefs WHERE user_id = ?').bind(d.user_id),
    env.DB.prepare('DELETE FROM api_tokens WHERE user_id = ?').bind(d.user_id),
    env.DB.prepare('DELETE FROM event_profiles WHERE user_id = ?').bind(d.user_id),
    env.DB.prepare("UPDATE event_chat SET body = '', removed_by = ? WHERE user_id = ?").bind(user.id, d.user_id),
    env.DB.prepare('DELETE FROM notifications WHERE user_id = ?').bind(d.user_id),
    env.DB.prepare('DELETE FROM logins WHERE user_id = ?').bind(d.user_id),
    env.DB.prepare("UPDATE registrations SET name = 'Deleted user', email = ?, phone = '', organization = '' WHERE (user_id = ? OR lower(email) = lower(?)) AND amount = 0").bind(gone, d.user_id, d.email),
    env.DB.prepare("UPDATE deletion_requests SET status = 'done', note = ?, decided_by = ?, decided_at = ?, email = ?, name = 'Deleted user' WHERE id = ?").bind(note, user.id, t, gone, id),
  ]);
  await audit(env, req, user.id, 'account.deleted', d.user_id);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- retention

/** Applies the stated retention periods once a day, at 03:00 IST, from the existing minute job: a few indexed deletes. */
export async function applyRetention(env: Env, istMinutes: number) {
  if (istMinutes !== 180) return;
  const r = (await readSettings(env) as any).retention as Record<string, number>;
  const before = (days: number) => now() - days * 86_400_000;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM logins WHERE at < ?').bind(before(r.sign_ins)),
    env.DB.prepare('DELETE FROM notifications WHERE at < ?').bind(before(r.notifications)),
    env.DB.prepare('DELETE FROM audit WHERE at < ?').bind(before(r.audit)),
    env.DB.prepare('DELETE FROM event_chat WHERE at < ?').bind(before(r.event_chat)),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()),
    env.DB.prepare("UPDATE exports SET status = 'failed' WHERE status = 'preparing' AND at < ?").bind(before(1)),
  ]);
  // Export files hold copies of list data, so they go after 30 days; the export log itself stays for the audit trail.
  const old = (await env.DB.prepare("SELECT id FROM files WHERE owner_kind = 'export' AND at < ? LIMIT 200").bind(before(30)).all<{ id: string }>()).results.map(f => f.id);
  if (old.length) {
    if (env.FILES) await env.FILES.delete(old);
    const list = JSON.stringify(old);
    await env.DB.batch([
      env.DB.prepare('UPDATE exports SET file_id = NULL WHERE file_id IN (SELECT value FROM json_each(?))').bind(list),
      env.DB.prepare('DELETE FROM files WHERE id IN (SELECT value FROM json_each(?))').bind(list),
    ]);
  }
}

// ---------------------------------------------------------------------------------------------- health

/** The health check: database and file storage answer, with timings. Public, cached for 30 seconds. */
export async function health(env: Env) {
  const t0 = Date.now();
  let db = false, storage = false;
  try { await env.DB.prepare('SELECT 1').first(); db = true; } catch { /* reported below */ }
  const dbMs = Date.now() - t0, t1 = Date.now();
  try { if (env.FILES) { await env.FILES.head('health-check'); storage = true; } } catch { /* reported below */ }
  const ok = db && storage;
  return json({ status: ok ? 'ok' : db ? 'degraded' : 'down', checked_at: new Date().toISOString(), target: '99.9% monthly availability',
    checks: [{ name: 'Database', ok: db, ms: dbMs }, { name: 'File storage', ok: storage, ms: Date.now() - t1 }, { name: 'Application', ok: true, ms: 0 }] },
    ok ? 200 : 503, { 'cache-control': 'public, max-age=30' });
}


