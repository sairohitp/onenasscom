// Wave 4: the person's own account (profile, time zone, preferences, sessions, two-step sign-in), saved searches with
// in-app alerts, the export log, saved guests, personal message templates, product feedback and the Home dashboard.
import { requireAdmin, requireStaff, User } from './access';
import { ORG_FROM, orgApiQuery, orgWhere } from './org-filter';
import { on, parse, str } from './router';
import { base32, checkTotp } from './totp';
import { audit, body, EMAIL_RE, Env, HttpError, json, now, sha256, uid } from './util';

const q = (env: Env, sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a);

// ---------------------------------------------------------------------------------------------- sealing secrets

async function sealKey(env: Env) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`totp:${env.SESSION_SECRET}`));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export async function seal(env: Env, plain: Uint8Array) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return `${b64(iv)}.${b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sealKey(env), plain)))}`;
}
export async function unseal(env: Env, sealed: string) {
  const [iv, ct] = sealed.split('.');
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await sealKey(env), unb64(ct)));
}

// ---------------------------------------------------------------------------------------------- two-step sign-in

const normRecovery = (c: string) => c.toLowerCase().replace(/[^a-z0-9]/g, '');
function newRecoveryCodes() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => { const r = crypto.getRandomValues(new Uint8Array(8)); const s = [...r].map(b => abc[b % abc.length]).join(''); return `${s.slice(0, 4)}-${s.slice(4)}`; });
}

/** Checks an authenticator code or an unused recovery code for this person; a recovery code is spent. Returns how it passed, or null. */
export async function checkSecondFactor(env: Env, u: any, code: string): Promise<'totp' | 'recovery' | null> {
  if (!u?.totp_on || !u.totp_secret) return null;
  const digits = code.replace(/\s/g, '');
  if (/^\d{6}$/.test(digits)) {
    const step = await checkTotp(await unseal(env, u.totp_secret), digits, now(), u.totp_step || 0);
    if (step == null) return null;
    // Conditional write: two requests racing with the same code cannot both pass.
    const r = await q(env, 'UPDATE users SET totp_step = ? WHERE id = ? AND totp_step < ?', step, u.id, step).run();
    return r.meta.changes ? 'totp' : null;
  }
  const n = normRecovery(code);
  if (n.length !== 8) return null;
  const h = await sha256(n), codes: string[] = parse(u.recovery);
  if (!Array.isArray(codes) || !codes.includes(h)) return null;
  const left = JSON.stringify(codes.filter(c => c !== h));
  const r = await q(env, 'UPDATE users SET recovery = ? WHERE id = ? AND recovery = ?', left, u.id, u.recovery).run();
  return r.meta.changes ? 'recovery' : null;
}

const fullUser = (env: Env, id: string) => q(env, 'SELECT * FROM users WHERE id = ?', id).first<any>();

on('POST', '/api/me/2fa/start', async ({ env, user }) => {
  const u = await fullUser(env, user.id);
  if (u.totp_on) throw new HttpError(409, 'Two-step sign-in is already on. Turn it off first to move it to another app.');
  const secret = crypto.getRandomValues(new Uint8Array(20));
  await q(env, 'UPDATE users SET totp_pending = ? WHERE id = ?', await seal(env, secret), user.id).run();
  const key = base32(secret), label = encodeURIComponent(`onenasscom:${user.email}`);
  return json({ secret: key.replace(/(.{4})/g, '$1 ').trim(), uri: `otpauth://totp/${label}?secret=${key}&issuer=onenasscom&digits=6&period=30` });
});

on('POST', '/api/me/2fa/enable', async ({ env, req, user }) => {
  const b = await body(req);
  const u = await fullUser(env, user.id);
  if (u.totp_on) throw new HttpError(409, 'Two-step sign-in is already on.');
  if (!u.totp_pending) throw new HttpError(400, 'Start again: set up the authenticator app first.');
  const step = await checkTotp(await unseal(env, u.totp_pending), str(b.code, 12), now());
  if (step == null) throw new HttpError(400, 'That code is not right. Check the time on your phone and enter the newest code.');
  const codes = newRecoveryCodes();
  await q(env, 'UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_on = 1, totp_step = ?, recovery = ? WHERE id = ?',
    step, JSON.stringify(await Promise.all(codes.map(c => sha256(normRecovery(c))))), user.id).run();
  await audit(env, req, user.id, 'auth.2fa_on', user.email, null);
  return json({ recovery: codes });
});

/** Turning it off, or new recovery codes, needs a current code: a stolen session alone cannot weaken the account. */
on('POST', '/api/me/2fa/disable', async ({ env, req, user }) => {
  const b = await body(req);
  if (!(await checkSecondFactor(env, await fullUser(env, user.id), str(b.code, 20)))) throw new HttpError(400, 'That code is not right. Enter a code from your authenticator app or a recovery code.');
  await q(env, "UPDATE users SET totp_on = 0, totp_secret = NULL, totp_pending = NULL, totp_step = 0, recovery = '[]' WHERE id = ?", user.id).run();
  await audit(env, req, user.id, 'auth.2fa_off', user.email, null);
  return json({ ok: true });
});
on('POST', '/api/me/2fa/recovery', async ({ env, req, user }) => {
  const b = await body(req);
  if ((await checkSecondFactor(env, await fullUser(env, user.id), str(b.code, 20))) !== 'totp') throw new HttpError(400, 'Enter the current code from your authenticator app.');
  const codes = newRecoveryCodes();
  await q(env, 'UPDATE users SET recovery = ? WHERE id = ?', JSON.stringify(await Promise.all(codes.map(c => sha256(normRecovery(c))))), user.id).run();
  await audit(env, req, user.id, 'auth.2fa_recovery', user.email, null);
  return json({ recovery: codes });
});
/** A superadmin can turn it off for someone who lost their phone and codes; their sessions end too. */
on('POST', '/api/users/:id/2fa-reset', async ({ env, req, user, params: [id] }) => {
  if (user.role !== 'owner') throw new HttpError(403, 'Only a superadmin can do this');
  const u = await fullUser(env, id);
  if (!u) throw new HttpError(404, 'User not found');
  await env.DB.batch([
    q(env, "UPDATE users SET totp_on = 0, totp_secret = NULL, totp_pending = NULL, totp_step = 0, recovery = '[]' WHERE id = ?", id),
    q(env, 'DELETE FROM sessions WHERE user_id = ?', id),
  ]);
  await audit(env, req, user.id, 'auth.2fa_reset', u.email, null);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- profile and preferences

export function validZone(tz: string) { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } }
const CATEGORIES = ['applications', 'startups', 'events', 'meetings', 'mentoring', 'funding', 'learning', 'tasks', 'tickets', 'directory'];

on('PATCH', '/api/me', async ({ env, req, user }) => {
  const b = await body(req), sets: string[] = [], args: unknown[] = [];
  if ('name' in b) { const n = str(b.name, 80); if (!n) throw new HttpError(400, 'Enter your name'); sets.push('name = ?'); args.push(n); }
  if ('time_zone' in b) { const tz = str(b.time_zone, 60); if (!validZone(tz)) throw new HttpError(400, 'Choose a time zone from the list'); sets.push('time_zone = ?', "prefs = json_set(prefs, '$.zone_checked', 1)"); args.push(tz); }
  if (!sets.length) throw new HttpError(400, 'Nothing to save');
  await q(env, `UPDATE users SET ${sets.join(', ')} WHERE id = ?`, ...args, user.id).run();
  await audit(env, req, user.id, 'user.profile', user.email, b);
  return json({ ok: true });
});

on('PUT', '/api/me/prefs', async ({ env, req, user }) => {
  const b = await body(req);
  const cur = parse((await fullUser(env, user.id)).prefs);
  if ('mute' in b) cur.mute = (Array.isArray(b.mute) ? b.mute : []).filter((c: unknown) => CATEGORIES.includes(String(c)));
  if ('quick' in b) cur.quick = (Array.isArray(b.quick) ? b.quick : []).map((p: unknown) => str(p, 120)).filter((p: string) => /^\/[A-Za-z0-9/_-]*$/.test(p)).slice(0, 12);
  if ('theme' in b) cur.theme = ['light', 'dark', 'system'].includes(b.theme) ? b.theme : 'system';
  if ('onboarding_hidden' in b) cur.onboarding_hidden = !!b.onboarding_hidden;
  if ('feedback_at' in b) cur.feedback_at = now();
  if ('list_view' in b) cur.list_view = ['table', 'cards', 'grid'].includes(b.list_view) ? b.list_view : 'table';
  if ('presets' in b && b.presets && typeof b.presets === 'object') {
    // Column presets per table: { tableId: [{ name, columns }] }, a few per table so the prefs stay small.
    const out: Record<string, { name: string; columns: string[] }[]> = { ...(cur.presets ?? {}) };
    for (const [t, list] of Object.entries(b.presets as Record<string, any>).slice(0, 40)) {
      const k = str(t, 60);
      if (!k) continue;
      const clean = (Array.isArray(list) ? list : []).map((p: any) => ({ name: str(p?.name, 40), columns: (Array.isArray(p?.columns) ? p.columns : []).map((c: unknown) => str(c, 60)).filter(Boolean).slice(0, 60) }))
        .filter((p: any) => p.name && p.columns.length).slice(0, 10);
      if (clean.length) out[k] = clean; else delete out[k];
    }
    cur.presets = out;
  }
  await q(env, 'UPDATE users SET prefs = ? WHERE id = ?', JSON.stringify(cur), user.id).run();
  return json({ prefs: cur });
});

// ---------------------------------------------------------------------------------------------- sessions and sign-ins

const handle = (sid: string) => sid.slice(0, 16);
on('GET', '/api/me/sessions', async ({ env, user }) => {
  const { results } = await q(env, 'SELECT id, created_at, expires_at, ip, ua FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC', user.id, now()).all<any>();
  return json({ rows: results.map(s => ({ id: handle(s.id), created_at: s.created_at, expires_at: s.expires_at, ip: s.ip, ua: s.ua, current: s.id === user.sid })) });
});
on('DELETE', '/api/me/sessions/:id', async ({ env, req, user, params: [id] }) => {
  if (!/^[0-9a-f]{16}$/.test(id)) throw new HttpError(404, 'Session not found');
  const r = await q(env, 'DELETE FROM sessions WHERE user_id = ? AND substr(id, 1, 16) = ? AND id != ?', user.id, id, user.sid ?? '').run();
  if (!r.meta.changes) throw new HttpError(404, 'Session not found. Use Sign out for this device.');
  await audit(env, req, user.id, 'auth.session_end', user.email, null);
  return json({ ok: true });
});
/** Ends every other session, or all of them (sign out everywhere). */
on('POST', '/api/me/sessions/end', async ({ env, req, user }) => {
  const b = await body(req);
  const r = b.all ? await q(env, 'DELETE FROM sessions WHERE user_id = ?', user.id).run() : await q(env, 'DELETE FROM sessions WHERE user_id = ? AND id != ?', user.id, user.sid ?? '').run();
  await audit(env, req, user.id, b.all ? 'auth.logout_all' : 'auth.logout_others', user.email, r.meta.changes);
  return json({ ended: r.meta.changes }, 200, b.all ? { 'set-cookie': '__Host-sid=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0' } : {});
});
on('GET', '/api/me/logins', async ({ env, user }) => {
  const { results } = await q(env, 'SELECT method, ua, ip, at FROM logins WHERE user_id = ? ORDER BY at DESC LIMIT 50', user.id).all();
  return json({ rows: results });
});

// ---------------------------------------------------------------------------------------------- saved searches

/** Pages whose address holds the whole list state, so saving the address saves the search. */
const VIEW_PATHS = ['/organizations', '/people'];
const ALERT_PATHS = ['/organizations'];
const cleanQuery = (v: unknown) => { const p = new URLSearchParams(str(v, 1000).replace(/^\?/, '')); p.delete('new'); p.delete('export'); return p.toString(); };

async function newMatches(env: Env, v: any) {
  if (v.path !== '/organizations' || !v.seen_at) return null;
  const { where, args } = orgWhere(orgApiQuery(v.query));
  return (await q(env, `SELECT COUNT(*) AS n FROM ${ORG_FROM} WHERE ${where.join(' AND ')} AND o.created_at > ?`, ...args, v.seen_at).first<any>())!.n as number;
}

on('GET', '/api/saved-views', async ({ env, req, user }) => {
  requireStaff(user);
  const path = new URL(req.url).searchParams.get('path');
  const { results } = path ? await q(env, 'SELECT * FROM saved_views WHERE user_id = ? AND path = ? ORDER BY name', user.id, path).all<any>()
    : await q(env, 'SELECT * FROM saved_views WHERE user_id = ? ORDER BY updated_at DESC', user.id).all<any>();
  const rows = await Promise.all(results.map(async v => ({ ...v, new: await newMatches(env, v) })));
  return json({ rows, alertable: ALERT_PATHS });
});
on('POST', '/api/saved-views', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req), path = str(b.path, 80), name = str(b.name, 80);
  if (!VIEW_PATHS.includes(path)) throw new HttpError(400, 'This page cannot be saved as a search');
  if (!name) throw new HttpError(400, 'Name the search');
  if ((await q(env, 'SELECT COUNT(*) AS n FROM saved_views WHERE user_id = ?', user.id).first<any>())!.n >= 100) throw new HttpError(409, 'You have 100 saved searches. Delete one first.');
  const id = uid(), t = now();
  try {
    await q(env, 'INSERT INTO saved_views (id,user_id,path,query,name,alert,seen_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
      id, user.id, path, cleanQuery(b.query), name, b.alert && ALERT_PATHS.includes(path) ? 1 : 0, t, t, t).run();
  } catch (e: any) { if (String(e?.message).includes('UNIQUE')) throw new HttpError(409, 'You already have a saved search with this name here'); throw e; }
  return json({ id }, 201);
});
on('PATCH', '/api/saved-views/:id', async ({ env, req, user, params: [id] }) => {
  const v = await q(env, 'SELECT * FROM saved_views WHERE id = ? AND user_id = ?', id, user.id).first<any>();
  if (!v) throw new HttpError(404, 'Saved search not found');
  const b = await body(req);
  const name = 'name' in b ? str(b.name, 80) : v.name;
  if (!name) throw new HttpError(400, 'Name the search');
  const query = 'query' in b ? cleanQuery(b.query) : v.query, alert = 'alert' in b ? (b.alert && ALERT_PATHS.includes(v.path) ? 1 : 0) : v.alert;
  const seen = b.seen ? now() : v.seen_at;
  try { await q(env, 'UPDATE saved_views SET name = ?, query = ?, alert = ?, seen_at = ?, updated_at = ? WHERE id = ?', name, query, alert, seen, b.seen ? v.updated_at : now(), id).run(); }
  catch (e: any) { if (String(e?.message).includes('UNIQUE')) throw new HttpError(409, 'You already have a saved search with this name here'); throw e; }
  return json({ ok: true });
});
on('DELETE', '/api/saved-views/:id', async ({ env, user, params: [id] }) => {
  const r = await q(env, 'DELETE FROM saved_views WHERE id = ? AND user_id = ?', id, user.id).run();
  if (!r.meta.changes) throw new HttpError(404, 'Saved search not found');
  return new Response(null, { status: 204 });
});

/** A new organisation that matches someone's saved search with alerts on tells them in the app (no email). */
export async function savedSearchAlerts(env: Env, orgId: string, actor: User) {
  const { results } = await q(env, "SELECT v.*, u.role FROM saved_views v JOIN users u ON u.id = v.user_id WHERE v.path = '/organizations' AND v.alert = 1 AND v.user_id != ? AND u.disabled = 0 LIMIT 500", actor.id).all<any>();
  if (!results.length) return;
  const org = await q(env, 'SELECT name FROM organizations WHERE id = ?', orgId).first<any>();
  const stmts = [];
  for (const v of results) {
    if (v.role === 'applicant') continue;
    const { where, args } = orgWhere(orgApiQuery(v.query));
    if (await q(env, `SELECT 1 FROM ${ORG_FROM} WHERE ${where.join(' AND ')} AND o.id = ?`, ...args, orgId).first())
      stmts.push(q(env, 'INSERT INTO notifications (user_id,kind,title,body,link,at) VALUES (?,?,?,?,?,?)', v.user_id, 'search.match',
        `New match for “${v.name}”`.slice(0, 200), `${org?.name ?? 'An organisation'} was added and matches your saved search.`, `/organizations/${orgId}`, now()));
  }
  if (stmts.length) await env.DB.batch(stmts);
}

// ---------------------------------------------------------------------------------------------- exports log

on('POST', '/api/exports', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req);
  if (b.confirm !== true) throw new HttpError(400, 'Confirm the export is for internal Nasscom use');
  const fields = (Array.isArray(b.fields) ? b.fields : []).map((f: unknown) => str(f, 80)).filter(Boolean).slice(0, 80);
  if (!fields.length) throw new HttpError(400, 'Choose at least one field');
  const path = str(b.path, 1000);
  if (!path.startsWith('/')) throw new HttpError(400, 'Missing page');
  const id = uid();
  await q(env, 'INSERT INTO exports (id,user_id,table_id,label,path,fields,rows,format,scope,at,status) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, user.id, str(b.table_id, 80) || 'table',
    str(b.label, 120) || 'Export', path, JSON.stringify(fields), Math.max(0, Math.floor(Number(b.rows) || 0)), b.format === 'xlsx' ? 'xlsx' : 'csv', b.scope === 'selected' ? 'selected' : 'all', now(),
    b.background === true ? 'preparing' : 'done').run();
  await audit(env, req, user.id, 'export', str(b.label, 120), { path, rows: b.rows, fields: fields.length });
  return json({ id }, 201);
});
/** A background export finishes: its stored file and final row count, or the failure. */
on('PATCH', '/api/exports/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const e = await q(env, 'SELECT * FROM exports WHERE id = ? AND user_id = ?', id, user.id).first<any>();
  if (!e) throw new HttpError(404, 'Export not found');
  if (e.status !== 'preparing') throw new HttpError(409, 'This export is already finished');
  const b = await body(req);
  if (b.status === 'failed') { await q(env, "UPDATE exports SET status = 'failed' WHERE id = ?", id).run(); return json({ ok: true }); }
  const file = await q(env, "SELECT id FROM files WHERE id = ? AND owner_kind = 'export' AND owner_id = ? AND uploaded_by = ?", str(b.file_id, 40), id, user.id).first<any>();
  if (!file) throw new HttpError(400, 'Upload the export file first');
  await q(env, "UPDATE exports SET status = 'done', file_id = ?, rows = ? WHERE id = ?", file.id, Math.max(0, Math.floor(Number(b.rows) || e.rows)), id).run();
  return json({ ok: true });
});
/** Your exports, or (admins, all=1) everyone's: what was taken out of the system, by whom, with which filters. */
on('GET', '/api/exports', async ({ env, req, user }) => {
  requireStaff(user);
  const all = new URL(req.url).searchParams.get('all') === '1';
  if (all) requireAdmin(user);
  const limit = Math.min(200, Math.max(1, Number(new URL(req.url).searchParams.get('limit')) || 200));
  const { results } = await q(env, `SELECT e.*, u.name AS user_name, f.name AS file_name, f.size AS file_size FROM exports e JOIN users u ON u.id = e.user_id LEFT JOIN files f ON f.id = e.file_id
    ${all ? '' : 'WHERE e.user_id = ?'} ORDER BY e.at DESC LIMIT ?`, ...(all ? [] : [user.id]), limit).all<any>();
  return json({ rows: results.map(r => ({ ...r, fields: parse(r.fields) })) });
});

// ---------------------------------------------------------------------------------------------- saved guests

function cleanGuest(b: any) {
  const g = { first_name: str(b.first_name, 60), last_name: str(b.last_name, 60), email: str(b.email, 254).toLowerCase(), phone: str(b.phone, 20), organization: str(b.organization, 120), designation: str(b.designation, 120) };
  if (!g.first_name || !g.last_name) throw new HttpError(400, 'Enter the first and last name');
  if (!EMAIL_RE.test(g.email)) throw new HttpError(400, 'Enter a valid email address');
  return g;
}
const dupGuest = (e: any) => { if (String(e?.message).includes('UNIQUE')) throw new HttpError(409, 'A saved guest already has this email address'); throw e; };
on('GET', '/api/me/guests', async ({ env, user }) => json({ rows: (await q(env, 'SELECT * FROM saved_guests WHERE user_id = ? ORDER BY first_name, last_name', user.id).all()).results }));
on('POST', '/api/me/guests', async ({ env, req, user }) => {
  const g = cleanGuest(await body(req)), id = uid(), t = now();
  if ((await q(env, 'SELECT COUNT(*) AS n FROM saved_guests WHERE user_id = ?', user.id).first<any>())!.n >= 200) throw new HttpError(409, 'You have 200 saved guests. Delete one first.');
  await q(env, 'INSERT INTO saved_guests (id,user_id,first_name,last_name,email,phone,organization,designation,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    id, user.id, g.first_name, g.last_name, g.email, g.phone, g.organization, g.designation, t, t).run().catch(dupGuest);
  return json({ id }, 201);
});
on('PATCH', '/api/me/guests/:id', async ({ env, req, user, params: [id] }) => {
  const g = cleanGuest(await body(req));
  const r = await q(env, 'UPDATE saved_guests SET first_name=?, last_name=?, email=?, phone=?, organization=?, designation=?, updated_at=? WHERE id = ? AND user_id = ?',
    g.first_name, g.last_name, g.email, g.phone, g.organization, g.designation, now(), id, user.id).run().catch(dupGuest);
  if (!r.meta.changes) throw new HttpError(404, 'Guest not found');
  return json({ ok: true });
});
on('DELETE', '/api/me/guests/:id', async ({ env, user, params: [id] }) => {
  if (!(await q(env, 'DELETE FROM saved_guests WHERE id = ? AND user_id = ?', id, user.id).run()).meta.changes) throw new HttpError(404, 'Guest not found');
  return new Response(null, { status: 204 });
});

// ---------------------------------------------------------------------------------------------- personal message templates

function cleanTemplate(b: any) {
  const t = { name: str(b.name, 80), subject: str(b.subject, 200), body: str(b.body, 5000) };
  if (!t.name) throw new HttpError(400, 'Name the template');
  if (!t.body) throw new HttpError(400, 'Write the message');
  return t;
}
on('GET', '/api/me/templates', async ({ env, user }) => { requireStaff(user); return json({ rows: (await q(env, 'SELECT * FROM personal_templates WHERE user_id = ? ORDER BY name', user.id).all()).results }); });
on('POST', '/api/me/templates', async ({ env, req, user }) => {
  requireStaff(user);
  const t = cleanTemplate(await body(req)), id = uid(), at = now();
  if ((await q(env, 'SELECT COUNT(*) AS n FROM personal_templates WHERE user_id = ?', user.id).first<any>())!.n >= 50) throw new HttpError(409, 'You have 50 templates. Delete one first.');
  await q(env, 'INSERT INTO personal_templates (id,user_id,name,subject,body,created_at,updated_at) VALUES (?,?,?,?,?,?,?)', id, user.id, t.name, t.subject, t.body, at, at).run();
  return json({ id }, 201);
});
on('PATCH', '/api/me/templates/:id', async ({ env, req, user, params: [id] }) => {
  const t = cleanTemplate(await body(req));
  if (!(await q(env, 'UPDATE personal_templates SET name=?, subject=?, body=?, updated_at=? WHERE id = ? AND user_id = ?', t.name, t.subject, t.body, now(), id, user.id).run()).meta.changes) throw new HttpError(404, 'Template not found');
  return json({ ok: true });
});
on('DELETE', '/api/me/templates/:id', async ({ env, user, params: [id] }) => {
  if (!(await q(env, 'DELETE FROM personal_templates WHERE id = ? AND user_id = ?', id, user.id).run()).meta.changes) throw new HttpError(404, 'Template not found');
  return new Response(null, { status: 204 });
});

// ---------------------------------------------------------------------------------------------- product feedback

on('POST', '/api/feedback', async ({ env, req, user }) => {
  const b = await body(req), score = Number(b.score);
  if (!Number.isInteger(score) || score < 0 || score > 10) throw new HttpError(400, 'Choose a score from 0 to 10');
  const cur = parse((await fullUser(env, user.id)).prefs);
  if (cur.feedback_at && now() - cur.feedback_at < 7 * 86400_000) throw new HttpError(409, 'Thanks, we already have your rating from this week');
  cur.feedback_at = now();
  await env.DB.batch([
    q(env, 'INSERT INTO product_feedback (id,user_id,score,comment,page,at) VALUES (?,?,?,?,?,?)', uid(), user.id, score, str(b.comment, 2000), str(b.page, 200), now()),
    q(env, 'UPDATE users SET prefs = ? WHERE id = ?', JSON.stringify(cur), user.id),
  ]);
  return json({ ok: true }, 201);
});
on('GET', '/api/feedback', async ({ env, user }) => {
  requireAdmin(user);
  const [rows, sum] = await Promise.all([
    q(env, 'SELECT f.score, f.comment, f.page, f.at, u.name AS user_name FROM product_feedback f LEFT JOIN users u ON u.id = f.user_id ORDER BY f.at DESC LIMIT 200').all(),
    // Net promoter score: share of 9-10 minus share of 0-6, over the last 90 days.
    q(env, 'SELECT COUNT(*) AS n, AVG(score) AS avg, SUM(score >= 9) AS promoters, SUM(score <= 6) AS detractors FROM product_feedback WHERE at > ?', now() - 90 * 86400_000).first<any>(),
  ]);
  const n = sum?.n || 0;
  return json({ rows: rows.results, summary: { n, avg: n ? Math.round(sum.avg * 10) / 10 : null, nps: n ? Math.round(((sum.promoters - sum.detractors) / n) * 100) : null } });
});

// ---------------------------------------------------------------------------------------------- Home dashboard

on('GET', '/api/me/dashboard', async ({ env, user }) => {
  requireStaff(user);
  const u = await fullUser(env, user.id);
  const since = now() - 14 * 86400_000;
  const [views, lists, feed, counts] = await Promise.all([
    q(env, 'SELECT * FROM saved_views WHERE user_id = ? ORDER BY updated_at DESC LIMIT 8', user.id).all<any>(),
    q(env, `SELECT l.id, l.name, l.rule IS NOT NULL AS board, (SELECT COUNT(*) FROM org_list_items i WHERE i.list_id = l.id) AS items
      FROM org_lists l WHERE l.owner_id = ? OR l.sharing != 'private' ORDER BY (l.owner_id = ?) DESC, l.updated_at DESC LIMIT 8`, user.id, user.id).all<any>(),
    q(env, `SELECT h.item_id AS org_id, o.name AS org_name, h.field, h.at, x.name AS by_name FROM history h JOIN org_follows f ON f.org_id = h.item_id AND f.user_id = ?
      JOIN organizations o ON o.id = h.item_id LEFT JOIN users x ON x.id = h.user_id WHERE h.at > ? AND (h.user_id IS NULL OR h.user_id != ?) ORDER BY h.at DESC LIMIT 20`, user.id, since, user.id).all<any>(),
    q(env, `SELECT (SELECT COUNT(*) FROM org_follows WHERE user_id = ?) AS follows, (SELECT COUNT(*) FROM org_lists WHERE owner_id = ?) AS lists,
      (SELECT COUNT(*) FROM saved_views WHERE user_id = ?) AS views`, user.id, user.id, user.id).first<any>(),
  ]);
  const prefs = parse(u.prefs);
  return json({
    first_name: String(u.name || '').split(/\s+/)[0] || 'there',
    views: await Promise.all(views.results.map(async v => ({ id: v.id, name: v.name, path: v.path, query: v.query, alert: v.alert, new: await newMatches(env, v) }))),
    lists: lists.results, feed: feed.results, quick: Array.isArray(prefs.quick) ? prefs.quick : null,
    onboarding: prefs.onboarding_hidden ? null : [
      { key: 'password', label: 'Set a password', done: !!u.password_hash, to: '/account?tab=security' },
      { key: 'two_step', label: 'Turn on two-step sign-in', done: !!u.totp_on, to: '/account?tab=security' },
      { key: 'time_zone', label: 'Check your time zone', done: !!prefs.zone_checked || u.time_zone !== 'Asia/Kolkata', to: '/account' },
      { key: 'follow', label: 'Follow an organisation', done: counts.follows > 0, to: '/organizations' },
      { key: 'list', label: 'Make a list or sourcing board', done: counts.lists > 0, to: '/directory/lists' },
      { key: 'search', label: 'Save a search', done: counts.views > 0, to: '/organizations' },
    ],
  });
});

