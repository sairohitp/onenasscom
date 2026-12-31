// Startup pipelines (SRS 6): onboarded startups with status, milestones, documents, fundings, connects and help tickets.
// Staff reach a startup through its space's access level; its founder (the record's applicant) through the portal.
import { isStaff, requireSpace, requireStaff, User, visibleSpaceIds } from './access';
import { itemWithSpace, loadFields, notify } from './api';
import { notifyUsers, spaceTeam } from './comms';
import { on, parse, str } from './router';
import { STARTUP_STATUSES } from './pipeline';
import { audit, body, Env, HttpError, ISSUE_TYPES, json, now, uid } from './util';

export const DOC_TYPES: Record<string, string[]> = {
  General: ['One pager', 'Incubation agreement', 'Investor pitch deck', 'Investor pitch video', 'Corporate pitch deck', 'Corporate pitch video'],
  Legal: ['Certificate of incorporation', 'DPIIT recognition', 'Shareholders agreement'],
  Financials: ['Audited financials', 'Cap table'],
  'Yearly reports': ['Annual report'],
  'Funding history': ['Term sheet', 'Investment agreement'],
  'Bank details': ['Cancelled cheque'],
};
const PROFILE_KEYS = ['startup', 'founder_name', 'email', 'phone', 'onboarding_date', 'expected_graduation_date', 'company_description', 'domain_and_sectors',
  'stage_of_startup', 'legal_status', 'revenue_model', 'operation_type', 'market_type', 'date_of_registration', 'trl', 'funding_stage', 'team_size', 'website', 'address'];

/** Staff with the given level on the startup's pipeline, or the startup's own founder. */
export async function startupAccess(env: Env, user: User, itemId: string, need: 'view' | 'edit') {
  if (isStaff(user)) { const r = await itemWithSpace(env, user, itemId, need); return { ...r, founder: false }; }
  const item = await env.DB.prepare('SELECT * FROM items WHERE id = ? AND applicant_id = ?').bind(itemId, user.id).first<any>();
  if (!item) throw new HttpError(404, 'Startup not found');
  const space = await env.DB.prepare("SELECT * FROM spaces WHERE id = ? AND role = 'cohort'").bind(item.space_id).first<any>();
  if (!space) throw new HttpError(404, 'Startup not found');
  return { item, space, level: 'view' as const, founder: true };
}
const history = (env: Env, itemId: string, userId: string, field: string, before: unknown, after: unknown) =>
  env.DB.prepare('INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)').bind(itemId, userId, now(), field, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after));
const filled = (v: unknown) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length);

// ---------------------------------------------------------------------------------------------- status and profile

on('PUT', '/api/items/:id/status', async ({ env, req, user, params: [id] }) => {
  const { item, space } = await itemWithSpace(env, user, id, 'edit');
  const status = str((await body(req)).status, 20);
  const allowed: readonly string[] = space.role === 'cohort' ? STARTUP_STATUSES : ['active', 'rejected', 'withdrawn'];
  if (!allowed.includes(status)) throw new HttpError(400, 'Unknown status');
  if (status !== item.status) {
    await env.DB.batch([history(env, id, user.id, 'status', item.status, status), env.DB.prepare('UPDATE items SET status = ?, updated_at = ? WHERE id = ?').bind(status, now(), id)]);
    await audit(env, req, user.id, 'item.status', item.title, status);
    await notify(env, space.id, { t: 'item', id });
  }
  return json({ status });
});

/** The profile header: completion, where the startup came from, its directory record and engagement counters (FIG. 24 and 25). */
on('GET', '/api/items/:id/startup', async ({ env, user, params: [id] }) => {
  const { item, space, founder } = await startupAccess(env, user, id, 'view');
  const data = parse(item.data), fields = await loadFields(env, space.id);
  const profile = fields.filter(f => PROFILE_KEYS.includes(f.key));
  const missing = profile.filter(f => !filled(data[f.key])).map(f => f.label);
  const files = (await env.DB.prepare("SELECT folder FROM files WHERE owner_kind = 'item' AND owner_id = ?").bind(id).all<any>()).results.map(r => r.folder);
  const docsNeeded = DOC_TYPES.General.length, docsHave = DOC_TYPES.General.filter(d => files.includes(d)).length;
  const done = profile.length - missing.length + docsHave, total = profile.length + docsNeeded;
  const remaining = [...missing.map(l => `Fill in ${l.toLowerCase()}`), ...DOC_TYPES.General.filter(d => !files.includes(d)).map(d => `Upload ${d.toLowerCase()}`)];
  const orgId = Array.isArray(data.startup) ? data.startup[0] : null;
  const [org, source, c] = await Promise.all([
    orgId ? env.DB.prepare('SELECT id, name FROM organizations WHERE id = ?').bind(orgId).first<any>() : null,
    item.source_item_id ? env.DB.prepare('SELECT i.id, i.title, i.space_id, s.name AS space_name FROM items i JOIN spaces s ON s.id = i.space_id WHERE i.id = ?').bind(item.source_item_id).first<any>() : null,
    env.DB.prepare(`SELECT
      (SELECT COUNT(*) FROM tickets WHERE item_id = ?1) AS tickets, (SELECT COUNT(*) FROM tickets WHERE item_id = ?1 AND status = 'open') AS open_tickets,
      (SELECT json_group_array(json_object('currency', cur, 'amount', amt)) FROM (SELECT COALESCE(fu.currency, 'INR') AS cur, SUM(f.amount) AS amt FROM fundings f LEFT JOIN funds fu ON fu.id = f.fund_id
        WHERE f.item_id = ?1 AND f.kind = 'recipient' AND f.status != 'rejected' GROUP BY 1)) AS funding,
      (SELECT COUNT(*) FROM relationship_mentees WHERE item_id = ?1) AS mentorings,
      (SELECT COUNT(*) FROM mentoring_meetings m JOIN relationship_mentees r ON r.relationship_id = m.relationship_id WHERE r.item_id = ?1 AND m.status = 'completed') AS meetings,
      (SELECT COALESCE(SUM(m.minutes),0) FROM mentoring_meetings m JOIN relationship_mentees r ON r.relationship_id = m.relationship_id WHERE r.item_id = ?1 AND m.status = 'completed') AS minutes,
      (SELECT COUNT(*) FROM milestones WHERE item_id = ?1) AS milestones, (SELECT COUNT(*) FROM milestones WHERE item_id = ?1 AND status = 'done') AS milestones_done`).bind(id).first<any>(),
  ]);
  const email = String(data.email || '').toLowerCase();
  const announcements = email ? (await env.DB.prepare('SELECT COUNT(*) AS n FROM announcement_recipients WHERE email = ?').bind(email).first<any>())!.n : 0;
  return json({
    title: item.title, space: { id: space.id, name: space.name }, status: item.status, frozen: !!item.scope_frozen, founder,
    completion: { pct: total ? Math.round((done / total) * 1000) / 10 : 100, remaining },
    org: founder ? null : org, source: founder ? null : source, counters: { ...c, funding: parse(c.funding) || [], announcements }, docTypes: DOC_TYPES,
  });
});

// ---------------------------------------------------------------------------------------------- milestones

const MS_STATUS = ['todo', 'in_progress', 'done'];
function milestoneValues(b: any, cur: any = {}) {
  const v = { ...cur, ...b };
  const title = str(v.title, 200);
  if (!title) throw new HttpError(400, 'Give the milestone a title');
  const due = str(v.due_on, 10);
  return { title, description: str(v.description, 2000), due_on: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null, status: MS_STATUS.includes(v.status) ? v.status : 'todo' };
}
async function milestoneEdit(env: Env, user: User, itemId: string) {
  const a = await startupAccess(env, user, itemId, 'edit');
  if (a.founder && a.item.scope_frozen) throw new HttpError(409, 'Milestones are frozen. Ask the program team to unfreeze them.');
  return a;
}

on('GET', '/api/items/:id/milestones', async ({ env, user, params: [id] }) => {
  const { item } = await startupAccess(env, user, id, 'view');
  const { results } = await env.DB.prepare('SELECT m.*, u.name AS user_name FROM milestones m LEFT JOIN users u ON u.id = m.created_by WHERE m.item_id = ? ORDER BY m.position, m.at').bind(id).all();
  return json({ rows: results, frozen: !!item.scope_frozen });
});
on('POST', '/api/items/:id/milestones', async ({ env, req, user, params: [id] }) => {
  const { item, space } = await milestoneEdit(env, user, id);
  const v = milestoneValues(await body(req)), mid = uid(), t = now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO milestones (id,item_id,title,description,due_on,status,position,created_by,at,done_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(mid, id, v.title, v.description, v.due_on, v.status, t, user.id, t, v.status === 'done' ? t : null),
    history(env, id, user.id, 'milestone', null, v.title),
  ]);
  await notify(env, space.id, { t: 'item', id: item.id });
  return json({ id: mid });
});
on('PATCH', '/api/milestones/:id', async ({ env, req, user, params: [id] }) => {
  const m = await env.DB.prepare('SELECT * FROM milestones WHERE id = ?').bind(id).first<any>();
  if (!m) throw new HttpError(404, 'Milestone not found');
  const { space } = await milestoneEdit(env, user, m.item_id);
  const v = milestoneValues(await body(req), m), t = now();
  await env.DB.batch([
    env.DB.prepare('UPDATE milestones SET title = ?, description = ?, due_on = ?, status = ?, done_at = ? WHERE id = ?')
      .bind(v.title, v.description, v.due_on, v.status, v.status === 'done' ? (m.done_at || t) : null, id),
    ...(v.status !== m.status ? [history(env, m.item_id, user.id, 'milestone', `${m.title}: ${m.status}`, `${v.title}: ${v.status}`)] : []),
  ]);
  await notify(env, space.id, { t: 'item', id: m.item_id });
  return json({ ok: true });
});
on('DELETE', '/api/milestones/:id', async ({ env, user, params: [id] }) => {
  const m = await env.DB.prepare('SELECT * FROM milestones WHERE id = ?').bind(id).first<any>();
  if (!m) throw new HttpError(404, 'Milestone not found');
  const { space } = await milestoneEdit(env, user, m.item_id);
  await env.DB.batch([env.DB.prepare('DELETE FROM milestones WHERE id = ?').bind(id), history(env, m.item_id, user.id, 'milestone', m.title, null)]);
  await notify(env, space.id, { t: 'item', id: m.item_id });
  return json({ ok: true });
});
/** Every milestone in the pipeline, for the Milestones tab. */
/** Every startup pipeline the person can see, with the counts the Startups and Mentoring lists show. */
on('GET', '/api/cohorts', async ({ env, user }) => {
  requireStaff(user);
  const ids = JSON.stringify(await visibleSpaceIds(env, user)), mine = "SELECT id FROM spaces WHERE role = 'cohort' AND archived = 0 AND id IN (SELECT value FROM json_each(?1))";
  const by = (sql: string) => env.DB.prepare(sql).bind(ids).all<any>().then(r => r.results);
  const [spaces, startups, milestones, mentors, relations, meetings, connects] = await Promise.all([
    by(`SELECT s.id, s.name, s.program_id, s.created_at FROM spaces s WHERE s.id IN (${mine}) ORDER BY s.created_at DESC`),
    by(`SELECT space_id, status, COUNT(*) AS n FROM items WHERE archived = 0 AND space_id IN (${mine}) GROUP BY space_id, status`),
    by(`SELECT i.space_id, COUNT(*) AS n, SUM(m.status = 'done') AS done FROM milestones m JOIN items i ON i.id = m.item_id WHERE i.archived = 0 AND i.space_id IN (${mine}) GROUP BY i.space_id`),
    by(`SELECT space_id, COUNT(*) AS n FROM mentors WHERE archived = 0 AND space_id IN (${mine}) GROUP BY space_id`),
    by(`SELECT space_id, COUNT(*) AS n FROM relationships WHERE status = 'ongoing' AND space_id IN (${mine}) GROUP BY space_id`),
    by(`SELECT r.space_id, x.status, COUNT(*) AS n FROM mentoring_meetings x JOIN relationships r ON r.id = x.relationship_id WHERE x.status IN ('upcoming','requested','completed') AND r.space_id IN (${mine}) GROUP BY r.space_id, x.status`),
    by(`SELECT space_id, COUNT(*) AS n FROM connect_requests WHERE status = 'pending' AND space_id IN (${mine}) GROUP BY space_id`),
  ]);
  const n = (rows: any[], id: string, status?: string) => rows.filter(r => r.space_id === id && (!status || r.status === status)).reduce((a, r) => a + r.n, 0);
  return json({ rows: spaces.map(s => ({
    ...s, startups: n(startups, s.id), active: n(startups, s.id, 'active'), graduated: n(startups, s.id, 'graduated'),
    milestones: n(milestones, s.id), milestones_done: milestones.find(r => r.space_id === s.id)?.done ?? 0, connects: n(connects, s.id),
    mentors: n(mentors, s.id), relationships: n(relations, s.id), upcoming: n(meetings, s.id, 'upcoming'), requested: n(meetings, s.id, 'requested'), completed: n(meetings, s.id, 'completed'),
  })) });
});

on('GET', '/api/spaces/:id/milestones', async ({ env, req, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  const status = new URL(req.url).searchParams.get('status');
  const { results } = await env.DB.prepare(`SELECT m.*, i.title AS startup, i.scope_frozen AS frozen FROM milestones m JOIN items i ON i.id = m.item_id
    WHERE i.space_id = ? AND i.archived = 0 ${MS_STATUS.includes(status || '') ? 'AND m.status = ?' : ''} ORDER BY i.title, m.position LIMIT 2000`)
    .bind(id, ...(MS_STATUS.includes(status || '') ? [status] : [])).all();
  return json({ rows: results });
});

// ---------------------------------------------------------------------------------------------- fundings

const FUND_STATUS = ['nominated', 'approved', 'rejected', 'disbursed'];
on('GET', '/api/spaces/:id/fundings', async ({ env, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  // Nominations and recipients together. A funding linked to a fund is in the fund's currency; the rest are in rupees.
  const { results } = await env.DB.prepare(`SELECT g.*, i.title AS startup, COALESCE(f.currency, 'INR') AS currency, (SELECT COALESCE(SUM(t.amount),0) FROM funding_tranches t WHERE t.funding_id = g.id) AS disbursed
    FROM fundings g JOIN items i ON i.id = g.item_id LEFT JOIN funds f ON f.id = g.fund_id WHERE g.space_id = ? ORDER BY g.at DESC LIMIT 2000`).bind(id).all<any>();
  return json({ rows: results });
});
function fundingValues(b: any, cur: any = {}) {
  const v = { ...cur, ...b };
  const fund = str(v.fund, 120);
  if (!fund) throw new HttpError(400, 'Name the fund or grant');
  const amount = v.amount === '' || v.amount == null ? null : Number(v.amount);
  if (amount !== null && (!Number.isFinite(amount) || amount < 0)) throw new HttpError(400, 'Enter the amount as a number');
  const d = str(v.on_date, 10);
  return { fund, fund_id: v.fund_id ? str(v.fund_id, 40) : null as string | null, amount, kind: v.kind === 'recipient' ? 'recipient' : 'nomination', status: FUND_STATUS.includes(v.status) ? v.status : 'nominated', on_date: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null, notes: str(v.notes, 2000) };
}
/** A funding linked to a fund carries the fund's own name, so the two cannot drift apart. */
async function linkFund(env: Env, b: any) {
  if (!b.fund_id) return b;
  const f = await env.DB.prepare('SELECT id, name FROM funds WHERE id = ?').bind(str(b.fund_id, 40)).first<any>();
  if (!f) throw new HttpError(400, 'That fund does not exist');
  return { ...b, fund_id: f.id, fund: f.name };
}
on('POST', '/api/spaces/:id/fundings', async ({ env, req, user, params: [id] }) => {
  await requireSpace(env, user, id, 'edit');
  const b = await linkFund(env, await body(req)), v = fundingValues(b), fid = uid();
  const item = await env.DB.prepare('SELECT id FROM items WHERE id = ? AND space_id = ?').bind(str(b.item_id, 40), id).first<any>();
  if (!item) throw new HttpError(400, 'Choose a startup from this pipeline');
  await env.DB.batch([
    env.DB.prepare('INSERT INTO fundings (id,space_id,item_id,kind,fund,fund_id,amount,status,on_date,notes,created_by,at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(fid, id, item.id, v.kind, v.fund, v.fund_id, v.amount, v.status, v.on_date, v.notes, user.id, now()),
    history(env, item.id, user.id, v.kind === 'recipient' ? 'funding' : 'nomination', null, v.fund),
  ]);
  return json({ id: fid });
});
on('PATCH', '/api/fundings/:id', async ({ env, req, user, params: [id] }) => {
  const f = await env.DB.prepare('SELECT * FROM fundings WHERE id = ?').bind(id).first<any>();
  if (!f) throw new HttpError(404, 'Funding not found');
  await requireSpace(env, user, f.space_id, 'edit');
  const v = fundingValues(await linkFund(env, await body(req)), f);
  await env.DB.batch([
    env.DB.prepare('UPDATE fundings SET kind = ?, fund = ?, fund_id = ?, amount = ?, status = ?, on_date = ?, notes = ? WHERE id = ?').bind(v.kind, v.fund, v.fund_id, v.amount, v.status, v.on_date, v.notes, id),
    ...(v.status !== f.status ? [history(env, f.item_id, user.id, 'funding status', f.status, v.status)] : []),
  ]);
  return json({ ok: true });
});
on('DELETE', '/api/fundings/:id', async ({ env, user, params: [id] }) => {
  const f = await env.DB.prepare('SELECT * FROM fundings WHERE id = ?').bind(id).first<any>();
  if (!f) throw new HttpError(404, 'Funding not found');
  await requireSpace(env, user, f.space_id, 'edit');
  await env.DB.prepare('DELETE FROM fundings WHERE id = ?').bind(id).run();
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- connects

const CONNECT_KINDS = ['mentor', 'investor', 'market'];
const CONNECT_LABEL: Record<string, string> = { mentor: 'Mentor connect', investor: 'Investor connect', market: 'Market access' };
on('GET', '/api/spaces/:id/connects', async ({ env, req, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  const p = new URL(req.url).searchParams, kind = p.get('kind') || '', status = p.get('status') || '';
  const where = ['c.space_id = ?'], args: unknown[] = [id];
  if (CONNECT_KINDS.includes(kind)) { where.push('c.kind = ?'); args.push(kind); }
  if (['pending', 'approved', 'rejected'].includes(status)) { where.push('c.status = ?'); args.push(status); }
  const { results } = await env.DB.prepare(`SELECT c.*, i.title AS startup, u.name AS user_name FROM connect_requests c JOIN items i ON i.id = c.item_id LEFT JOIN users u ON u.id = c.requested_by
    WHERE ${where.join(' AND ')} ORDER BY c.status = 'pending' DESC, c.at DESC LIMIT 1000`).bind(...args).all();
  return json({ rows: results });
});
on('POST', '/api/items/:id/connects', async ({ env, req, user, params: [id] }) => {
  const { item, space } = await startupAccess(env, user, id, 'view');
  const b = await body(req), kind = String(b.kind), message = str(b.message, 2000);
  if (!CONNECT_KINDS.includes(kind)) throw new HttpError(400, 'Choose mentor, investor or market access');
  if (!message) throw new HttpError(400, 'Say what you are looking for');
  const cid = uid();
  await env.DB.prepare('INSERT INTO connect_requests (id,space_id,item_id,kind,message,requested_by,at) VALUES (?,?,?,?,?,?,?)').bind(cid, space.id, item.id, kind, message, user.id, now()).run();
  if (!isStaff(user)) await notifyUsers(env, await spaceTeam(env, space.id), { kind: 'connect', title: `${CONNECT_LABEL[kind]} request from ${item.title}`, body: message.slice(0, 300), link: `/startups/${space.id}?tab=connects` });
  await notify(env, space.id, { t: 'connect' });
  return json({ id: cid });
});
on('POST', '/api/connects/:id', async ({ env, req, user, params: [id] }) => {
  const c = await env.DB.prepare('SELECT * FROM connect_requests WHERE id = ?').bind(id).first<any>();
  if (!c) throw new HttpError(404, 'Request not found');
  const { space } = await requireSpace(env, user, c.space_id, 'edit');
  const b = await body(req), status = b.status === 'approved' ? 'approved' : b.status === 'rejected' ? 'rejected' : null;
  if (!status) throw new HttpError(400, 'Approve or reject the request');
  await env.DB.prepare('UPDATE connect_requests SET status = ?, response = ?, decided_by = ?, decided_at = ? WHERE id = ?').bind(status, str(b.response, 2000), user.id, now(), id).run();
  await notifyUsers(env, [c.requested_by], { kind: 'connect', title: `${CONNECT_LABEL[c.kind]} request ${status}`, body: str(b.response, 300) || space.name, link: '/portal' });
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- help tickets

on('GET', '/api/items/:id/tickets', async ({ env, user, params: [id] }) => {
  await startupAccess(env, user, id, 'view');
  const { results } = await env.DB.prepare(`SELECT t.*, u.name AS user_name, (SELECT COUNT(*) FROM ticket_replies r WHERE r.ticket_id = t.id) AS replies
    FROM tickets t LEFT JOIN users u ON u.id = t.user_id WHERE t.item_id = ? ORDER BY t.status = 'open' DESC, t.at DESC`).bind(id).all();
  return json({ rows: results });
});
on('POST', '/api/items/:id/tickets', async ({ env, req, user, params: [id] }) => {
  const { item, space } = await startupAccess(env, user, id, 'view');
  const b = await body(req), subject = str(b.subject, 200), text = str(b.body, 5000);
  if (!subject || !text) throw new HttpError(400, 'Give the ticket a subject and a description');
  const tid = uid(), t = now(), kind = b.kind === 'grievance' ? 'grievance' : 'help';
  await env.DB.prepare('INSERT INTO tickets (id,kind,issue_type,item_id,space_id,user_id,email,subject,body,at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(tid, kind, ISSUE_TYPES.includes(b.issue_type) ? b.issue_type : 'other', item.id, space.id, user.id, user.email, subject, text, t, t).run();
  if (!isStaff(user)) {
    await notifyUsers(env, await spaceTeam(env, space.id), { kind: 'ticket', title: `${kind === 'help' ? 'Help ticket' : 'Grievance'} from ${item.title}`, body: subject, link: `/grievances?ticket=${tid}` });
  }
  return json({ id: tid });
});
async function ticketAccess(env: Env, user: User, id: string) {
  const t = await env.DB.prepare('SELECT * FROM tickets WHERE id = ?').bind(id).first<any>();
  if (!t) throw new HttpError(404, 'Ticket not found');
  if (t.item_id) await startupAccess(env, user, t.item_id, 'view');
  else if (!isStaff(user) && t.user_id !== user.id) throw new HttpError(404, 'Ticket not found');
  return t;
}
on('GET', '/api/tickets/:id', async ({ env, user, params: [id] }) => {
  await ticketAccess(env, user, id);
  const [ticket, replies] = await Promise.all([
    env.DB.prepare(`SELECT t.*, COALESCE(u.name, NULLIF(t.name, ''), t.email) AS user_name, a.name AS assignee_name, i.title AS startup FROM tickets t
      LEFT JOIN users u ON u.id = t.user_id LEFT JOIN users a ON a.id = t.assignee_id LEFT JOIN items i ON i.id = t.item_id WHERE t.id = ?`).bind(id).first<any>(),
    env.DB.prepare('SELECT r.*, u.name AS user_name FROM ticket_replies r LEFT JOIN users u ON u.id = r.user_id WHERE r.ticket_id = ? ORDER BY r.at').bind(id).all(),
  ]);
  if (!isStaff(user)) { delete ticket.assignee_id; delete ticket.assignee_name; }
  return json({ ticket, replies: replies.results });
});
on('POST', '/api/tickets/:id/replies', async ({ env, req, user, params: [id] }) => {
  const t = await ticketAccess(env, user, id);
  const text = str((await body(req)).body, 5000);
  if (!text) throw new HttpError(400, 'Write a reply');
  await env.DB.batch([
    env.DB.prepare('INSERT INTO ticket_replies (id,ticket_id,user_id,body,at) VALUES (?,?,?,?,?)').bind(uid(), id, user.id, text, now()),
    env.DB.prepare(`UPDATE tickets SET updated_at = ?${t.status === 'closed' && !isStaff(user) ? ", status = 'open', closed_at = NULL, closed_by = NULL" : ''} WHERE id = ?`).bind(now(), id),
  ]);
  if (isStaff(user) && t.user_id && t.user_id !== user.id) await notifyUsers(env, [t.user_id], { kind: 'ticket', title: `Reply on: ${t.subject}`, body: text.slice(0, 300), link: '/portal' });
  else if (!isStaff(user) && t.assignee_id) await notifyUsers(env, [t.assignee_id], { kind: 'ticket', title: `Reply on: ${t.subject}`, body: text.slice(0, 300), link: `/grievances?ticket=${id}` });
  return json({ ok: true });
});
on('POST', '/api/tickets/:id/status', async ({ env, req, user, params: [id] }) => {
  const t = await ticketAccess(env, user, id);
  const status = (await body(req)).status === 'closed' ? 'closed' : 'open';
  await env.DB.prepare('UPDATE tickets SET status = ?, closed_at = ?, closed_by = ?, updated_at = ? WHERE id = ?').bind(status, status === 'closed' ? now() : null, status === 'closed' ? user.id : null, now(), id).run();
  if (status === 'closed' && t.user_id && t.user_id !== user.id) await notifyUsers(env, [t.user_id], { kind: 'ticket', title: `Ticket closed: ${t.subject}`, link: '/portal' });
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- documents (founder side)

/** Staff see files through the record; the founder sees their startup's documents here, whoever uploaded them. */
on('GET', '/api/items/:id/files', async ({ env, user, params: [id] }) => {
  await startupAccess(env, user, id, 'view');
  const { results } = await env.DB.prepare("SELECT f.id, f.name, f.size, f.type, f.folder, f.at, u.name AS user_name FROM files f LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.owner_kind = 'item' AND f.owner_id = ? ORDER BY f.at DESC").bind(id).all();
  return json({ rows: results });
});

// ---------------------------------------------------------------------------------------------- workspace tabs

on('GET', '/api/spaces/:id/evaluations', async ({ env, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  const { results } = await env.DB.prepare(`SELECT e.id, e.item_id, e.total, e.comment, e.at, i.title AS startup, u.name AS evaluator, g.name AS stage FROM evaluations e
    JOIN items i ON i.id = e.item_id LEFT JOIN users u ON u.id = e.user_id LEFT JOIN stages g ON g.id = e.stage_id WHERE i.space_id = ? ORDER BY e.at DESC LIMIT 2000`).bind(id).all();
  return json({ rows: results });
});

on('GET', '/api/spaces/:id/startup-analytics', async ({ env, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  const [status, months, ms, connects, tickets, funding] = await Promise.all([
    env.DB.prepare('SELECT status, COUNT(*) AS n FROM items WHERE space_id = ? AND archived = 0 GROUP BY status').bind(id).all<any>(),
    env.DB.prepare(`SELECT COALESCE(strftime('%Y-%m', json_extract(data, '$.onboarding_date')), strftime('%Y-%m', created_at / 1000, 'unixepoch', '+330 minutes')) AS month, COUNT(*) AS n
      FROM items WHERE space_id = ? AND archived = 0 GROUP BY month ORDER BY month DESC LIMIT 12`).bind(id).all<any>(),
    env.DB.prepare('SELECT m.status, COUNT(*) AS n FROM milestones m JOIN items i ON i.id = m.item_id WHERE i.space_id = ? AND i.archived = 0 GROUP BY m.status').bind(id).all<any>(),
    env.DB.prepare('SELECT kind, status, COUNT(*) AS n FROM connect_requests WHERE space_id = ? GROUP BY kind, status').bind(id).all<any>(),
    env.DB.prepare('SELECT status, COUNT(*) AS n FROM tickets WHERE space_id = ? GROUP BY status').bind(id).all<any>(),
    // One total per currency: rupees and dollars are never added together.
    env.DB.prepare(`SELECT COALESCE(fu.currency, 'INR') AS currency, COALESCE(SUM(f.amount), 0) AS amount, COUNT(DISTINCT f.item_id) AS startups
      FROM fundings f LEFT JOIN funds fu ON fu.id = f.fund_id WHERE f.space_id = ? AND f.kind = 'recipient' AND f.status != 'rejected' GROUP BY 1 ORDER BY 1`).bind(id).all<any>(),
  ]);
  return json({ status: status.results, months: months.results.reverse(), milestones: ms.results, connects: connects.results, tickets: tickets.results, funding: funding.results });
});

// ---------------------------------------------------------------------------------------------- founder portal

/** The startups the signed-in founder runs, across startup pipelines. */
on('GET', '/api/portal/startups', async ({ env, user }) => {
  const { results } = await env.DB.prepare(`SELECT i.id, i.title, i.status, i.scope_frozen, s.name AS pipeline FROM items i JOIN spaces s ON s.id = i.space_id
    WHERE i.applicant_id = ? AND s.role = 'cohort' AND s.archived = 0 AND i.archived = 0 ORDER BY i.created_at DESC`).bind(user.id).all();
  return json({ rows: results, docTypes: DOC_TYPES });
});
