import { isAdmin, isStaff, requireSpace, requireStaff, User, visibleSpaceIds } from './access';
import { itemWithSpace, linkStatements, loadFields, loadStages, notify } from './api';
import { fill, notifyUsers, spaceTeam } from './comms';
import { cleanData } from './fields';
import { mailConfigured, outboundMail } from './mail';
import { decCursor, encCursor, like, on, pageSize, parse, str } from './router';
import { audit, body, dayLabel, EMAIL_RE, Env, HttpError, istDay, json, now, randomToken, uid } from './util';

/**
 * Application pipelines (SRS 5.2 to 5.5): round quick settings and automated round mails, the bulk actions,
 * evaluator assignment and auto-promotion, the record's tabs, edit requests, meetings, analytics and favourites.
 * A round is a stage of a campaign space; an application is an item with a status beside its round.
 */

export const STATUSES = ['active', 'rejected', 'withdrawn', 'onboarded', 'graduated', 'dropped', 'closed'] as const;
/** Startup pipelines (role cohort) use these instead of the application statuses. */
export const STARTUP_STATUSES = ['active', 'graduated', 'dropped', 'closed'] as const;
export const MAIL_KINDS = ['promotion', 'rejection', 'withdraw', 'edit_access', 'submission', 'onboarding'] as const;
type MailKind = typeof MAIL_KINDS[number];
const DAY = 86_400_000;

// ---------------------------------------------------------------------------------------------- automated round mails

/** Who an application's mail goes to: the space's email field, else the applicant's sign-in address. */
async function applicants(env: Env, space: any, ids: string[]) {
  if (!ids.length) return [];
  const key = parse(space.settings).emailField || 'email';
  const { results } = await env.DB.prepare(`SELECT i.id, i.title, i.data, i.applicant_id, COALESCE(json_extract(i.data, '$.' || ?), u.email) AS email, u.name AS uname
    FROM items i LEFT JOIN users u ON u.id = i.applicant_id WHERE i.id IN (SELECT value FROM json_each(?))`).bind(key, JSON.stringify(ids)).all<any>();
  return results.map(r => { const d = parse(r.data); return { id: r.id, applicant_id: r.applicant_id as string | null, email: String(r.email || '').toLowerCase(), name: d.name || r.uname || r.title, vars: { ...d, title: r.title, name: d.name || r.uname || r.title } }; });
}

/**
 * Sends the round's mail of this kind, when the round has it switched on (SRS 5.2, quick settings).
 * Applicants with an account always get an in-app notification; email goes out only once the mail sender is connected.
 */
export async function roundMail(env: Env, user: User | null, space: any, stageId: string | null, kind: MailKind, ids: string[]) {
  if (!stageId || !ids.length) return 0;
  const stage = (await loadStages(env, space.id)).find(s => s.id === stageId);
  const m = stage?.settings?.mails?.[kind];
  if (!m?.on || !String(m.subject || '').trim() || !String(m.html || '').trim()) return 0;
  const people = await applicants(env, space, ids);
  await notifyUsers(env, people.map(p => p.applicant_id), { kind: 'application', title: fill(m.subject, { title: space.name }, false), body: `${space.name}, ${stage.name}`, link: '/portal' });
  const list = people.filter((p, i, a) => EMAIL_RE.test(p.email) && a.findIndex(x => x.email === p.email) === i);
  // Email leaves only when the sender is connected and outgoing email is switched on; the in-app notice above always goes.
  if (!mailConfigured(env) || !outboundMail(env) || !list.length) return 0;
  const id = uid(), t = now();
  const rows = list.map(p => ({ email: p.email, name: p.name, vars: JSON.stringify(p.vars), token: randomToken(18) }));
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO announcements (id,subject,html,sender,audience,status,created_by,created_at,sent_at,kind) VALUES (?,?,?,?,?,'sending',?,?,?,?)`)
      .bind(id, str(m.subject, 300), String(m.html).slice(0, 200_000), env.MAIL_SENDER || null,
        JSON.stringify({ kind: 'space', id: space.id, label: `${space.name}, ${stage.name}: ${KIND_LABEL[kind].toLowerCase()} mail` }), user?.id ?? null, t, t, `auto:${kind}`),
    env.DB.prepare(`INSERT OR IGNORE INTO announcement_recipients (announcement_id,email,name,vars,token)
      SELECT ?, json_extract(value,'$.email'), json_extract(value,'$.name'), json_extract(value,'$.vars'), json_extract(value,'$.token') FROM json_each(?)`).bind(id, JSON.stringify(rows)),
  ]);
  return rows.length;
}
export const KIND_LABEL: Record<MailKind, string> = { promotion: 'Promotion', rejection: 'Rejection', withdraw: 'Withdrawal', edit_access: 'Edit access', submission: 'Submission', onboarding: 'Onboarding' };

/** The round an application form drops new submissions into: the first round with "Add application" on, else the first round. */
export async function entryStage(env: Env, spaceId: string) {
  const stages = await loadStages(env, spaceId);
  return stages.find(s => s.settings?.add) ?? stages[0];
}

/**
 * Whether this person may apply now (SRS 5.2, quick settings), checked before an application is created. The campaign
 * must be accepting applications and the entry round's dates must be open. Without "Allow multiple applications" a
 * person applies once; with a reapplication waiting period they may apply again that many days after a rejection or
 * withdrawal (or, with multiple applications, after their last application). Returns the entry round.
 */
export async function admission(env: Env, space: any, applicantId: string) {
  if (space.role === 'campaign' && !parse(space.settings).open) throw new HttpError(403, 'Applications for this campaign are closed');
  const stage = await entryStage(env, space.id), st = stage?.settings ?? {};
  const today = istDay();
  if (st.opens && today < st.opens) throw new HttpError(403, `Applications open on ${dayLabel(st.opens)}`);
  if (st.closes && !st.noEnd && today > st.closes) throw new HttpError(403, 'Applications have closed');
  const prev = await env.DB.prepare('SELECT status, created_at, updated_at FROM items WHERE space_id = ? AND applicant_id = ? ORDER BY created_at DESC LIMIT 1').bind(space.id, applicantId).first<any>();
  if (prev) {
    const wait = Math.max(0, Math.floor(Number(st.reapplyDays) || 0));
    if (st.multiApply) {
      if (wait && now() - prev.created_at < wait * DAY) throw new HttpError(409, `You can apply again ${wait} days after your last application`);
    } else {
      const ended = prev.status === 'rejected' || prev.status === 'withdrawn';
      if (!wait || !ended) throw new HttpError(409, 'You have already applied');
      if (now() - prev.updated_at < wait * DAY) throw new HttpError(409, `You can apply again ${wait} days after your last application closed`);
    }
  }
  return stage;
}

/** After a submission: the entry round's submission mail, then Auto move on to the next round if the round asks for it. */
export async function onSubmitted(env: Env, user: User | null, spaceId: string, itemId: string, stageId: string | null) {
  const space = await env.DB.prepare('SELECT * FROM spaces WHERE id = ?').bind(spaceId).first<any>();
  if (!space) return;
  await roundMail(env, user, space, stageId, 'submission', [itemId]);
  const stages = ordered(await loadStages(env, spaceId)), i = stages.findIndex(s => s.id === stageId);
  const next = i >= 0 && stages[i].settings?.autoMove ? stages[i + 1] : null;
  if (next) {
    const t = now();
    await env.DB.batch([
      env.DB.prepare('UPDATE items SET stage_id = ?, updated_at = ? WHERE id = ?').bind(next.id, t, itemId),
      env.DB.prepare('INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)').bind(itemId, null, t, 'stage', JSON.stringify(stages[i].name), JSON.stringify(next.name)),
    ]);
  }
}

// ---------------------------------------------------------------------------------------------- round quick settings

const cleanMail = (m: any) => ({ on: !!m?.on, subject: str(m?.subject, 300), html: String(m?.html ?? '').slice(0, 200_000), design: m?.design && typeof m.design === 'object' ? m.design : undefined });

on('PATCH', '/api/stages/:id/settings', async ({ env, req, user, params: [id] }) => {
  const st = await env.DB.prepare('SELECT * FROM stages WHERE id = ?').bind(id).first<any>();
  if (!st) throw new HttpError(404, 'Round not found');
  await requireSpace(env, user, st.space_id, 'manage');
  const b = await body(req), cur = parse(st.settings);
  const next = { ...cur };
  if ('add' in b) next.add = !!b.add;
  if ('autoPromote' in b) next.autoPromote = !!b.autoPromote;
  if ('autoMove' in b) next.autoMove = !!b.autoMove;
  if ('multiApply' in b) next.multiApply = !!b.multiApply;
  if ('noEnd' in b) next.noEnd = !!b.noEnd;
  if ('reapplyDays' in b) next.reapplyDays = Math.min(3650, Math.max(0, Math.floor(Number(b.reapplyDays) || 0)));
  for (const k of ['opens', 'closes'] as const) if (k in b) {
    const v = str(b[k], 10);
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new HttpError(400, 'Use a date such as 2027-01-31');
    next[k] = v || undefined;
  }
  if (next.opens && next.closes && next.closes < next.opens) throw new HttpError(400, 'The end date is before the start date');
  if (b.mails && typeof b.mails === 'object') {
    next.mails = { ...(cur.mails || {}) };
    for (const k of MAIL_KINDS) if (k in b.mails) next.mails[k] = cleanMail(b.mails[k]);
  }
  await env.DB.prepare('UPDATE stages SET settings = ? WHERE id = ?').bind(JSON.stringify(next), id).run();
  await audit(env, req, user.id, 'stage.settings', st.name, Object.keys(b));
  await notify(env, st.space_id, { t: 'space' });
  return json({ settings: next });
});

// ---------------------------------------------------------------------------------------------- bulk actions

const ordered = (stages: any[]) => stages.filter(s => s.kind !== 'closed');

/**
 * The pipeline's bulk actions (FR-APP-04, 05). Called by POST /api/spaces/:id/bulk for actions it does not handle itself.
 * Every change is written to the application's journey (history).
 */
export async function pipelineBulk(env: Env, req: Request, user: User, space: any, ids: string[], b: any) {
  const t = now(), J = JSON.stringify(ids);
  const scope = 'space_id = ? AND id IN (SELECT value FROM json_each(?))';
  const { results: items } = await env.DB.prepare(`SELECT id, stage_id, status, tags, title, data, applicant_id FROM items WHERE ${scope}`).bind(space.id, J).all<any>();
  const hist = (id: string, field: string, before: unknown, after: unknown) => env.DB.prepare('INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)')
    .bind(id, user.id, t, field, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after));
  const stmts: D1PreparedStatement[] = [];
  let result: Record<string, unknown> = {};

  if (b.action === 'reject' || b.action === 'withdraw' || b.action === 'restore') {
    const status = b.action === 'reject' ? 'rejected' : b.action === 'withdraw' ? 'withdrawn' : 'active';
    const hit = items.filter(i => i.status !== status && (b.action === 'restore' || i.status === 'active'));
    for (const i of hit) stmts.push(hist(i.id, 'status', i.status, status), env.DB.prepare('UPDATE items SET status = ?, updated_at = ? WHERE id = ?').bind(status, t, i.id));
    await env.DB.batch(stmts.length ? stmts : [env.DB.prepare('SELECT 1')]);
    if (b.action !== 'restore') {
      const byStage = groupBy(hit, i => i.stage_id);
      for (const [sid, list] of byStage) await roundMail(env, user, space, sid, b.action === 'reject' ? 'rejection' : 'withdraw', list.map(i => i.id));
    }
    result = { changed: hit.length };
  } else if (b.action === 'next' || b.action === 'demote') {
    const stages = ordered(await loadStages(env, space.id));
    const moves: { id: string; from: string; to: string }[] = [];
    for (const i of items.filter(x => x.status === 'active')) {
      const at = stages.findIndex(s => s.id === i.stage_id);
      const to = stages[b.action === 'next' ? at + 1 : at - 1];
      if (at >= 0 && to) moves.push({ id: i.id, from: i.stage_id, to: to.id });
    }
    for (const m of moves) stmts.push(hist(m.id, 'stage_id', m.from, m.to), env.DB.prepare('UPDATE items SET stage_id = ?, updated_at = ? WHERE id = ?').bind(m.to, t, m.id));
    if (stmts.length) await env.DB.batch(stmts);
    if (b.action === 'next') for (const [sid, list] of groupBy(moves, m => m.to)) await roundMail(env, user, space, sid, 'promotion', list.map(m => m.id));
    result = { changed: moves.length, skipped: ids.length - moves.length };
  } else if (b.action === 'tags') {
    const add = cleanTags(b.add), remove = new Set(cleanTags(b.remove).map(x => x.toLowerCase()));
    for (const i of items) {
      const before: string[] = parse(i.tags) instanceof Array ? parse(i.tags) : [];
      const after = [...new Set([...before.filter(x => !remove.has(x.toLowerCase())), ...add])].slice(0, 30);
      if (JSON.stringify(before) !== JSON.stringify(after)) stmts.push(hist(i.id, 'tags', before, after), env.DB.prepare('UPDATE items SET tags = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(after), t, i.id));
    }
    if (stmts.length) await env.DB.batch(stmts);
    result = { changed: stmts.length / 2 };
  } else if (b.action === 'evaluators') {
    const users = await staffIds(env, b.user_ids);
    if (!users.length && b.mode !== 'replace') throw new HttpError(400, 'Choose at least one evaluator');
    for (const i of items) {
      if (!i.stage_id) continue;
      if (b.mode === 'replace') stmts.push(env.DB.prepare('DELETE FROM evaluators WHERE item_id = ? AND stage_id = ?').bind(i.id, i.stage_id));
      for (const u of users) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO evaluators (item_id,stage_id,user_id,assigned_by,at) VALUES (?,?,?,?,?)').bind(i.id, i.stage_id, u.id, user.id, t));
      stmts.push(hist(i.id, 'evaluators', null, users.map(u => u.name)));
    }
    if (stmts.length) await env.DB.batch(stmts);
    await notifyUsers(env, users.map(u => u.id), { kind: 'evaluation', title: `${items.length} application${items.length === 1 ? '' : 's'} to evaluate`, body: space.name, link: `/campaigns/${space.id}?evaluator=me` });
    result = { changed: items.length };
  } else if (b.action === 'onboard') {
    result = await onboard(env, user, space, items, str(b.target, 40));
  } else if (b.action === 'status' && space.role === 'cohort') {
    const status = str(b.status, 20);
    if (!(STARTUP_STATUSES as readonly string[]).includes(status)) throw new HttpError(400, 'Unknown status');
    for (const i of items.filter(x => x.status !== status)) stmts.push(hist(i.id, 'status', i.status, status), env.DB.prepare('UPDATE items SET status = ?, updated_at = ? WHERE id = ?').bind(status, t, i.id));
    if (stmts.length) await env.DB.batch(stmts);
    result = { changed: stmts.length / 2 };
  } else if ((b.action === 'freeze' || b.action === 'unfreeze') && space.role === 'cohort') {
    const v = b.action === 'freeze' ? 1 : 0;
    await env.DB.batch(items.flatMap(i => [hist(i.id, 'milestone scope', v ? 'open' : 'frozen', v ? 'frozen' : 'open'), env.DB.prepare('UPDATE items SET scope_frozen = ?, updated_at = ? WHERE id = ?').bind(v, t, i.id)]));
    result = { changed: items.length };
  } else if (b.action === 'transfer' && space.role === 'cohort') {
    result = await transfer(env, user, space, items, str(b.target, 40));
  } else throw new HttpError(400, 'Unknown action');

  await audit(env, req, user.id, `pipeline.${b.action}`, space.name, { count: ids.length });
  await notify(env, space.id, { t: 'space' });
  return result;
}

/** Copies accepted applications into a startup pipeline (SRS 5.6): same answers by field key, applicant kept, journey noted on both sides. */
async function onboard(env: Env, user: User, from: any, items: any[], targetId: string) {
  if (!isAdmin(user)) throw new HttpError(403, 'Only admins onboard applications');
  const { space: to } = await requireSpace(env, user, targetId, 'edit');
  if (to.id === from.id) throw new HttpError(400, 'Choose another pipeline');
  const [fields, first] = [await loadFields(env, to.id), (await loadStages(env, to.id))[0]];
  const t = now(), stmts: D1PreparedStatement[] = [];
  const list = items.filter(i => i.status !== 'onboarded' && i.status !== 'withdrawn');
  let seq = (await env.DB.prepare('UPDATE spaces SET seq = seq + ? WHERE id = ? RETURNING seq').bind(list.length, to.id).first<any>())!.seq - list.length;
  // Directory links (the startup's profile) travel with the record; links to other spaces and people do not.
  const keep = fields.filter(f => (f.type !== 'link' || f.options?.target === 'organizations') && f.type !== 'user');
  const today = istDay(t);
  for (const i of list) {
    const nid = uid(), data = cleanData(keep, parse(i.data));
    if (fields.some(f => f.key === 'onboarding_date') && !data.onboarding_date) data.onboarding_date = today;
    stmts.push(
      env.DB.prepare('INSERT INTO items (id,space_id,seq,title,stage_id,data,position,applicant_id,tags,source_item_id,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(nid, to.id, ++seq, i.title, first?.id ?? null, JSON.stringify(data), t, i.applicant_id, i.tags || '[]', i.id, user.id, t, t),
      ...linkStatements(env, keep, nid, data),
      env.DB.prepare('INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)').bind(nid, user.id, t, 'onboarded', JSON.stringify(from.name), JSON.stringify(i.title)),
      env.DB.prepare('INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)').bind(i.id, user.id, t, 'status', JSON.stringify(i.status), JSON.stringify('onboarded')),
      env.DB.prepare("UPDATE items SET status = 'onboarded', updated_at = ? WHERE id = ?").bind(t, i.id),
    );
  }
  if (stmts.length) await env.DB.batch(stmts);
  // The onboarding mail of each application's round, where switched on.
  for (const sid of [...new Set(list.map(i => i.stage_id as string | null))]) await roundMail(env, user, from, sid, 'onboarding', list.filter(i => i.stage_id === sid).map(i => i.id));
  await notify(env, to.id, { t: 'space' });
  return { changed: list.length, skipped: items.length - list.length, target: to.name };
}

/** Moves startups to another startup pipeline (SRS 6, Move): same record, its history, milestones and files go along. */
async function transfer(env: Env, user: User, from: any, items: any[], targetId: string) {
  const { space: to } = await requireSpace(env, user, targetId, 'edit');
  if (to.role !== 'cohort' || to.id === from.id) throw new HttpError(400, 'Choose another startup pipeline');
  const [fields, first] = [await loadFields(env, to.id), (await loadStages(env, to.id))[0]];
  const t = now(), stmts: D1PreparedStatement[] = [];
  let seq = (await env.DB.prepare('UPDATE spaces SET seq = seq + ? WHERE id = ? RETURNING seq').bind(items.length, to.id).first<any>())!.seq - items.length;
  for (const i of items) {
    const data = cleanData(fields, parse(i.data));
    stmts.push(
      env.DB.prepare('UPDATE items SET space_id = ?, seq = ?, stage_id = ?, data = ?, updated_at = ? WHERE id = ?').bind(to.id, ++seq, first?.id ?? null, JSON.stringify(data), t, i.id),
      env.DB.prepare('DELETE FROM links WHERE from_item = ?').bind(i.id),
      ...linkStatements(env, fields, i.id, data),
      env.DB.prepare('INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)').bind(i.id, user.id, t, 'pipeline', JSON.stringify(from.name), JSON.stringify(to.name)),
    );
  }
  if (stmts.length) await env.DB.batch(stmts);
  await notify(env, to.id, { t: 'space' });
  return { changed: items.length, target: to.name };
}

const cleanTags = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map(x => str(x, 40)).filter(Boolean))].slice(0, 20);
async function staffIds(env: Env, v: unknown) {
  const ids = (Array.isArray(v) ? v : []).map(x => str(x, 40)).slice(0, 20);
  if (!ids.length) return [];
  return (await env.DB.prepare("SELECT id, name FROM users WHERE role != 'applicant' AND disabled = 0 AND id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all<any>()).results;
}
function groupBy<T>(list: T[], key: (x: T) => string | null) {
  const m = new Map<string, T[]>();
  for (const x of list) { const k = key(x); if (k) m.set(k, [...(m.get(k) || []), x]); }
  return m;
}

/** Called after each score: when every evaluator assigned to the round has scored, a round with auto-promote moves the application on. */
export async function autoPromote(env: Env, user: User, space: any, item: any) {
  const stages = ordered(await loadStages(env, space.id));
  const at = stages.findIndex(s => s.id === item.stage_id);
  if (at < 0 || !stages[at].settings?.autoPromote || !stages[at + 1]) return false;
  const r = await env.DB.prepare(`SELECT COUNT(*) AS assigned, SUM(EXISTS (SELECT 1 FROM evaluations e WHERE e.item_id = v.item_id AND e.stage_id = v.stage_id AND e.user_id = v.user_id)) AS done
    FROM evaluators v WHERE v.item_id = ? AND v.stage_id = ?`).bind(item.id, item.stage_id).first<any>();
  if (!r?.assigned || r.done < r.assigned) return false;
  const to = stages[at + 1].id, t = now();
  await env.DB.batch([
    env.DB.prepare('UPDATE items SET stage_id = ?, updated_at = ? WHERE id = ? AND stage_id = ?').bind(to, t, item.id, item.stage_id),
    env.DB.prepare('INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)').bind(item.id, null, t, 'stage_id', JSON.stringify(item.stage_id), JSON.stringify(to)),
  ]);
  await roundMail(env, user, space, to, 'promotion', [item.id]);
  return true;
}

// ---------------------------------------------------------------------------------------------- the record's tabs

/** Everything the application record shows beyond its answers (FR-REC-01..05). Evaluations stay staff-only. */
on('GET', '/api/items/:id/pipeline', async ({ env, user, params: [id] }) => {
  const { item, space } = await itemWithSpace(env, user, id, 'view');
  const settings = parse(space.settings), key = settings.emailField || 'email';
  const email = String(parse(item.data)[key] || (item.applicant_id ? (await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(item.applicant_id).first<any>())?.email : '') || '').toLowerCase();
  const [evaluators, comments, files, mails, meetings, requests] = await Promise.all([
    env.DB.prepare(`SELECT v.user_id, v.stage_id, u.name, EXISTS (SELECT 1 FROM evaluations e WHERE e.item_id = v.item_id AND e.stage_id = v.stage_id AND e.user_id = v.user_id) AS done
      FROM evaluators v JOIN users u ON u.id = v.user_id WHERE v.item_id = ? ORDER BY u.name`).bind(id).all(),
    env.DB.prepare(`SELECT c.id, c.body, c.visibility, c.stage_id, c.at, c.user_id, u.name AS user_name, f.id AS file_id, f.name AS file_name FROM comments c
      LEFT JOIN users u ON u.id = c.user_id LEFT JOIN files f ON f.id = c.file_id WHERE c.item_id = ? ${isAdmin(user) ? '' : "AND c.visibility != 'admins'"} ORDER BY c.at DESC LIMIT 200`).bind(id).all(),
    env.DB.prepare("SELECT f.id, f.name, f.size, f.type, f.folder, f.at, u.name AS user_name FROM files f LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.owner_kind = 'item' AND f.owner_id = ? ORDER BY f.at DESC").bind(id).all(),
    email ? env.DB.prepare(`SELECT a.id, a.subject, a.kind, r.status, r.sent_at, r.opened_at, r.clicked_at, r.vars FROM announcement_recipients r JOIN announcements a ON a.id = r.announcement_id
      WHERE r.email = ? ORDER BY COALESCE(r.sent_at, a.created_at) DESC LIMIT 200`).bind(email).all<any>() : Promise.resolve({ results: [] as any[] }),
    env.DB.prepare('SELECT m.*, u.name AS user_name FROM meetings m LEFT JOIN users u ON u.id = m.created_by WHERE m.item_id = ? ORDER BY m.starts_at DESC').bind(id).all(),
    env.DB.prepare('SELECT r.*, u.name AS user_name FROM edit_requests r LEFT JOIN users u ON u.id = r.user_id WHERE r.item_id = ? ORDER BY r.at DESC').bind(id).all(),
  ]);
  return json({
    status: item.status, tags: parse(item.tags), edit_until: item.edit_until, email,
    evaluators: evaluators.results, comments: comments.results, files: files.results, meetings: meetings.results, requests: requests.results,
    mails: mails.results.map(m => ({ ...m, subject: fill(m.subject, parse(m.vars), false), vars: undefined })),
  });
});

on('PUT', '/api/items/:id/evaluators', async ({ env, req, user, params: [id] }) => {
  const { item, space } = await itemWithSpace(env, user, id, 'edit');
  return json(await pipelineBulk(env, req, user, space, [item.id], { action: 'evaluators', mode: 'replace', user_ids: (await body(req)).user_ids }));
});

on('POST', '/api/items/:id/comments', async ({ env, req, user, params: [id] }) => {
  const { item, space } = await itemWithSpace(env, user, id, 'view');
  const b = await body(req), text = str(b.body, 4000);
  const visibility = ['admins', 'staff', 'applicant'].includes(b.visibility) ? b.visibility : 'staff';
  if (visibility === 'admins' && !isAdmin(user)) throw new HttpError(403, 'Only admins can write admin-only comments');
  if (!text && !b.file_id) throw new HttpError(400, 'Write a comment');
  const fileId = b.file_id ? str(b.file_id, 40) : null;
  if (fileId && !(await env.DB.prepare('SELECT 1 FROM files WHERE id = ? AND uploaded_by = ?').bind(fileId, user.id).first())) throw new HttpError(400, 'Attachment not found');
  const cid = uid();
  await env.DB.prepare('INSERT INTO comments (id,item_id,stage_id,user_id,body,visibility,file_id,at) VALUES (?,?,?,?,?,?,?,?)').bind(cid, id, item.stage_id, user.id, text, visibility, fileId, now()).run();
  if (visibility === 'applicant' && item.applicant_id) await notifyUsers(env, [item.applicant_id], { kind: 'application', title: `New message on your application to ${space.name}`, body: text.slice(0, 200), link: '/portal' });
  await notify(env, space.id, { t: 'item', id });
  return json({ id: cid });
});

on('DELETE', '/api/comments/:id', async ({ env, user, params: [id] }) => {
  const c = await env.DB.prepare('SELECT * FROM comments WHERE id = ?').bind(id).first<any>();
  if (!c || (c.user_id !== user.id && !isAdmin(user))) throw new HttpError(404, 'Comment not found');
  await env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(id).run();
  return json({ ok: true });
});

on('POST', '/api/items/:id/meetings', async ({ env, req, user, params: [id] }) => {
  const { item, space } = await itemWithSpace(env, user, id, 'edit');
  const b = await body(req), starts = Number(b.starts_at), link = str(b.link, 500);
  if (!Number.isFinite(starts) || starts < 1e12) throw new HttpError(400, 'Choose a date and time');
  if (link && !/^https:\/\//i.test(link)) throw new HttpError(400, 'The meeting link must start with https://');
  const mid = uid();
  await env.DB.prepare('INSERT INTO meetings (id,item_id,title,starts_at,minutes,link,notes,created_by,at) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(mid, id, str(b.title, 200) || 'Meeting', starts, Math.max(5, Math.min(480, Number(b.minutes) || 30)), link, str(b.notes, 4000), user.id, now()).run();
  if (item.applicant_id && b.share) await notifyUsers(env, [item.applicant_id], { kind: 'meeting', title: `Meeting: ${str(b.title, 200) || 'Meeting'}`, body: `${space.name}`, link: '/portal' });
  await notify(env, space.id, { t: 'item', id });
  return json({ id: mid });
});

on('DELETE', '/api/meetings/:id', async ({ env, user, params: [id] }) => {
  const m = await env.DB.prepare('SELECT item_id FROM meetings WHERE id = ?').bind(id).first<any>();
  if (!m) throw new HttpError(404, 'Meeting not found');
  await itemWithSpace(env, user, m.item_id, 'edit');
  await env.DB.prepare('DELETE FROM meetings WHERE id = ?').bind(id).run();
  return json({ ok: true });
});

/** A pipeline's meetings, soonest first from today, then past ones (Meetings tab). */
on('GET', '/api/spaces/:id/meetings', async ({ env, req, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  const p = new URL(req.url).searchParams, limit = pageSize(p, 50), after = decCursor(p.get('after')), status = p.get('status') || '', t = now() - DAY / 2;
  // The Meetings tab holds the whole list, so it can be sorted and filtered by any column.
  if (p.get('all') === '1') {
    const { results } = await env.DB.prepare(`SELECT m.*, i.title AS item_title, u.name AS user_name FROM meetings m JOIN items i ON i.id = m.item_id LEFT JOIN users u ON u.id = m.created_by
      WHERE i.space_id = ? AND i.archived = 0 ORDER BY m.starts_at DESC, m.id LIMIT 2000`).bind(id).all();
    return json({ rows: results });
  }
  // Upcoming: scheduled and not yet past. A status filter (completed, cancelled, not happened) or "past" reads newest first.
  const past = p.get('when') === 'past' || ['completed', 'cancelled', 'not_happened'].includes(status);
  const where = ['i.space_id = ?', past ? 'm.starts_at < ?' : "m.starts_at >= ? AND m.status = 'scheduled'"], args: unknown[] = [id, ['completed', 'cancelled', 'not_happened'].includes(status) ? 8.64e15 : t];
  if (['completed', 'cancelled', 'not_happened'].includes(status)) { where.push('m.status = ?'); args.push(status); }
  const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM meetings m JOIN items i ON i.id = m.item_id WHERE ${where.join(' AND ')}`).bind(...args).first<any>()).n;
  if (after) { where.push(past ? '(m.starts_at < ? OR (m.starts_at = ? AND m.id > ?))' : '(m.starts_at > ? OR (m.starts_at = ? AND m.id > ?))'); args.push(after[0], after[0], after[1]); }
  const { results } = await env.DB.prepare(`SELECT m.*, i.title AS item_title, u.name AS user_name FROM meetings m JOIN items i ON i.id = m.item_id LEFT JOIN users u ON u.id = m.created_by
    WHERE ${where.join(' AND ')} ORDER BY m.starts_at ${past ? 'DESC' : 'ASC'}, m.id LIMIT ?`).bind(...args, limit + 1).all<any>();
  const rows = results.slice(0, limit), last = rows[rows.length - 1];
  return json({ rows, total, next: results.length > limit ? encCursor([last.starts_at, last.id]) : null });
});

on('PUT', '/api/meetings/:id/status', async ({ env, req, user, params: [id] }) => {
  const m = await env.DB.prepare('SELECT item_id FROM meetings WHERE id = ?').bind(id).first<any>();
  if (!m) throw new HttpError(404, 'Meeting not found');
  await itemWithSpace(env, user, m.item_id, 'edit');
  const status = str((await body(req)).status, 20);
  if (!['scheduled', 'completed', 'cancelled', 'not_happened'].includes(status)) throw new HttpError(400, 'Unknown status');
  await env.DB.prepare('UPDATE meetings SET status = ? WHERE id = ?').bind(status, id).run();
  return json({ ok: true });
});

/** A record as a printable document: a template from Mail templates filled with the application's answers (document builder). */
on('GET', '/api/items/:id/document', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const { item } = await itemWithSpace(env, user, id, 'view');
  const tpl = await env.DB.prepare('SELECT subject, html FROM mail_templates WHERE id = ?').bind(str(new URL(req.url).searchParams.get('template'), 40)).first<any>();
  if (!tpl) throw new HttpError(404, 'Template not found');
  const vars = { ...parse(item.data), title: item.title, date: dayLabel(istDay()) };
  return json({ title: fill(tpl.subject, vars, false), html: fill(tpl.html, vars, true).replace(/\{\{\s*unsubscribe\s*\}\}/gi, '') });
});

// ---------------------------------------------------------------------------------------------- edit requests

on('GET', '/api/spaces/:id/edit-requests', async ({ env, req, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  const status = new URL(req.url).searchParams.get('status') || 'pending';
  const { results } = await env.DB.prepare(`SELECT r.*, i.title AS item_title, u.name AS user_name, u.email AS user_email FROM edit_requests r JOIN items i ON i.id = r.item_id
    LEFT JOIN users u ON u.id = r.user_id WHERE i.space_id = ? ${status === 'all' ? '' : 'AND r.status = ?'} ORDER BY r.at DESC LIMIT 500`).bind(...(status === 'all' ? [id] : [id, status])).all();
  return json({ rows: results });
});

on('POST', '/api/edit-requests/:id', async ({ env, req, user, params: [id] }) => {
  const r = await env.DB.prepare('SELECT * FROM edit_requests WHERE id = ?').bind(id).first<any>();
  if (!r) throw new HttpError(404, 'Request not found');
  const { item, space } = await itemWithSpace(env, user, r.item_id, 'edit');
  if (r.status !== 'pending') throw new HttpError(409, 'This request has already been decided');
  const b = await body(req), approve = b.decision === 'approve', days = Math.max(1, Math.min(30, Number(b.days) || 7)), t = now();
  await env.DB.batch([
    env.DB.prepare('UPDATE edit_requests SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?').bind(approve ? 'approved' : 'declined', user.id, t, id),
    ...(approve ? [
      env.DB.prepare('UPDATE items SET edit_until = ?, updated_at = ? WHERE id = ?').bind(t + days * DAY, t, item.id),
      env.DB.prepare('INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)').bind(item.id, user.id, t, 'edit_access', null, JSON.stringify(`${days} days`)),
    ] : []),
  ]);
  await notifyUsers(env, [r.user_id], { kind: 'application', title: approve ? `You can edit your application to ${space.name} for ${days} days` : `Your request to edit your application to ${space.name} was declined`, link: '/portal' });
  if (approve) await roundMail(env, user, space, item.stage_id, 'edit_access', [item.id]);
  await notify(env, space.id, { t: 'item', id: item.id });
  return json({ ok: true });
});

/** Applicant side: ask to change submitted answers, then edit them while access lasts. */
on('POST', '/api/portal/items/:id/edit-request', async ({ env, req, user, params: [id] }) => {
  const item = await env.DB.prepare('SELECT i.*, s.name AS space_name FROM items i JOIN spaces s ON s.id = i.space_id WHERE i.id = ? AND i.applicant_id = ?').bind(id, user.id).first<any>();
  if (!item) throw new HttpError(404, 'Application not found');
  if (item.status !== 'active') throw new HttpError(409, 'This application can no longer be changed');
  if (await env.DB.prepare("SELECT 1 FROM edit_requests WHERE item_id = ? AND status = 'pending'").bind(id).first()) throw new HttpError(409, 'Your request is already with the team');
  await env.DB.prepare('INSERT INTO edit_requests (id,item_id,user_id,reason,at) VALUES (?,?,?,?,?)').bind(uid(), id, user.id, str((await body(req)).reason, 1000), now()).run();
  await notifyUsers(env, await spaceTeam(env, item.space_id), { kind: 'application', title: `${item.title} asks to edit their application`, body: item.space_name, link: `/campaigns/${item.space_id}?tab=requests` });
  await notify(env, item.space_id, { t: 'item', id });
  return json({ ok: true });
});

on('PATCH', '/api/portal/items/:id', async ({ env, req, user, params: [id] }) => {
  const item = await env.DB.prepare('SELECT * FROM items WHERE id = ? AND applicant_id = ?').bind(id, user.id).first<any>();
  if (!item) throw new HttpError(404, 'Application not found');
  if (!item.edit_until || item.edit_until < now() || item.status !== 'active') throw new HttpError(403, 'Editing is not open for this application');
  const fields = await loadFields(env, item.space_id);
  const patch = cleanData(fields, (await body(req)).data || {}, { publicOnly: true });
  const old = parse(item.data), t = now();
  const changed = Object.keys(patch).filter(k => JSON.stringify(old[k] ?? null) !== JSON.stringify(patch[k] ?? null));
  if (!changed.length) return json({ ok: true });
  await env.DB.batch([
    env.DB.prepare('UPDATE items SET data = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify({ ...old, ...patch }), t, id),
    ...changed.map(k => env.DB.prepare('INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)').bind(id, user.id, t, `data.${k}`, JSON.stringify(old[k] ?? null), JSON.stringify(patch[k] ?? null))),
  ]);
  await notify(env, item.space_id, { t: 'item', id });
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- pipelines list, favourites, analytics

/** Pipeline picker (SRS 5.2): every pipeline the person can see, campaigns, startup pipelines and program trackers,
 *  searchable, by kind and by status, favourites first. A campaign is active while it accepts applications;
 *  any other pipeline is active unless marked inactive in its settings. */
on('GET', '/api/pipelines', async ({ env, req, user }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, q = str(p.get('q'), 80), kind = p.get('kind') ?? 'campaign';
  const status = ({ open: 'active', closed: 'inactive' } as Record<string, string>)[p.get('status') ?? ''] ?? p.get('status');
  const ids = await visibleSpaceIds(env, user);
  const active = "CASE WHEN s.role = 'campaign' THEN COALESCE(json_extract(s.settings,'$.open'),0) = 1 ELSE COALESCE(json_extract(s.settings,'$.inactive'),0) != 1 END";
  const where = ['s.archived = 0', 's.id IN (SELECT value FROM json_each(?))'], args: unknown[] = [JSON.stringify(ids)];
  if (kind === 'campaign') where.push("s.role = 'campaign'");
  else if (kind === 'cohort') where.push("s.role = 'cohort'");
  else if (kind === 'tracker') where.push("s.role NOT IN ('campaign','cohort') AND s.program_id IS NOT NULL");
  else where.push("(s.role IN ('campaign','cohort') OR s.program_id IS NOT NULL)");
  if (q) { where.push("(s.name LIKE ? ESCAPE '\\' OR pr.short LIKE ? ESCAPE '\\' OR pr.name LIKE ? ESCAPE '\\')"); args.push(like(q), like(q), like(q)); }
  if (status === 'active') where.push(`(${active})`);
  if (status === 'inactive') where.push(`NOT (${active})`);
  if (p.get('fav') === '1') where.push('f.user_id IS NOT NULL');
  const { results } = await env.DB.prepare(`SELECT s.id, s.name, s.role, s.program_id, pr.short AS program, (${active}) AS active, COALESCE(json_extract(s.settings,'$.open'),0) AS open,
    f.user_id IS NOT NULL AS favourite, (SELECT COUNT(*) FROM items i WHERE i.space_id = s.id AND i.archived = 0) AS total
    FROM spaces s LEFT JOIN programs pr ON pr.id = s.program_id LEFT JOIN favourites f ON f.space_id = s.id AND f.user_id = ?
    WHERE ${where.join(' AND ')} ORDER BY favourite DESC, s.created_at DESC LIMIT 500`).bind(user.id, ...args).all();
  return json({ rows: results });
});

on('PUT', '/api/pipelines/:id/favourite', async ({ env, req, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  if ((await body(req)).on) await env.DB.prepare('INSERT OR IGNORE INTO favourites (user_id,space_id,at) VALUES (?,?,?)').bind(user.id, id, now()).run();
  else await env.DB.prepare('DELETE FROM favourites WHERE user_id = ? AND space_id = ?').bind(user.id, id).run();
  return json({ ok: true });
});

/** Pipeline analytics: applications by round and status, by day, by marketing source, and evaluation progress. */
on('GET', '/api/spaces/:id/analytics', async ({ env, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  const since = Date.parse(`${istDay(now() - 89 * DAY)}T00:00:00+05:30`);
  const [rounds, daily, visits, evals, tags] = await Promise.all([
    env.DB.prepare('SELECT stage_id, status, COUNT(*) AS n FROM items WHERE space_id = ? AND archived = 0 GROUP BY stage_id, status').bind(id).all(),
    env.DB.prepare("SELECT date(created_at/1000,'unixepoch','+330 minutes') AS day, COUNT(*) AS n FROM items WHERE space_id = ? AND archived = 0 AND created_at >= ? GROUP BY day ORDER BY day").bind(id, since).all(),
    env.DB.prepare('SELECT source, SUM(n) AS n FROM link_visits WHERE space_id = ? GROUP BY source ORDER BY n DESC LIMIT 50').bind(id).all(),
    env.DB.prepare(`SELECT COUNT(*) AS assigned, SUM(EXISTS (SELECT 1 FROM evaluations e WHERE e.item_id = v.item_id AND e.stage_id = v.stage_id AND e.user_id = v.user_id)) AS done
      FROM evaluators v JOIN items i ON i.id = v.item_id AND i.stage_id = v.stage_id WHERE i.space_id = ? AND i.status = 'active' AND i.archived = 0`).bind(id).first(),
    env.DB.prepare("SELECT j.value AS tag, COUNT(*) AS n FROM items i, json_each(i.tags) j WHERE i.space_id = ? AND i.archived = 0 GROUP BY j.value ORDER BY n DESC LIMIT 30").bind(id).all(),
  ]);
  return json({ rounds: rounds.results, daily: daily.results, visits: visits.results, evaluations: evals, tags: tags.results });
});

/** Counts a visit to an application link; ?ref= names the marketing source. */
export async function logVisit(env: Env, spaceId: string | null, ref: string | null) {
  if (!spaceId) return;
  const source = (ref || 'direct').toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 40) || 'direct';
  await env.DB.prepare('INSERT INTO link_visits (space_id,source,day,n) VALUES (?,?,?,1) ON CONFLICT (space_id,source,day) DO UPDATE SET n = n + 1')
    .bind(spaceId, source, istDay()).run().catch(() => undefined);
}

// ---------------------------------------------------------------------------------------------- home: actions required

/** What needs the signed-in person (FR-HOME-01, 02): scores owed, edit requests waiting, tasks due, meetings this week. */
on('GET', '/api/me/actions', async ({ env, user }) => {
  if (!isStaff(user)) return json({ evaluations: [], requests: 0, tasks: [], meetings: [] });
  const ids = JSON.stringify(await visibleSpaceIds(env, user)), t = now();
  const [evaluations, requests, tasks, meetings] = await Promise.all([
    env.DB.prepare(`SELECT i.id, i.title, i.space_id, s.name AS space_name, g.name AS stage_name FROM evaluators v JOIN items i ON i.id = v.item_id AND i.stage_id = v.stage_id
      JOIN spaces s ON s.id = i.space_id LEFT JOIN stages g ON g.id = i.stage_id
      WHERE v.user_id = ? AND i.status = 'active' AND i.archived = 0 AND NOT EXISTS (SELECT 1 FROM evaluations e WHERE e.item_id = i.id AND e.stage_id = i.stage_id AND e.user_id = v.user_id)
      ORDER BY v.at LIMIT 50`).bind(user.id).all(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM edit_requests r JOIN items i ON i.id = r.item_id WHERE r.status = 'pending' AND i.space_id IN (SELECT value FROM json_each(?))`).bind(ids).first<any>(),
    env.DB.prepare("SELECT id, title, due_on, priority FROM tasks WHERE assignee_id = ? AND status != 'done' ORDER BY due_on LIMIT 20").bind(user.id).all(),
    env.DB.prepare(`SELECT m.id, m.title, m.starts_at, m.link, i.id AS item_id, i.title AS item_title, i.space_id FROM meetings m JOIN items i ON i.id = m.item_id
      WHERE m.starts_at BETWEEN ? AND ? AND i.space_id IN (SELECT value FROM json_each(?)) ORDER BY m.starts_at LIMIT 20`).bind(t - DAY / 24, t + 7 * DAY, ids).all(),
  ]);
  return json({ evaluations: evaluations.results, requests: requests?.n ?? 0, tasks: tasks.results, meetings: meetings.results });
});
