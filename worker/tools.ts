// Tools (SRS 10.2): grievances across pipelines on the tickets table, the public support form (FR-GEN-06) and the noticeboard.
import { isStaff, requireAdmin, requireStaff, visibleSpaceIds, type User } from './access';
import { notifyUsers } from './comms';
import { on, str } from './router';
import { startupAccess } from './startups';
import { audit, body, EMAIL_RE, Env, HttpError, ISSUE_TYPES, json, now, uid } from './util';

const issue = (v: unknown) => ISSUE_TYPES.includes(String(v)) ? String(v) : 'other';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const TICKET_COLS = `t.id, t.kind, t.source, t.issue_type, t.item_id, t.space_id, t.user_id, t.email, t.name, t.subject, t.body, t.status, t.at, t.updated_at, t.closed_at,
  t.assignee_id, COALESCE(u.name, NULLIF(t.name, ''), t.email) AS user_name, a.name AS assignee_name, i.title AS startup, s.name AS pipeline,
  (SELECT COUNT(*) FROM ticket_replies r WHERE r.ticket_id = t.id) AS replies`;
const TICKET_FROM = `FROM tickets t LEFT JOIN users u ON u.id = t.user_id LEFT JOIN users a ON a.id = t.assignee_id
  LEFT JOIN items i ON i.id = t.item_id LEFT JOIN spaces s ON s.id = t.space_id`;

/** Staff who should hear about a new ticket: the pipeline's managers, or the superadmin when it belongs to no pipeline. */
async function ticketWatchers(env: Env, spaceId: string | null) {
  const { results } = spaceId
    ? await env.DB.prepare("SELECT user_id AS id FROM space_members WHERE space_id = ? AND level = 'manage'").bind(spaceId).all<any>()
    : await env.DB.prepare("SELECT id FROM users WHERE role = 'owner' AND disabled = 0").all<any>();
  return results.map(r => r.id as string);
}

// ---------------------------------------------------------------------------------------------- grievances (staff)

on('GET', '/api/grievances', async ({ env, req, user }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, visible = new Set(await visibleSpaceIds(env, user));
  const { results } = await env.DB.prepare(`SELECT ${TICKET_COLS} ${TICKET_FROM} ORDER BY t.status = 'open' DESC, COALESCE(t.updated_at, t.at) DESC LIMIT 5000`).all<any>();
  const rows = results.filter(t => !t.space_id || visible.has(t.space_id));
  const status = p.get('status');
  return json({
    rows: status === 'open' || status === 'closed' ? rows.filter(t => t.status === status) : rows,
    counts: { all: rows.length, open: rows.filter(t => t.status === 'open').length, closed: rows.filter(t => t.status === 'closed').length },
  });
});

/** Staff raise a ticket themselves, for example on behalf of someone who phoned in. */
on('POST', '/api/grievances', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req), subject = str(b.subject, 200), text = str(b.body, 5000), email = str(b.email, 200).toLowerCase();
  if (!subject || !text) throw new HttpError(400, 'Give the ticket a subject and a description');
  if (email && !EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address');
  const id = uid(), t = now();
  await env.DB.prepare(`INSERT INTO tickets (id,kind,source,issue_type,user_id,email,name,subject,body,assignee_id,at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, b.kind === 'help' ? 'help' : 'grievance', 'app', issue(b.issue_type), email ? null : user.id, email || user.email, str(b.name, 120), subject, text, b.assign_me ? user.id : null, t, t).run();
  return json({ id });
});

on('POST', '/api/tickets/:id/assign', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const t = await env.DB.prepare('SELECT * FROM tickets WHERE id = ?').bind(id).first<any>();
  if (!t) throw new HttpError(404, 'Ticket not found');
  if (t.space_id && !(await visibleSpaceIds(env, user)).includes(t.space_id)) throw new HttpError(404, 'Ticket not found');
  const b = await body(req);
  let to: string | null = b.assignee_id === 'me' ? user.id : b.assignee_id ? str(b.assignee_id, 40) : null;
  if (to) {
    const a = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role != 'applicant' AND disabled = 0").bind(to).first<any>();
    if (!a) throw new HttpError(400, 'Assign the ticket to a member of staff');
  }
  await env.DB.prepare('UPDATE tickets SET assignee_id = ?, updated_at = ? WHERE id = ?').bind(to, now(), id).run();
  if (to && to !== user.id) await notifyUsers(env, [to], { kind: 'ticket', title: `${user.name} assigned you a ticket`, body: t.subject, link: `/grievances?ticket=${id}` });
  await audit(env, req, user.id, 'ticket.assign', t.subject, { to });
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- portal and public form

on('GET', '/api/portal/tickets', async ({ env, user }) => {
  const { results } = await env.DB.prepare(`SELECT ${TICKET_COLS} ${TICKET_FROM} WHERE t.user_id = ? ORDER BY t.status = 'open' DESC, COALESCE(t.updated_at, t.at) DESC LIMIT 500`).bind(user.id).all();
  return json({ rows: results });
});

/** Anyone signed in raises a grievance; tied to their startup when they name one they found. */
on('POST', '/api/portal/tickets', async ({ env, req, user }) => {
  const b = await body(req), subject = str(b.subject, 200), text = str(b.body, 5000);
  if (!subject || !text) throw new HttpError(400, 'Give the ticket a subject and a description');
  let item: any = null, space: any = null;
  if (b.item_id) ({ item, space } = await startupAccess(env, user, str(b.item_id, 40), 'view'));
  const id = uid(), t = now();
  await env.DB.prepare(`INSERT INTO tickets (id,kind,source,issue_type,item_id,space_id,user_id,email,subject,body,at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, b.kind === 'help' ? 'help' : 'grievance', 'app', issue(b.issue_type), item?.id ?? null, space?.id ?? null, user.id, user.email, subject, text, t, t).run();
  if (!isStaff(user)) await notifyUsers(env, await ticketWatchers(env, space?.id ?? null), { kind: 'ticket', title: `New ${b.kind === 'help' ? 'help ticket' : 'grievance'}${item ? ` from ${item.title}` : ''}`, body: subject, link: `/grievances?ticket=${id}` });
  return json({ id });
});

/** The public support form: no account needed. Rate limited by the caller; a filled honeypot is accepted and dropped. */
export async function publicSupport(env: Env, req: Request, who: User | null) {
  const b = await body(req);
  if (str(b.website, 200)) return json({ ok: true });
  const name = str(b.name, 120) || who?.name || '', email = (str(b.email, 200) || who?.email || '').toLowerCase();
  const subject = str(b.subject, 200), text = str(b.body, 5000);
  if (!name) throw new HttpError(400, 'Enter your name');
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address so the team can reply');
  if (!subject || !text) throw new HttpError(400, 'Give the request a subject and a description');
  const id = uid(), t = now();
  await env.DB.prepare(`INSERT INTO tickets (id,kind,source,issue_type,user_id,email,name,subject,body,at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, 'grievance', 'public', issue(b.issue_type), who?.id ?? null, email, name, subject, text, t, t).run();
  await notifyUsers(env, await ticketWatchers(env, null), { kind: 'ticket', title: 'New request from the support form', body: subject, link: `/grievances?ticket=${id}` });
  return json({ ok: true });
}

// ---------------------------------------------------------------------------------------------- noticeboard

const live = (audiences: string[]) => `SELECT id, title, category, url, body, audience, ends_on, at FROM notices
  WHERE active = 1 AND (ends_on IS NULL OR ends_on >= ?) AND audience IN (${audiences.map(() => '?').join(',')}) ORDER BY at DESC LIMIT 20`;
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10); // India Standard Time, where the team works

on('GET', '/api/portal/notices', async ({ env }) => {
  const { results } = await env.DB.prepare(live(['all', 'users'])).bind(today(), 'all', 'users').all();
  return json({ notices: results });
});

on('GET', '/api/notices', async ({ env, req, user }) => {
  requireStaff(user);
  if (new URL(req.url).searchParams.get('all') === '1') {
    const { results } = await env.DB.prepare('SELECT n.*, u.name AS user_name FROM notices n LEFT JOIN users u ON u.id = n.created_by ORDER BY n.active DESC, n.at DESC').all();
    return json({ notices: results, today: today() });
  }
  const { results } = await env.DB.prepare(live(['all', 'staff'])).bind(today(), 'all', 'staff').all();
  return json({ notices: results });
});

function noticeValues(b: any, cur: any = {}) {
  const v = { ...cur, ...b };
  const title = str(v.title, 200), url = str(v.url, 500), ends = str(v.ends_on, 10);
  if (!title) throw new HttpError(400, 'Give the notice a title');
  if (url && !/^https?:\/\/[^\s]+$/i.test(url) && !/^\/[^\s]*$/.test(url)) throw new HttpError(400, 'The link must start with https:// or /');
  return {
    title, url, category: str(v.category, 60) || 'Others', body: str(v.body, 2000),
    audience: ['all', 'staff', 'users'].includes(v.audience) ? v.audience : 'all', active: v.active === false || v.active === 0 ? 0 : 1, ends_on: DAY.test(ends) ? ends : null,
  };
}

on('POST', '/api/notices', async ({ env, req, user }) => {
  requireAdmin(user);
  const v = noticeValues(await body(req)), id = uid(), t = now();
  await env.DB.prepare('INSERT INTO notices (id,title,category,url,body,audience,active,ends_on,created_by,at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, v.title, v.category, v.url, v.body, v.audience, v.active, v.ends_on, user.id, t, t).run();
  await audit(env, req, user.id, 'notice.create', v.title);
  return json({ id });
});

on('PATCH', '/api/notices/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const cur = await env.DB.prepare('SELECT * FROM notices WHERE id = ?').bind(id).first<any>();
  if (!cur) throw new HttpError(404, 'Notice not found');
  const v = noticeValues(await body(req), cur);
  await env.DB.prepare('UPDATE notices SET title=?, category=?, url=?, body=?, audience=?, active=?, ends_on=?, updated_at=? WHERE id = ?')
    .bind(v.title, v.category, v.url, v.body, v.audience, v.active, v.ends_on, now(), id).run();
  await audit(env, req, user.id, 'notice.update', v.title);
  return json({ ok: true });
});

on('DELETE', '/api/notices/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const cur = await env.DB.prepare('SELECT title FROM notices WHERE id = ?').bind(id).first<any>();
  if (!cur) throw new HttpError(404, 'Notice not found');
  await env.DB.prepare('DELETE FROM notices WHERE id = ?').bind(id).run();
  await audit(env, req, user.id, 'notice.delete', cur.title);
  return json({ ok: true });
});
