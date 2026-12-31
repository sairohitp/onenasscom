import { isStaff, requireAdmin, requireStaff, User } from './access';
import { nameKey, planRemap } from './dirmove';
import { mergeIntel, onOrgSaved } from './intel';
import { KEEP_DAYS, listTrash, toTrash } from './trash';
import { BLANK, columnFilters, type ColumnFilter, ORG_FROM, orgWhere } from './org-filter';
import { on, parse, str } from './router';
import { audit, body, EMAIL_RE, Env, HttpError, isConflict, json, now, uid, unchanged } from './util';

// Master directory: organisations (supertype) with startup / corporate profiles (overlapping subtypes), people and
// Nasscom teams. Rules: docs/ENGINEERING.md D1 to D11, A1 to A6.

const PAGE = 100, MAX_PAGE = 200;
const KINDS = ['startup', 'corporate', 'investor', 'government', 'academia', 'association', 'nasscom', 'other'];
const RELATIONS = ['', 'subsidiary', 'gcc', 'indian_entity', 'division', 'affiliate'];
const ORG_TEXT: Record<string, number> = { name: 300, legal_name: 300, sector: 120, sub_sector: 200, website: 300, linkedin: 300, city: 80, state: 80, country: 80, description: 4000, notes: 8000 };
const STARTUP_TEXT: Record<string, number> = { business_model: 120, funding_stage: 80, total_funding: 80, last_round: 80, last_round_date: 20, investors: 1000, employees: 40, annual_revenue: 80 };
const CORP_TEXT: Record<string, number> = { global_hq: 120, india_hq: 120, focus: 500, partnership_term: 200 };
const PERSON_TEXT: Record<string, number> = { full_name: 200, designation: 200, phone: 40, phone_alt: 40, linkedin: 300, location: 120, expertise: 500, source: 200, notes: 8000 };

const q = (env: Env, sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a);
const clampLimit = (v: string | null) => Math.min(Math.max(Number(v) || PAGE, 1), MAX_PAGE);
const enc = (v: unknown[]) => btoa(unescape(encodeURIComponent(JSON.stringify(v))));
const dec = (s: string | null): any[] | null => { if (!s) return null; try { const v = JSON.parse(decodeURIComponent(escape(atob(s)))); return Array.isArray(v) ? v : null; } catch { return null; } };
const like = (s: string) => `%${s.toLowerCase().replace(/[%_\\]/g, '\\$&')}%`;
const bool = (v: unknown) => (v === true || v === 1 || v === '1' || /^(true|yes)$/i.test(String(v)) ? 1 : 0);
const url = (v: unknown) => { const s = str(v, 300).replace(/\s+/g, ''); return !s ? '' : /^https?:\/\//i.test(s) ? s : `https://${s}`; };
const tags = (v: unknown) => JSON.stringify([...new Set((Array.isArray(v) ? v : String(v ?? '').split(/[,;]/)).map(x => str(x, 60)).filter(Boolean))].slice(0, 30));

/** Optimistic lock (D9): the client sends the updated_at it last saw in If-Match. */
const ifMatch = (req: Request) => { const v = req.headers.get('if-match'); return v ? Number(v.replace(/"/g, '')) : null; };

async function teamId(env: Env, v: unknown) {
  const s = str(v, 80);
  if (!s) return null;
  return (await q(env, 'SELECT id FROM teams WHERE id = ? OR name = ? COLLATE NOCASE', s, s).first<any>())?.id ?? null;
}
async function personRef(env: Env, v: unknown) {
  const s = str(v, 200);
  if (!s) return null;
  const hit = await q(env, "SELECT p.id FROM people p LEFT JOIN organizations o ON o.id = p.organization_id WHERE p.id = ? OR (o.kind = 'nasscom' AND p.name_key = ?) LIMIT 1", s, nameKey(s)).first<any>();
  return hit?.id ?? null;
}

// ================================================================================================= organisations

// Live records only: a deleted record, or one in an archived tracker, no longer counts as an engagement.
const LIVE = "JOIN items li ON li.id = l1.from_item AND li.archived = 0 AND li.space_id NOT IN (SELECT id FROM spaces WHERE archived = 1)";
const ORG_ENGAGED = `(SELECT COUNT(DISTINCT l2.to_item) FROM links l1 ${LIVE} JOIN links l2 ON l2.from_item = l1.from_item AND l2.to_item != o.id
     JOIN organizations o2 ON o2.id = l2.to_item WHERE l1.to_item = o.id)`;
const ORG_PEOPLE = '(SELECT COUNT(*) FROM people x WHERE x.organization_id = o.id AND x.archived = 0)';
const ORG_ENTITIES = '(SELECT COUNT(*) FROM organizations c WHERE c.parent_id = o.id AND c.archived = 0)';
const PERSON_ENGAGED = `(SELECT COUNT(DISTINCT l2.to_item) FROM links l1 ${LIVE} JOIN links l2 ON l2.from_item = l1.from_item JOIN startup_profiles x ON x.org_id = l2.to_item
     WHERE l1.to_item = p.id AND l2.to_item IS NOT p.organization_id)`;

/**
 * Endless lists sorted by any column: blanks last in both directions, ties broken by id, and the cursor carries
 * [blank, value, id] of the last row. `_k` is the sort value and is never null.
 */
function keyset(desc: boolean, cur: any[] | null) {
  const on = Array.isArray(cur) && cur.length === 3, cmp = desc ? '<' : '>';
  return {
    where: on ? `WHERE ((_k = '') > ? OR ((_k = '') = ? AND (_k ${cmp} ? OR (_k = ? AND id > ?))))` : '',
    args: on ? [cur[0], cur[0], cur[1], cur[1], cur[2]] : [],
    order: `ORDER BY (_k = ''), _k ${desc ? 'DESC' : 'ASC'}, id`,
  };
}
const text = (sql: string) => `LOWER(COALESCE(${sql}, ''))`;
const ORG_SORT: Record<string, string> = {
  name: 'o.name_key', updated: 'o.updated_at', type: text('o.kind'), sector: text('o.sector'), location: text('o.city'), stage: text('st.funding_stage'), partner_status: text('cp.partner_status'),
  website: text('o.website'), team: text('(SELECT name FROM teams WHERE id = o.team_id)'), spoc: text('(SELECT full_name FROM people WHERE id = o.spoc_id)'),
  people: ORG_PEOPLE, entities: ORG_ENTITIES, engaged: ORG_ENGAGED,
};
const PERSON_SORT: Record<string, string> = {
  name: 'p.name_key', updated: 'p.updated_at', designation: text('p.designation'), organization: "COALESCE(o.name_key, '')", email: text('p.email'), phone: text('p.phone'),
  team: text('(SELECT name FROM teams WHERE id = p.team_id)'), spoc: text('(SELECT full_name FROM people WHERE id = p.spoc_id)'), engagements: PERSON_ENGAGED,
};
/** Ranking a whole directory by engagements reads every link, so each page of such a list is kept for 10 minutes. */
async function ranked(req: Request, make: () => Promise<Response>) {
  const key = new Request(`https://lists.internal${new URL(req.url).pathname}?${new URL(req.url).searchParams}`);
  const hit = await caches.default.match(key);
  if (hit) return new Response(hit.body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  const res = await make();
  if (res.ok) { const copy = new Response(res.clone().body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'max-age=600' } }); await caches.default.put(key, copy); }
  return res;
}

const ORG_LIST = `SELECT o.id, o.name, o.kind, o.sector, o.sub_sector, o.website, o.city, o.country, o.relation, o.parent_id, par.name AS parent_name,
  o.team_id, t.name AS team_name, o.spoc_id, sp.full_name AS spoc_name, o.updated_at, o.nasscom_member,
  (st.org_id IS NOT NULL) AS is_startup, (cp.org_id IS NOT NULL) AS is_corporate, COALESCE(cp.partner_status, '') AS partner_status, st.funding_stage,
  ${ORG_PEOPLE} AS people_count, ${ORG_ENTITIES} AS entity_count, ${ORG_ENGAGED} AS engaged_count
  FROM organizations o
  LEFT JOIN organizations par ON par.id = o.parent_id LEFT JOIN teams t ON t.id = o.team_id LEFT JOIN people sp ON sp.id = o.spoc_id
  LEFT JOIN startup_profiles st ON st.org_id = o.id LEFT JOIN corporate_profiles cp ON cp.org_id = o.id`;

/** Options and counts for the filter panel, within one tab (startups, corporates or all). */
on('GET', '/api/organizations/facets', async ({ env, req, user }) => {
  requireStaff(user);
  const kind = new URLSearchParams({ kind: new URL(req.url).searchParams.get('kind') || '' });
  const { where, args } = orgWhere(kind);
  const w = where.join(' AND ');
  const group = (col: string) => q(env, `SELECT COALESCE(NULLIF(${col}, ''), '${BLANK}') AS value, COUNT(*) AS count FROM ${ORG_FROM} WHERE ${w} GROUP BY value ORDER BY count DESC LIMIT 300`, ...args).all<any>();
  const [sector, city, country, stage, partner, team, spoc] = await Promise.all([group('o.sector'), group('o.city'), group('o.country'), group('st.funding_stage'), group('cp.partner_status'), group('o.team_id'), group('o.spoc_id')]);
  return json({ team: team.results, spoc: spoc.results, sector: sector.results, city: city.results, country: country.results, stage: stage.results, partner_status: partner.results }, 200, { 'cache-control': 'private, max-age=60' });
});

on('GET', '/api/organizations', async ({ env, req, user }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, limit = clampLimit(p.get('limit'));
  const { where, args } = orgWhere(p);
  const sort = (p.get('sort') ?? '') in ORG_SORT ? p.get('sort')! : 'name', desc = p.has('dir') ? p.get('dir') === 'desc' : sort === 'updated';
  const page = async () => {
    const total = p.get('after') ? null : (await q(env, `SELECT COUNT(*) AS n FROM ${ORG_FROM} WHERE ${where.join(' AND ')}`, ...args).first<any>())!.n;
    // Order the ids first and read the wide row only for the page being returned.
    const k = keyset(desc, dec(p.get('after')));
    const { results } = await q(env, `SELECT l.*, k._k FROM (SELECT * FROM (SELECT o.id, ${ORG_SORT[sort]} AS _k FROM ${ORG_FROM} WHERE ${where.join(' AND ')}) ${k.where} ${k.order} LIMIT ?) k
      JOIN (${ORG_LIST}) l ON l.id = k.id ${k.order.replace(/\bid\b/, 'k.id')}`, ...args, ...k.args, limit + 1).all<any>();
    return listPage(results, limit, total);
  };
  return sort === 'engaged' ? ranked(req, page) : page();
});
const listPage = (results: any[], limit: number, total: number | null) => {
  const last = results.length > limit ? results[limit - 1] : null;
  return json({ rows: results.slice(0, limit).map(({ _k, ...r }) => r), total, next: last ? enc([last._k === '' ? 1 : 0, last._k, last.id]) : null });
};

on('GET', '/api/organizations/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const org = await q(env, `${ORG_LIST} WHERE o.id = ?`, id).first<any>();
  if (!org) throw new HttpError(404, 'Organization not found');
  const [full, startup, corporate, entities, people, records, history] = await Promise.all([
    q(env, 'SELECT * FROM organizations WHERE id = ?', id).first<any>(),
    q(env, 'SELECT * FROM startup_profiles WHERE org_id = ?', id).first<any>(),
    q(env, 'SELECT * FROM corporate_profiles WHERE org_id = ?', id).first<any>(),
    q(env, 'SELECT id, name, relation, kind FROM organizations WHERE parent_id = ? AND archived = 0 ORDER BY name_key', id).all<any>(),
    q(env, `SELECT p.id, p.full_name, p.designation, p.email, p.phone, p.is_signatory, p.is_speaker, t.name AS team_name, s.full_name AS spoc_name FROM people p
      LEFT JOIN teams t ON t.id = p.team_id LEFT JOIN people s ON s.id = p.spoc_id WHERE p.organization_id = ? AND p.archived = 0 ORDER BY p.is_signatory DESC, p.full_name`, id).all<any>(),
    recordsLinking(env, user, id),
    q(env, 'SELECT h.*, u.name AS user_name FROM history h LEFT JOIN users u ON u.id = h.user_id WHERE h.item_id = ? ORDER BY h.at DESC LIMIT 100', id).all<any>(),
  ]);
  return json({ organization: { ...org, ...full, tags: parse(full.tags) }, startup: startup ? { ...startup, technology: parse(startup.technology), groups: parse(startup.groups) } : null,
    corporate, entities: entities.results, people: people.results, records, history: history.results });
});

/** Records (engagements, applications, deliverables) that point at an organisation or person, with the other parties named. */
async function recordsLinking(env: Env, user: User, id: string) {
  const { results } = await q(env, `SELECT i.id, i.title, i.data, i.created_at, i.updated_at, s.id AS space_id, s.name AS space_name, s.role, g.name AS stage_name, f.label AS via
    FROM links l JOIN items i ON i.id = l.from_item JOIN spaces s ON s.id = i.space_id JOIN fields f ON f.id = l.field_id LEFT JOIN stages g ON g.id = i.stage_id
    WHERE l.to_item = ? AND i.archived = 0 AND s.archived = 0 ORDER BY i.updated_at DESC LIMIT 1000`, id).all<any>();
  const ids = results.map(r => r.id);
  const others = ids.length ? (await q(env, `SELECT l.from_item, l.to_item, COALESCE(o.name, p.full_name) AS name, CASE WHEN o.id IS NOT NULL THEN 'organization' ELSE 'person' END AS type
    FROM links l LEFT JOIN organizations o ON o.id = l.to_item LEFT JOIN people p ON p.id = l.to_item
    WHERE l.from_item IN (SELECT value FROM json_each(?)) AND l.to_item != ? AND (o.id IS NOT NULL OR p.id IS NOT NULL)`, JSON.stringify(ids), id).all<any>()).results : [];
  return results.map(r => {
    const d = parse(r.data);
    return { id: r.id, title: r.title, space_id: r.space_id, space_name: r.space_name, role: r.role, stage_name: r.stage_name, via: r.via, updated_at: r.updated_at,
      date: d.connect_date || d.date || d.start_date || d.submitted_on || null,
      parties: others.filter(o => o.from_item === r.id).map(o => ({ id: o.to_item, name: o.name, type: o.type })) };
  });
}

function orgValues(b: any) {
  const out: Record<string, unknown> = {};
  for (const [k, max] of Object.entries(ORG_TEXT)) if (k in b) out[k] = k === 'website' || k === 'linkedin' ? url(b[k]) : str(b[k], max);
  if ('kind' in b && KINDS.includes(b.kind) && b.kind !== 'nasscom') out.kind = b.kind;
  if ('relation' in b && RELATIONS.includes(b.relation)) out.relation = b.relation;
  if ('nasscom_member' in b) out.nasscom_member = bool(b.nasscom_member);
  if ('tags' in b) out.tags = tags(b.tags);
  return out;
}
async function orgRefs(env: Env, b: any, out: Record<string, unknown>, selfId?: string) {
  if ('team_id' in b) out.team_id = await teamId(env, b.team_id);
  if ('spoc_id' in b) out.spoc_id = await personRef(env, b.spoc_id);
  if ('parent_id' in b) {
    const pid = str(b.parent_id, 60) || null;
    if (pid && pid === selfId) throw new HttpError(400, 'An organization cannot be its own group entity');
    if (pid && !(await q(env, 'SELECT 1 FROM organizations WHERE id = ?', pid).first())) throw new HttpError(400, 'Group entity not found');
    out.parent_id = pid;
  }
}
/** `out` receives the normalised profile values, so a save can log exactly what it wrote. */
function subtypeStatements(env: Env, id: string, b: any, out: { startup?: Record<string, unknown>; corporate?: Record<string, unknown> } = {}) {
  const ops: D1PreparedStatement[] = [];
  if (b.startup) {
    const s = b.startup, cols: Record<string, unknown> = {};
    for (const [k, max] of Object.entries(STARTUP_TEXT)) if (k in s) cols[k] = str(s[k], max);
    if ('founded_year' in s) cols.founded_year = Number(s.founded_year) > 1800 && Number(s.founded_year) < 2100 ? Math.round(Number(s.founded_year)) : null;
    if ('dpiit' in s) cols.dpiit = bool(s.dpiit);
    if ('technology' in s) cols.technology = tags(s.technology);
    if ('groups' in s) cols.groups = tags(s.groups);
    out.startup = cols;
    ops.push(q(env, 'INSERT OR IGNORE INTO startup_profiles (org_id) VALUES (?)', id));
    if (Object.keys(cols).length) ops.push(q(env, `UPDATE startup_profiles SET ${Object.keys(cols).map(k => `${k} = ?`).join(', ')} WHERE org_id = ?`, ...Object.values(cols), id));
  }
  if (b.corporate) {
    const s = b.corporate, cols: Record<string, unknown> = {};
    for (const [k, max] of Object.entries(CORP_TEXT)) if (k in s) cols[k] = str(s[k], max);
    if ('partner_status' in s && ['', 'current', 'past', 'prospective', 'dropped', 'on_hold'].includes(s.partner_status)) cols.partner_status = s.partner_status;
    out.corporate = cols;
    ops.push(q(env, 'INSERT OR IGNORE INTO corporate_profiles (org_id) VALUES (?)', id));
    if (Object.keys(cols).length) ops.push(q(env, `UPDATE corporate_profiles SET ${Object.keys(cols).map(k => `${k} = ?`).join(', ')} WHERE org_id = ?`, ...Object.values(cols), id));
  }
  if (b.startup === false) ops.push(q(env, 'DELETE FROM startup_profiles WHERE org_id = ?', id));
  if (b.corporate === false) ops.push(q(env, 'DELETE FROM corporate_profiles WHERE org_id = ?', id));
  return ops;
}

export async function createOrganization(env: Env, user: User, b: any) {
  const name = str(b.name, 300);
  if (!name) throw new HttpError(400, 'Enter the organization name');
  const key = nameKey(name);
  const existing = await q(env, 'SELECT id, name FROM organizations WHERE name_key = ?', key).first<any>();
  if (existing) return { id: existing.id as string, existing: true };
  const vals = orgValues(b); await orgRefs(env, b, vals);
  const kind = (vals.kind as string) || (b.startup ? 'startup' : b.corporate ? 'corporate' : 'other');
  const id = uid(), t = now();
  delete vals.name; delete vals.kind;
  const cols = ['id', 'name', 'name_key', 'kind', 'created_by', 'created_at', 'updated_at', ...Object.keys(vals)];
  await env.DB.batch([
    q(env, `INSERT INTO organizations (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, id, name, key, kind, user.id, t, t, ...Object.values(vals)),
    ...subtypeStatements(env, id, { startup: kind === 'startup' ? {} : undefined, corporate: kind === 'corporate' ? {} : undefined, ...b }),
    q(env, 'INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)', id, user.id, t, 'created', null, JSON.stringify(name)),
  ]);
  return { id, existing: false };
}

on('POST', '/api/organizations', async ({ env, req, user }) => {
  requireStaff(user);
  const r = await createOrganization(env, user, await body(req));
  if (r.existing) return json({ error: 'An organization with this name already exists', code: 'duplicate', id: r.id }, 409);
  await onOrgSaved(env, r.id, user, true);
  return json({ id: r.id }, 201, { location: `/api/organizations/${r.id}` });
});

on('PATCH', '/api/organizations/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const b = await body(req);
  const cur = await q(env, 'SELECT * FROM organizations WHERE id = ?', id).first<any>();
  if (!cur) throw new HttpError(404, 'Organization not found');
  const seen = ifMatch(req);
  const vals = orgValues(b); await orgRefs(env, b, vals, id);
  if (vals.name !== undefined) {
    if (!vals.name) throw new HttpError(400, 'Enter the organization name');
    const key = nameKey(vals.name);
    const clash = await q(env, 'SELECT id FROM organizations WHERE name_key = ? AND id != ?', key, id).first<any>();
    if (clash) return json({ error: 'Another organization already has this name. Merge them instead.', code: 'duplicate', id: clash.id }, 409);
    vals.name_key = key;
  }
  if (seen && seen !== cur.updated_at) throw new HttpError(412, STALE_ORG);
  const [sp, cp] = await env.DB.batch<any>([
    q(env, 'SELECT * FROM startup_profiles WHERE org_id = ?', id), q(env, 'SELECT * FROM corporate_profiles WHERE org_id = ?', id)]).then(r => r.map(x => x.results[0] ?? null));
  const t = now(), keys = Object.keys(vals), out: { startup?: Record<string, unknown>; corporate?: Record<string, unknown> } = {};
  const sub = subtypeStatements(env, id, b, out);
  const hist: D1PreparedStatement[] = [];
  const log = (field: string, before: unknown, after: unknown) => {
    if (String(before ?? '') !== String(after ?? '')) hist.push(q(env, 'INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)', id, user.id, t, field, JSON.stringify(before ?? null), JSON.stringify(after ?? null)));
  };
  for (const k of keys) if (k !== 'name_key') log(k, cur[k], vals[k]);
  for (const [k, v] of Object.entries(out.startup ?? {})) log(`startup.${k}`, sp?.[k], v);
  for (const [k, v] of Object.entries(out.corporate ?? {})) log(`corporate.${k}`, cp?.[k], v);
  if (b.startup === false && sp) log('startup', 'Startup profile', null);
  if (b.corporate === false && cp) log('corporate', 'Corporate profile', null);
  if (b.startup && !sp) log('startup', null, 'Startup profile');
  if (b.corporate && !cp) log('corporate', null, 'Corporate profile');
  // One transaction, guarded on the version read above: the values and their history land together, or not at all.
  try {
    await env.DB.batch([
      unchanged(env.DB, 'organizations', id, cur.updated_at),
      q(env, `UPDATE organizations SET ${[...keys.map(k => `${k} = ?`), 'updated_at = ?'].join(', ')} WHERE id = ?`, ...Object.values(vals), t, id),
      ...sub, ...hist,
    ]);
  } catch (e) { if (isConflict(e)) throw new HttpError(412, STALE_ORG); throw e; }
  await onOrgSaved(env, id, user, false, hist.length);
  return json({ ok: true, updated_at: t });
});
const STALE_ORG = 'Someone else changed this organization. Reload to see their changes.';

on('DELETE', '/api/organizations/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const o = await q(env, 'SELECT name, kind FROM organizations WHERE id = ?', id).first<any>();
  if (!o) throw new HttpError(404, 'Organization not found');
  if (o.kind === 'nasscom') throw new HttpError(400, 'The Nasscom record cannot be deleted');
  await env.DB.batch([
    ...(await toTrash(env, 'organization', [id], user.id)),
    q(env, 'UPDATE organizations SET parent_id = NULL WHERE parent_id = ?', id),
    q(env, 'UPDATE people SET organization_id = NULL WHERE organization_id = ?', id),
    q(env, 'DELETE FROM organizations WHERE id = ?', id),
  ]);
  await audit(env, req, user.id, 'organization.delete', o.name);
  return new Response(null, { status: 204 });
});

on('GET', '/api/directory/trash', async ({ env, req, user }) => {
  requireAdmin(user);
  const kind = new URL(req.url).searchParams.get('kind') === 'person' ? 'person' : 'organization';
  return json({ rows: await listTrash(env, { kind }), days: KEEP_DAYS });
});

// ================================================================================================= people

const PERSON_LIST = `SELECT p.id, p.full_name, p.designation, p.organization_id, o.name AS organization_name, o.kind AS organization_kind, p.email, p.phone,
  p.linkedin, p.location, p.team_id, t.name AS team_name, p.spoc_id, s.full_name AS spoc_name, p.is_speaker, p.is_signatory, p.updated_at, p.user_id,
  ${PERSON_ENGAGED} AS engagements
  FROM people p LEFT JOIN organizations o ON o.id = p.organization_id LEFT JOIN teams t ON t.id = p.team_id LEFT JOIN people s ON s.id = p.spoc_id`;

/** Personal contact data stays with staff (S7). */
const redact = (user: User, r: any) => isStaff(user) ? r : { ...r, email: undefined, phone: undefined, phone_alt: undefined };

const PERSON_FILTER: Record<string, ColumnFilter> = {
  team: { sql: 'p.team_id', kind: 'choice' }, spoc: { sql: 'p.spoc_id', kind: 'choice' }, designation: { sql: 'p.designation', kind: 'text' }, organization: { sql: 'o.name', kind: 'text' },
  email: { sql: 'p.email', kind: 'text' }, phone: { sql: 'p.phone', kind: 'text' }, location: { sql: 'p.location', kind: 'text' }, expertise: { sql: 'p.expertise', kind: 'text' }, source: { sql: 'p.source', kind: 'text' },
};

on('GET', '/api/people', async ({ env, req, user }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, limit = clampLimit(p.get('limit'));
  const where = ['p.archived = 0'], args: unknown[] = [];
  const cf = columnFilters(p, PERSON_FILTER);
  where.push(...cf.where); args.push(...cf.args);
  for (const [param, col] of [['org', 'p.organization_id'], ['team', 'p.team_id'], ['spoc', 'p.spoc_id']] as const) {
    const v = p.get(param); if (v) { where.push(`${col} = ?`); args.push(v); }
  }
  if (p.get('staff') === '1') where.push("o.kind = 'nasscom'");
  else if (p.get('staff') === '0') where.push("(o.kind IS NULL OR o.kind != 'nasscom')");
  if (p.get('speaker') === '1') where.push('p.is_speaker = 1');
  if (p.get('signatory') === '1') where.push('p.is_signatory = 1');
  const term = str(p.get('q'), 100);
  if (term) { where.push("(p.name_key LIKE ? ESCAPE '\\' OR LOWER(COALESCE(p.email,'')) LIKE ? ESCAPE '\\' OR o.name_key LIKE ? ESCAPE '\\' OR LOWER(p.designation) LIKE ? ESCAPE '\\')"); args.push(like(term), like(term), like(term), like(term)); }
  const from = `people p LEFT JOIN organizations o ON o.id = p.organization_id WHERE ${where.join(' AND ')}`;
  const sort = (p.get('sort') ?? '') in PERSON_SORT ? p.get('sort')! : 'name', desc = p.has('dir') ? p.get('dir') === 'desc' : sort === 'updated';
  const page = async () => {
    const total = p.get('after') ? null : (await q(env, `SELECT COUNT(*) AS n FROM ${from}`, ...args).first<any>())!.n;
    const k = keyset(desc, dec(p.get('after')));
    const { results } = await q(env, `SELECT l.*, k._k FROM (SELECT * FROM (SELECT p.id, ${PERSON_SORT[sort]} AS _k FROM ${from}) ${k.where} ${k.order} LIMIT ?) k
      JOIN (${PERSON_LIST}) l ON l.id = k.id ${k.order.replace(/\bid\b/, 'k.id')}`, ...args, ...k.args, limit + 1).all<any>();
    return listPage(results.map(r => redact(user, r)), limit, total);
  };
  return sort === 'engagements' ? ranked(req, page) : page();
});

on('GET', '/api/people/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const person = await q(env, `${PERSON_LIST} WHERE p.id = ?`, id).first<any>();
  if (!person) throw new HttpError(404, 'Person not found');
  const full = await q(env, 'SELECT * FROM people WHERE id = ?', id).first<any>();
  const [records, handles, history, colleagues] = await Promise.all([
    recordsLinking(env, user, id),
    q(env, "SELECT 'organization' AS type, id, name FROM organizations WHERE spoc_id = ?1 UNION ALL SELECT 'person', id, full_name FROM people WHERE spoc_id = ?1 ORDER BY 3 LIMIT 500", id).all<any>(),
    q(env, 'SELECT h.*, u.name AS user_name FROM history h LEFT JOIN users u ON u.id = h.user_id WHERE h.item_id = ? ORDER BY h.at DESC LIMIT 100', id).all<any>(),
    full.organization_id ? q(env, 'SELECT id, full_name, designation FROM people WHERE organization_id = ? AND id != ? AND archived = 0 ORDER BY full_name LIMIT 50', full.organization_id, id).all<any>() : Promise.resolve({ results: [] }),
  ]);
  return json({ person: redact(user, { ...person, ...full, tags: parse(full.tags) }), records, handles: handles.results, history: history.results, colleagues: colleagues.results });
});

/** The startups a person has interacted with: the list behind the Engagements number. */
on('GET', '/api/people/:id/engagements', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const { results } = await q(env, `SELECT o.id, o.name, COUNT(DISTINCT l1.from_item) AS records, MAX(i.updated_at) AS last_at
    FROM links l1 JOIN links l2 ON l2.from_item = l1.from_item JOIN organizations o ON o.id = l2.to_item JOIN startup_profiles sp ON sp.org_id = o.id JOIN items i ON i.id = l1.from_item
    WHERE l1.to_item = ? AND o.id IS NOT (SELECT organization_id FROM people WHERE id = ?) GROUP BY o.id ORDER BY o.name_key`, id, id).all<any>();
  return json({ rows: results });
});

/** Startups or corporates an organisation has interacted with. */
on('GET', '/api/organizations/:id/engagements', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const { results } = await q(env, `SELECT o.id, o.name, (st.org_id IS NOT NULL) AS is_startup, (cp.org_id IS NOT NULL) AS is_corporate, COUNT(DISTINCT l1.from_item) AS records, MAX(i.updated_at) AS last_at
    FROM links l1 JOIN links l2 ON l2.from_item = l1.from_item AND l2.to_item != l1.to_item JOIN organizations o ON o.id = l2.to_item JOIN items i ON i.id = l1.from_item
    LEFT JOIN startup_profiles st ON st.org_id = o.id LEFT JOIN corporate_profiles cp ON cp.org_id = o.id
    WHERE l1.to_item = ? GROUP BY o.id ORDER BY o.name_key`, id).all<any>();
  return json({ rows: results });
});

async function personValues(env: Env, b: any, selfId?: string) {
  const out: Record<string, unknown> = {};
  for (const [k, max] of Object.entries(PERSON_TEXT)) if (k in b) out[k] = k === 'linkedin' ? url(b[k]) : str(b[k], max).replace(/\s+/g, k === 'notes' ? ' ' : ' ');
  if ('notes' in b) out.notes = str(b.notes, 8000);
  if ('email' in b) {
    const e = str(b.email, 254).toLowerCase();
    if (e && !EMAIL_RE.test(e)) throw new HttpError(400, 'Enter an email address like name@company.com');
    out.email = e || null;
  }
  for (const k of ['is_speaker', 'is_signatory']) if (k in b) out[k] = bool(b[k]);
  if ('tags' in b) out.tags = tags(b.tags);
  if ('team_id' in b) out.team_id = await teamId(env, b.team_id);
  if ('spoc_id' in b) {
    out.spoc_id = await personRef(env, b.spoc_id);
    if (out.spoc_id && out.spoc_id === selfId) throw new HttpError(400, 'A person cannot be their own SPOC');
  }
  if ('organization_id' in b) {
    const v = str(b.organization_id, 300);
    if (!v) out.organization_id = null;
    else {
      const o = await q(env, 'SELECT id FROM organizations WHERE id = ? OR name_key = ?', v, nameKey(v)).first<any>();
      if (!o) throw new HttpError(400, 'Organization not found. Add it to the directory first.');
      out.organization_id = o.id;
    }
  }
  if (out.full_name !== undefined) { if (!out.full_name) throw new HttpError(400, "Enter the person's name"); out.name_key = nameKey(out.full_name); }
  return out;
}
async function personClash(env: Env, v: Record<string, unknown>, selfId: string | null, cur?: any) {
  const email = v.email ?? null;
  if (email) {
    const e = await q(env, 'SELECT id FROM people WHERE email = ? AND id IS NOT ?', email, selfId).first<any>();
    if (e) return e.id as string;
  }
  const org = v.organization_id !== undefined ? v.organization_id : cur?.organization_id ?? null, key = v.name_key ?? cur?.name_key;
  if (key) {
    const n = await q(env, 'SELECT id FROM people WHERE name_key = ? AND organization_id IS ? AND id IS NOT ?', key, org, selfId).first<any>();
    if (n) return n.id as string;
  }
  return null;
}

on('POST', '/api/people', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req);
  const v = await personValues(env, b);
  if (!v.full_name) throw new HttpError(400, "Enter the person's name");
  const clash = await personClash(env, v, null);
  if (clash) return json({ error: 'This person is already in the directory', code: 'duplicate', id: clash }, 409);
  const id = uid(), t = now(), cols = ['id', 'created_by', 'created_at', 'updated_at', ...Object.keys(v)];
  await env.DB.batch([
    q(env, `INSERT INTO people (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, id, user.id, t, t, ...Object.values(v)),
    q(env, 'INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)', id, user.id, t, 'created', null, JSON.stringify(v.full_name)),
  ]);
  return json({ id }, 201, { location: `/api/people/${id}` });
});

on('PATCH', '/api/people/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const cur = await q(env, 'SELECT * FROM people WHERE id = ?', id).first<any>();
  if (!cur) throw new HttpError(404, 'Person not found');
  const v = await personValues(env, await body(req), id);
  const clash = await personClash(env, v, id, cur);
  if (clash) return json({ error: 'Another person already has this email or name at this organization. Merge them instead.', code: 'duplicate', id: clash }, 409);
  const t = now(), seen = ifMatch(req), keys = Object.keys(v);
  if (!keys.length) return json({ ok: true, updated_at: cur.updated_at });
  if (seen && seen !== cur.updated_at) throw new HttpError(412, STALE_PERSON);
  const changed = keys.filter(k => k !== 'name_key' && String(cur[k] ?? '') !== String(v[k] ?? ''));
  try {
    await env.DB.batch([   // one transaction, guarded on the version read: the change and its history land together
      unchanged(env.DB, 'people', id, cur.updated_at),
      q(env, `UPDATE people SET ${[...keys.map(k => `${k} = ?`), 'updated_at = ?'].join(', ')} WHERE id = ?`, ...Object.values(v), t, id),
      ...changed.map(k => q(env, 'INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)', id, user.id, t, k, JSON.stringify(cur[k] ?? null), JSON.stringify(v[k] ?? null))),
    ]);
  } catch (e) { if (isConflict(e)) throw new HttpError(412, STALE_PERSON); throw e; }
  return json({ ok: true, updated_at: t });
});
const STALE_PERSON = 'Someone else changed this person. Reload to see their changes.';

on('DELETE', '/api/people/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const p = await q(env, 'SELECT full_name FROM people WHERE id = ?', id).first<any>();
  if (!p) throw new HttpError(404, 'Person not found');
  await env.DB.batch([...(await toTrash(env, 'person', [id], user.id)), q(env, 'UPDATE organizations SET spoc_id = NULL WHERE spoc_id = ?', id), q(env, 'DELETE FROM people WHERE id = ?', id)]);
  await audit(env, req, user.id, 'person.delete', p.full_name);
  return new Response(null, { status: 204 });
});

// ================================================================================================= teams

on('GET', '/api/teams', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await q(env, `SELECT t.*, (SELECT COUNT(*) FROM people p JOIN organizations o ON o.id = p.organization_id WHERE p.team_id = t.id AND o.kind = 'nasscom') AS members,
    (SELECT COUNT(*) FROM organizations o WHERE o.team_id = t.id) AS organizations, (SELECT COUNT(*) FROM people p WHERE p.team_id = t.id) AS contacts FROM teams t ORDER BY t.position, t.name`).all();
  return json({ rows: results });
});
on('POST', '/api/teams', async ({ env, req, user }) => {
  requireAdmin(user);
  const b = await body(req), name = str(b.name, 80);
  if (!name) throw new HttpError(400, 'Enter the team name');
  if (await q(env, 'SELECT 1 FROM teams WHERE name = ? COLLATE NOCASE', name).first()) throw new HttpError(409, 'A team with this name already exists');
  const id = uid(), pos = (await q(env, 'SELECT COALESCE(MAX(position),0)+1 AS p FROM teams').first<any>())!.p;
  await q(env, 'INSERT INTO teams (id,name,description,position,created_at) VALUES (?,?,?,?,?)', id, name, str(b.description, 300), pos, now()).run();
  await audit(env, req, user.id, 'team.create', name);
  return json({ id }, 201, { location: `/api/teams/${id}` });
});
on('PATCH', '/api/teams/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const b = await body(req), name = str(b.name, 80);
  if (name && await q(env, 'SELECT 1 FROM teams WHERE name = ? COLLATE NOCASE AND id != ?', name, id).first()) throw new HttpError(409, 'A team with this name already exists');
  await q(env, 'UPDATE teams SET name = COALESCE(NULLIF(?, \'\'), name), description = COALESCE(?, description) WHERE id = ?', name, b.description == null ? null : str(b.description, 300), id).run();
  return json({ ok: true });
});
on('DELETE', '/api/teams/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  await q(env, 'DELETE FROM teams WHERE id = ?', id).run();
  await audit(env, req, user.id, 'team.delete', id);
  return new Response(null, { status: 204 });
});

// ================================================================================================= duplicates and merge (D11)

const SUFFIX = /\b(private|pvt|limited|ltd|llp|inc|incorporated|opc|corp|corporation|company|co|technologies|technology|tech|solutions|services|labs?)\b/g;
const looseKey = (t: string) => { const b = t.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' '); return b.replace(SUFFIX, ' ').replace(/\s+/g, '') || b.replace(/\s+/g, ''); };
const domain = (u: string) => { try { return new URL(/^https?:/.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, ''); } catch { return ''; } };

on('GET', '/api/organizations/duplicates', async ({ env, user }) => {
  requireAdmin(user);
  const { results } = await q(env, `SELECT o.id, o.name, o.website, o.kind, o.updated_at, (st.org_id IS NOT NULL) AS is_startup, (cp.org_id IS NOT NULL) AS is_corporate,
    (SELECT COUNT(*) FROM links l WHERE l.to_item = o.id) AS records, (SELECT COUNT(*) FROM people p WHERE p.organization_id = o.id) AS people
    FROM organizations o LEFT JOIN startup_profiles st ON st.org_id = o.id LEFT JOIN corporate_profiles cp ON cp.org_id = o.id WHERE o.archived = 0 AND o.kind != 'nasscom'`).all<any>();
  const groups = new Map<string, { reason: string; rows: any[] }>();
  const add = (k: string, reason: string, r: any) => { const g = groups.get(k) || { reason, rows: [] }; if (!g.rows.some(x => x.id === r.id)) g.rows.push(r); groups.set(k, g); };
  for (const r of results) {
    const lk = looseKey(r.name); if (lk.length >= 3) add('n:' + lk, 'Same name apart from legal suffixes', r);
    const d = domain(r.website || ''); if (d && !/linkedin|google|facebook|twitter|x\.com|wix|instagram|youtube/.test(d)) add('w:' + d, `Same website (${d})`, r);
  }
  const out = [...groups.values()].filter(g => g.rows.length > 1);
  // A pair found by both name and website appears once.
  const seen = new Set<string>(), uniq = out.filter(g => { const k = g.rows.map(r => r.id).sort().join(); if (seen.has(k)) return false; seen.add(k); return true; });
  return json({ groups: uniq.sort((a, b) => b.rows.length - a.rows.length).slice(0, 300) });
});

on('GET', '/api/people/duplicates', async ({ env, user }) => {
  requireAdmin(user);
  const { results } = await q(env, `SELECT p.id, p.full_name, p.name_key, p.email, p.phone, p.designation, o.name AS organization_name, p.updated_at,
    (SELECT COUNT(*) FROM links l WHERE l.to_item = p.id) AS records FROM people p LEFT JOIN organizations o ON o.id = p.organization_id WHERE p.archived = 0`).all<any>();
  const groups = new Map<string, { reason: string; rows: any[] }>();
  const add = (k: string, reason: string, r: any) => { const g = groups.get(k) || { reason, rows: [] }; g.rows.push(r); groups.set(k, g); };
  for (const r of results) {
    if (r.name_key.includes(' ')) add('n:' + r.name_key, 'Same full name', r);
    const digits = String(r.phone || '').replace(/\D/g, '').slice(-10);
    if (digits.length === 10) add('p:' + digits, 'Same phone number', r);
  }
  const seen = new Set<string>();
  const out = [...groups.values()].filter(g => g.rows.length > 1).filter(g => { const k = g.rows.map(r => r.id).sort().join(); if (seen.has(k)) return false; seen.add(k); return true; });
  return json({ groups: out.sort((a, b) => b.rows.length - a.rows.length).slice(0, 300) });
});

const blank = (v: unknown) => v == null || v === '' || v === '[]' || v === 0;

on('POST', '/api/organizations/:id/merge', async ({ env, req, user, params: [into] }) => {
  requireAdmin(user);
  const b = await body(req);
  const from = [...new Set((Array.isArray(b.from) ? b.from : []).map(String))].filter(x => x !== into).slice(0, 20) as string[];
  if (!from.length) throw new HttpError(400, 'Choose the records to merge into this one');
  const { results: rows } = await q(env, 'SELECT * FROM organizations WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify([into, ...from])).all<any>();
  const keep = rows.find(r => r.id === into);
  if (!keep || rows.length !== from.length + 1) throw new HttpError(404, 'Some of these organizations no longer exist');
  if (rows.some(r => r.kind === 'nasscom')) throw new HttpError(400, 'The Nasscom record cannot be merged');
  const patch: Record<string, unknown> = {};
  for (const r of rows.filter(r => r.id !== into)) for (const k of [...Object.keys(ORG_TEXT).filter(k => k !== 'name'), 'team_id', 'spoc_id', 'parent_id', 'relation'])
    if (blank(keep[k]) && !blank(r[k]) && patch[k] === undefined && r[k] !== into) patch[k] = r[k];
  const F = JSON.stringify(from), t = now();
  // People: move across; a same-named person already at the kept organisation absorbs the incoming one.
  const { results: incoming } = await q(env, 'SELECT id, name_key FROM people WHERE organization_id IN (SELECT value FROM json_each(?))', F).all<any>();
  const { results: present } = await q(env, 'SELECT id, name_key FROM people WHERE organization_id = ?', into).all<any>();
  const pmap: Record<string, string> = {};
  const byName = new Map(present.map(p => [p.name_key, p.id]));
  for (const p of incoming) { const hit = byName.get(p.name_key); if (hit) pmap[p.id] = hit; else byName.set(p.name_key, p.id); }
  // Everything is read above; every change below runs in one batch, so a merge is applied whole or not at all.
  const omap = Object.fromEntries(from.map(f => [f, into]));
  await env.DB.batch([
    ...(await planPeopleMerge(env, pmap)),
    ...(Object.keys(patch).length ? [q(env, `UPDATE organizations SET ${Object.keys(patch).map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...Object.values(patch), t, into)] : []),
    q(env, 'UPDATE people SET organization_id = ? WHERE organization_id IN (SELECT value FROM json_each(?))', into, F),
    q(env, 'UPDATE organizations SET parent_id = ? WHERE parent_id IN (SELECT value FROM json_each(?)) AND id != ?', into, F, into),
    q(env, `INSERT OR IGNORE INTO startup_profiles SELECT ?, founded_year, business_model, technology, funding_stage, total_funding, last_round, last_round_date, investors, employees, annual_revenue, dpiit, groups
      FROM startup_profiles WHERE org_id IN (SELECT value FROM json_each(?)) LIMIT 1`, into, F),
    q(env, `INSERT OR IGNORE INTO corporate_profiles SELECT ?, global_hq, india_hq, focus, partner_status, partnership_term FROM corporate_profiles WHERE org_id IN (SELECT value FROM json_each(?)) LIMIT 1`, into, F),
    ...(await planRemap(env, { ...pmap, ...omap })),   // people and organisations together, so a record pointing at both is rewritten once
    ...deletePeople(env, pmap),
    ...mergeIntel(env, into, F),
    q(env, 'DELETE FROM organizations WHERE id IN (SELECT value FROM json_each(?))', F),
    q(env, 'INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)', into, user.id, t, 'merged', null, JSON.stringify(rows.filter(r => r.id !== into).map(r => r.name).join(', '))),
  ]);
  await audit(env, req, user.id, 'organization.merge', keep.name, { merged: rows.filter(r => r.id !== into).map(r => r.name) });
  return json({ ok: true, merged: from.length });
});

/** Statements that fill the kept person's blanks from the merged ones and re-point SPOC references (all reads happen here). */
async function planPeopleMerge(env: Env, pmap: Record<string, string>): Promise<D1PreparedStatement[]> {
  const ops: D1PreparedStatement[] = [];
  for (const [from, into] of Object.entries(pmap)) {
    const [a, b] = await Promise.all([q(env, 'SELECT * FROM people WHERE id = ?', into).first<any>(), q(env, 'SELECT * FROM people WHERE id = ?', from).first<any>()]);
    if (!a || !b) continue;
    const patch: Record<string, unknown> = {};
    for (const k of [...Object.keys(PERSON_TEXT).filter(k => k !== 'full_name'), 'team_id', 'spoc_id', 'user_id']) if (blank(a[k]) && !blank(b[k])) patch[k] = b[k];
    if (b.is_speaker) patch.is_speaker = 1;
    if (b.is_signatory) patch.is_signatory = 1;
    const email = !a.email && b.email ? b.email : null;
    ops.push(
      q(env, 'UPDATE people SET spoc_id = ? WHERE spoc_id = ?', into, from),
      q(env, 'UPDATE organizations SET spoc_id = ? WHERE spoc_id = ?', into, from),
      q(env, 'UPDATE people SET email = NULL, user_id = NULL WHERE id = ?', from),
      ...(Object.keys(patch).length || email ? [q(env, `UPDATE people SET ${[...Object.keys(patch).map(k => `${k} = ?`), ...(email ? ['email = ?'] : []), 'updated_at = ?'].join(', ')} WHERE id = ?`, ...Object.values(patch), ...(email ? [email] : []), now(), into)] : []),
    );
  }
  return ops;
}
const deletePeople = (env: Env, pmap: Record<string, string>) =>
  Object.keys(pmap).length ? [q(env, 'DELETE FROM people WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(Object.keys(pmap)))] : [];

on('POST', '/api/people/:id/merge', async ({ env, req, user, params: [into] }) => {
  requireAdmin(user);
  const b = await body(req);
  const from = [...new Set((Array.isArray(b.from) ? b.from : []).map(String))].filter(x => x !== into).slice(0, 20) as string[];
  if (!from.length) throw new HttpError(400, 'Choose the records to merge into this one');
  const n = (await q(env, 'SELECT COUNT(*) AS n FROM people WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify([into, ...from])).first<any>())!.n;
  if (n !== from.length + 1) throw new HttpError(404, 'Some of these people no longer exist');
  const pmap = Object.fromEntries(from.map(f => [f, into]));
  await env.DB.batch([   // one transaction: applied whole or not at all
    ...(await planPeopleMerge(env, pmap)), ...(await planRemap(env, pmap)), ...deletePeople(env, pmap),
    q(env, 'INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)', into, user.id, now(), 'merged', null, JSON.stringify(`${from.length} record(s)`)),
  ]);
  await audit(env, req, user.id, 'person.merge', into, { merged: from.length });
  return json({ ok: true, merged: from.length });
});

// ================================================================================================= bulk import (upsert by alternate key)

on('POST', '/api/organizations/import', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req);
  const rows: any[] = Array.isArray(b.rows) ? b.rows.slice(0, 500) : [];
  let created = 0, updated = 0; const errors: { row: number; message: string }[] = [];
  for (const [n, r] of rows.entries()) {
    try {
      const res = await createOrganization(env, user, r);
      if (!res.existing) { created++; continue; }
      // Existing: fill blanks only, never overwrite (imports must not destroy curated data).
      const cur = await q(env, 'SELECT * FROM organizations WHERE id = ?', res.id).first<any>();
      const vals = orgValues(r); await orgRefs(env, r, vals, res.id); delete vals.name; delete vals.kind;
      const fillable = Object.entries(vals).filter(([k, v]) => !blank(v) && blank(cur[k]));
      const ops = subtypeStatements(env, res.id, r);
      if (fillable.length) ops.unshift(q(env, `UPDATE organizations SET ${fillable.map(([k]) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...fillable.map(([, v]) => v), now(), res.id));
      if (ops.length) { await env.DB.batch(ops); updated++; }
    } catch (e) { errors.push({ row: n + 1, message: e instanceof HttpError ? e.message : 'Could not save this row' }); }
  }
  await audit(env, req, user.id, 'organization.import', '', { created, updated, errors: errors.length });
  return json({ created, updated, errors });
});

on('POST', '/api/people/import', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req);
  const rows: any[] = Array.isArray(b.rows) ? b.rows.slice(0, 500) : [];
  let created = 0, updated = 0; const errors: { row: number; message: string }[] = [];
  for (const [n, r] of rows.entries()) {
    try {
      if (r.organization && !r.organization_id) {
        const o = await createOrganization(env, user, { name: r.organization, kind: r.organization_kind || 'other', startup: r.organization_kind === 'startup' ? {} : undefined, corporate: r.organization_kind === 'corporate' ? {} : undefined });
        r.organization_id = o.id;
      }
      if (r.team && !r.team_id) r.team_id = r.team;
      if (r.spoc && !r.spoc_id) r.spoc_id = r.spoc;
      const v = await personValues(env, r);
      if (!v.full_name) throw new HttpError(400, 'Name is missing');
      const clash = await personClash(env, v, null);
      if (clash) {
        const cur = await q(env, 'SELECT * FROM people WHERE id = ?', clash).first<any>();
        const fill = Object.entries(v).filter(([k, val]) => !['full_name', 'name_key', 'organization_id'].includes(k) && !blank(val) && blank(cur[k]));
        if (v.email && cur.email && cur.email !== v.email) fill.push(['notes', [cur.notes, `Other email: ${v.email}`].filter(Boolean).join('\n')]);
        if (fill.length) { await q(env, `UPDATE people SET ${fill.map(([k]) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...fill.map(([, x]) => x), now(), clash).run(); updated++; }
        continue;
      }
      const id = uid(), t = now(), cols = ['id', 'created_by', 'created_at', 'updated_at', ...Object.keys(v)];
      await q(env, `INSERT INTO people (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, id, user.id, t, t, ...Object.values(v)).run();
      created++;
    } catch (e) { errors.push({ row: n + 1, message: e instanceof HttpError ? e.message : 'Could not save this row' }); }
  }
  await audit(env, req, user.id, 'person.import', '', { created, updated, errors: errors.length });
  return json({ created, updated, errors });
});

/** Directory hits for the command palette and link pickers. */
export async function searchDirectory(env: Env, term: string, target: 'organizations' | 'people' | 'all', kind?: string, limit = 15) {
  const out: any[] = [];
  if (target !== 'people') {
    const extra = kind === 'startup' ? ' AND EXISTS (SELECT 1 FROM startup_profiles s WHERE s.org_id = o.id)' : kind === 'corporate' ? ' AND EXISTS (SELECT 1 FROM corporate_profiles c WHERE c.org_id = o.id)' : '';
    const { results } = await q(env, `SELECT o.id, o.name AS title, o.kind, o.sector FROM organizations o WHERE o.archived = 0 AND o.name_key LIKE ? ESCAPE '\\'${extra}
      ORDER BY CASE WHEN o.name_key = ? THEN 0 WHEN o.name_key LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END, o.name_key LIMIT ?`, like(term), nameKey(term), `${nameKey(term).replace(/[%_\\]/g, '\\$&')}%`, limit).all<any>();
    out.push(...results.map(r => ({ ...r, type: 'organization' })));
  }
  if (target !== 'organizations') {
    const staffOnly = kind === 'staff' ? " AND o.kind = 'nasscom'" : '';
    const { results } = await q(env, `SELECT p.id, p.full_name AS title, p.designation, o.name AS organization_name FROM people p LEFT JOIN organizations o ON o.id = p.organization_id
      WHERE p.archived = 0 AND p.name_key LIKE ? ESCAPE '\\'${staffOnly} ORDER BY CASE WHEN p.name_key LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END, p.name_key LIMIT ?`,
      like(term), `${nameKey(term).replace(/[%_\\]/g, '\\$&')}%`, limit).all<any>();
    out.push(...results.map(r => ({ ...r, type: 'person' })));
  }
  return out;
}

on('GET', '/api/directory/search', async ({ env, req, user }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, term = str(p.get('q'), 100);
  if (term.length < 1) return json({ results: [] });
  const target = p.get('target') === 'people' ? 'people' : p.get('target') === 'organizations' ? 'organizations' : 'all';
  return json({ results: await searchDirectory(env, term, target, p.get('kind') || undefined, 20) });
});
