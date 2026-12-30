import { isStaff, requireStaff, User } from './access';
import { promote } from './agenda';
import { canManageEvent, loadEvent, logActivity, requireEventAdmin, requireEventAdminOf } from './events';
import { on, str } from './router';
import { audit, body, EMAIL_RE, Env, hmac, HttpError, json, now, uid } from './util';

// Event team, custom pages, affiliates and widgets, attendance credits and certificates, participant profiles,
// leaving an event and participant chat (feature repository: events.team, events.appearance, events.promotion,
// events.pd-hours, events.participant).

// ---------------------------------------------------------------------------------------------- team

on('GET', '/api/events/:id/team', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const e = await loadEvent(env, id);
  const { results } = await env.DB.prepare(`SELECT u.id, u.name, u.email, u.role, a.added_at, (SELECT MAX(at) FROM logins l WHERE l.user_id = u.id) AS last_sign_in
    FROM event_admins a JOIN users u ON u.id = a.user_id WHERE a.event_id = ? ORDER BY u.name`).bind(id).all<any>();
  return json({ admins: results.map(r => ({ ...r, creator: r.id === e.created_by })), can_manage: await canManageEvent(env, user, id) });
});

on('POST', '/api/events/:id/team', async ({ env, req, user, params: [id] }) => {
  await requireEventAdmin(env, user, id);
  const email = str((await body(req)).email, 200).toLowerCase();
  const who = await env.DB.prepare('SELECT id, name, role, disabled FROM users WHERE email = ?').bind(email).first<any>();
  if (!who || who.disabled) throw new HttpError(404, 'No active colleague has that email address. They need to sign in to onenasscom once first.');
  if (who.role === 'applicant') throw new HttpError(400, 'Event admins must be nasscom staff');
  await env.DB.prepare('INSERT OR IGNORE INTO event_admins (event_id,user_id,added_by,added_at) VALUES (?,?,?,?)').bind(id, who.id, user.id, now()).run();
  await logActivity(env, id, user.id, 'Added an event admin', who.name);
  return json({ ok: true });
});

on('DELETE', '/api/events/:id/team/:user', async ({ env, req, user, params: [id, who] }) => {
  await requireEventAdmin(env, user, id);
  const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM event_admins WHERE event_id = ?').bind(id).first<any>()).n;
  if (n <= 1) throw new HttpError(409, 'An event keeps at least one admin. Add someone else first.');
  const gone = await env.DB.prepare('SELECT name FROM users WHERE id = ?').bind(who).first<any>();
  await env.DB.prepare('DELETE FROM event_admins WHERE event_id = ? AND user_id = ?').bind(id, who).run();
  await audit(env, req, user.id, 'event.admin_removed', id, { user: who });
  await logActivity(env, id, user.id, 'Removed an event admin', gone?.name ?? '');
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- custom pages

const MAX_PAGES = 3;
on('GET', '/api/events/:id/pages', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare('SELECT id, title, body, position, updated_at FROM event_pages WHERE event_id = ? ORDER BY position, created_at').bind(id).all();
  return json({ pages: results, max: MAX_PAGES });
});
function cleanPage(b: any) {
  const title = str(b.title, 40), text = str(b.body, 20000);
  if (!title) throw new HttpError(400, 'Give the page a title');
  return { title, text };
}
on('POST', '/api/events/:id/pages', async ({ env, req, user, params: [id] }) => {
  await requireEventAdmin(env, user, id);
  const p = cleanPage(await body(req)), t = now();
  const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM event_pages WHERE event_id = ?').bind(id).first<any>()).n;
  if (n >= MAX_PAGES) throw new HttpError(409, `An event has up to ${MAX_PAGES} custom pages`);
  const pid = uid();
  await env.DB.prepare('INSERT INTO event_pages (id,event_id,title,body,position,created_at,updated_at) VALUES (?,?,?,?,?,?,?)').bind(pid, id, p.title, p.text, n, t, t).run();
  await logActivity(env, id, user.id, 'Added a page', p.title);
  return json({ id: pid });
});
on('PATCH', '/api/event-pages/:id', async ({ env, req, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'event_pages', id);
  const p = cleanPage(await body(req));
  await env.DB.prepare('UPDATE event_pages SET title = ?, body = ?, updated_at = ? WHERE id = ?').bind(p.title, p.text, now(), id).run();
  return json({ ok: true });
});
on('DELETE', '/api/event-pages/:id', async ({ env, user, params: [id] }) => {
  const eventId = await requireEventAdminOf(env, user, 'event_pages', id);
  const e = await loadEvent(env, eventId);
  const tabs = (JSON.parse(e.page_tabs || '[]') as { key: string }[]).filter(t => t.key !== `page:${id}`);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM event_pages WHERE id = ?').bind(id),
    env.DB.prepare("UPDATE events SET page_tabs = ?, landing_tab = CASE WHEN landing_tab = ? THEN 'about' ELSE landing_tab END WHERE id = ?").bind(JSON.stringify(tabs), `page:${id}`, eventId),
  ]);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- affiliates and widgets

const CODE_RE = /^[a-z0-9][a-z0-9-]{1,30}$/i;
on('GET', '/api/events/:id/promotion', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  await loadEvent(env, id);
  const [aff, sources] = await Promise.all([
    env.DB.prepare(`SELECT a.id, a.name, a.code, a.email, a.visits, a.created_at,
        (SELECT COUNT(*) FROM orders o WHERE o.affiliate_id = a.id AND o.status = 'completed') AS orders,
        (SELECT COUNT(*) FROM registrations r JOIN orders o ON o.id = r.order_id WHERE o.affiliate_id = a.id AND o.status = 'completed' AND r.status IN ('confirmed','checked_in')) AS tickets,
        (SELECT COALESCE(SUM(o.total), 0) FROM orders o WHERE o.affiliate_id = a.id AND o.status = 'completed') AS sales
      FROM event_affiliates a WHERE a.event_id = ? ORDER BY a.created_at`).bind(id).all<any>(),
    env.DB.prepare(`SELECT COALESCE(NULLIF(utm_source, ''), 'direct') AS source, COUNT(*) AS orders, COALESCE(SUM(total), 0) AS sales FROM orders
      WHERE event_id = ? AND status = 'completed' AND COALESCE(payment_ref, '') != 'complimentary' GROUP BY 1 ORDER BY orders DESC`).bind(id).all<any>(),
  ]);
  return json({ affiliates: aff.results.map(a => ({ ...a, sales: a.sales / 100 })), sources: sources.results.map(s => ({ ...s, sales: s.sales / 100 })), can_manage: await canManageEvent(env, user, id) });
});
on('POST', '/api/events/:id/affiliates', async ({ env, req, user, params: [id] }) => {
  await requireEventAdmin(env, user, id);
  const b = await body(req), name = str(b.name, 120), code = str(b.code, 31).toLowerCase(), email = str(b.email, 200).toLowerCase();
  if (!name) throw new HttpError(400, 'Name the affiliate');
  if (!CODE_RE.test(code)) throw new HttpError(400, 'The code is 2 to 31 letters, digits or hyphens');
  if (email && !EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address or leave it blank');
  if (await env.DB.prepare('SELECT 1 FROM event_affiliates WHERE event_id = ? AND code = ?').bind(id, code).first()) throw new HttpError(409, 'Another affiliate already uses that code on this event');
  await env.DB.prepare('INSERT INTO event_affiliates (id,event_id,name,code,email,created_by,created_at) VALUES (?,?,?,?,?,?,?)').bind(uid(), id, name, code, email, user.id, now()).run();
  await logActivity(env, id, user.id, 'Added an affiliate', `${name} (${code})`);
  return json({ ok: true });
});
on('DELETE', '/api/event-affiliates/:id', async ({ env, user, params: [id] }) => {
  const eventId = await requireEventAdminOf(env, user, 'event_affiliates', id);
  const a = await env.DB.prepare('SELECT name FROM event_affiliates WHERE id = ?').bind(id).first<any>();
  // Orders keep their credit as history: the affiliate id stays on them, only the link stops working.
  await env.DB.prepare('DELETE FROM event_affiliates WHERE id = ?').bind(id).run();
  await logActivity(env, eventId, user.id, 'Removed an affiliate', a?.name ?? '');
  return json({ ok: true });
});

const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
/** The embeddable registration widget, served at /w/:id for other sites to show in an iframe. */
export async function eventWidget(env: Env, req: Request, id: string) {
  const u = new URL(req.url);
  const e = await env.DB.prepare("SELECT id, title, starts_at, timezone, venue, show_address, mode, status, visibility, privacy FROM events WHERE id = ? AND status != 'draft'").bind(id).first<any>();
  const ref = u.searchParams.get('ref') || '';
  const link = `${env.APP_ORIGIN}/e/${id}?utm_source=widget&utm_medium=embed${CODE_RE.test(ref) ? `&ref=${encodeURIComponent(ref)}` : ''}`;
  let inner: string;
  if (!e) inner = '<p>This event is not available.</p>';
  // Private and password-walled events name nothing in a widget other sites can show (S:16.4).
  else if (e.privacy === 'private' || e.privacy === 'password') inner = `<p class="t">${esc(e.title)}</p><a class="btn" href="${esc(link)}" target="_blank" rel="noopener">${e.privacy === 'password' ? 'Open with the event password' : 'Sign in to view'}</a>`;
  else {
    const prices = (await env.DB.prepare("SELECT MIN(price) AS lo, MAX(price) AS hi FROM ticket_types WHERE event_id = ? AND active = 1 AND kind = 'standard'").bind(id).first<any>()) ?? {};
    const when = e.starts_at ? new Date(e.starts_at + ':00Z').toLocaleString('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Date to be announced';
    const where = e.show_address && e.venue ? e.venue : ({ in_person: 'In person', online: 'Online', hybrid: 'Hybrid' } as Record<string, string>)[e.mode] ?? '';
    const price = prices.hi == null ? '' : prices.hi === 0 ? 'Free' : prices.lo === prices.hi ? `₹${(prices.hi / 100).toLocaleString('en-IN')}` : `From ₹${(prices.lo / 100).toLocaleString('en-IN')}`;
    const open = e.status === 'published';
    inner = u.searchParams.get('style') === 'button'
      ? `<a class="btn" href="${esc(link)}" target="_blank" rel="noopener">${open ? 'Register' : 'View event'}</a>`
      : `<p class="t">${esc(e.title)}</p><p class="m">${esc(when)}${where ? ` · ${esc(where)}` : ''}${price ? ` · ${esc(price)}` : ''}</p>
        <a class="btn" href="${esc(link)}" target="_blank" rel="noopener">${open ? 'Register' : 'Registrations closed: view event'}</a>`;
  }
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(e?.title ?? 'Event')}</title>
<style>body{margin:0;font:14px/1.45 Inter,system-ui,sans-serif;color:#111;background:transparent}.w{padding:12px}.t{margin:0 0 4px;font-size:16px;font-weight:600}.m{margin:0 0 10px;color:#555}
.btn{display:inline-block;background:#C93733;color:#fff;text-decoration:none;padding:8px 14px;border-radius:6px;font-weight:500}.btn:focus-visible{outline:2px solid #111;outline-offset:2px}</style></head>
<body><div class="w">${inner}</div></body></html>`;
  return new Response(html, { status: e ? 200 : 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });
}

// ---------------------------------------------------------------------------------------------- attendance credits

type CreditRow = { registration_id: string; name: string; email: string; user_id: string | null; status: string; hours: number; credits: number };
const round2 = (n: number) => Math.round(n * 100) / 100;
/** Credits per confirmed attendee. Sessions rule: checked-in session hours times the rate. Event rule: the rate for checking in. */
export async function eventCredits(env: Env, e: any, onlyUser?: { id: string; email: string }): Promise<CreditRow[]> {
  const who = onlyUser ? ' AND (r.user_id = ?2 OR lower(r.email) = ?3)' : '';
  const binds = onlyUser ? [e.id, onlyUser.id, onlyUser.email.toLowerCase()] : [e.id];
  const { results: regs } = await env.DB.prepare(`SELECT r.id, r.name, r.email, r.status, COALESCE(r.user_id, (SELECT id FROM users u WHERE u.email = r.email)) AS user_id
    FROM registrations r WHERE r.event_id = ?1 AND r.status IN ('confirmed','checked_in')${who} ORDER BY r.name`).bind(...binds).all<any>();
  let hours = new Map<string, number>();
  if (e.credit_rule === 'sessions') {
    const { results } = await env.DB.prepare(`SELECT a.user_id, SUM(MAX(0, (julianday(s.ends_at) - julianday(s.starts_at)) * 24)) AS h FROM event_session_attendees a JOIN event_sessions s ON s.id = a.session_id
      WHERE s.event_id = ? AND s.status = 'published' AND a.status = 'checked_in' GROUP BY a.user_id`).bind(e.id).all<any>();
    hours = new Map(results.map(r => [r.user_id, Number(r.h) || 0]));
  }
  const span = e.starts_at && e.ends_at ? Math.max(0, (Date.parse(e.ends_at) - Date.parse(e.starts_at)) / 3600_000) : 0;
  return regs.map(r => {
    // Door check-in by ticket code records the place against the ticket ('reg:' + id) when the attendee has no account.
    const h = e.credit_rule === 'sessions' ? (hours.get(r.user_id) ?? 0) + (hours.get('reg:' + r.id) ?? 0) : r.status === 'checked_in' ? span : 0;
    const credits = e.credit_rule === 'sessions' ? h * e.credit_rate : r.status === 'checked_in' ? e.credit_rate : 0;
    return { registration_id: r.id, name: r.name, email: r.email, user_id: r.user_id, status: r.status, hours: round2(h), credits: round2(credits) };
  });
}
const certSig = (env: Env, regId: string) => hmac(env.SESSION_SECRET || 'dev', `cert:${regId}`).then(h => h.slice(0, 20));

on('GET', '/api/events/:id/credits', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const e = await loadEvent(env, id);
  const rows = e.credit_label ? await eventCredits(env, e) : [];
  return json({ label: e.credit_label, rule: e.credit_rule, rate: e.credit_rate, certificate_on: !!e.certificate_on, signatory: e.signatory, rows });
});

async function certificate(env: Env, regId: string, user: User | null) {
  const r = await env.DB.prepare('SELECT * FROM registrations WHERE id = ?').bind(regId).first<any>();
  if (!r) throw new HttpError(404, 'Certificate not found');
  const e = await loadEvent(env, r.event_id);
  if (user) {
    const own = r.user_id === user.id || r.email.toLowerCase() === user.email.toLowerCase();
    if (!own && !await canManageEvent(env, user, e.id)) throw new HttpError(403, 'This certificate belongs to someone else');
  }
  if (!e.certificate_on || !e.credit_label) throw new HttpError(409, 'This event does not issue certificates');
  const row = (await eventCredits(env, e, { id: r.user_id ?? '', email: r.email })).find(x => x.registration_id === regId);
  if (!row || row.credits <= 0) throw new HttpError(409, 'No credits are recorded for this attendance yet');
  return { name: r.name, event: e.title, starts_at: e.starts_at, ends_at: e.ends_at, timezone: e.timezone, label: e.credit_label, credits: row.credits, hours: row.hours,
    signatory: e.signatory, verify: `${env.APP_ORIGIN}/verify/${regId}.${await certSig(env, regId)}` };
}
on('GET', '/api/registrations/:id/certificate', async ({ env, user, params: [id] }) => json(await certificate(env, id, user)));
on('GET', '/api/portal/certificates/:id', async ({ env, user, params: [id] }) => json(await certificate(env, id, user)));
/** Public check of a certificate's link: confirms the name, event and credits it states. */
export async function verifyCertificate(env: Env, token: string) {
  const [regId, sig] = token.split('.');
  if (!regId || !sig || sig !== await certSig(env, regId)) throw new HttpError(404, 'This certificate link is not valid');
  const c = await certificate(env, regId, null);
  return json({ name: c.name, event: c.event, starts_at: c.starts_at, label: c.label, credits: c.credits, valid: true });
}

on('GET', '/api/portal/credits', async ({ env, user }) => {
  const { results: events } = await env.DB.prepare(`SELECT DISTINCT e.* FROM events e JOIN registrations r ON r.event_id = e.id
    WHERE e.credit_label != '' AND (r.user_id = ? OR lower(r.email) = ?) AND r.status IN ('confirmed','checked_in') ORDER BY e.starts_at DESC LIMIT 200`).bind(user.id, user.email.toLowerCase()).all<any>();
  const rows = [];
  for (const e of events) for (const c of await eventCredits(env, e, user))
    rows.push({ event_id: e.id, event: e.title, starts_at: e.starts_at, label: e.credit_label, hours: c.hours, credits: c.credits, registration_id: c.registration_id, certificate: !!e.certificate_on && c.credits > 0 });
  const totals: Record<string, number> = {};
  for (const r of rows) totals[r.label] = round2((totals[r.label] ?? 0) + r.credits);
  return json({ rows, totals });
});

// ---------------------------------------------------------------------------------------------- participants

async function attending(env: Env, eventId: string, user: User) {
  return !!await env.DB.prepare("SELECT 1 FROM registrations WHERE event_id = ? AND (user_id = ? OR lower(email) = ?) AND status IN ('confirmed','checked_in')").bind(eventId, user.id, user.email.toLowerCase()).first();
}

on('GET', '/api/portal/events/:id/profile', async ({ env, user, params: [id] }) => {
  const e = await loadEvent(env, id);
  const p = await env.DB.prepare('SELECT * FROM event_profiles WHERE event_id = ? AND user_id = ?').bind(id, user.id).first<any>();
  return json({ profile: p ?? { visible: 0, schedule_visible: 0, headline: '', company: '', about: '', linkedin: '' }, name: user.name, email: user.email,
    attending: await attending(env, id, user), directory_on: !!e.directory_on, chat_on: !!e.chat_on });
});
on('PUT', '/api/portal/events/:id/profile', async ({ env, req, user, params: [id] }) => {
  await loadEvent(env, id);
  if (!await attending(env, id, user)) throw new HttpError(403, 'Register for the event to set up your profile');
  const b = await body(req), linkedin = str(b.linkedin, 300);
  if (linkedin && !/^https:\/\/([a-z]{2,3}\.)?linkedin\.com\//i.test(linkedin)) throw new HttpError(400, 'The LinkedIn link must start with https://www.linkedin.com/');
  await env.DB.prepare(`INSERT INTO event_profiles (event_id,user_id,visible,schedule_visible,headline,company,about,linkedin,updated_at) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(event_id,user_id) DO UPDATE SET visible=excluded.visible, schedule_visible=excluded.schedule_visible, headline=excluded.headline, company=excluded.company, about=excluded.about, linkedin=excluded.linkedin, updated_at=excluded.updated_at`)
    .bind(id, user.id, b.visible ? 1 : 0, b.schedule_visible ? 1 : 0, str(b.headline, 120), str(b.company, 160), str(b.about, 1000), linkedin, now()).run();
  return json({ ok: true });
});

/** Attendees who chose to be seen, for other registered attendees and the event's team. Emails are never shown. */
on('GET', '/api/portal/events/:id/people', async ({ env, user, params: [id] }) => {
  const e = await loadEvent(env, id);
  const team = isStaff(user) && await canManageEvent(env, user, id);
  if (!e.directory_on && !team) throw new HttpError(404, 'This event has no attendee directory');
  if (!team && !await attending(env, id, user)) throw new HttpError(403, 'Register for the event to see who else is going');
  const { results } = await env.DB.prepare(`SELECT p.user_id, u.name, p.headline, p.company, p.about, p.linkedin, p.schedule_visible FROM event_profiles p JOIN users u ON u.id = p.user_id
    WHERE p.event_id = ? AND p.visible = 1 AND EXISTS (SELECT 1 FROM registrations r WHERE r.event_id = p.event_id AND (r.user_id = p.user_id OR lower(r.email) = lower(u.email)) AND r.status IN ('confirmed','checked_in'))
    ORDER BY u.name LIMIT 2000`).bind(id).all<any>();
  const showing = results.filter(r => r.schedule_visible).map(r => r.user_id);
  const sched = showing.length ? (await env.DB.prepare(`SELECT a.user_id, s.title, s.starts_at FROM event_session_attendees a JOIN event_sessions s ON s.id = a.session_id
    WHERE s.event_id = ? AND s.status = 'published' AND a.status IN ('going','checked_in') AND a.user_id IN (SELECT value FROM json_each(?)) ORDER BY s.starts_at`).bind(id, JSON.stringify(showing)).all<any>()).results : [];
  return json({ people: results.map(r => ({ id: r.user_id, name: r.name, headline: r.headline, company: r.company, about: r.about, linkedin: r.linkedin, me: r.user_id === user.id,
    schedule: r.schedule_visible ? sched.filter(s => s.user_id === r.user_id).map(s => ({ title: s.title, starts_at: s.starts_at })) : null })) });
});

/** Leave an event: free tickets are cancelled at once and session places released; paid tickets go through a cancellation request. */
on('POST', '/api/portal/events/:id/leave', async ({ env, req, user, params: [id] }) => {
  const e = await loadEvent(env, id);
  const { results: regs } = await env.DB.prepare("SELECT r.id, r.status, r.amount, r.order_id FROM registrations r WHERE r.event_id = ? AND (r.user_id = ? OR lower(r.email) = ?) AND r.status IN ('pending','awaiting_approval','confirmed','checked_in')")
    .bind(id, user.id, user.email.toLowerCase()).all<any>();
  if (!regs.length) throw new HttpError(404, 'You are not registered for this event');
  if (regs.some(r => r.status === 'checked_in')) throw new HttpError(409, 'You have already checked in to this event, so your attendance stays on record');
  if (regs.some(r => r.amount > 0 && r.status === 'confirmed')) throw new HttpError(409, 'Paid tickets are cancelled through a cancellation request on your order, so any refund is handled. Open your order below and choose Request cancellation.');
  const ids = regs.map(r => r.id), orders = [...new Set(regs.map(r => r.order_id).filter(Boolean))];
  const { results: places } = await env.DB.prepare("SELECT a.session_id FROM event_session_attendees a JOIN event_sessions s ON s.id = a.session_id WHERE s.event_id = ? AND a.user_id = ? AND a.status != 'checked_in'").bind(id, user.id).all<any>();
  const t = now();
  await env.DB.batch([
    env.DB.prepare("UPDATE registrations SET status = 'cancelled', decided_by = ?, decided_at = ? WHERE id IN (SELECT value FROM json_each(?))").bind(user.id, t, JSON.stringify(ids)),
    env.DB.prepare(`UPDATE orders SET status = 'cancelled', cancelled_at = ? WHERE id IN (SELECT value FROM json_each(?)) AND NOT EXISTS (SELECT 1 FROM registrations r WHERE r.order_id = orders.id AND r.status != 'cancelled')`).bind(t, JSON.stringify(orders)),
    env.DB.prepare("DELETE FROM event_session_attendees WHERE user_id = ? AND status != 'checked_in' AND session_id IN (SELECT id FROM event_sessions WHERE event_id = ?)").bind(user.id, id),
    env.DB.prepare('UPDATE event_profiles SET visible = 0, schedule_visible = 0 WHERE event_id = ? AND user_id = ?').bind(id, user.id),
  ]);
  for (const p of places) await promote(env, p.session_id);
  await audit(env, req, user.id, 'event.left', e.title, { tickets: ids.length });
  await logActivity(env, id, user.id, 'Left the event', `${user.name}, ${ids.length} ticket${ids.length === 1 ? '' : 's'}`);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- participant chat

async function chatAllowed(env: Env, id: string, user: User) {
  const e = await loadEvent(env, id);
  const team = isStaff(user) && await canManageEvent(env, user, id);
  if (!e.chat_on && !team) throw new HttpError(404, 'Chat is switched off for this event');
  if (!team && !await attending(env, id, user)) throw new HttpError(403, 'Register for the event to join the chat');
  return { e, team };
}
on('GET', '/api/portal/events/:id/chat', async ({ env, req, user, params: [id] }) => {
  const { team } = await chatAllowed(env, id, user);
  const after = Math.max(0, Math.floor(Number(new URL(req.url).searchParams.get('after')) || 0));
  const { results } = await env.DB.prepare(`SELECT id, user_id, name, CASE WHEN removed_by IS NULL THEN body ELSE '' END AS body, removed_by IS NOT NULL AS removed, at FROM event_chat
    WHERE event_id = ? AND id > ? ORDER BY id DESC LIMIT 200`).bind(id, after).all<any>();
  return json({ messages: results.reverse().map(m => ({ ...m, mine: m.user_id === user.id, user_id: undefined, removed: !!m.removed })), moderator: team });
});
on('POST', '/api/portal/events/:id/chat', async ({ env, req, user, params: [id] }) => {
  await chatAllowed(env, id, user);
  const text = str((await body(req)).body, 1000);
  if (!text) throw new HttpError(400, 'Write a message first');
  const recent = (await env.DB.prepare('SELECT COUNT(*) AS n FROM event_chat WHERE event_id = ? AND user_id = ? AND at > ?').bind(id, user.id, now() - 60_000).first<any>()).n;
  if (recent >= 10) throw new HttpError(429, 'Up to 10 messages a minute. Wait a moment.');
  await env.DB.prepare('INSERT INTO event_chat (event_id,user_id,name,body,at) VALUES (?,?,?,?,?)').bind(id, user.id, user.name, text, now()).run();
  return json({ ok: true });
});
on('DELETE', '/api/portal/event-chat/:id', async ({ env, req, user, params: [id] }) => {
  const m = await env.DB.prepare('SELECT event_id, user_id FROM event_chat WHERE id = ?').bind(Number(id) || 0).first<any>();
  if (!m) throw new HttpError(404, 'Message not found');
  const team = isStaff(user) && await canManageEvent(env, user, m.event_id);
  if (m.user_id !== user.id && !team) throw new HttpError(403, 'Only the author or the event team can remove a message');
  await env.DB.prepare('UPDATE event_chat SET removed_by = ? WHERE id = ?').bind(user.id, Number(id)).run();
  if (m.user_id !== user.id) await audit(env, req, user.id, 'event.chat_removed', m.event_id, { message: Number(id) });
  return json({ ok: true });
});

