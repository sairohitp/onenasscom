import { checkUpload, servedType } from './filecheck';
import { libraryFileVisible } from './learning';
import { isAdmin, isStaff, requireAdmin, requireSpace, requireStaff, User } from './access';
import { mailConfigured } from './mail';
import { decCursor, encCursor, like, on, pageSize, parse, str } from './router';
import { audit, body, EMAIL_RE, Env, HttpError, json, now, randomToken, uid } from './util';

// Audience labels from the Accubate role list (SRS 2.3), less Administrator, User and Guest, which are access levels here.
export const ROLES = ['Academic Project Manager', 'Academic Project Owner', 'Academic Project Team Member', 'Accountant', 'Accountant Manager', 'Applicant',
  'Auditor', 'Cohort Manager', 'Community Manager', 'Corporate', 'Course Manager', 'Enabler', 'Evaluation Manager', 'Evaluator', 'Event Manager', 'Facilitator',
  'Fellow', 'Fund Manager', 'Funding Portfolio Manager', 'Initiative Managers', 'Instructor', 'Investor', 'Mentee', 'Mentor', 'Mini Administrator', 'Observer',
  'Portfolio Manager', 'Program Manager', 'Regional Lead', 'Resource Admin', 'Resource Manager', 'Speaker', 'Startup owner', 'Survey Manager', 'Third party'];
const ACCESS: Record<string, string> = { all: 'All users', owner: 'Superadmins', admin: 'Admins', applicant: 'Users' };
const MAX_RECIPIENTS = 20_000;

/** Notification kinds grouped into the categories people filter by and can switch off. */
export const CATEGORY: Record<string, string> = {
  application: 'applications', evaluation: 'applications', connect: 'startups', events: 'events', ticket: 'tickets', meeting: 'meetings', account: 'account', system: 'account',
  mentoring: 'mentoring', funding: 'funding', deal: 'funding', learning: 'learning', tasks: 'tasks', 'org.update': 'directory', 'org.request': 'directory', 'list.match': 'directory', 'search.match': 'directory',
};
const kindsOf = (cat: string) => Object.keys(CATEGORY).filter(k => CATEGORY[k] === cat);

/** Who looks after a pipeline: its managers and its program's leads. They hear about requests from startups and applicants. */
export async function spaceTeam(env: Env, spaceId: string): Promise<string[]> {
  const { results } = await env.DB.prepare(`SELECT user_id FROM space_members WHERE space_id = ?1 AND level = 'manage'
    UNION SELECT m.user_id FROM program_members m JOIN spaces s ON s.program_id = m.program_id WHERE s.id = ?1 AND m.role = 'lead'`).bind(spaceId).all<any>();
  return results.map(r => r.user_id);
}

/** Creates in-app notifications; kind drives the filter chips on the Notifications page. */
export async function notifyUsers(env: Env, userIds: (string | null | undefined)[], n: { kind: string; title: string; body?: string; link?: string }) {
  let ids = [...new Set(userIds.filter(Boolean))] as string[];
  if (!ids.length) return;
  // People can switch a category off under Account; account and security notices always arrive.
  const cat = CATEGORY[n.kind];
  if (cat && cat !== 'account') {
    const muted = await env.DB.prepare(`SELECT u.id FROM users u, json_each(u.prefs, '$.mute') m WHERE m.value = ? AND u.id IN (${ids.map(() => '?').join(',')})`).bind(cat, ...ids).all<any>();
    const off = new Set(muted.results.map(r => r.id));
    ids = ids.filter(id => !off.has(id));
    if (!ids.length) return;
  }
  await env.DB.batch(ids.map(id => env.DB.prepare('INSERT INTO notifications (user_id,kind,title,body,link,at) VALUES (?,?,?,?,?,?)')
    .bind(id, n.kind, n.title.slice(0, 200), (n.body || '').slice(0, 500), n.link || '', now())));
}

const cleanEmails = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map(e => str(e, 254).toLowerCase()).filter(e => EMAIL_RE.test(e)))].slice(0, 50);

// ---------------------------------------------------------------------------------------------- people pickers and roles

on('GET', '/api/users/search', async ({ env, req, user }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, q = str(p.get('q'), 80);
  // Staff are listed at once; founders, mentors and guests are only found by typing three letters or more.
  const { results } = await env.DB.prepare(`SELECT id, name, email, role FROM users WHERE disabled = 0 ${q.length < 3 || p.get('staff') === '1' ? "AND role IN ('owner','admin')" : ''}
    AND (name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\') ORDER BY role = 'applicant', name COLLATE NOCASE LIMIT 100`).bind(like(q), like(q)).all();
  return json({ rows: results });
});

on('GET', '/api/roles', async ({ env, user }) => {
  requireStaff(user);
  const [roles, access] = await Promise.all([
    env.DB.prepare("SELECT j.value AS role, COUNT(*) AS n FROM users u, json_each(u.roles) j WHERE u.disabled = 0 GROUP BY j.value").all<any>(),
    env.DB.prepare('SELECT role, COUNT(*) AS n FROM users WHERE disabled = 0 GROUP BY role').all<any>(),
  ]);
  const count = new Map(roles.results.map(r => [r.role, r.n]));
  const a = new Map(access.results.map(r => [r.role, r.n]));
  return json({
    roles: ROLES.map(r => ({ role: r, count: count.get(r) || 0 })),
    access: Object.entries(ACCESS).map(([k, label]) => ({ key: k, label, count: k === 'all' ? [...a.values()].reduce((s, n) => s + n, 0) : a.get(k) || 0 })),
  });
});

// ---------------------------------------------------------------------------------------------- groups

on('GET', '/api/groups', async ({ env, req, user }) => {
  requireStaff(user);
  const q = str(new URL(req.url).searchParams.get('q'), 80);
  const { results } = await env.DB.prepare(`SELECT g.*, u.name AS author, (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id) AS members FROM groups g
    LEFT JOIN users u ON u.id = g.created_by ${q ? "WHERE g.title LIKE ? ESCAPE '\\'" : ''} ORDER BY g.title`).bind(...(q ? [like(q)] : [])).all();
  return json({ rows: results });
});

async function addMembers(env: Env, groupId: string, b: any) {
  const ids = (Array.isArray(b.user_ids) ? b.user_ids : []).map((x: unknown) => str(x, 40)).slice(0, 5000);
  const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 5000)
    .map((r: any) => ({ email: str(r?.email, 254).toLowerCase(), name: str(r?.name, 120) })).filter((r: any) => EMAIL_RE.test(r.email));
  const t = now(), stmts: D1PreparedStatement[] = [];
  if (ids.length) stmts.push(env.DB.prepare(`INSERT OR IGNORE INTO group_members (group_id,email,name,user_id,added_at)
    SELECT ?, email, name, id, ? FROM users WHERE id IN (SELECT value FROM json_each(?))`).bind(groupId, t, JSON.stringify(ids)));
  if (rows.length) stmts.push(env.DB.prepare(`INSERT OR IGNORE INTO group_members (group_id,email,name,user_id,added_at)
    SELECT ?, LOWER(json_extract(value,'$.email')), json_extract(value,'$.name'), (SELECT id FROM users WHERE email = json_extract(value,'$.email')), ? FROM json_each(?)`)
    .bind(groupId, t, JSON.stringify(rows)));
  if (stmts.length) await env.DB.batch(stmts);
  return { requested: ids.length + rows.length, invalid: (Array.isArray(b.rows) ? b.rows.length : 0) - rows.length };
}

on('POST', '/api/groups', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req);
  const title = str(b.title, 120);
  if (!title) throw new HttpError(400, 'Give the group a title');
  if (await env.DB.prepare('SELECT 1 FROM groups WHERE title = ? COLLATE NOCASE').bind(title).first()) throw new HttpError(409, 'A group with this title already exists');
  const id = uid();
  await env.DB.prepare('INSERT INTO groups (id,title,description,created_by,created_at) VALUES (?,?,?,?,?)').bind(id, title, str(b.description, 500), user.id, now()).run();
  const r = await addMembers(env, id, b);
  await audit(env, req, user.id, 'group.create', title, r);
  return json({ id, ...r });
});

on('GET', '/api/groups/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const g = await env.DB.prepare('SELECT g.*, (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id) AS members FROM groups g WHERE id = ?').bind(id).first();
  if (!g) throw new HttpError(404, 'Group not found');
  return json({ group: g });
});

on('PATCH', '/api/groups/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const b = await body(req), title = str(b.title, 120);
  if (!title) throw new HttpError(400, 'Give the group a title');
  if (await env.DB.prepare('SELECT 1 FROM groups WHERE title = ? COLLATE NOCASE AND id != ?').bind(title, id).first()) throw new HttpError(409, 'A group with this title already exists');
  await env.DB.prepare('UPDATE groups SET title = ?, description = ? WHERE id = ?').bind(title, str(b.description, 500), id).run();
  return json({ ok: true });
});

on('DELETE', '/api/groups/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const g = await env.DB.prepare('SELECT title FROM groups WHERE id = ?').bind(id).first<any>();
  if (!g) throw new HttpError(404, 'Group not found');
  await env.DB.prepare('DELETE FROM groups WHERE id = ?').bind(id).run();
  await audit(env, req, user.id, 'group.delete', g.title);
  return json({ ok: true });
});

on('GET', '/api/groups/:id/members', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, limit = pageSize(p), q = str(p.get('q'), 80), after = decCursor(p.get('after'));
  const where = ['m.group_id = ?'], args: unknown[] = [id];
  if (q) { where.push("(m.name LIKE ? ESCAPE '\\' OR m.email LIKE ? ESCAPE '\\')"); args.push(like(q), like(q)); }
  const total = p.get('after') ? null : (await env.DB.prepare(`SELECT COUNT(*) AS n FROM group_members m WHERE ${where.join(' AND ')}`).bind(...args).first<any>()).n;
  if (after) { where.push('(m.email > ?)'); args.push(after[0]); }
  const { results } = await env.DB.prepare(`SELECT m.email, COALESCE(NULLIF(m.name,''), u.name, '') AS name, m.user_id, m.added_at, u.role, u.roles FROM group_members m LEFT JOIN users u ON u.id = m.user_id
    WHERE ${where.join(' AND ')} ORDER BY m.email LIMIT ?`).bind(...args, limit + 1).all<any>();
  const rows = results.slice(0, limit).map(r => ({ ...r, roles: parse(r.roles || '[]') }));
  return json({ rows, total, next: results.length > limit ? encCursor([rows[rows.length - 1].email]) : null });
});

on('POST', '/api/groups/:id/members', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  if (!(await env.DB.prepare('SELECT 1 FROM groups WHERE id = ?').bind(id).first())) throw new HttpError(404, 'Group not found');
  const r = await addMembers(env, id, await body(req));
  await audit(env, req, user.id, 'group.members_add', id, r);
  return json(r);
});

on('DELETE', '/api/groups/:id/members', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const emails = new URL(req.url).searchParams.getAll('email').map(e => str(e, 254).toLowerCase()).slice(0, 1000);
  await env.DB.prepare('DELETE FROM group_members WHERE group_id = ? AND email IN (SELECT value FROM json_each(?))').bind(id, JSON.stringify(emails)).run();
  await audit(env, req, user.id, 'group.members_remove', id, { count: emails.length });
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- mail templates

const TPL_CATEGORIES = ['General', 'Application', 'Promotion', 'Rejection', 'Withdrawal', 'Submission', 'Draft saved', 'Edit access', 'Event registration', 'Event RSVP', 'Reminder', 'Onboarding'];
on('GET', '/api/mail-templates', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare('SELECT t.id, t.title, t.category, t.subject, t.status, t.updated_at, u.name AS author FROM mail_templates t LEFT JOIN users u ON u.id = t.created_by ORDER BY t.title').all();
  return json({ rows: results, categories: TPL_CATEGORIES });
});

on('GET', '/api/mail-templates/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const t = await env.DB.prepare('SELECT * FROM mail_templates WHERE id = ?').bind(id).first<any>();
  if (!t) throw new HttpError(404, 'Template not found');
  return json({ template: { ...t, design: parse(t.design) } });
});

const tplValues = (b: any) => [str(b.title, 120) || 'Untitled template', TPL_CATEGORIES.includes(b.category) ? b.category : 'General', str(b.subject, 300),
  JSON.stringify(b.design || {}).slice(0, 200_000), String(b.html ?? '').slice(0, 300_000), b.status === 'active' ? 'active' : 'draft'];

on('POST', '/api/mail-templates', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req), id = uid(), t = now();
  await env.DB.prepare('INSERT INTO mail_templates (title,category,subject,design,html,status,id,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(...tplValues(b), id, user.id, t, t).run();
  return json({ id });
});

on('PATCH', '/api/mail-templates/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const r = await env.DB.prepare('UPDATE mail_templates SET title = ?, category = ?, subject = ?, design = ?, html = ?, status = ?, updated_at = ? WHERE id = ?')
    .bind(...tplValues(await body(req)), now(), id).run();
  if (!r.meta.changes) throw new HttpError(404, 'Template not found');
  return json({ ok: true });
});

on('POST', '/api/mail-templates/:id/duplicate', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const nid = uid(), t = now();
  const r = await env.DB.prepare(`INSERT INTO mail_templates (id,title,category,subject,design,html,status,created_by,created_at,updated_at)
    SELECT ?, title || ' (copy)', category, subject, design, html, 'draft', ?, ?, ? FROM mail_templates WHERE id = ?`).bind(nid, user.id, t, t, id).run();
  if (!r.meta.changes) throw new HttpError(404, 'Template not found');
  return json({ id: nid });
});

on('DELETE', '/api/mail-templates/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  await env.DB.prepare('DELETE FROM mail_templates WHERE id = ?').bind(id).run();
  await audit(env, req, user.id, 'mail_template.delete', id);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- audiences and announcements

type Recipient = { email: string; name: string; vars: Record<string, unknown> };

/** Everyone an audience reaches, one entry per address (FR-ANN-01). Unsubscribed addresses stay in, and are suppressed at send. */
async function resolveAudience(env: Env, user: User, a: any): Promise<{ label: string; list: Recipient[] }> {
  let rows: any[] = [], label = '';
  if (a?.kind === 'access') {
    const k = String(a.key);
    if (!(k in ACCESS)) throw new HttpError(400, 'Choose who receives it');
    label = ACCESS[k];
    rows = (await env.DB.prepare(`SELECT email, name FROM users WHERE disabled = 0 ${k === 'all' ? '' : 'AND role = ?'}`).bind(...(k === 'all' ? [] : [k])).all()).results;
  } else if (a?.kind === 'role') {
    if (!ROLES.includes(a.role)) throw new HttpError(400, 'Choose a role');
    label = a.role;
    rows = (await env.DB.prepare('SELECT email, name FROM users u WHERE disabled = 0 AND EXISTS (SELECT 1 FROM json_each(u.roles) WHERE value = ?)').bind(a.role).all()).results;
  } else if (a?.kind === 'group') {
    const g = await env.DB.prepare('SELECT title FROM groups WHERE id = ?').bind(str(a.id, 40)).first<any>();
    if (!g) throw new HttpError(404, 'Group not found');
    label = g.title;
    rows = (await env.DB.prepare("SELECT m.email, COALESCE(NULLIF(m.name,''), u.name, '') AS name FROM group_members m LEFT JOIN users u ON u.id = m.user_id WHERE m.group_id = ?").bind(a.id).all()).results;
  } else if (a?.kind === 'space') {
    const { space } = await requireSpace(env, user, str(a.id, 40), 'view');
    const emailKey = parse(space.settings).emailField || 'email';
    const where = ['i.space_id = ?', 'i.archived = 0'], args: unknown[] = [space.id];
    if (a.scope === 'selected') { where.push('i.id IN (SELECT value FROM json_each(?))'); args.push(JSON.stringify((a.ids || []).slice(0, 5000))); }
    if (a.scope === 'filter' && a.stage_id) { where.push('i.stage_id = ?'); args.push(a.stage_id); }
    const { results } = await env.DB.prepare(`SELECT i.title, i.data, COALESCE(json_extract(i.data, '$.' || ?), u.email) AS email, u.name AS uname FROM items i
      LEFT JOIN users u ON u.id = i.applicant_id WHERE ${where.join(' AND ')}`).bind(emailKey, ...args).all<any>();
    const tag = a.scope === 'filter' ? a.tag : '';
    rows = results.filter(r => !tag || [...(parse(r.data).tags || []), ...(parse(r.data).groups || [])].includes(tag))
      .map(r => { const d = parse(r.data); return { email: r.email, name: d.name || r.uname || r.title, vars: { ...d, title: r.title } }; });
    label = `${space.name}${a.scope === 'selected' ? ', selected records' : a.scope === 'filter' && (a.stage_id || tag) ? ', filtered' : ''}`;
  } else if (a?.kind === 'custom') {
    label = 'Custom list';
    rows = (Array.isArray(a.rows) ? a.rows : []).slice(0, MAX_RECIPIENTS);
  } else throw new HttpError(400, 'Choose who receives it');
  const seen = new Set<string>(), list: Recipient[] = [];
  for (const r of rows) {
    const email = String(r.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email) || seen.has(email)) continue;
    seen.add(email);
    list.push({ email, name: String(r.name || ''), vars: r.vars || {} });
    if (list.length >= MAX_RECIPIENTS) break;
  }
  return { label, list };
}

/** Audience, less untickled addresses, with data-file columns merged in by email (FR-ANN-02). */
async function finalRecipients(env: Env, user: User, a: any) {
  const { label, list } = await resolveAudience(env, user, a);
  const exclude = new Set((Array.isArray(a.exclude) ? a.exclude : []).map((e: unknown) => String(e).toLowerCase()));
  const merge = new Map<string, Record<string, unknown>>();
  if (a.merge?.column && Array.isArray(a.merge.rows)) for (const r of a.merge.rows.slice(0, MAX_RECIPIENTS)) {
    const e = String(r?.[a.merge.column] ?? '').trim().toLowerCase();
    if (e) merge.set(e, r);
  }
  return { label, list: list.filter(r => !exclude.has(r.email)).map(r => ({ ...r, vars: { ...r.vars, ...(merge.get(r.email) || {}), name: r.name, email: r.email } })) };
}

on('GET', '/api/audiences', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare("SELECT id, name, section FROM spaces WHERE archived = 0 ORDER BY section, name").all();
  return json({ spaces: results, mail: mailConfigured(env), sender: env.MAIL_SENDER || '' });
});

on('POST', '/api/announcements/preview', async ({ env, req, user }) => {
  requireStaff(user);
  const { label, list } = await resolveAudience(env, user, (await body(req)).audience);
  const unsub = new Set((await env.DB.prepare('SELECT email FROM unsubscribes WHERE email IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(list.map(r => r.email))).all<any>()).results.map(r => r.email.toLowerCase()));
  return json({ label, total: list.length, recipients: list.slice(0, 5000).map(r => ({ email: r.email, name: r.name, unsubscribed: unsub.has(r.email) })),
    columns: [...new Set(list.slice(0, 50).flatMap(r => Object.keys(r.vars)))].filter(k => /^[a-z0-9_]+$/i.test(k)).slice(0, 40) });
});

/** The audience's name for lists, without resolving every recipient. */
async function audienceLabel(env: Env, a: any) {
  if (a?.kind === 'access') return ACCESS[a.key] || '';
  if (a?.kind === 'role') return a.role || '';
  if (a?.kind === 'custom') return 'Custom list';
  const r = a?.kind === 'group' ? await env.DB.prepare('SELECT title AS t FROM groups WHERE id = ?').bind(str(a.id, 40)).first<any>()
    : a?.kind === 'space' ? await env.DB.prepare('SELECT name AS t FROM spaces WHERE id = ?').bind(str(a.id, 40)).first<any>() : null;
  return r?.t || '';
}

const annValues = (b: any) => [str(b.subject, 300), JSON.stringify(b.design || {}).slice(0, 200_000), String(b.html ?? '').slice(0, 300_000),
  JSON.stringify(cleanEmails(b.cc)), JSON.stringify(cleanEmails(b.bcc)), JSON.stringify(b.audience || {}).slice(0, 1_500_000), b.attachment_id ? str(b.attachment_id, 40) : null, b.template_id ? str(b.template_id, 40) : null];

on('POST', '/api/announcements', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req);
  b.audience = { ...(b.audience || {}), label: await audienceLabel(env, b.audience) };
  if (b.id) {
    const cur = await env.DB.prepare('SELECT status FROM announcements WHERE id = ?').bind(str(b.id, 40)).first<any>();
    if (!cur) throw new HttpError(404, 'Announcement not found');
    if (cur.status !== 'draft') throw new HttpError(409, 'This announcement has already been sent');
    await env.DB.prepare('UPDATE announcements SET subject = ?, design = ?, html = ?, cc = ?, bcc = ?, audience = ?, attachment_id = ?, template_id = ? WHERE id = ?')
      .bind(...annValues(b), b.id).run();
    return json({ id: b.id });
  }
  const id = uid();
  await env.DB.prepare('INSERT INTO announcements (subject,design,html,cc,bcc,audience,attachment_id,template_id,id,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(...annValues(b), id, user.id, now()).run();
  return json({ id });
});

on('POST', '/api/announcements/:id/send', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const a = await env.DB.prepare('SELECT * FROM announcements WHERE id = ?').bind(id).first<any>();
  if (!a) throw new HttpError(404, 'Announcement not found');
  if (a.status !== 'draft') throw new HttpError(409, 'This announcement has already been sent');
  if (!mailConfigured(env)) throw new HttpError(503, 'Sending is off until the mail sender is connected. The announcement is saved as a draft.');
  if (!a.subject.trim() || a.subject.trim().toLowerCase() === 'subject') throw new HttpError(400, 'Write a subject first');
  if (!a.html.trim()) throw new HttpError(400, 'Write the message first');
  const { label, list } = await finalRecipients(env, user, parse(a.audience));
  if (!list.length) throw new HttpError(400, 'Nobody would receive this. Check the recipients.');
  if ((await body(req)).count !== list.length) throw new HttpError(409, 'The recipient list changed. Review it and send again.');
  const rows = await Promise.all(list.map(async r => ({ ...r, token: randomToken(18) })));
  const stmts: D1PreparedStatement[] = [];
  for (let i = 0; i < rows.length; i += 500) stmts.push(env.DB.prepare(`INSERT OR IGNORE INTO announcement_recipients (announcement_id,email,name,vars,token)
    SELECT ?, json_extract(value,'$.email'), json_extract(value,'$.name'), json_extract(value,'$.vars'), json_extract(value,'$.token') FROM json_each(?)`)
    .bind(id, JSON.stringify(rows.slice(i, i + 500).map(r => ({ ...r, vars: JSON.stringify(r.vars) })))));
  const aud = { ...parse(a.audience), label, merge: undefined };   // the merge rows live on in each recipient's vars
  stmts.push(env.DB.prepare("UPDATE announcements SET status = 'sending', sender = ?, audience = ?, sent_at = ? WHERE id = ?").bind(env.MAIL_SENDER || user.email, JSON.stringify(aud), now(), id));
  await env.DB.batch(stmts);
  await audit(env, req, user.id, 'announcement.send', id, { recipients: rows.length, subject: a.subject, audience: label });
  return json({ ok: true, recipients: rows.length });
});

on('POST', '/api/announcements/:id/cancel', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  await env.DB.prepare("UPDATE announcements SET status = 'cancelled' WHERE id = ? AND status = 'sending'").bind(id).run();
  await audit(env, req, user.id, 'announcement.cancel', id);
  return json({ ok: true });
});

/** Resend Content: a new draft with the same message, sender settings and audience. */
on('POST', '/api/announcements/:id/resend', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const nid = uid();
  const r = await env.DB.prepare(`INSERT INTO announcements (id,subject,design,html,cc,bcc,audience,attachment_id,template_id,created_by,created_at)
    SELECT ?, subject, design, html, cc, bcc, audience, attachment_id, template_id, ?, ? FROM announcements WHERE id = ?`).bind(nid, user.id, now(), id).run();
  if (!r.meta.changes) throw new HttpError(404, 'Announcement not found');
  return json({ id: nid });
});

on('DELETE', '/api/announcements/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const r = await env.DB.prepare("DELETE FROM announcements WHERE id = ? AND status = 'draft'").bind(id).run();
  if (!r.meta.changes) throw new HttpError(409, 'Only drafts can be deleted');
  return json({ ok: true });
});

const COUNTS = `(SELECT COUNT(*) FROM announcement_recipients r WHERE r.announcement_id = a.id) AS total,
  (SELECT COUNT(*) FROM announcement_recipients r WHERE r.announcement_id = a.id AND r.status = 'sent') AS delivered,
  (SELECT COUNT(*) FROM announcement_recipients r WHERE r.announcement_id = a.id AND r.status = 'suppressed') AS suppressed,
  (SELECT COUNT(*) FROM announcement_recipients r WHERE r.announcement_id = a.id AND r.status = 'failed') AS failed,
  (SELECT COUNT(*) FROM announcement_recipients r WHERE r.announcement_id = a.id AND r.opened_at IS NOT NULL) AS opened,
  (SELECT COUNT(*) FROM announcement_recipients r WHERE r.announcement_id = a.id AND r.clicked_at IS NOT NULL) AS clicked`;

on('GET', '/api/announcements', async ({ env, req, user }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, limit = pageSize(p), q = str(p.get('q'), 100), after = decCursor(p.get('after'));
  const where: string[] = [], args: unknown[] = [];
  if (q) { where.push("a.subject LIKE ? ESCAPE '\\'"); args.push(like(q)); }
  for (const [k, v] of [['group', 'group'], ['space', 'space']] as const) {
    const val = p.get(k);
    if (val) { where.push(`json_extract(a.audience,'$.kind') = '${v}' AND json_extract(a.audience,'$.id') = ?`); args.push(str(val, 40)); }
  }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = p.get('after') ? null : (await env.DB.prepare(`SELECT COUNT(*) AS n FROM announcements a ${w}`).bind(...args).first<any>()).n;
  if (after) { where.push('(a.created_at < ? OR (a.created_at = ? AND a.id < ?))'); args.push(after[0], after[0], after[1]); }
  const { results } = await env.DB.prepare(`SELECT a.id, a.subject, a.status, a.created_at, a.sent_at, json_extract(a.audience,'$.label') AS audience, u.name AS author, ${COUNTS}
    FROM announcements a LEFT JOIN users u ON u.id = a.created_by ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.created_at DESC, a.id DESC LIMIT ?`)
    .bind(...args, limit + 1).all<any>();
  const rows = results.slice(0, limit), last = rows[rows.length - 1];
  return json({ rows, total, next: results.length > limit ? encCursor([last.created_at, last.id]) : null, mail: mailConfigured(env) });
});

on('GET', '/api/announcements/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const a = await env.DB.prepare(`SELECT a.*, u.name AS author, f.name AS attachment_name, f.size AS attachment_size, ${COUNTS} FROM announcements a
    LEFT JOIN users u ON u.id = a.created_by LEFT JOIN files f ON f.id = a.attachment_id WHERE a.id = ?`).bind(id).first<any>();
  if (!a) throw new HttpError(404, 'Announcement not found');
  return json({ announcement: { ...a, design: parse(a.design), cc: parse(a.cc), bcc: parse(a.bcc), audience: parse(a.audience) } });
});

on('GET', '/api/announcements/:id/recipients', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, limit = pageSize(p), q = str(p.get('q'), 100), after = decCursor(p.get('after')), status = p.get('status');
  const where = ['announcement_id = ?'], args: unknown[] = [id];
  if (status === 'sent' || status === 'suppressed' || status === 'failed' || status === 'pending') { where.push('status = ?'); args.push(status); }
  if (status === 'opened') where.push('opened_at IS NOT NULL');
  if (q) { where.push("(email LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\')"); args.push(like(q), like(q)); }
  const total = p.get('after') ? null : (await env.DB.prepare(`SELECT COUNT(*) AS n FROM announcement_recipients WHERE ${where.join(' AND ')}`).bind(...args).first<any>()).n;
  if (after) { where.push('email > ?'); args.push(after[0]); }
  const { results } = await env.DB.prepare(`SELECT email, name, status, error, sent_at, opened_at, clicked_at FROM announcement_recipients WHERE ${where.join(' AND ')} ORDER BY email LIMIT ?`)
    .bind(...args, limit + 1).all<any>();
  const rows = results.slice(0, limit);
  return json({ rows, total, next: results.length > limit ? encCursor([rows[rows.length - 1].email]) : null });
});

// ---------------------------------------------------------------------------------------------- personal: inbox, notifications, tasks

on('GET', '/api/me/inbox', async ({ env, req, user }) => {
  const p = new URL(req.url).searchParams, limit = pageSize(p, 50), q = str(p.get('q'), 100), after = decCursor(p.get('after'));
  const where = ["r.email = ?", "r.status = 'sent'"], args: unknown[] = [user.email];
  if (q) { where.push("a.subject LIKE ? ESCAPE '\\'"); args.push(like(q)); }
  const total = p.get('after') ? null : (await env.DB.prepare(`SELECT COUNT(*) AS n FROM announcement_recipients r JOIN announcements a ON a.id = r.announcement_id WHERE ${where.join(' AND ')}`).bind(...args).first<any>()).n;
  if (after) { where.push('(r.sent_at < ? OR (r.sent_at = ? AND a.id < ?))'); args.push(after[0], after[0], after[1]); }
  const { results } = await env.DB.prepare(`SELECT a.id, a.subject, a.sender, r.vars, r.sent_at FROM announcement_recipients r JOIN announcements a ON a.id = r.announcement_id
    WHERE ${where.join(' AND ')} ORDER BY r.sent_at DESC, a.id DESC LIMIT ?`).bind(...args, limit + 1).all<any>();
  const rows = results.slice(0, limit).map(r => ({ id: r.id, subject: fill(r.subject, parse(r.vars), false), sender: r.sender, sent_at: r.sent_at }));
  const last = results[limit - 1];
  return json({ rows, total, next: results.length > limit ? encCursor([last.sent_at, last.id]) : null });
});

on('GET', '/api/me/inbox/:id', async ({ env, user, params: [id] }) => {
  const r = await env.DB.prepare(`SELECT a.subject, a.html, a.sender, r.vars, r.sent_at FROM announcement_recipients r JOIN announcements a ON a.id = r.announcement_id
    WHERE r.announcement_id = ? AND r.email = ? AND r.status = 'sent'`).bind(id, user.email).first<any>();
  if (!r) throw new HttpError(404, 'Mail not found');
  const vars = parse(r.vars);
  return json({ subject: fill(r.subject, vars, false), html: fill(r.html, vars, true).replace(/\{\{\s*unsubscribe\s*\}\}/gi, '#'), sender: r.sender, sent_at: r.sent_at });
});

on('GET', '/api/me/notifications', async ({ env, req, user }) => {
  const p = new URL(req.url).searchParams, limit = pageSize(p, 50), q = str(p.get('q'), 100), kinds = p.getAll('kind').map(k => str(k, 20)).filter(Boolean).slice(0, 20), after = Number(p.get('after')) || 0;
  const where = ['user_id = ?'], args: unknown[] = [user.id];
  if (kinds.length) { const ks = kinds.flatMap(k => kindsOf(k).length ? kindsOf(k) : [k]); where.push(`kind IN (${ks.map(() => '?').join(',')})`); args.push(...ks); }
  if (p.get('unread') === '1') where.push('read_at IS NULL');
  if (q) { where.push("(title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')"); args.push(like(q), like(q)); }
  const [total, unread] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS n FROM notifications WHERE ${where.join(' AND ')}`).bind(...args).first<any>(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL').bind(user.id).first<any>(),
  ]);
  if (after) { where.push('id < ?'); args.push(after); }
  const { results } = await env.DB.prepare(`SELECT * FROM notifications WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ?`).bind(...args, limit + 1).all<any>();
  const rows = results.slice(0, limit).map(r => ({ ...r, id: String(r.id), category: CATEGORY[r.kind] ?? r.kind }));
  return json({ rows, total: total.n, unread: unread.n, next: results.length > limit ? rows[rows.length - 1].id : null });
});

on('POST', '/api/me/notifications/read', async ({ env, req, user }) => {
  const b = await body(req);
  if (b.all) await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').bind(now(), user.id).run();
  else await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))')
    .bind(now(), user.id, JSON.stringify((Array.isArray(b.ids) ? b.ids : []).map(Number).slice(0, 200))).run();
  return json({ ok: true });
});

const TASK_STATUS = ['todo', 'doing', 'done'], PRIORITY = ['low', 'medium', 'high'];
const TASK_SELECT = `SELECT t.*, a.name AS assignee_name, c.name AS creator_name, i.title AS item_title, i.space_id, s.name AS space_name FROM tasks t
  LEFT JOIN users a ON a.id = t.assignee_id LEFT JOIN users c ON c.id = t.created_by LEFT JOIN items i ON i.id = t.item_id LEFT JOIN spaces s ON s.id = i.space_id`;
const taskRow = (t: any) => ({ ...t, checklist: parse(t.checklist) });

on('GET', '/api/me/tasks', async ({ env, req, user }) => {
  const p = new URL(req.url).searchParams, scope = p.get('scope'), status = p.get('status'), item = p.get('item'), q = str(p.get('q'), 100);
  const where: string[] = [], args: unknown[] = [];
  const space = p.get('space');
  if (item && isStaff(user)) { where.push('t.item_id = ?'); args.push(str(item, 40)); }
  else if (space && isStaff(user)) { await requireSpace(env, user, str(space, 40), 'view'); where.push('t.item_id IN (SELECT id FROM items WHERE space_id = ?)'); args.push(str(space, 40)); }
  else if (scope === 'assigned') { where.push('t.assignee_id = ?'); args.push(user.id); }
  else if (scope === 'created') { where.push('t.created_by = ?'); args.push(user.id); }
  else { where.push('(t.assignee_id = ? OR t.created_by = ?)'); args.push(user.id, user.id); }
  if (TASK_STATUS.includes(status || '')) { where.push('t.status = ?'); args.push(status); }
  if (q) { where.push("t.title LIKE ? ESCAPE '\\'"); args.push(like(q)); }
  const { results } = await env.DB.prepare(`${TASK_SELECT} WHERE ${where.join(' AND ')} ORDER BY t.status = 'done', t.due_on IS NULL, t.due_on, t.created_at DESC LIMIT 500`).bind(...args).all();
  return json({ rows: results.map(taskRow) });
});

function taskValues(b: any, cur: any = {}) {
  const v = { ...cur, ...b };
  const title = str(v.title, 200);
  if (!title) throw new HttpError(400, 'Give the task a title');
  if (v.due_on && !/^\d{4}-\d{2}-\d{2}$/.test(v.due_on)) throw new HttpError(400, 'Choose a due date');
  const checklist = (Array.isArray(v.checklist) ? v.checklist : parse(v.checklist || '[]')).slice(0, 50)
    .map((c: any) => ({ text: str(c?.text, 200), done: !!c?.done })).filter((c: any) => c.text);
  return { title, description: str(v.description, 5000), due_on: v.due_on || null, assignee_id: v.assignee_id || null, item_id: v.item_id || null,
    status: TASK_STATUS.includes(v.status) ? v.status : 'todo', priority: PRIORITY.includes(v.priority) ? v.priority : 'low', checklist: JSON.stringify(checklist) };
}

on('POST', '/api/me/tasks', async ({ env, req, user }) => {
  requireStaff(user);
  const v = taskValues(await body(req));
  if (!v.due_on) throw new HttpError(400, 'Choose a due date');
  v.assignee_id ??= user.id;
  const id = uid(), t = now();
  await env.DB.prepare('INSERT INTO tasks (id,title,description,item_id,assignee_id,created_by,due_on,status,priority,checklist,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, v.title, v.description, v.item_id, v.assignee_id, user.id, v.due_on, v.status, v.priority, v.checklist, t, t).run();
  if (v.assignee_id && v.assignee_id !== user.id) await notifyUsers(env, [v.assignee_id], { kind: 'tasks', title: `${user.name} assigned you a task`, body: v.title, link: `/tasks?task=${id}` });
  return json({ id });
});

on('PATCH', '/api/me/tasks/:id', async ({ env, req, user, params: [id] }) => {
  const cur = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(id).first<any>();
  if (!cur || !(isAdmin(user) || cur.assignee_id === user.id || cur.created_by === user.id)) throw new HttpError(404, 'Task not found');
  const b = await body(req);
  // The person a task is assigned to may move it along and tick its checklist; only staff change the rest.
  const allowed = isStaff(user) ? b : { status: b.status, checklist: b.checklist };
  const v = taskValues(allowed, { ...cur, checklist: parse(cur.checklist) });
  await env.DB.prepare('UPDATE tasks SET title = ?, description = ?, item_id = ?, assignee_id = ?, due_on = ?, status = ?, priority = ?, checklist = ?, updated_at = ? WHERE id = ?')
    .bind(v.title, v.description, v.item_id, v.assignee_id, v.due_on, v.status, v.priority, v.checklist, now(), id).run();
  if (v.assignee_id && v.assignee_id !== cur.assignee_id && v.assignee_id !== user.id) await notifyUsers(env, [v.assignee_id], { kind: 'tasks', title: `${user.name} assigned you a task`, body: v.title, link: `/tasks?task=${id}` });
  return json({ ok: true });
});

on('DELETE', '/api/me/tasks/:id', async ({ env, user, params: [id] }) => {
  const r = await env.DB.prepare('DELETE FROM tasks WHERE id = ? AND (created_by = ? OR ?)').bind(id, user.id, isAdmin(user) ? 1 : 0).run();
  if (!r.meta.changes) throw new HttpError(404, 'Task not found');
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- files

const MAX_FILE = 10 * 1024 * 1024;
const OWNER_KINDS = ['announcement', 'item', 'library', 'event', 'document', 'resource', 'comment', 'template', 'export', 'organization'];
const MAX_EXPORT = 30 * 1024 * 1024;  // a large export is one file, so it gets more room than an attachment

on('POST', '/api/files', async ({ env, req, user }) => {
  if (!env.FILES) throw new HttpError(503, 'File storage is not set up yet.');
  const p = new URL(req.url).searchParams;
  const kind = p.get('owner') || '';
  if (!OWNER_KINDS.includes(kind)) throw new HttpError(400, 'Unknown file owner');
  if (!isStaff(user) && kind !== 'item') throw new HttpError(403, 'Not available');
  const ownerId = str(p.get('owner_id'), 40) || null;
  if (kind === 'item') {
    // A record's files: its founder or applicant, or staff who can edit the record's space.
    if (!ownerId) throw new HttpError(400, 'Choose the record');
    const it = await env.DB.prepare('SELECT space_id, applicant_id FROM items WHERE id = ?').bind(ownerId).first<any>();
    if (!it) throw new HttpError(404, 'Record not found');
    if (isStaff(user)) await requireSpace(env, user, it.space_id, 'edit');
    else if (it.applicant_id !== user.id) throw new HttpError(404, 'Record not found');
  }
  // The real size is the bytes received, not the header, which a client can understate.
  const declared = Number(req.headers.get('content-length') || 0), limit = kind === 'export' ? MAX_EXPORT : MAX_FILE;
  if (declared > limit) throw new HttpError(413, kind === 'export' ? 'This export is over 30 MB. Narrow the filters or choose fewer fields.' : 'Files can be up to 10 MB');
  const bytes = new Uint8Array(await req.arrayBuffer()), size = bytes.length;
  if (!size) throw new HttpError(400, 'The file is empty');
  if (size > limit) throw new HttpError(413, kind === 'export' ? 'This export is over 30 MB. Narrow the filters or choose fewer fields.' : 'Files can be up to 10 MB');
  const id = uid(), name = str(p.get('name'), 200).replace(/[\\/]/g, '_') || 'file';
  const checked = checkUpload(bytes, req.headers.get('content-type') || '', name);
  if ('error' in checked) throw new HttpError(415, checked.error);
  const type = checked.type;
  await env.FILES.put(id, bytes, { httpMetadata: { contentType: type } });
  await env.DB.prepare('INSERT INTO files (id,name,type,size,owner_kind,owner_id,folder,uploaded_by,at) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(id, name, type, size, kind, ownerId, str(p.get('folder'), 120), user.id, now()).run();
  return json({ id, name, size, type });
});

on('GET', '/api/files/:id', async ({ env, user, params: [id] }) => {
  const f = await env.DB.prepare('SELECT * FROM files WHERE id = ?').bind(id).first<any>();
  // Applicants read their own uploads, and every file on a record they are the applicant or founder of.
  const own = f && (f.owner_kind === 'export' ? f.uploaded_by === user.id || isAdmin(user) : isStaff(user) || f.uploaded_by === user.id
    || (f.owner_kind === 'item' && await env.DB.prepare('SELECT 1 FROM items WHERE id = ? AND applicant_id = ?').bind(f.owner_id, user.id).first())
    || (f.owner_kind === 'library' && await libraryFileVisible(env, id))
    || (f.owner_kind === 'resource' && await env.DB.prepare("SELECT 1 FROM resources WHERE file_id = ? AND audience IN ('founders','everyone')").bind(id).first()));
  if (!own) throw new HttpError(404, 'File not found');
  const obj = env.FILES && await env.FILES.get(id);
  if (!obj) throw new HttpError(404, 'File not found');
  return new Response(obj.body, { headers: { 'content-type': servedType(f.type), 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`, 'cache-control': 'private, max-age=0', 'content-security-policy': "default-src 'none'; sandbox" } });
});

// ---------------------------------------------------------------------------------------------- merge fields

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** {{key}} from the recipient's values; HTML-escaped inside the message body. Unknown keys become empty. */
export function fill(text: string, vars: Record<string, unknown>, html: boolean) {
  return text.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (m, k: string) => {
    if (k.toLowerCase() === 'unsubscribe') return m;
    const v = vars[k] ?? vars[k.toLowerCase()];
    const s = Array.isArray(v) ? v.join(', ') : v == null ? '' : String(v);
    return html ? esc(s) : s;
  });
}
