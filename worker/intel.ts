import { isAdmin, requireAdmin, requireStaff, User } from './access';
import { savedSearchAlerts } from './account';
import { notifyUsers } from './comms';
import { on, parse, str } from './router';
import { audit, body, Env, HttpError, json, now, uid } from './util';

// Directory intelligence (feature wave 3): lists and sourcing boards, follows and visits, notes, relationship pipelines,
// funding rounds and currency, compare, sectors, membership, and data, coverage and research requests.

const q = (env: Env, sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a);
const J = (v: unknown) => JSON.stringify(v);
const MAX_LIST = 1000;
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'SGD', 'AED', 'JPY'];
export const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);   // India date
const isDay = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const https = (v: unknown) => { const s = str(v, 500); if (!s) return ''; if (!/^https:\/\/[^\s]+$/i.test(s)) throw new HttpError(400, 'Links must start with https://'); return s; };
const paise = (v: unknown) => { if (v === null || v === '' || v === undefined) return null; const n = Math.round(Number(v) * 100); if (!Number.isFinite(n) || n < 0) throw new HttpError(400, 'Enter a valid amount'); return n; };
const orgExists = async (env: Env, id: string) => { if (!(await q(env, 'SELECT 1 FROM organizations WHERE id = ? AND archived = 0', id).first())) throw new HttpError(404, 'Organization not found'); };
const userOf = (env: Env, personId: string | null) => personId ? q(env, 'SELECT user_id FROM people WHERE id = ?', personId).first<any>().then(r => r?.user_id ?? null) : Promise.resolve(null);
const STATUS = (t: string) => `CASE WHEN m.cancelled = 1 THEN 'cancelled' WHEN m.starts_on > '${t}' THEN 'upcoming' WHEN m.ends_on >= '${t}' THEN 'active'
  WHEN date(m.ends_on, '+' || p.grace_days || ' days') >= '${t}' THEN 'grace' ELSE 'expired' END`;

// ================================================================================================ mandates (rules)

type Mandate = { kinds?: string[]; sectors?: string[]; places?: string[]; stages?: string[]; tech?: string[]; member?: boolean };
const words = (v: unknown, max = 20) => [...new Set((Array.isArray(v) ? v : []).map(x => str(x, 80).toLowerCase()).filter(Boolean))].slice(0, max);
function cleanRule(v: any): { mandates: Mandate[] } {
  const ms = (Array.isArray(v?.mandates) ? v.mandates : []).slice(0, 5).map((m: any) => {
    const o: Mandate = {};
    for (const k of ['kinds', 'sectors', 'places', 'stages', 'tech'] as const) { const w = words(m?.[k]); if (w.length) o[k] = w; }
    if (m?.member) o.member = true;
    return o;
  }).filter((m: Mandate) => Object.keys(m).length);
  return { mandates: ms };
}
/** SQL for "matches any mandate", over organizations o, startup_profiles st, corporate_profiles cp. */
function ruleSql(rule: { mandates: Mandate[] }): [string, unknown[]] {
  const ors: string[] = [], args: unknown[] = [];
  for (const m of rule.mandates) {
    const and: string[] = [];
    if (m.kinds) {
      const k: string[] = [];
      if (m.kinds.includes('startup')) k.push('st.org_id IS NOT NULL');
      if (m.kinds.includes('corporate')) k.push('cp.org_id IS NOT NULL');
      k.push('o.kind IN (SELECT value FROM json_each(?))'); args.push(J(m.kinds));
      and.push(`(${k.join(' OR ')})`);
    }
    if (m.sectors) { and.push('(LOWER(o.sector) IN (SELECT value FROM json_each(?)) OR LOWER(o.sub_sector) IN (SELECT value FROM json_each(?)))'); args.push(J(m.sectors), J(m.sectors)); }
    if (m.places) { and.push('(LOWER(o.city) IN (SELECT value FROM json_each(?)) OR LOWER(o.state) IN (SELECT value FROM json_each(?)) OR LOWER(o.country) IN (SELECT value FROM json_each(?)))'); args.push(J(m.places), J(m.places), J(m.places)); }
    if (m.stages) { and.push('LOWER(st.funding_stage) IN (SELECT value FROM json_each(?))'); args.push(J(m.stages)); }
    if (m.tech) { and.push("EXISTS (SELECT 1 FROM json_each(COALESCE(st.technology, '[]')) t WHERE LOWER(t.value) IN (SELECT value FROM json_each(?)))"); args.push(J(m.tech)); }
    if (m.member) { and.push(`EXISTS (SELECT 1 FROM memberships m JOIN membership_plans p ON p.id = m.plan_id WHERE m.org_id = o.id AND ${STATUS(today())} IN ('active','grace'))`); }
    if (and.length) ors.push(`(${and.join(' AND ')})`);
  }
  return [ors.length ? `(${ors.join(' OR ')})` : '0', args];
}
const ORG_FROM = 'FROM organizations o LEFT JOIN startup_profiles st ON st.org_id = o.id LEFT JOIN corporate_profiles cp ON cp.org_id = o.id';
const ORG_COLS = `o.id, o.name, o.kind, o.sector, o.city, o.country, o.website, (st.org_id IS NOT NULL) AS is_startup, (cp.org_id IS NOT NULL) AS is_corporate,
  st.funding_stage, COALESCE(cp.partner_status, '') AS partner_status`;

/** Called after an organisation is created or changed: alert sourcing boards it now matches, and tell its followers. */
export async function onOrgSaved(env: Env, orgId: string, actor: User, created: boolean, changes = 0) {
  if (created) await savedSearchAlerts(env, orgId, actor);
  const { results: boards } = await q(env, "SELECT id, name, owner_id, rule FROM org_lists WHERE alert = 1 AND rule != '{}'").all<any>();
  for (const b of boards) {
    const [where, args] = ruleSql(cleanRule(parse(b.rule)));
    const hit = await q(env, `SELECT o.name ${ORG_FROM} WHERE o.id = ? AND o.archived = 0 AND ${where}
      AND NOT EXISTS (SELECT 1 FROM org_list_items i WHERE i.list_id = ? AND i.org_id = o.id) AND NOT EXISTS (SELECT 1 FROM org_list_alerts a WHERE a.list_id = ? AND a.org_id = o.id)`,
      orgId, ...args, b.id, b.id).first<any>();
    if (!hit) continue;
    await q(env, 'INSERT OR IGNORE INTO org_list_alerts (list_id, org_id, at) VALUES (?,?,?)', b.id, orgId, now()).run();
    if (b.owner_id !== actor.id) await notifyUsers(env, [b.owner_id], { kind: 'list.match', title: `New match for ${b.name}`, body: `${hit.name} matches this board's mandate.`, link: `/directory/lists/${b.id}` });
  }
  if (!created && changes) {
    const { results } = await q(env, 'SELECT f.user_id, o.name FROM org_follows f JOIN organizations o ON o.id = f.org_id WHERE f.org_id = ? AND f.user_id != ?', orgId, actor.id).all<any>();
    if (results.length) await notifyUsers(env, results.map(r => r.user_id), { kind: 'org.update', title: `${results[0].name} was updated`, body: `${actor.name} changed ${changes === 1 ? 'a detail' : `${changes} details`}.`, link: `/organizations/${orgId}?tab=activity` });
  }
}

/** Merge support: the duplicates' wave 3 records move to the kept organisation (rows that would clash stay and go with the duplicate). */
export function mergeIntel(env: Env, into: string, fromJson: string): D1PreparedStatement[] {
  const ids = '(SELECT value FROM json_each(?))';
  return [
    ...['org_list_items', 'org_list_alerts', 'org_follows', 'org_visits', 'crm_deals'].map(t => q(env, `UPDATE OR IGNORE ${t} SET org_id = ? WHERE org_id IN ${ids}`, into, fromJson)),
    ...['org_notes', 'org_rounds', 'memberships', 'org_requests'].map(t => q(env, `UPDATE ${t} SET org_id = ? WHERE org_id IN ${ids}`, into, fromJson)),
  ];
}

// ======================================================================================================= lists

async function listFor(env: Env, user: User, id: string, need: 'view' | 'edit' | 'own') {
  const l = await q(env, 'SELECT l.*, u.name AS owner_name FROM org_lists l LEFT JOIN users u ON u.id = l.owner_id WHERE l.id = ?', id).first<any>();
  const mine = l?.owner_id === user.id;
  // Private means private: Nasscom staff are all admins, so no role sees past the owner's choice.
  if (!l || (!mine && l.sharing === 'private')) throw new HttpError(404, 'List not found');
  const canEdit = mine || l.sharing === 'edit';
  if (need === 'edit' && !canEdit) throw new HttpError(403, 'The owner shares this list to view only');
  if (need === 'own' && !mine) throw new HttpError(403, 'Only the owner can change this list');
  return { ...l, rule: cleanRule(parse(l.rule)), mine, can_edit: canEdit };
}
function listValues(b: any, creating: boolean) {
  const out: Record<string, unknown> = {};
  if (creating || 'name' in b) { out.name = str(b.name, 120); if (!out.name) throw new HttpError(400, 'Name the list'); }
  if ('description' in b) out.description = str(b.description, 1000);
  if ('sharing' in b) { if (!['private', 'view', 'edit'].includes(b.sharing)) throw new HttpError(400, 'Choose who can see the list'); out.sharing = b.sharing; }
  if ('rule' in b) out.rule = J(cleanRule(b.rule));
  if ('alert' in b) out.alert = b.alert ? 1 : 0;
  return out;
}

on('GET', '/api/org-lists', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await q(env, `SELECT l.id, l.name, l.description, l.sharing, l.alert, l.rule != '{}' AS board, l.owner_id, u.name AS owner_name, l.updated_at,
    (SELECT COUNT(*) FROM org_list_items i WHERE i.list_id = l.id) AS count, (SELECT COUNT(*) FROM org_list_alerts a WHERE a.list_id = l.id) AS alerts
    FROM org_lists l LEFT JOIN users u ON u.id = l.owner_id WHERE l.owner_id = ? OR l.sharing != 'private' ORDER BY l.owner_id = ? DESC, l.updated_at DESC LIMIT 500`, user.id, user.id).all<any>();
  return json({ rows: results.map(r => ({ ...r, mine: r.owner_id === user.id, can_edit: r.owner_id === user.id || r.sharing === 'edit' })) });
});

on('POST', '/api/org-lists', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req), v = listValues(b, true), id = uid(), t = now();
  const orgs = [...new Set((Array.isArray(b.org_ids) ? b.org_ids : []).map(String))].slice(0, MAX_LIST);
  const cols = ['id', 'owner_id', 'created_at', 'updated_at', ...Object.keys(v)];
  await env.DB.batch([
    q(env, `INSERT INTO org_lists (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, id, user.id, t, t, ...Object.values(v)),
    ...(orgs.length ? [q(env, 'INSERT OR IGNORE INTO org_list_items (list_id, org_id, added_by, added_at) SELECT ?, id, ?, ? FROM organizations WHERE id IN (SELECT value FROM json_each(?))', id, user.id, t, J(orgs))] : []),
  ]);
  return json({ id }, 201);
});

on('GET', '/api/org-lists/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const l = await listFor(env, user, id, 'view');
  const [items, alerts] = await Promise.all([
    q(env, `SELECT ${ORG_COLS}, i.added_at, au.name AS added_by_name, (SELECT COUNT(*) FROM people x WHERE x.organization_id = o.id AND x.archived = 0) AS people_count
      ${ORG_FROM} JOIN org_list_items i ON i.org_id = o.id LEFT JOIN users au ON au.id = i.added_by WHERE i.list_id = ? AND o.archived = 0 ORDER BY o.name_key`, id).all<any>(),
    q(env, 'SELECT a.org_id, a.at, o.name, EXISTS (SELECT 1 FROM org_list_items i WHERE i.list_id = a.list_id AND i.org_id = a.org_id) AS added FROM org_list_alerts a JOIN organizations o ON o.id = a.org_id WHERE a.list_id = ? ORDER BY a.at DESC LIMIT 200', id).all<any>(),
  ]);
  return json({ list: l, rows: items.results, alerts: alerts.results });
});

on('PATCH', '/api/org-lists/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  await listFor(env, user, id, 'own');
  const v = listValues(await body(req), false);
  if (!Object.keys(v).length) return json({ ok: true });
  await q(env, `UPDATE org_lists SET ${Object.keys(v).map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...Object.values(v), now(), id).run();
  return json({ ok: true });
});

on('DELETE', '/api/org-lists/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const l = await listFor(env, user, id, 'own');
  await q(env, 'DELETE FROM org_lists WHERE id = ?', id).run();
  await audit(env, req, user.id, 'list.delete', l.name);
  return json({ ok: true });
});

on('POST', '/api/org-lists/:id/items', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  await listFor(env, user, id, 'edit');
  const b = await body(req);
  const orgs = [...new Set((Array.isArray(b.org_ids) ? b.org_ids : []).map(String))].slice(0, MAX_LIST);
  if (!orgs.length) throw new HttpError(400, 'Choose the organizations to add');
  const have = (await q(env, 'SELECT COUNT(*) AS n FROM org_list_items WHERE list_id = ?', id).first<any>()).n as number;
  const fresh = (await q(env, 'SELECT COUNT(*) AS n FROM organizations WHERE id IN (SELECT value FROM json_each(?)) AND id NOT IN (SELECT org_id FROM org_list_items WHERE list_id = ?)', J(orgs), id).first<any>()).n as number;
  if (have + fresh > MAX_LIST) throw new HttpError(400, `A list holds up to ${MAX_LIST.toLocaleString('en-IN')} organizations; this would make ${(have + fresh).toLocaleString('en-IN')}.`);
  const t = now();
  await env.DB.batch([
    q(env, 'INSERT OR IGNORE INTO org_list_items (list_id, org_id, added_by, added_at) SELECT ?, id, ?, ? FROM organizations WHERE id IN (SELECT value FROM json_each(?)) AND archived = 0', id, user.id, t, J(orgs)),
    q(env, 'UPDATE org_lists SET updated_at = ? WHERE id = ?', t, id),
  ]);
  return json({ ok: true, added: fresh });
});

on('DELETE', '/api/org-lists/:id/items/:org', async ({ env, user, params: [id, org] }) => {
  requireStaff(user);
  await listFor(env, user, id, 'edit');
  await env.DB.batch([q(env, 'DELETE FROM org_list_items WHERE list_id = ? AND org_id = ?', id, org), q(env, 'UPDATE org_lists SET updated_at = ? WHERE id = ?', now(), id)]);
  return json({ ok: true });
});

/** Organisations that match the board's mandate and are not on it yet. */
on('GET', '/api/org-lists/:id/matches', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const l = await listFor(env, user, id, 'view');
  if (!l.rule.mandates.length) return json({ rows: [], total: 0 });
  const [where, args] = ruleSql(l.rule);
  const base = `${ORG_FROM} WHERE o.archived = 0 AND o.kind != 'nasscom' AND ${where} AND o.id NOT IN (SELECT org_id FROM org_list_items WHERE list_id = ?)`;
  const [rows, total] = await Promise.all([
    q(env, `SELECT ${ORG_COLS} ${base} ORDER BY o.updated_at DESC LIMIT 200`, ...args, id).all<any>(),
    q(env, `SELECT COUNT(*) AS n ${base}`, ...args, id).first<any>(),
  ]);
  return json({ rows: rows.results, total: total.n });
});

// ============================================================================== profile: follow, visits, notes, rounds

on('GET', '/api/organizations/:id/intel', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  await orgExists(env, id);
  const t = now();
  // A visit is recorded once per half hour per person, so a busy profile does not write on every view.
  await q(env, `INSERT INTO org_visits (org_id, user_id, at) VALUES (?,?,?) ON CONFLICT (org_id, user_id) DO UPDATE SET at = excluded.at, visits = visits + 1 WHERE org_visits.at < excluded.at - 1800000`, id, user.id, t).run();
  const day = today();
  const [follow, followers, visits, lists, mine, notes, rounds, deals, members, requests] = await Promise.all([
    q(env, 'SELECT 1 FROM org_follows WHERE org_id = ? AND user_id = ?', id, user.id).first(),
    q(env, 'SELECT COUNT(*) AS n FROM org_follows WHERE org_id = ?', id).first<any>(),
    q(env, 'SELECT v.user_id, u.name, v.at, v.visits FROM org_visits v JOIN users u ON u.id = v.user_id WHERE v.org_id = ? AND v.user_id != ? AND v.at > ? ORDER BY v.at DESC LIMIT 20', id, user.id, t - 90 * 86400e3).all<any>(),
    q(env, "SELECT l.id, l.name, l.sharing, l.owner_id = ? AS mine FROM org_lists l JOIN org_list_items i ON i.list_id = l.id WHERE i.org_id = ? AND (l.owner_id = ? OR l.sharing != 'private') ORDER BY l.name", user.id, id, user.id).all<any>(),
    q(env, "SELECT l.id, l.name, EXISTS (SELECT 1 FROM org_list_items i WHERE i.list_id = l.id AND i.org_id = ?) AS has FROM org_lists l WHERE l.owner_id = ? OR l.sharing = 'edit' ORDER BY l.updated_at DESC LIMIT 100", id, user.id).all<any>(),
    q(env, 'SELECT n.id, n.body, n.private, n.author_id, u.name AS author_name, n.created_at, n.updated_at FROM org_notes n LEFT JOIN users u ON u.id = n.author_id WHERE n.org_id = ? AND (n.private = 0 OR n.author_id = ?) ORDER BY n.created_at DESC LIMIT 200', id, user.id).all<any>(),
    q(env, 'SELECT * FROM org_rounds WHERE org_id = ? ORDER BY announced_on DESC, created_at DESC', id).all<any>(),
    q(env, 'SELECT d.id, d.pipeline_id, p.name AS pipeline_name, d.stage, d.value, d.next_step, d.next_date, u.name AS owner_name FROM crm_deals d JOIN crm_pipelines p ON p.id = d.pipeline_id LEFT JOIN users u ON u.id = d.owner_id WHERE d.org_id = ? ORDER BY d.updated_at DESC', id).all<any>(),
    q(env, `SELECT m.id, p.name AS plan_name, m.starts_on, m.ends_on, ${STATUS(day)} AS status FROM memberships m JOIN membership_plans p ON p.id = m.plan_id WHERE m.org_id = ? ORDER BY status IN ('active','grace') DESC, m.ends_on DESC`, id).all<any>(),
    q(env, "SELECT COUNT(*) AS n FROM org_requests WHERE org_id = ? AND status IN ('open','in_progress')", id).first<any>(),
  ]);
  return json({ following: !!follow, followers: followers.n, visits: visits.results, lists: lists.results, my_lists: mine.results, notes: notes.results,
    rounds: rounds.results, deals: deals.results, memberships: members.results, open_requests: requests.n });
});

on('POST', '/api/organizations/:id/follow', async ({ env, user, params: [id] }) => {
  requireStaff(user); await orgExists(env, id);
  await q(env, 'INSERT OR IGNORE INTO org_follows (user_id, org_id, at) VALUES (?,?,?)', user.id, id, now()).run();
  return json({ ok: true });
});
on('DELETE', '/api/organizations/:id/follow', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  await q(env, 'DELETE FROM org_follows WHERE user_id = ? AND org_id = ?', user.id, id).run();
  return json({ ok: true });
});

on('GET', '/api/me/following', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await q(env, `SELECT ${ORG_COLS}, f.at AS followed_at, o.updated_at ${ORG_FROM} JOIN org_follows f ON f.org_id = o.id WHERE f.user_id = ? AND o.archived = 0 ORDER BY o.updated_at DESC LIMIT 500`, user.id).all<any>();
  return json({ rows: results });
});

on('POST', '/api/organizations/:id/notes', async ({ env, req, user, params: [id] }) => {
  requireStaff(user); await orgExists(env, id);
  const b = await body(req), text = str(b.body, 8000);
  if (!text) throw new HttpError(400, 'Write the note');
  const nid = uid(), t = now();
  await q(env, 'INSERT INTO org_notes (id, org_id, author_id, body, private, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', nid, id, user.id, text, b.private ? 1 : 0, t, t).run();
  return json({ id: nid }, 201);
});
async function ownNote(env: Env, user: User, id: string, del = false) {
  const n = await q(env, 'SELECT * FROM org_notes WHERE id = ?', id).first<any>();
  if (!n || (n.private && n.author_id !== user.id)) throw new HttpError(404, 'Note not found');
  if (n.author_id !== user.id && !(del && isAdmin(user))) throw new HttpError(403, 'Only the author can change this note');
  return n;
}
on('PATCH', '/api/org-notes/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user); await ownNote(env, user, id);
  const b = await body(req), sets: string[] = [], args: unknown[] = [];
  if ('body' in b) { const text = str(b.body, 8000); if (!text) throw new HttpError(400, 'Write the note'); sets.push('body = ?'); args.push(text); }
  if ('private' in b) { sets.push('private = ?'); args.push(b.private ? 1 : 0); }
  if (sets.length) await q(env, `UPDATE org_notes SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...args, now(), id).run();
  return json({ ok: true });
});
on('DELETE', '/api/org-notes/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user); await ownNote(env, user, id, true);
  await q(env, 'DELETE FROM org_notes WHERE id = ?', id).run();
  return json({ ok: true });
});

function roundValues(b: any, creating: boolean) {
  const out: Record<string, unknown> = {};
  if (creating || 'round' in b) { out.round = str(b.round, 80); if (!out.round) throw new HttpError(400, 'Name the round, for example Seed or Series A'); }
  if ('announced_on' in b) {
    if (b.announced_on && !isDay(b.announced_on)) throw new HttpError(400, 'Enter a valid date');
    if (b.announced_on && b.announced_on > today()) throw new HttpError(400, 'A round that has happened cannot be dated in the future');
    out.announced_on = b.announced_on || null;
  }
  for (const k of ['pre_money', 'post_money', 'revenue_ttm'] as const) if (k in b) {
    const n = b[k] === '' || b[k] == null ? null : Number(b[k]);
    if (n !== null && (!Number.isFinite(n) || n < 0)) throw new HttpError(400, 'Enter valid valuation and revenue figures');
    out[k] = n;
  }
  if ('ev_ebitda' in b) { const n = b.ev_ebitda === '' || b.ev_ebitda == null ? null : Number(b.ev_ebitda); if (n !== null && !Number.isFinite(n)) throw new HttpError(400, 'Enter a valid EV/EBITDA'); out.ev_ebitda = n; }
  if ('lead_investors' in b) out.lead_investors = str(b.lead_investors, 500);
  if ('facilitators' in b) out.facilitators = str(b.facilitators, 500);
  if ('is_grant' in b) out.is_grant = b.is_grant ? 1 : 0;
  if ('file_id' in b) out.file_id = b.file_id ? str(b.file_id, 60) : null;
  if ('amount' in b) { const n = b.amount === '' || b.amount == null ? null : Number(b.amount); if (n !== null && (!Number.isFinite(n) || n < 0)) throw new HttpError(400, 'Enter a valid amount'); out.amount = n; }
  if (creating || 'currency' in b) { const c = str(b.currency || 'INR', 3).toUpperCase(); if (!CURRENCIES.includes(c)) throw new HttpError(400, 'Choose a supported currency'); out.currency = c; }
  if ('estimated' in b) out.estimated = b.estimated ? 1 : 0;
  if ('investors' in b) out.investors = str(b.investors, 1000);
  if ('source_url' in b) out.source_url = https(b.source_url);
  return out;
}
/** Investors on a round who are in the directory: [{ id, lead }], at most 50, never the company itself. */
function investorLinks(env: Env, roundId: string, orgId: string, v: unknown) {
  const seen = new Set<string>();
  return (Array.isArray(v) ? v : []).slice(0, 50).flatMap((x: any) => {
    const inv = str(x?.id, 60);
    if (!inv || inv === orgId || seen.has(inv)) return [];
    seen.add(inv);
    return [q(env, 'INSERT INTO org_round_investors (round_id, investor_id, lead) SELECT ?, id, ? FROM organizations WHERE id = ? AND archived = 0', roundId, x?.lead ? 1 : 0, inv)];
  });
}
on('POST', '/api/organizations/:id/rounds', async ({ env, req, user, params: [id] }) => {
  requireStaff(user); await orgExists(env, id);
  const b = await body(req), v = roundValues(b, true), rid = uid(), t = now();
  const cols = ['id', 'org_id', 'created_by', 'created_at', 'updated_at', ...Object.keys(v)];
  await env.DB.batch([
    q(env, `INSERT INTO org_rounds (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, rid, id, user.id, t, t, ...Object.values(v)),
    ...investorLinks(env, rid, id, b.investor_ids),
    q(env, 'INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)', id, user.id, t, 'funding round', null, J(`${v.round}${v.amount != null ? ` ${v.currency} ${v.amount}` : ''}`)),
  ]);
  await onOrgSaved(env, id, user, false, 1);
  return json({ id: rid }, 201);
});
on('PATCH', '/api/org-rounds/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  if (!(await q(env, 'SELECT 1 FROM org_rounds WHERE id = ?', id).first())) throw new HttpError(404, 'Round not found');
  const b = await body(req), v = roundValues(b, false), r = await q(env, 'SELECT org_id FROM org_rounds WHERE id = ?', id).first<any>();
  await env.DB.batch([
    ...(Object.keys(v).length ? [q(env, `UPDATE org_rounds SET ${Object.keys(v).map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...Object.values(v), now(), id)] : []),
    ...('investor_ids' in b ? [q(env, 'DELETE FROM org_round_investors WHERE round_id = ?', id), ...investorLinks(env, id, r.org_id, b.investor_ids)] : []),
  ].concat([q(env, 'SELECT 1')]));
  return json({ ok: true });
});
on('DELETE', '/api/org-rounds/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const r = await q(env, 'SELECT * FROM org_rounds WHERE id = ?', id).first<any>();
  if (!r) throw new HttpError(404, 'Round not found');
  await env.DB.batch([q(env, 'DELETE FROM org_rounds WHERE id = ?', id),
    q(env, 'INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)', r.org_id, user.id, now(), 'funding round', J(r.round), null)]);
  await audit(env, req, user.id, 'round.delete', r.org_id, r.round);
  return json({ ok: true });
});

// ======================================================================================================= currency

on('GET', '/api/directory/fx', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await q(env, 'SELECT f.currency, f.inr, f.as_of, u.name AS updated_by_name FROM fx_rates f LEFT JOIN users u ON u.id = f.updated_by ORDER BY f.currency').all<any>();
  return json({ rates: results, currencies: CURRENCIES });
});
on('PUT', '/api/directory/fx', async ({ env, req, user }) => {
  requireAdmin(user);
  const b = await body(req), t = now(), ops: D1PreparedStatement[] = [];
  for (const r of Array.isArray(b.rates) ? b.rates : []) {
    const c = str(r.currency, 3).toUpperCase();
    if (!CURRENCIES.includes(c) || c === 'INR') continue;
    if (r.inr === '' || r.inr == null) { ops.push(q(env, 'DELETE FROM fx_rates WHERE currency = ?', c)); continue; }
    const n = Number(r.inr);
    if (!Number.isFinite(n) || n <= 0) throw new HttpError(400, `Enter a positive rate for ${c}`);
    if (!isDay(r.as_of)) throw new HttpError(400, `Enter the date the ${c} rate is from`);
    ops.push(q(env, 'INSERT INTO fx_rates (currency, inr, as_of, updated_by, updated_at) VALUES (?,?,?,?,?) ON CONFLICT (currency) DO UPDATE SET inr = excluded.inr, as_of = excluded.as_of, updated_by = excluded.updated_by, updated_at = excluded.updated_at', c, n, r.as_of, user.id, t));
  }
  if (ops.length) await env.DB.batch(ops);
  await audit(env, req, user.id, 'fx.update', '', b.rates);
  return json({ ok: true });
});
/** Rupee value of a round amount, or null when no rate is set for its currency. */
const INR = (alias = 'r') => `CASE WHEN ${alias}.currency = 'INR' THEN ${alias}.amount ELSE ${alias}.amount * (SELECT inr FROM fx_rates WHERE currency = ${alias}.currency) END`;

// ==================================================================================================== pipelines

const stagesOf = (v: unknown) => {
  const s = [...new Set((Array.isArray(v) ? v : []).map(x => str(x, 60)).filter(Boolean))].slice(0, 15);
  if (s.length < 2) throw new HttpError(400, 'A pipeline needs at least two stages');
  return s;
};
on('GET', '/api/crm/pipelines', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await q(env, `SELECT p.*, (SELECT COUNT(*) FROM crm_deals d WHERE d.pipeline_id = p.id) AS deals, (SELECT SUM(value) FROM crm_deals d WHERE d.pipeline_id = p.id) AS value
    FROM crm_pipelines p ORDER BY p.is_default DESC, p.name`).all<any>();
  return json({ rows: results.map(r => ({ ...r, stages: parse(r.stages) })) });
});
on('POST', '/api/crm/pipelines', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req), name = str(b.name, 80);
  if (!name) throw new HttpError(400, 'Name the pipeline');
  const id = uid(), t = now(), first = !(await q(env, 'SELECT 1 FROM crm_pipelines LIMIT 1').first());
  await env.DB.batch([
    ...(b.is_default && !first ? [q(env, 'UPDATE crm_pipelines SET is_default = 0')] : []),
    q(env, 'INSERT INTO crm_pipelines (id, name, stages, is_default, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', id, name, J(stagesOf(b.stages)), b.is_default || first ? 1 : 0, user.id, t, t),
  ]);
  return json({ id }, 201);
});
on('PATCH', '/api/crm/pipelines/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const p = await q(env, 'SELECT * FROM crm_pipelines WHERE id = ?', id).first<any>();
  if (!p) throw new HttpError(404, 'Pipeline not found');
  const b = await body(req), sets: string[] = [], args: unknown[] = [], ops: D1PreparedStatement[] = [];
  if ('name' in b) { const n = str(b.name, 80); if (!n) throw new HttpError(400, 'Name the pipeline'); sets.push('name = ?'); args.push(n); }
  if ('stages' in b) {
    const s = stagesOf(b.stages), old: string[] = parse(p.stages);
    // A renamed stage keeps its position: deals follow the rename. A removed stage must be empty.
    const renames = (b.renames && typeof b.renames === 'object') ? b.renames as Record<string, string> : {};
    for (const [from, to] of Object.entries(renames)) if (old.includes(from) && s.includes(String(to))) ops.push(q(env, 'UPDATE crm_deals SET stage = ? WHERE pipeline_id = ? AND stage = ?', String(to), id, from));
    const gone = old.filter(x => !s.includes(x) && !Object.hasOwn(renames, x));
    if (gone.length) {
      const n = (await q(env, 'SELECT COUNT(*) AS n FROM crm_deals WHERE pipeline_id = ? AND stage IN (SELECT value FROM json_each(?))', id, J(gone)).first<any>()).n;
      if (n) throw new HttpError(409, `Move the ${n} organisations out of ${gone.join(', ')} before removing ${gone.length > 1 ? 'those stages' : 'that stage'}.`);
    }
    sets.push('stages = ?'); args.push(J(s));
  }
  if (b.is_default) { ops.unshift(q(env, 'UPDATE crm_pipelines SET is_default = 0')); sets.push('is_default = 1'); }
  await env.DB.batch([...ops.filter(o => o), ...(sets.length ? [q(env, `UPDATE crm_pipelines SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...args, now(), id)] : [])]);
  return json({ ok: true });
});
on('DELETE', '/api/crm/pipelines/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const p = await q(env, 'SELECT * FROM crm_pipelines WHERE id = ?', id).first<any>();
  if (!p) throw new HttpError(404, 'Pipeline not found');
  if (p.is_default) throw new HttpError(409, 'Make another pipeline the default before deleting this one');
  await q(env, 'DELETE FROM crm_pipelines WHERE id = ?', id).run();
  await audit(env, req, user.id, 'pipeline.delete', p.name);
  return json({ ok: true });
});
on('GET', '/api/crm/pipelines/:id/deals', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const { results } = await q(env, `SELECT d.*, o.name AS org_name, o.sector, o.city, u.name AS owner_name ${'FROM crm_deals d JOIN organizations o ON o.id = d.org_id LEFT JOIN users u ON u.id = d.owner_id'}
    WHERE d.pipeline_id = ? AND o.archived = 0 ORDER BY d.updated_at DESC LIMIT 2000`, id).all<any>();
  return json({ rows: results });
});
async function dealValues(env: Env, b: any, stages: string[]) {
  const out: Record<string, unknown> = {};
  if ('stage' in b) { if (!stages.includes(b.stage)) throw new HttpError(400, 'Choose a stage of this pipeline'); out.stage = b.stage; }
  if ('owner_id' in b) {
    if (b.owner_id && !(await q(env, "SELECT 1 FROM users WHERE id = ? AND role != 'applicant'", b.owner_id).first())) throw new HttpError(400, 'Choose a staff member as owner');
    out.owner_id = b.owner_id || null;
  }
  if ('value' in b) out.value = paise(b.value);
  if ('next_step' in b) out.next_step = str(b.next_step, 300);
  if ('next_date' in b) { if (b.next_date && !isDay(b.next_date)) throw new HttpError(400, 'Enter a valid date'); out.next_date = b.next_date || null; }
  if ('notes' in b) out.notes = str(b.notes, 4000);
  return out;
}
on('POST', '/api/crm/deals', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req);
  const p = await q(env, 'SELECT * FROM crm_pipelines WHERE id = ?', str(b.pipeline_id, 60)).first<any>();
  if (!p) throw new HttpError(400, 'Choose a pipeline');
  await orgExists(env, str(b.org_id, 60));
  const stages: string[] = parse(p.stages);
  const v = await dealValues(env, { stage: stages[0], owner_id: user.id, ...b }, stages), id = uid(), t = now();
  const cols = ['id', 'pipeline_id', 'org_id', 'created_by', 'created_at', 'updated_at', ...Object.keys(v)];
  const r = await q(env, `INSERT OR IGNORE INTO crm_deals (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, id, p.id, b.org_id, user.id, t, t, ...Object.values(v)).run();
  if (!r.meta.changes) throw new HttpError(409, `This organization is already in ${p.name}`);
  return json({ id }, 201);
});
on('PATCH', '/api/crm/deals/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const d = await q(env, 'SELECT d.*, p.stages FROM crm_deals d JOIN crm_pipelines p ON p.id = d.pipeline_id WHERE d.id = ?', id).first<any>();
  if (!d) throw new HttpError(404, 'Not found in the pipeline');
  const v = await dealValues(env, await body(req), parse(d.stages));
  if (Object.keys(v).length) await q(env, `UPDATE crm_deals SET ${Object.keys(v).map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...Object.values(v), now(), id).run();
  if (v.stage && v.stage !== d.stage) await q(env, 'INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)', d.org_id, user.id, now(), 'pipeline stage', J(d.stage), J(v.stage)).run();
  return json({ ok: true });
});
on('DELETE', '/api/crm/deals/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  await q(env, 'DELETE FROM crm_deals WHERE id = ?', id).run();
  return json({ ok: true });
});

// ====================================================================================================== compare

on('GET', '/api/directory/compare', async ({ env, req, user }) => {
  requireStaff(user);
  const ids = [...new Set((new URL(req.url).searchParams.get('ids') || '').split(',').map(s => s.trim()).filter(Boolean))].slice(0, 10);
  if (!ids.length) return json({ rows: [] });
  const day = today();
  const { results } = await q(env, `SELECT o.id, o.name, o.kind, o.sector, o.sub_sector, o.city, o.country, (st.org_id IS NOT NULL) AS is_startup, (cp.org_id IS NOT NULL) AS is_corporate,
      st.founded_year, st.funding_stage, st.employees, st.annual_revenue, st.dpiit, st.technology, cp.partner_status, t.name AS team_name,
      (SELECT COUNT(*) FROM people x WHERE x.organization_id = o.id AND x.archived = 0) AS people_count,
      (SELECT COUNT(*) FROM org_rounds r WHERE r.org_id = o.id) AS rounds,
      (SELECT SUM(${INR()}) FROM org_rounds r WHERE r.org_id = o.id) AS funding_inr,
      (SELECT COUNT(*) FROM org_rounds r WHERE r.org_id = o.id AND r.amount IS NOT NULL AND r.currency != 'INR' AND NOT EXISTS (SELECT 1 FROM fx_rates f WHERE f.currency = r.currency)) AS unconverted,
      (SELECT r.round FROM org_rounds r WHERE r.org_id = o.id ORDER BY r.announced_on DESC LIMIT 1) AS last_round,
      (SELECT r.announced_on FROM org_rounds r WHERE r.org_id = o.id ORDER BY r.announced_on DESC LIMIT 1) AS last_round_on,
      (SELECT COUNT(DISTINCT l2.to_item) FROM links l1 JOIN links l2 ON l2.from_item = l1.from_item AND l2.to_item != o.id JOIN organizations o2 ON o2.id = l2.to_item WHERE l1.to_item = o.id) AS engaged,
      (SELECT COUNT(*) FROM links l WHERE l.to_item = o.id) AS records,
      (SELECT st FROM (SELECT ${STATUS(day)} AS st, m.ends_on FROM memberships m JOIN membership_plans p ON p.id = m.plan_id WHERE m.org_id = o.id AND m.cancelled = 0)
        ORDER BY st IN ('active','grace') DESC, ends_on DESC LIMIT 1) AS membership,
      (SELECT COUNT(*) FROM org_follows f WHERE f.org_id = o.id) AS followers
    ${ORG_FROM} LEFT JOIN teams t ON t.id = o.team_id WHERE o.id IN (SELECT value FROM json_each(?)) AND o.archived = 0`, J(ids)).all<any>();
  const order = new Map(ids.map((id, i) => [id, i]));
  return json({ rows: results.sort((a, b) => order.get(a.id)! - order.get(b.id)!).map(r => { const t = parse(r.technology); return { ...r, technology: Array.isArray(t) ? t : [] }; }) });
});

// ====================================================================================================== sectors

const since = (months: number) => months > 0 ? new Date(Date.now() - months * 30.44 * 86400e3).toISOString().slice(0, 10) : '0000-00-00';
on('GET', '/api/directory/sectors', async ({ env, req, user }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, months = Math.max(0, Math.min(120, Number(p.get('months') ?? 12) || 0)), from = since(months);
  const { results } = await q(env, `SELECT o.sector AS sector, COUNT(*) AS orgs, SUM(st.org_id IS NOT NULL) AS startups, SUM(cp.org_id IS NOT NULL) AS corporates,
      (SELECT COUNT(*) FROM org_rounds r JOIN organizations x ON x.id = r.org_id WHERE x.sector = o.sector AND x.archived = 0 AND COALESCE(r.announced_on, '') >= ?) AS rounds,
      (SELECT SUM(${INR()}) FROM org_rounds r JOIN organizations x ON x.id = r.org_id WHERE x.sector = o.sector AND x.archived = 0 AND COALESCE(r.announced_on, '') >= ?) AS funding_inr
    ${ORG_FROM} WHERE o.archived = 0 AND o.kind != 'nasscom' AND o.sector != '' GROUP BY o.sector ORDER BY funding_inr DESC NULLS LAST, orgs DESC LIMIT 300`, from, from).all<any>();
  const unconverted = (await q(env, `SELECT COUNT(*) AS n FROM org_rounds r WHERE r.amount IS NOT NULL AND r.currency != 'INR' AND COALESCE(r.announced_on, '') >= ? AND NOT EXISTS (SELECT 1 FROM fx_rates f WHERE f.currency = r.currency)`, from).first<any>()).n;
  const blank = (await q(env, "SELECT COUNT(*) AS n FROM organizations WHERE archived = 0 AND kind != 'nasscom' AND sector = ''").first<any>()).n;
  return json({ rows: results, from: months ? from : null, unconverted, no_sector: blank });
});

/** One sector across up to three places (city, state or country). */
on('GET', '/api/directory/sectors/places', async ({ env, req, user }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, sector = str(p.get('sector'), 120);
  const places = (p.get('places') || '').split(',').map(s => str(s, 80)).filter(Boolean).slice(0, 3);
  const months = Math.max(0, Math.min(120, Number(p.get('months') ?? 12) || 0)), from = since(months);
  if (!sector || !places.length) return json({ rows: [] });
  const rows = await Promise.all(places.map(async place => {
    const at = 'o.archived = 0 AND o.sector = ? AND (LOWER(o.city) = LOWER(?) OR LOWER(o.state) = LOWER(?) OR LOWER(o.country) = LOWER(?))';
    const [c, f] = await Promise.all([
      q(env, `SELECT COUNT(*) AS orgs, SUM(st.org_id IS NOT NULL) AS startups ${ORG_FROM} WHERE ${at}`, sector, place, place, place).first<any>(),
      q(env, `SELECT COUNT(*) AS rounds, SUM(${INR()}) AS funding_inr FROM org_rounds r JOIN organizations o ON o.id = r.org_id WHERE ${at} AND COALESCE(r.announced_on, '') >= ?`, sector, place, place, place, from).first<any>(),
    ]);
    return { place, orgs: c.orgs, startups: c.startups ?? 0, rounds: f.rounds, funding_inr: f.funding_inr };
  }));
  return json({ rows });
});

on('GET', '/api/directory/places', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await q(env, `SELECT place, SUM(n) AS n FROM (SELECT city AS place, COUNT(*) AS n FROM organizations WHERE archived = 0 AND city != '' GROUP BY city
    UNION ALL SELECT country, COUNT(*) FROM organizations WHERE archived = 0 AND country != '' GROUP BY country) GROUP BY place ORDER BY n DESC LIMIT 300`).all<any>();
  return json({ rows: results });
});

// ==================================================================================================== membership

on('GET', '/api/membership/plans', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await q(env, `SELECT p.*, (SELECT COUNT(*) FROM memberships m WHERE m.plan_id = p.id) AS used FROM membership_plans p ORDER BY p.active DESC, p.name`).all<any>();
  return json({ rows: results });
});
function planValues(b: any, creating: boolean) {
  const out: Record<string, unknown> = {};
  if (creating || 'name' in b) { out.name = str(b.name, 80); if (!out.name) throw new HttpError(400, 'Name the plan'); }
  if (creating || 'months' in b) { const n = Number(b.months ?? 12); if (!Number.isInteger(n) || n < 1 || n > 120) throw new HttpError(400, 'Length must be 1 to 120 months'); out.months = n; }
  if (creating || 'grace_days' in b) { const n = Number(b.grace_days ?? 30); if (!Number.isInteger(n) || n < 0 || n > 365) throw new HttpError(400, 'Grace period must be 0 to 365 days'); out.grace_days = n; }
  if ('fee' in b) out.fee = paise(b.fee) ?? 0;
  if ('description' in b) out.description = str(b.description, 1000);
  if ('active' in b) out.active = b.active ? 1 : 0;
  return out;
}
on('POST', '/api/membership/plans', async ({ env, req, user }) => {
  requireAdmin(user);
  const v = planValues(await body(req), true), id = uid();
  const cols = ['id', 'created_at', ...Object.keys(v)];
  const r = await q(env, `INSERT OR IGNORE INTO membership_plans (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, id, now(), ...Object.values(v)).run();
  if (!r.meta.changes) throw new HttpError(409, 'A plan with this name already exists');
  return json({ id }, 201);
});
on('PATCH', '/api/membership/plans/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const v = planValues(await body(req), false);
  if (Object.keys(v).length) {
    const r = await q(env, `UPDATE OR IGNORE membership_plans SET ${Object.keys(v).map(k => `${k} = ?`).join(', ')} WHERE id = ?`, ...Object.values(v), id).run();
    if (!r.meta.changes) throw new HttpError(409, 'Another plan has this name, or the plan no longer exists');
  }
  return json({ ok: true });
});

const MEMBER_LIST = (t: string) => `SELECT m.id, m.org_id, o.name AS org_name, o.sector, m.plan_id, p.name AS plan_name, p.grace_days, m.starts_on, m.ends_on, m.renewed_from, m.cancelled, m.notes, m.updated_at,
  ${STATUS(t)} AS status, EXISTS (SELECT 1 FROM memberships n WHERE n.renewed_from = m.id) AS renewed
  FROM memberships m JOIN membership_plans p ON p.id = m.plan_id JOIN organizations o ON o.id = m.org_id`;
on('GET', '/api/memberships', async ({ env, req, user }) => {
  requireStaff(user);
  const t = today(), p = new URL(req.url).searchParams;
  // One row per organisation: the running membership if there is one (a renewal waits its turn), else the latest.
  const { results } = await q(env, `SELECT * FROM (SELECT x.*, ROW_NUMBER() OVER (PARTITION BY x.org_id ORDER BY x.status IN ('active','grace') DESC, x.ends_on DESC) AS rn
    FROM (${MEMBER_LIST(t)} WHERE o.archived = 0 AND m.cancelled = 0) x) WHERE rn = 1 ORDER BY org_name LIMIT 5000`).all<any>();
  const from = isDay(p.get('from')) ? p.get('from')! : `${t.slice(0, 4)}-01-01`, to = isDay(p.get('to')) ? p.get('to')! : t;
  const report = await q(env, `SELECT
      SUM(m.renewed_from IS NULL AND m.starts_on BETWEEN ?1 AND ?2) AS joined,
      SUM(m.renewed_from IS NOT NULL AND m.starts_on BETWEEN ?1 AND ?2) AS renewed,
      SUM(date(m.ends_on, '+' || p.grace_days || ' days') BETWEEN ?1 AND ?2 AND date(m.ends_on, '+' || p.grace_days || ' days') < ?3 AND NOT EXISTS (SELECT 1 FROM memberships n WHERE n.renewed_from = m.id)) AS expired
    FROM memberships m JOIN membership_plans p ON p.id = m.plan_id WHERE m.cancelled = 0`, from, to, t).first<any>();
  return json({ rows: results, report: { from, to, joined: report.joined ?? 0, renewed: report.renewed ?? 0, expired: report.expired ?? 0 } });
});
async function syncMemberFlag(env: Env, orgId: string) {
  await q(env, `UPDATE organizations SET nasscom_member = EXISTS (SELECT 1 FROM memberships m JOIN membership_plans p ON p.id = m.plan_id WHERE m.org_id = ? AND ${STATUS(today())} IN ('active','grace')) WHERE id = ?`, orgId, orgId).run();
}
on('POST', '/api/memberships', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req), org = str(b.org_id, 60);
  await orgExists(env, org);
  const plan = await q(env, 'SELECT * FROM membership_plans WHERE id = ? AND active = 1', str(b.plan_id, 60)).first<any>();
  if (!plan) throw new HttpError(400, 'Choose an active plan');
  const starts = b.starts_on || today();
  if (!isDay(starts)) throw new HttpError(400, 'Enter a valid start date');
  const clash = await q(env, 'SELECT 1 FROM memberships WHERE org_id = ? AND cancelled = 0 AND ends_on >= ?', org, starts).first();
  if (clash) throw new HttpError(409, 'This organization already has a membership running on that date. Renew it instead.');
  const id = uid(), t = now();
  await env.DB.batch([
    q(env, `INSERT INTO memberships (id, org_id, plan_id, starts_on, ends_on, notes, created_by, created_at, updated_at) VALUES (?,?,?,?, date(?, '+' || ? || ' months', '-1 day'),?,?,?,?)`,
      id, org, plan.id, starts, starts, plan.months, str(b.notes, 2000), user.id, t, t),
    q(env, 'INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)', org, user.id, t, 'membership', null, J(`${plan.name} from ${starts}`)),
    ...(b.request_id ? [q(env, "UPDATE org_requests SET status = 'done', resolution = ?, resolved_at = ?, updated_at = ? WHERE id = ? AND kind = 'membership'", `Membership on ${plan.name} from ${starts}`, t, t, str(b.request_id, 60))] : []),
  ]);
  await syncMemberFlag(env, org);
  return json({ id }, 201);
});
on('POST', '/api/memberships/:id/renew', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const m = await q(env, 'SELECT * FROM memberships WHERE id = ? AND cancelled = 0', id).first<any>();
  if (!m) throw new HttpError(404, 'Membership not found');
  if (await q(env, 'SELECT 1 FROM memberships WHERE renewed_from = ? AND cancelled = 0', id).first()) throw new HttpError(409, 'This membership has already been renewed');
  const b = await body(req);
  const plan = await q(env, 'SELECT * FROM membership_plans WHERE id = ? AND active = 1', str(b.plan_id || m.plan_id, 60)).first<any>();
  if (!plan) throw new HttpError(400, 'Choose an active plan');
  const nid = uid(), t = now();
  // A renewal runs on from the day after the previous end, so the record has no gap.
  await env.DB.batch([
    q(env, `INSERT INTO memberships (id, org_id, plan_id, starts_on, ends_on, renewed_from, created_by, created_at, updated_at)
      VALUES (?,?,?, date(?, '+1 day'), date(?, '+1 day', '+' || ? || ' months', '-1 day'),?,?,?,?)`, nid, m.org_id, plan.id, m.ends_on, m.ends_on, plan.months, id, user.id, t, t),
    q(env, 'INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)', m.org_id, user.id, t, 'membership', null, J(`Renewed on ${plan.name}`)),
  ]);
  await syncMemberFlag(env, m.org_id);
  return json({ id: nid }, 201);
});
on('PATCH', '/api/memberships/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const m = await q(env, 'SELECT * FROM memberships WHERE id = ?', id).first<any>();
  if (!m) throw new HttpError(404, 'Membership not found');
  const b = await body(req), sets: string[] = [], args: unknown[] = [];
  if ('ends_on' in b) { if (!isDay(b.ends_on) || b.ends_on < m.starts_on) throw new HttpError(400, 'The end date must be on or after the start'); sets.push('ends_on = ?'); args.push(b.ends_on); }
  if ('notes' in b) { sets.push('notes = ?'); args.push(str(b.notes, 2000)); }
  if ('cancelled' in b) { sets.push('cancelled = ?'); args.push(b.cancelled ? 1 : 0); }
  if (!sets.length) return json({ ok: true });
  await env.DB.batch([q(env, `UPDATE memberships SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...args, now(), id),
    ...('cancelled' in b ? [q(env, 'INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)', m.org_id, user.id, now(), 'membership', null, J(b.cancelled ? 'Cancelled' : 'Reinstated'))] : [])]);
  await syncMemberFlag(env, m.org_id);
  return json({ ok: true });
});

// ====================================================================================================== requests

const KINDS = ['update', 'edit', 'question', 'research', 'coverage', 'membership'];
/** Organisation fields a suggested edit may change when it is accepted. */
const EDITABLE: Record<string, number> = { name: 300, legal_name: 300, sector: 120, sub_sector: 200, website: 300, linkedin: 300, city: 80, state: 80, country: 80, description: 4000 };
on('GET', '/api/org-requests', async ({ env, req, user }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, where = ['1'], args: unknown[] = [];
  if (p.get('scope') === 'mine') { where.push('(r.requested_by = ? OR r.assigned_to = ?)'); args.push(user.id, user.id); }
  const st = p.get('status'); if (st === 'open') where.push("r.status IN ('open','in_progress')"); else if (st === 'closed') where.push("r.status IN ('done','declined')");
  const k = p.get('kind'); if (k && KINDS.includes(k)) { where.push('r.kind = ?'); args.push(k); }
  const org = p.get('org'); if (org) { where.push('r.org_id = ?'); args.push(org); }
  const [rows, tat] = await Promise.all([
    q(env, `SELECT r.*, o.name AS org_name, ru.name AS requested_by_name, au.name AS assigned_to_name FROM org_requests r LEFT JOIN organizations o ON o.id = r.org_id
      LEFT JOIN users ru ON ru.id = r.requested_by LEFT JOIN users au ON au.id = r.assigned_to WHERE ${where.join(' AND ')} ORDER BY r.status IN ('done','declined'), r.created_at DESC LIMIT 1000`, ...args).all<any>(),
    q(env, "SELECT AVG(resolved_at - created_at) AS ms, COUNT(*) AS n FROM org_requests WHERE kind = 'research' AND status = 'done' AND resolved_at > ?", now() - 180 * 86400e3).first<any>(),
  ]);
  return json({ rows: rows.results, turnaround: { days: tat.n ? Math.round(tat.ms / 86400e3 * 10) / 10 : null, count: tat.n } });
});
on('POST', '/api/org-requests', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req), kind = String(b.kind);
  if (!KINDS.includes(kind)) throw new HttpError(400, 'Choose what kind of request this is');
  const org = b.org_id ? str(b.org_id, 60) : null;
  if (org) await orgExists(env, org);
  if (['update', 'edit', 'question', 'membership'].includes(kind) && !org) throw new HttpError(400, 'Choose the organization');
  const field = kind === 'edit' ? str(b.field, 40) : '';
  if (kind === 'edit' && !Object.hasOwn(EDITABLE, field)) throw new HttpError(400, 'Choose the detail to correct');
  let proposed = str(b.proposed, kind === 'edit' ? EDITABLE[field] ?? 300 : 300);
  if ((field === 'website' || field === 'linkedin') && proposed && !/^https?:\/\//i.test(proposed)) proposed = `https://${proposed.replace(/\s+/g, '')}`;
  const message = str(b.message, 4000);
  if (kind === 'edit' && !proposed) throw new HttpError(400, 'Enter the corrected value');
  if (kind !== 'edit' && kind !== 'membership' && !message) throw new HttpError(400, 'Describe what you need');
  const id = uid(), t = now();
  await q(env, 'INSERT INTO org_requests (id, org_id, kind, field, proposed, message, requested_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', id, org, kind, field, proposed, message, user.id, t, t).run();
  if (org) {
    const o = await q(env, 'SELECT name, spoc_id FROM organizations WHERE id = ?', org).first<any>();
    const spoc = await userOf(env, o?.spoc_id ?? null);
    if (spoc && spoc !== user.id) await notifyUsers(env, [spoc], { kind: 'org.request', title: `${user.name} raised a request on ${o.name}`, body: message || proposed, link: `/directory/requests?open=${id}` });
  }
  return json({ id }, 201);
});
on('PATCH', '/api/org-requests/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const r = await q(env, 'SELECT * FROM org_requests WHERE id = ?', id).first<any>();
  if (!r) throw new HttpError(404, 'Request not found');
  const b = await body(req), sets: string[] = [], args: unknown[] = [], ops: D1PreparedStatement[] = [], t = now();
  if ('assigned_to' in b) {
    if (b.assigned_to && !(await q(env, "SELECT 1 FROM users WHERE id = ? AND role != 'applicant'", b.assigned_to).first())) throw new HttpError(400, 'Assign it to a staff member');
    sets.push('assigned_to = ?'); args.push(b.assigned_to || null);
  }
  if ('resolution' in b) { sets.push('resolution = ?'); args.push(str(b.resolution, 4000)); }
  if ('status' in b) {
    if (!['open', 'in_progress', 'done', 'declined'].includes(b.status)) throw new HttpError(400, 'Choose a status');
    sets.push('status = ?', 'resolved_at = ?'); args.push(b.status, ['done', 'declined'].includes(b.status) ? t : null);
    // Accepting a suggested edit writes the value to the profile, with history, in the same transaction.
    if (b.status === 'done' && b.apply && r.kind === 'edit' && r.org_id && Object.hasOwn(EDITABLE, r.field)) {
      const cur = await q(env, `SELECT ${r.field} AS v FROM organizations WHERE id = ?`, r.org_id).first<any>();
      if (r.field === 'name') throw new HttpError(400, 'Rename the organization on its profile, so duplicates are checked');
      ops.push(q(env, `UPDATE organizations SET ${r.field} = ?, updated_at = ? WHERE id = ?`, r.proposed, t, r.org_id),
        q(env, 'INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)', r.org_id, user.id, t, r.field, J(cur?.v ?? null), J(r.proposed)));
    }
  }
  if (!sets.length) return json({ ok: true });
  await env.DB.batch([q(env, `UPDATE org_requests SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...args, t, id), ...ops]);
  if ('status' in b && b.status !== r.status && r.requested_by !== user.id) {
    const label: Record<string, string> = { open: 'reopened', in_progress: 'being worked on', done: 'done', declined: 'declined' };
    await notifyUsers(env, [r.requested_by], { kind: 'org.request', title: `Your request is ${label[b.status]}`, body: str(b.resolution ?? r.resolution, 300), link: `/directory/requests?open=${id}` });
  }
  return json({ ok: true });
});
