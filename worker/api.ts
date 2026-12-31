import { readSettings } from './setup';
import { isAdmin, Level, levelFor, requireAdmin, requireOwner, requireSpace, requireStaff, User, visibleSpaceIds } from './access';
import { cleanData, coerce, Field, FIELD_TYPES, slug } from './fields';
import { mailConfigured, outboundMail, render, sendTest, unsubscribeLink } from './mail';
import { on, parse, str } from './router';
import { createFromTemplate, createStarterSpaces, sectionFor, SECTIONS, TEMPLATES } from './templates';
import { audit, body, EMAIL_RE, Env, HttpError, isConflict, istDay, json, now, uid, unchanged } from './util';
import { KEEP_DAYS, listTrash, restore, toTrash } from './trash';
import { changePassword } from './auth';
import { nameKey } from './dirmove';
import { ROLES } from './comms';
import { createOrganization, searchDirectory } from './directory';
import { admission, autoPromote, entryStage, onSubmitted, pipelineBulk, roundMail, STATUSES } from './pipeline';
import { publicEvents } from './events';

export { handleApi } from './router';
const COLORS = ['gray', 'blue', 'indigo', 'teal', 'green', 'yellow', 'orange', 'red', 'pink', 'purple'];

/** Tells everyone watching a space that something changed. Only ids travel; clients re-fetch through access checks. */
export async function notify(env: Env, spaceId: string, msg: Record<string, unknown>) {
  try { await (env.ROOMS.get(env.ROOMS.idFromName(spaceId)) as any).broadcast(JSON.stringify(msg)); } catch { /* live updates are best-effort */ }
}

export async function loadFields(env: Env, spaceId: string): Promise<Field[]> {
  const { results } = await env.DB.prepare('SELECT * FROM fields WHERE space_id = ? ORDER BY position').bind(spaceId).all<any>();
  return results.map(f => ({ ...f, options: parse(f.options) }));
}
export async function loadStages(env: Env, spaceId: string) {
  return (await env.DB.prepare('SELECT * FROM stages WHERE space_id = ? ORDER BY position').bind(spaceId).all<any>()).results.map(s => ({ ...s, settings: parse(s.settings) }));
}
// Record numbers (seq) stay in the database; the interface never shows them.
export const outItem = (i: any, _key?: string) => ({ ...i, data: parse(i.data), tags: Array.isArray(parse(i.tags)) ? parse(i.tags) : [] });

/** Titles of linked records, organisations and people the user may see, keyed by id. */
export async function refsFor(env: Env, user: User, ids: string[]) {
  if (!ids.length) return {};
  const visible = new Set(await visibleSpaceIds(env, user)), J = JSON.stringify([...new Set(ids)]);
  const [items, dir] = await Promise.all([
    env.DB.prepare('SELECT i.id, i.title, i.space_id FROM items i WHERE i.id IN (SELECT value FROM json_each(?))').bind(J).all<any>(),
    env.DB.prepare(`SELECT id, name AS title, 'organization' AS type FROM organizations WHERE id IN (SELECT value FROM json_each(?1))
      UNION ALL SELECT id, full_name, 'person' FROM people WHERE id IN (SELECT value FROM json_each(?1))`).bind(J).all<any>(),
  ]);
  const staff = user.role !== 'applicant';
  return Object.fromEntries([
    ...items.results.map(r => [r.id, visible.has(r.space_id) ? { title: r.title, space_id: r.space_id } : { title: 'Restricted' }]),
    ...dir.results.map(r => [r.id, staff ? { title: r.title, type: r.type } : { title: r.type === 'organization' ? r.title : 'Restricted' }]),
  ]);
}
export const linkIds = (fields: Field[], data: any) => fields.filter(f => f.type === 'link').flatMap(f => data[f.key] || []);

export function composeTitle(space: any, fields: Field[], data: any, refs: Record<string, any>) {
  const keys: string[] = parse(space.settings).titleFrom || [];
  return keys.map(k => {
    const f = fields.find(x => x.key === k), v = data[k];
    return f?.type === 'link' ? (v || []).map((id: string) => refs[id]?.title).filter(Boolean).join(', ') : v;
  }).filter(Boolean).join(' x ').slice(0, 300);
}

export function linkStatements(env: Env, fields: Field[], itemId: string, data: any, changedKeys?: string[]) {
  return fields.filter(f => f.type === 'link' && (!changedKeys || changedKeys.includes(f.key))).flatMap(f => [
    env.DB.prepare('DELETE FROM links WHERE from_item = ? AND field_id = ?').bind(itemId, f.id),
    env.DB.prepare('INSERT OR IGNORE INTO links (from_item, field_id, to_item) SELECT ?, ?, value FROM json_each(?) WHERE value IN (SELECT id FROM items UNION ALL SELECT id FROM organizations UNION ALL SELECT id FROM people)')
      .bind(itemId, f.id, JSON.stringify(data[f.key] || [])),
  ]);
}

async function staffIdByEmailOrId(env: Env, v: unknown) {
  const s = str(v);
  if (!s) return null;
  const u = await env.DB.prepare("SELECT id FROM users WHERE (id = ? OR email = ? OR name = ? COLLATE NOCASE) AND role != 'applicant'").bind(s, s.toLowerCase(), s).first<any>();
  return u?.id ?? null;
}

// ---------------------------------------------------------------------------------------------- session

on('GET', '/api/me', async ({ env, user }) => {
  const u = await env.DB.prepare('SELECT password_hash, time_zone, prefs, totp_on FROM users WHERE id = ?').bind(user.id).first<any>();
  let prefs = {}; try { prefs = JSON.parse(u?.prefs || '{}'); } catch { /* keep defaults */ }
  return json({
    user: { id: user.id, email: user.email, name: user.name, role: user.role, time_zone: u?.time_zone || 'Asia/Kolkata', prefs, totp_on: !!u?.totp_on }, csrf: user.csrf,
    mail: mailConfigured(env) && outboundMail(env), appName: env.APP_NAME, hasPassword: !!u?.password_hash,
  });
});
on('POST', '/api/me/password', async ({ env, req, user }) => changePassword(env, req, user, await body(req)));

on('GET', '/api/bootstrap', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(
    `SELECT s.*, m.level AS member_level,
      (SELECT COUNT(*) FROM items i WHERE i.space_id = s.id AND i.archived = 0) AS total,
      (SELECT COUNT(*) FROM items i JOIN stages g ON g.id = i.stage_id WHERE i.space_id = s.id AND i.archived = 0 AND g.kind IN ('done','closed')) AS finished
     FROM spaces s LEFT JOIN space_members m ON m.space_id = s.id AND m.user_id = ? WHERE s.archived = 0 ORDER BY s.position`
  ).bind(user.id).all<any>();
  const spaces = results.map(s => ({ ...s, section: s.section || sectionFor(s.kind), settings: parse(s.settings), level: levelFor(user, s, s.member_level) })).filter(s => s.level !== 'none');
  const users = (await env.DB.prepare("SELECT id, name, email, role FROM users WHERE role != 'applicant' AND disabled = 0 ORDER BY name").all()).results;
  const programs = (await env.DB.prepare('SELECT id, name, short, description, lead_id, position FROM programs WHERE archived = 0 ORDER BY position, name').all()).results;
  const site = await readSettings(env);
  const settings = { event_categories: site.event_categories, notice_categories: site.notice_categories, currency: site.currency, timezone: site.timezone, working_days: site.working_days };
  return json({ settings, programs, spaces, users, templates: TEMPLATES.map(t => ({ id: t.id, name: t.name, kind: t.kind, section: t.section, description: t.description, icon: t.icon, color: t.color })), fieldTypes: FIELD_TYPES });
});

// ---------------------------------------------------------------------------------------------- spaces

on('POST', '/api/spaces/starter', async ({ env, req, user }) => {
  requireAdmin(user);
  const ids = await createStarterSpaces(env);
  await audit(env, req, user.id, 'space.starter', '', { created: ids.length });
  return json({ ids });
});

on('POST', '/api/spaces', async ({ env, req, user }) => {
  requireAdmin(user);
  const b = await body(req);
  const t = TEMPLATES.find(x => x.id === b.template) || {
    id: 'blank', name: 'New space', key: 'NEW', kind: ['tracker', 'directory', 'crm', 'program'].includes(b.kind) ? b.kind : 'tracker', section: SECTIONS.includes(b.section) ? b.section : undefined,
    icon: 'layers', color: 'blue', description: '', stages: [['To do', 'gray', 'open'], ['In progress', 'orange', 'active'], ['Done', 'green', 'done']], fields: [['Notes', 'longtext']],
    settings: { titleLabel: 'Title', defaultView: 'kanban' },
  } as any;
  const id = await createFromTemplate(env, t, { name: str(b.name, 80) || undefined, key: str(b.key, 6) || undefined });
  await audit(env, req, user.id, 'space.create', id, { template: t.id });
  return json({ id });
});

on('GET', '/api/spaces/:id', async ({ env, req, user, params: [id] }) => {
  const { space, level } = await requireSpace(env, user, id, 'view');
  const archived = new URL(req.url).searchParams.get('archived') === '1' ? 1 : 0;
  const [stages, fields, items] = await Promise.all([
    loadStages(env, id), loadFields(env, id),
    env.DB.prepare('SELECT * FROM items WHERE space_id = ? AND archived = ? ORDER BY position, seq').bind(id, archived).all<any>(),
  ]);
  let scores: Record<string, any> = {};
  if (space.kind === 'program') {
    const { results } = await env.DB.prepare(
      'SELECT e.item_id, AVG(e.total) AS avg, COUNT(*) AS n FROM evaluations e JOIN items i ON i.id = e.item_id WHERE i.space_id = ? AND e.stage_id = i.stage_id GROUP BY e.item_id'
    ).bind(id).all<any>();
    scores = Object.fromEntries(results.map(r => [r.item_id, { avg: Math.round(r.avg * 10) / 10, n: r.n }]));
  }
  const { results: linkRows } = await env.DB.prepare(
    'SELECT DISTINCT l.to_item FROM links l JOIN items i ON i.id = l.from_item WHERE i.space_id = ?').bind(id).all<any>();
  return json({
    space: { ...space, settings: parse(space.settings), member_level: undefined }, level, stages, fields,
    items: items.results.map(i => ({ ...outItem(i, space.key), score: scores[i.id] })),
    refs: await refsFor(env, user, linkRows.map(r => r.to_item)),
  });
});

/** Space structure without its records: stages with counts, fields, access. Rows come from /items. */
on('GET', '/api/spaces/:id/meta', async ({ env, user, params: [id] }) => {
  const { space, level } = await requireSpace(env, user, id, 'view');
  const [stages, fields, counts] = await Promise.all([loadStages(env, id), loadFields(env, id),
    env.DB.prepare('SELECT stage_id, COUNT(*) AS n FROM items WHERE space_id = ? AND archived = 0 GROUP BY stage_id').bind(id).all<any>()]);
  const by = Object.fromEntries(counts.results.map(r => [r.stage_id ?? '', r.n]));
  return json({ space: { ...space, settings: parse(space.settings), member_level: undefined }, level, fields,
    stages: stages.map((g: any) => ({ ...g, count: by[g.id] || 0 })), total: counts.results.reduce((a, r) => a + r.n, 0) });
});

const OWN_SORT: Record<string, string> = { updated: 'i.updated_at', created: 'i.created_at', title: 'LOWER(i.title)', position: 'i.position' };
const ITEM_SORT: Record<string, string> = {
  stage: '(SELECT position FROM stages WHERE id = i.stage_id)', status: 'i.status', due: 'i.due_date', owner: '(SELECT LOWER(name) FROM users WHERE id = i.owner_id)',
  score: '(SELECT AVG(total) FROM evaluations e WHERE e.item_id = i.id AND e.stage_id = i.stage_id)', milestones: "(SELECT AVG(status = 'done') FROM milestones WHERE item_id = i.id)",
};
/** Records of a space, one page at a time (cursor over a unique ordered key: A5). Search, stage filter and sort run on the server. */
on('GET', '/api/spaces/:id/items', async ({ env, req, user, params: [id] }) => {
  const { space } = await requireSpace(env, user, id, 'view');
  const p = new URL(req.url).searchParams;
  const limit = Math.min(Math.max(Number(p.get('limit')) || 100, 1), 200);
  const fields = await loadFields(env, id);
  const where = ['i.space_id = ?', 'i.archived = ?'], args: unknown[] = [id, p.get('archived') === '1' ? 1 : 0];
  // Filters (docs/DESIGN.md 4.3): any combination of fields. A repeated parameter means any of those values;
  // fo.<key> picks the operator for field f.<key>: is, not, contains, empty, notempty, gte, lte.
  const many = (k: string, max = 50) => [...new Set(p.getAll(k).map(v => str(v, 200)).filter(Boolean))].slice(0, max);
  const marks = (n: number) => Array(n).fill('?').join(',');
  const stages = many('stage');
  if (stages.length) { where.push(`i.stage_id IN (${marks(stages.length)})`); args.push(...stages); }
  if (p.get('mine') === '1') { where.push('i.owner_id = ?'); args.push(user.id); }
  const statuses = many('status').filter(v => (STATUSES as readonly string[]).includes(v));
  if (statuses.length) { where.push(`i.status IN (${marks(statuses.length)})`); args.push(...statuses); }
  const tags = many('tag').map(t => t.slice(0, 40));
  if (tags.length) { where.push(`EXISTS (SELECT 1 FROM json_each(i.tags) j WHERE j.value IN (${marks(tags.length)}))`); args.push(...tags); }
  if (p.get('evaluator') === 'me') { where.push('EXISTS (SELECT 1 FROM evaluators v WHERE v.item_id = i.id AND v.stage_id = i.stage_id AND v.user_id = ?)'); args.push(user.id); }
  const term = str(p.get('q'), 100).toLowerCase();
  if (term) for (const w of term.split(/\s+/).slice(0, 5)) { const pat = `%${w.replace(/[%_\\]/g, '\\$&')}%`; where.push("(LOWER(i.title) LIKE ? ESCAPE '\\' OR LOWER(i.data) LIKE ? ESCAPE '\\')"); args.push(pat, pat); }
  for (const f of fields) {
    // Keys come from the space's own fields (validated: S3), never from the address.
    const op = p.get(`fo.${f.key}`) || 'is', vals = many(`f.${f.key}`, 20);
    const col = `json_extract(i.data, '$.${f.key}')`, list = f.type === 'link' || f.type === 'multiselect';
    const blank = `(${col} IS NULL OR ${col} = '' OR ${col} = '[]' OR ${col} = 0 AND '${f.type}' = 'checkbox')`;
    if (op === 'empty') { where.push(blank); continue; }
    if (op === 'notempty') { where.push(`NOT ${blank}`); continue; }
    if (!vals.length) continue;
    if (op === 'contains') { where.push(`LOWER(CAST(${col} AS TEXT)) LIKE ? ESCAPE '\\'`); args.push(`%${vals[0].toLowerCase().replace(/[%_\\]/g, '\\$&')}%`); continue; }
    if (op === 'gte' || op === 'lte') {
      const cmp = op === 'gte' ? '>=' : '<=';
      if (f.type === 'number' && Number.isFinite(Number(vals[0]))) { where.push(`CAST(${col} AS REAL) ${cmp} ?`); args.push(Number(vals[0])); }
      else if (f.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(vals[0])) { where.push(`${col} ${cmp} ?`); args.push(vals[0]); }
      continue;
    }
    // An unticked checkbox is usually stored as nothing at all, so "is No" means blank.
    if (f.type === 'checkbox' && vals.length === 1) { where.push(vals[0] === '1' ? `${col} = 1` : blank); continue; }
    const v = vals;
    const hit = list ? `EXISTS (SELECT 1 FROM json_each(i.data, '$.${f.key}') j WHERE j.value IN (${marks(v.length)}))` : `${col} IN (${marks(v.length)})`;
    where.push(op === 'not' ? (list ? `NOT ${hit}` : `(${col} IS NULL OR NOT ${hit})`) : hit); args.push(...v);
  }
  const total = p.get('after') ? null : (await env.DB.prepare(`SELECT COUNT(*) AS n FROM items i WHERE ${where.join(' AND ')}`).bind(...args).first<any>())!.n;
  // Sort key: a column, or a field (validated against the space's own field keys: S3). Blanks come last either way, as in a spreadsheet;
  // the record's own columns are never blank, so their index serves the order.
  const sortParam = p.get('sort') || 'updated', asc = sortParam === 'title' || sortParam === 'position' ? p.get('dir') !== 'desc' : p.get('dir') === 'asc';
  const sf = fields.find(f => f.key === sortParam && !['link', 'multiselect', 'longtext'].includes(f.type)), value = sf && `json_extract(i.data, '$.${sf.key}')`;
  const maybe = sf ? (sf.type === 'user' ? `(SELECT LOWER(name) FROM users WHERE id = ${value})` : ['number', 'date', 'checkbox'].includes(sf.type) ? value : `LOWER(${value})`) : ITEM_SORT[sortParam];
  const own = OWN_SORT[sortParam] ?? (maybe ? '' : OWN_SORT.updated), expr = own || `COALESCE(${maybe}, '')`, blank = own ? '0' : `(${expr} = '')`;
  let cur: any[] | null = null;
  try { const a = p.get('after'); cur = a ? JSON.parse(decodeURIComponent(escape(atob(a)))) : null; } catch { cur = null; }
  if (Array.isArray(cur) && cur.length === 3) {
    const next = `(${expr} ${asc ? '>' : '<'} ? OR (${expr} = ? AND i.id > ?))`;
    if (own) { where.push(next); args.push(cur[1], cur[1], cur[2]); }
    else { where.push(`(${blank} > ? OR (${blank} = ? AND ${next}))`); args.push(cur[0], cur[0], cur[1], cur[1], cur[2]); }
  }
  const { results } = await env.DB.prepare(`SELECT i.*, ${expr} AS _k, ${blank} AS _b FROM items i WHERE ${where.join(' AND ')} ORDER BY ${own ? '' : `${blank}, `}${expr} ${asc ? 'ASC' : 'DESC'}, i.id LIMIT ?`).bind(...args, limit + 1).all<any>();
  const more = results.length > limit, rows = results.slice(0, limit);
  let scores: Record<string, any> = {};
  if (space.kind === 'program' && rows.length) {
    const { results: sc } = await env.DB.prepare(`SELECT e.item_id, AVG(e.total) AS avg, COUNT(*) AS n FROM evaluations e JOIN items i ON i.id = e.item_id
      WHERE e.item_id IN (SELECT value FROM json_each(?)) AND e.stage_id = i.stage_id GROUP BY e.item_id`).bind(JSON.stringify(rows.map(r => r.id))).all<any>();
    scores = Object.fromEntries(sc.map(r => [r.item_id, { avg: Math.round(r.avg * 10) / 10, n: r.n }]));
  }
  let ms: Record<string, any> = {};
  if (space.role === 'cohort' && rows.length) {
    const { results: m } = await env.DB.prepare(`SELECT item_id, COUNT(*) AS total, SUM(status = 'done') AS done FROM milestones WHERE item_id IN (SELECT value FROM json_each(?)) GROUP BY item_id`)
      .bind(JSON.stringify(rows.map(r => r.id))).all<any>();
    ms = Object.fromEntries(m.map(r => [r.item_id, { done: r.done, total: r.total }]));
  }
  const items = rows.map(({ _k, _b, ...i }) => ({ ...outItem(i), score: scores[i.id], milestones: space.role === 'cohort' ? ms[i.id] ?? { done: 0, total: 0 } : undefined }));
  const last = rows[rows.length - 1];
  return json({ rows: items, total, refs: await refsFor(env, user, items.flatMap(i => linkIds(fields, i.data))),
    next: more && last ? btoa(unescape(encodeURIComponent(JSON.stringify([last._b, last._k, last.id])))) : null });
});

on('PATCH', '/api/spaces/:id', async ({ env, req, user, params: [id] }) => {
  const { space } = await requireSpace(env, user, id, 'manage');
  const b = await body(req);
  const old = parse(space.settings);
  const settings = { ...old, ...(b.settings && typeof b.settings === 'object' ? b.settings : {}) };
  // Publishing puts a space's public fields on the open internet: superadmin only, and always audited.
  if (!!settings.publish !== !!old.publish) {
    requireOwner(user);
    if (space.kind !== 'directory') throw new HttpError(400, 'Only directories can be published');
    await audit(env, req, user.id, settings.publish ? 'space.publish' : 'space.unpublish', id);
  }
  const section = SECTIONS.includes(b.section) ? b.section : space.section;
  await env.DB.prepare('UPDATE spaces SET section = ?, name = ?, icon = ?, color = ?, description = ?, default_level = ?, settings = ? WHERE id = ?').bind(section,
    str(b.name ?? space.name, 80) || space.name, str(b.icon ?? space.icon, 40), COLORS.includes(b.color) ? b.color : space.color,
    str(b.description ?? space.description, 500), ['none', 'view', 'edit'].includes(b.default_level) ? b.default_level : space.default_level,
    JSON.stringify(settings).slice(0, 20000), id).run();
  if (b.default_level && b.default_level !== space.default_level) await audit(env, req, user.id, 'space.access', id, { default_level: b.default_level });
  await notify(env, id, { t: 'space' });
  return json({ ok: true });
});

on('DELETE', '/api/spaces/:id', async ({ env, req, user, params: [id] }) => {
  requireOwner(user);
  await env.DB.prepare('UPDATE spaces SET archived = 1 WHERE id = ?').bind(id).run();
  await audit(env, req, user.id, 'space.archive', id);
  return json({ ok: true });
});

// Copies stages, fields and settings (not records): next year's edition of a campaign in one step.
on('POST', '/api/spaces/:id/duplicate', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const { space } = await requireSpace(env, user, id, 'view');
  const b = await body(req);
  const [stages, fields] = await Promise.all([loadStages(env, id), loadFields(env, id)]);
  const t = {
    id: 'copy', name: space.name, key: space.key, kind: space.kind, section: space.section || sectionFor(space.kind), icon: space.icon, color: space.color, description: space.description,
    stages: stages.map(g => [g.name, g.color, g.kind, g.public_label]),
    fields: [],
    settings: { ...parse(space.settings), open: false, publish: false, evalForm: undefined },
  } as any;
  const name = str(b.name, 80) || `${space.name} (copy)`, year = name.match(/20(\d\d)/)?.[1];
  // A copy may go to another program (a new campaign that reuses this one's rounds).
  const programId = b.program_id && b.program_id !== space.program_id
    ? (await env.DB.prepare('SELECT id FROM programs WHERE id = ? AND archived = 0').bind(str(b.program_id, 40)).first<any>())?.id ?? (() => { throw new HttpError(404, 'Program not found'); })()
    : space.program_id;
  const newId = await createFromTemplate(env, t, { name, key: str(b.key, 6) || (year ? space.key.replace(/\d+$/, '') + year : space.key), programId, role: space.role });
  await env.DB.batch(fields.map((f: any) => env.DB.prepare('INSERT INTO fields (id,space_id,key,label,type,options,position,on_card,required,public) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(uid(), newId, f.key, f.label, f.type, JSON.stringify(f.options), f.position, f.on_card, f.required, f.public))
    .concat(stages.map((g: any, i: number) => env.DB.prepare('UPDATE stages SET settings = ? WHERE space_id = ? AND position = ?').bind(JSON.stringify(g.settings || {}), newId, i))));
  await audit(env, req, user.id, 'space.duplicate', newId, { from: id });
  return json({ id: newId });
});

on('PUT', '/api/spaces/:id/stages', async ({ env, req, user, params: [id] }) => {
  await requireSpace(env, user, id, 'manage');
  const list = (await body(req)).stages;
  if (!Array.isArray(list) || !list.length || list.length > 30) throw new HttpError(400, 'A space needs between 1 and 30 stages');
  const old = await loadStages(env, id);
  const keep = list.map((s: any, i: number) => ({
    id: old.some(o => o.id === s.id) ? s.id : uid(), name: str(s.name, 60) || `Stage ${i + 1}`,
    color: COLORS.includes(s.color) ? s.color : 'gray', kind: ['open', 'active', 'done', 'closed'].includes(s.kind) ? s.kind : 'open',
    public_label: str(s.public_label, 60), position: i,
  }));
  const removed = old.filter(o => !keep.some((k: any) => k.id === o.id)).map(o => o.id);
  await env.DB.batch([
    ...keep.map((s: any) => env.DB.prepare('INSERT INTO stages (id,space_id,name,color,kind,public_label,position) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, color=excluded.color, kind=excluded.kind, public_label=excluded.public_label, position=excluded.position')
      .bind(s.id, id, s.name, s.color, s.kind, s.public_label || s.name, s.position)),
    // Records in a removed stage move to the first stage rather than disappearing.
    env.DB.prepare('UPDATE items SET stage_id = ? WHERE space_id = ? AND stage_id IN (SELECT value FROM json_each(?))').bind(keep[0].id, id, JSON.stringify(removed)),
    env.DB.prepare('DELETE FROM stages WHERE space_id = ? AND id IN (SELECT value FROM json_each(?))').bind(id, JSON.stringify(removed)),
  ]);
  await audit(env, req, user.id, 'space.stages', id, { count: keep.length, removed: removed.length });
  await notify(env, id, { t: 'space' });
  return json({ ok: true });
});

/** A link field's target is fixed once created (like its type); only "several" can change. Directory targets carry kind and staff. */
function linkOptions(fixed: any, edit: any) {
  const multiple = !!edit?.multiple;
  if (fixed?.target === 'organizations' || fixed?.target === 'people') return {
    target: fixed.target, multiple,
    ...(fixed.target === 'organizations' && ['startup', 'corporate'].includes(fixed.kind) ? { kind: fixed.kind } : {}),
    ...(fixed.target === 'people' && fixed.staff ? { staff: true } : {}),
  };
  return { space: str(fixed?.space, 40), multiple };
}

on('PUT', '/api/spaces/:id/fields', async ({ env, req, user, params: [id] }) => {
  await requireSpace(env, user, id, 'manage');
  const list = (await body(req)).fields;
  if (!Array.isArray(list) || list.length > 80) throw new HttpError(400, 'Up to 80 fields per space');
  const old = await loadFields(env, id);
  const used = new Set<string>(['title', 'name']);
  const rows = list.map((f: any, i: number) => {
    const prev = old.find(o => o.id === f.id);
    const type = prev ? prev.type : (FIELD_TYPES as readonly string[]).includes(f.type) ? f.type : 'text';   // a field's type is fixed once data exists
    let key = prev?.key || slug(str(f.label, 60));
    while (used.has(key)) key = `${key}_2`;
    used.add(key);
    const o = f.options || {};
    const options = type === 'select' || type === 'multiselect'
      ? { choices: [...new Set((Array.isArray(o.choices) ? o.choices : []).map((c: unknown) => str(c, 100)).filter(Boolean))].slice(0, 200) }
      : type === 'link' ? linkOptions(prev ? prev.options : o, o) : {};
    return { id: prev?.id || uid(), key, label: str(f.label, 60) || key, type, options: JSON.stringify(options), position: i, on_card: +!!f.on_card, required: +!!f.required, public: +!!f.public };
  });
  const removed = old.filter(o => !rows.some((r: any) => r.id === o.id)).map(o => o.id);
  // Removals first, so a new field may reuse a removed field's key.
  await env.DB.batch([
    env.DB.prepare('DELETE FROM fields WHERE space_id = ? AND id IN (SELECT value FROM json_each(?))').bind(id, JSON.stringify(removed)),
    env.DB.prepare('DELETE FROM links WHERE field_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(removed)),
    ...rows.map((f: any) => env.DB.prepare('INSERT INTO fields (id,space_id,key,label,type,options,position,on_card,required,public) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET label=excluded.label, options=excluded.options, position=excluded.position, on_card=excluded.on_card, required=excluded.required, public=excluded.public')
      .bind(f.id, id, f.key, f.label, f.type, f.options, f.position, f.on_card, f.required, f.public)),
  ]);
  await audit(env, req, user.id, 'space.fields', id, { count: rows.length, removed: removed.length });
  await notify(env, id, { t: 'space' });
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- items

export async function itemWithSpace(env: Env, user: User, itemId: string, need: Level) {
  const item = await env.DB.prepare('SELECT * FROM items WHERE id = ?').bind(itemId).first<any>();
  if (!item) throw new HttpError(404, 'Record not found');
  const { space, level } = await requireSpace(env, user, item.space_id, need);
  return { item, space, level };
}

on('POST', '/api/spaces/:id/items', async ({ env, req, user, params: [id] }) => {
  const { space } = await requireSpace(env, user, id, 'edit');
  const b = await body(req);
  const [fields, stages] = await Promise.all([loadFields(env, id), loadStages(env, id)]);
  const data = cleanData(fields, b.data || {});
  const refs = await refsFor(env, user, linkIds(fields, data));
  const title = str(b.title, 300) || composeTitle(space, fields, data, refs) || 'Untitled';
  const stage = stages.find(s => s.id === b.stage_id) || stages[0];
  const seq = (await env.DB.prepare('UPDATE spaces SET seq = seq + 1 WHERE id = ? RETURNING seq').bind(id).first<any>())!.seq;
  const itemId = uid(), t = now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO items (id,space_id,seq,title,stage_id,data,position,owner_id,due_date,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(itemId, id, seq, title, stage?.id ?? null, JSON.stringify(data), t, await staffIdByEmailOrId(env, b.owner_id), b.due_date ? coerce({ type: 'date', label: 'Due date' } as Field, b.due_date) : null, user.id, t, t),
    env.DB.prepare('INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)').bind(itemId, user.id, t, 'created', null, title),
    ...linkStatements(env, fields, itemId, data),
  ]);
  await notify(env, id, { t: 'item', id: itemId });
  return json({ id: itemId });
});

on('GET', '/api/items/:id', async ({ env, user, params: [id] }) => {
  const { item, space, level } = await itemWithSpace(env, user, id, 'view');
  const [fields, stages] = await Promise.all([loadFields(env, space.id), loadStages(env, space.id)]);
  const [history, back, evals] = await Promise.all([
    env.DB.prepare('SELECT h.*, u.name AS user_name FROM history h LEFT JOIN users u ON u.id = h.user_id WHERE h.item_id = ? ORDER BY h.at DESC, h.id DESC LIMIT 200').bind(id).all(),
    env.DB.prepare(`SELECT l.from_item AS id, f.label AS via, i.created_at, i.updated_at, g.name AS stage_name, i.data FROM links l JOIN fields f ON f.id = l.field_id JOIN items i ON i.id = l.from_item
      LEFT JOIN stages g ON g.id = i.stage_id WHERE l.to_item = ? AND i.archived = 0 ORDER BY i.updated_at DESC LIMIT 500`).bind(id).all<any>(),
    space.kind === 'program'
      ? env.DB.prepare('SELECT e.*, u.name AS user_name, g.name AS stage_name FROM evaluations e LEFT JOIN users u ON u.id = e.user_id LEFT JOIN stages g ON g.id = e.stage_id WHERE e.item_id = ? ORDER BY e.at DESC').bind(id).all<any>()
      : Promise.resolve({ results: [] as any[] }),
  ]);
  const out = outItem(item, space.key);
  const refs = await refsFor(env, user, [...linkIds(fields, out.data), ...back.results.map(b => b.id)]);
  const backlinks = back.results.filter(b => refs[b.id]?.space_id).map(b => { const d = parse(b.data); return { ...b, ...refs[b.id], data: undefined, date: d.date || d.connect_date || d.start_date || null }; });
  return json({ item: out, level, fields, stages, history: history.results, backlinks, refs, evaluations: evals.results.map(e => ({ ...e, scores: parse(e.scores) })) });
});

on('PATCH', '/api/items/:id', async ({ env, req, user, params: [id] }) => {
  // The panel sends the version it showed (If-Match): a newer save wins and this one is refused. Board moves send none: they
  // re-read and retry once, since they only set the stage or position on top of whatever is there now.
  const seen = req.headers.get('if-match'), b = await body(req);
  for (let attempt = 0; ; attempt++) {
    try { return await saveItem(env, user, id, b, seen ? Number(seen.replace(/"/g, '')) : null); }
    catch (e) { if (!isConflict(e)) throw e; if (seen || attempt) throw new HttpError(412, STALE); }
  }
});

const STALE = 'Someone else changed this record. It has been reloaded; make your change again.';
async function saveItem(env: Env, user: User, id: string, b: any, seen: number | null) {
  const { item, space } = await itemWithSpace(env, user, id, 'edit');
  if (seen !== null && seen !== item.updated_at) throw new HttpError(412, STALE);
  const fields = await loadFields(env, space.id);
  const oldData = parse(item.data);
  const patch = b.data ? cleanData(fields, b.data) : {};
  const data = { ...oldData, ...patch };
  const next: any = { title: item.title, stage_id: item.stage_id, owner_id: item.owner_id, due_date: item.due_date, archived: item.archived, position: item.position };
  if ('title' in b) next.title = str(b.title, 300) || item.title;
  if ('stage_id' in b) {
    if (!(await env.DB.prepare('SELECT 1 FROM stages WHERE id = ? AND space_id = ?').bind(b.stage_id, space.id).first())) throw new HttpError(400, 'Unknown stage');
    next.stage_id = b.stage_id;
  }
  if ('owner_id' in b) next.owner_id = await staffIdByEmailOrId(env, b.owner_id);
  if ('due_date' in b) next.due_date = b.due_date ? coerce({ type: 'date', label: 'Due date' } as Field, b.due_date) : null;
  if ('archived' in b) next.archived = b.archived ? 1 : 0;
  if (typeof b.position === 'number' && Number.isFinite(b.position)) next.position = b.position;

  const t = now(), hist: D1PreparedStatement[] = [];
  const log = (field: string, before: unknown, after: unknown) => {
    if (JSON.stringify(before ?? null) !== JSON.stringify(after ?? null))
      hist.push(env.DB.prepare('INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)')
        .bind(id, user.id, t, field, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after)));
  };
  for (const k of ['title', 'stage_id', 'owner_id', 'due_date', 'archived'] as const) log(k, item[k], next[k]);
  for (const k of Object.keys(patch)) log(`data.${k}`, oldData[k], patch[k]);

  await env.DB.batch([
    unchanged(env.DB, 'items', id, item.updated_at),   // the data below was merged onto this version; abort if another save got in first
    env.DB.prepare('UPDATE items SET title = ?, stage_id = ?, owner_id = ?, due_date = ?, archived = ?, position = ?, data = ?, updated_at = ? WHERE id = ?')
      .bind(next.title, next.stage_id, next.owner_id, next.due_date, next.archived, next.position, JSON.stringify(data), t, id),
    ...hist, ...linkStatements(env, fields, id, data, Object.keys(patch)),
  ]);
  if (space.role === 'campaign' && next.stage_id !== item.stage_id && item.status === 'active') await roundMail(env, user, space, next.stage_id, 'promotion', [id]);
  await notify(env, space.id, { t: 'item', id });
  return json({ ok: true, version: t });
}

on('DELETE', '/api/items/:id', async ({ env, req, user, params: [id] }) => {
  const { item, space } = await itemWithSpace(env, user, id, 'manage');
  await env.DB.batch([...(await toTrash(env, 'item', [id], user.id)), env.DB.prepare('DELETE FROM items WHERE id = ?').bind(id)]);
  await audit(env, req, user.id, 'item.delete', space.name, item.title);
  await notify(env, space.id, { t: 'removed', id });
  return json({ ok: true });
});

on('POST', '/api/spaces/:id/bulk', async ({ env, req, user, params: [id] }) => {
  const b = await body(req);
  const ids = (Array.isArray(b.ids) ? b.ids : []).map((x: unknown) => str(x, 40)).slice(0, 1000);
  const { space } = await requireSpace(env, user, id, b.action === 'delete' ? 'manage' : 'edit');
  const J = JSON.stringify(ids), t = now();
  const scope = 'space_id = ? AND id IN (SELECT value FROM json_each(?))';
  if (b.action === 'move') {
    if (!(await env.DB.prepare('SELECT 1 FROM stages WHERE id = ? AND space_id = ?').bind(b.stage_id, id).first())) throw new HttpError(400, 'Unknown stage');
    const { results: moving } = await env.DB.prepare(`SELECT id FROM items WHERE ${scope} AND stage_id IS NOT ? AND status = 'active'`).bind(id, J, b.stage_id).all<any>();
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO history (item_id,user_id,at,field,before,after) SELECT id, ?, ?, 'stage_id', json_quote(stage_id), json_quote(?) FROM items WHERE ${scope} AND stage_id IS NOT ?`).bind(user.id, t, b.stage_id, id, J, b.stage_id),
      env.DB.prepare(`UPDATE items SET stage_id = ?, updated_at = ? WHERE ${scope}`).bind(b.stage_id, t, id, J),
    ]);
    if (space.role === 'campaign') await roundMail(env, user, space, b.stage_id, 'promotion', moving.map(m => m.id));
  } else if (b.action === 'archive' || b.action === 'unarchive') {
    await env.DB.prepare(`UPDATE items SET archived = ?, updated_at = ? WHERE ${scope}`).bind(b.action === 'archive' ? 1 : 0, t, id, J).run();
  } else if (b.action === 'delete') {
    const { results: mine } = await env.DB.prepare(`SELECT id FROM items WHERE ${scope}`).bind(id, J).all<any>();
    const own = mine.map(m => m.id);
    await env.DB.batch([...(await toTrash(env, 'item', own, user.id)), env.DB.prepare(`DELETE FROM items WHERE ${scope}`).bind(id, JSON.stringify(own))]);
    await audit(env, req, user.id, 'item.bulk_delete', space.key, { count: ids.length });
  } else return json(await pipelineBulk(env, req, user, space, ids, b));
  await notify(env, id, { t: 'space' });
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- recycle bin

on('GET', '/api/spaces/:id/trash', async ({ env, user, params: [id] }) => {
  await requireSpace(env, user, id, 'manage');
  return json({ rows: await listTrash(env, { space: id }), days: KEEP_DAYS });
});

/** Restores any binned record the caller could have deleted: items need manage on their space, directory records an admin. */
on('POST', '/api/trash/:id/restore', async ({ env, req, user, params: [id] }) => {
  const bin = await env.DB.prepare('SELECT kind, space_id, title FROM trash WHERE id = ?').bind(id).first<any>();
  if (!bin) throw new HttpError(404, 'This record is no longer in the recycle bin');
  if (bin.kind === 'item') {
    if (!(await env.DB.prepare('SELECT 1 FROM spaces WHERE id = ?').bind(bin.space_id).first())) throw new HttpError(409, 'It cannot be restored: the space it belonged to has been deleted.');
    await requireSpace(env, user, bin.space_id, 'manage');
  } else requireAdmin(user);
  const r = await restore(env, id, async root => {
    if (bin.kind === 'item' && root.stage_id && !(await env.DB.prepare('SELECT 1 FROM stages WHERE id = ?').bind(root.stage_id).first()))
      root.stage_id = (await env.DB.prepare('SELECT id FROM stages WHERE space_id = ? ORDER BY position LIMIT 1').bind(root.space_id).first<any>())?.id ?? null;
    if (bin.kind === 'person' && root.user_id && await env.DB.prepare('SELECT 1 FROM people WHERE user_id = ?').bind(root.user_id).first()) root.user_id = null;
  });
  await audit(env, req, user.id, `${bin.kind}.restore`, bin.title);
  if (bin.kind === 'item') await notify(env, bin.space_id, { t: 'space' });
  return json({ ok: true, trimmed: r.trimmed });
});

// ---------------------------------------------------------------------------------------------- import / export

on('POST', '/api/spaces/:id/import', async ({ env, req, user, params: [id] }) => {
  const { space } = await requireSpace(env, user, id, 'edit');
  const b = await body(req);
  const rows: any[] = Array.isArray(b.rows) ? b.rows.slice(0, 250) : [];
  const opt = b.options || {};
  const [fields, stages] = await Promise.all([loadFields(env, id), loadStages(env, id)]);
  const errors: { row: number; message: string }[] = [];
  let createdLinks = 0;

  // Stages: match by name; optionally create the ones the sheet uses that do not exist yet.
  const stageBy = new Map(stages.map(s => [s.name.toLowerCase(), s.id]));
  if (opt.createMissingStages) {
    const fresh = [...new Set(rows.map(r => str(r.stage, 60)).filter(s => s && !stageBy.has(s.toLowerCase())))].slice(0, 20);
    for (const [i, name] of fresh.entries()) {
      const sid = uid();
      await env.DB.prepare('INSERT INTO stages (id,space_id,name,color,kind,public_label,position) VALUES (?,?,?,?,?,?,?)').bind(sid, id, name, 'gray', 'active', name, stages.length + i).run();
      stageBy.set(name.toLowerCase(), sid);
    }
  }

  // Link fields: resolve names to records in the target space, creating missing ones if asked.
  const linkMaps = new Map<string, Map<string, string>>();
  // Directory links: match organisations and people by their alternate key (normalised name), creating missing ones if asked.
  for (const f of fields.filter(f => f.type === 'link' && (f.options.target === 'organizations' || f.options.target === 'people'))) {
    const names = [...new Set(rows.flatMap(r => splitNames(r.data?.[f.key])))];
    const m = new Map<string, string>();
    const keys = JSON.stringify(names.map(nameKey));
    const { results } = f.options.target === 'organizations'
      ? await env.DB.prepare('SELECT id, name_key FROM organizations WHERE name_key IN (SELECT value FROM json_each(?))').bind(keys).all<any>()
      : await env.DB.prepare('SELECT id, name_key FROM people WHERE name_key IN (SELECT value FROM json_each(?)) ORDER BY updated_at DESC').bind(keys).all<any>();
    for (const r of results) if (!m.has(r.name_key)) m.set(r.name_key, r.id);
    for (const n of names.filter(n => !m.has(nameKey(n)))) {
      if (!opt.createMissingLinks) continue;
      if (f.options.target === 'organizations') {
        const k = f.options.kind;
        const o = await createOrganization(env, user, { name: n, kind: k || 'other', startup: k === 'startup' ? {} : undefined, corporate: k === 'corporate' ? {} : undefined });
        m.set(nameKey(n), o.id); if (!o.existing) createdLinks++;
      } else {
        const pid = uid(), t = now();
        await env.DB.prepare('INSERT OR IGNORE INTO people (id,full_name,name_key,source,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?)').bind(pid, n.slice(0, 200), nameKey(n), `Import into ${space.name}`, user.id, t, t).run();
        m.set(nameKey(n), pid); createdLinks++;
      }
    }
    linkMaps.set(f.key, new Map(names.filter(n => m.has(nameKey(n))).map(n => [n.toLowerCase(), m.get(nameKey(n))!] as [string, string])));
  }
  for (const f of fields.filter(f => f.type === 'link' && f.options.space)) {
    const target = f.options.space;
    const lvl = await requireSpace(env, user, target, 'view').then(r => r.level).catch(() => 'none');
    if (lvl === 'none') continue;
    const { results } = await env.DB.prepare('SELECT id, title FROM items WHERE space_id = ?').bind(target).all<any>();
    const m = new Map(results.map(r => [r.title.trim().toLowerCase(), r.id]));
    const names = [...new Set(rows.flatMap(r => splitNames(r.data?.[f.key])))];
    const missing = names.filter(n => !m.has(n.toLowerCase()));
    if (missing.length && opt.createMissingLinks && (lvl === 'edit' || lvl === 'manage')) {
      const tStage = (await env.DB.prepare('SELECT id FROM stages WHERE space_id = ? ORDER BY position LIMIT 1').bind(target).first<any>())?.id ?? null;
      const top = (await env.DB.prepare('UPDATE spaces SET seq = seq + ? WHERE id = ? RETURNING seq').bind(missing.length, target).first<any>())!.seq;
      const recs = missing.map((title, i) => ({ id: uid(), seq: top - missing.length + 1 + i, title: title.slice(0, 300) }));
      const t = now();
      await env.DB.prepare(`INSERT INTO items (id,space_id,seq,title,stage_id,data,position,created_by,created_at,updated_at)
        SELECT json_extract(value,'$.id'), ?, json_extract(value,'$.seq'), json_extract(value,'$.title'), ?, '{}', ?, ?, ?, ? FROM json_each(?)`)
        .bind(target, tStage, t, user.id, t, t, JSON.stringify(recs)).run();
      recs.forEach(r => m.set(r.title.toLowerCase(), r.id));
      createdLinks += recs.length;
      await notify(env, target, { t: 'space' });
    }
    linkMaps.set(f.key, m);
  }

  // 'title': a directory lists each name once. 'exact': a tracker skips only rows identical in every field.
  const dupMode = opt.skipDuplicates === 'title' || opt.skipDuplicates === 'exact' ? opt.skipDuplicates : null;
  const dupKey = (title: string, data: string) => dupMode === 'title' ? title.trim().toLowerCase() : `${title.trim().toLowerCase()}\u0000${data}`;
  const existing = dupMode
    ? new Set((await env.DB.prepare('SELECT title, data FROM items WHERE space_id = ?').bind(id).all<any>()).results.map(r => dupKey(r.title, r.data)))
    : new Set<string>();
  const { results: staff } = await env.DB.prepare("SELECT id, email, name FROM users WHERE role != 'applicant'").all<any>();
  const staffBy = new Map(staff.flatMap(u => [[u.email.toLowerCase(), u.id], [u.name.toLowerCase(), u.id]]));

  const out: any[] = [], links: any[] = [];
  let skipped = 0;
  rows.forEach((r, n) => {
    try {
      const raw = { ...(r.data || {}) };
      for (const f of fields) if (f.type === 'link') raw[f.key] = splitNames(raw[f.key]).map(x => linkMaps.get(f.key)?.get(x.toLowerCase())).filter(Boolean);
      const data = cleanData(fields, raw);
      const refTitles: Record<string, any> = {};
      for (const f of fields) if (f.type === 'link') for (const [name, rid] of linkMaps.get(f.key) || []) if ((data[f.key] as string[] | null)?.includes(rid)) refTitles[rid] = { title: titleCase(name, r.data?.[f.key]) };
      const title = str(r.title, 300) || composeTitle(space, fields, data, refTitles);
      if (!title) throw new HttpError(400, 'No title');
      const key = dupKey(title, JSON.stringify(data));
      if (dupMode && existing.has(key)) { skipped++; return; }
      existing.add(key);
      const itemId = uid();
      out.push({
        id: itemId, title, data: JSON.stringify(data),
        stage: stageBy.get(str(r.stage, 60).toLowerCase()) || stages[0]?.id || null,
        owner: staffBy.get(str(r.owner).toLowerCase()) || null,
        due: r.due ? coerce({ type: 'date', label: 'Due date' } as Field, r.due) : null,
      });
      for (const f of fields) if (f.type === 'link') for (const to of (data[f.key] as string[] | null) || []) links.push({ f: itemId, k: f.id, t: to });
    } catch (e) { errors.push({ row: Number(r.row ?? n), message: (e as Error).message }); }
  });

  if (out.length) {
    const top = (await env.DB.prepare('UPDATE spaces SET seq = seq + ? WHERE id = ? RETURNING seq').bind(out.length, id).first<any>())!.seq;
    out.forEach((o, i) => { o.seq = top - out.length + 1 + i; });
    const t = now();
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO items (id,space_id,seq,title,stage_id,data,position,owner_id,due_date,created_by,created_at,updated_at)
        SELECT json_extract(value,'$.id'), ?, json_extract(value,'$.seq'), json_extract(value,'$.title'), json_extract(value,'$.stage'), json_extract(value,'$.data'), ?, json_extract(value,'$.owner'), json_extract(value,'$.due'), ?, ?, ? FROM json_each(?)`)
        .bind(id, t, user.id, t, t, JSON.stringify(out)),
      env.DB.prepare(`INSERT INTO history (item_id,user_id,at,field,before,after) SELECT json_extract(value,'$.id'), ?, ?, 'imported', NULL, json_quote(json_extract(value,'$.title')) FROM json_each(?)`)
        .bind(user.id, t, JSON.stringify(out.map(o => ({ id: o.id, title: o.title })))),
      env.DB.prepare(`INSERT OR IGNORE INTO links (from_item, field_id, to_item) SELECT json_extract(value,'$.f'), json_extract(value,'$.k'), json_extract(value,'$.t') FROM json_each(?)`)
        .bind(JSON.stringify(links)),
    ]);
  }
  await audit(env, req, user.id, 'space.import', space.key, { created: out.length, skipped, errors: errors.length, createdLinks });
  await notify(env, id, { t: 'space' });
  return json({ created: out.length, skipped, errors: errors.slice(0, 50), createdLinks });
});

function splitNames(v: unknown): string[] {
  if (v == null || v === '') return [];
  const arr = Array.isArray(v) ? v : [v];
  return [...new Set(arr.flatMap(x => String(x).split(/[\n;]/)).map(x => x.trim()).filter(Boolean))];
}
const titleCase = (lower: string, raw: unknown) => splitNames(raw).find(x => x.toLowerCase() === lower) || lower;

on('GET', '/api/spaces/:id/export', async ({ env, req, user, params: [id] }) => {
  const { space } = await requireSpace(env, user, id, 'edit');
  const [fields, stages] = await Promise.all([loadFields(env, id), loadStages(env, id)]);
  const { results } = await env.DB.prepare('SELECT * FROM items WHERE space_id = ? AND archived = 0 ORDER BY seq').bind(id).all<any>();
  const refs = await refsFor(env, user, results.flatMap(i => linkIds(fields, parse(i.data))));
  const users = new Map((await env.DB.prepare('SELECT id, name FROM users').all<any>()).results.map(u => [u.id, u.name]));
  const st = new Map(stages.map(s => [s.id, s.name]));
  // Prefix cells that a spreadsheet would run as a formula (CSV injection).
  const cell = (v: unknown) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  const head = [parse(space.settings).titleLabel || 'Title', 'Stage', 'Owner', 'Due date', ...fields.map(f => f.label)];
  const lines = results.map(i => {
    const d = parse(i.data);
    return [i.title, st.get(i.stage_id), users.get(i.owner_id), i.due_date, ...fields.map(f => {
      const v = d[f.key];
      if (f.type === 'link') return (v || []).map((x: string) => refs[x]?.title).join('; ');
      if (f.type === 'user') return users.get(v) || '';
      return Array.isArray(v) ? v.join('; ') : v;
    })].map(cell).join(',');
  });
  await audit(env, req, user.id, 'space.export', space.key, { rows: results.length });
  return new Response('\ufeff' + [head.map(cell).join(','), ...lines].join('\r\n'), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${space.key}-${istDay()}.csv"`, 'cache-control': 'no-store' },
  });
});

// ---------------------------------------------------------------------------------------------- home and search

on('GET', '/api/home', async ({ env, user }) => {
  requireStaff(user);
  const ids = JSON.stringify(await visibleSpaceIds(env, user));
  const today = istDay(), week = istDay(Date.now() + 7 * 864e5);
  const base = `SELECT i.id, i.title, i.due_date, i.space_id, i.owner_id, g.name AS stage_name, json_extract(i.data, '$.priority') AS priority
    FROM items i JOIN spaces s ON s.id = i.space_id LEFT JOIN stages g ON g.id = i.stage_id
    WHERE i.archived = 0 AND s.archived = 0 AND i.space_id IN (SELECT value FROM json_each(?)) AND (g.kind IS NULL OR g.kind NOT IN ('done','closed'))`;
  const [tasks, due, events, activity] = await Promise.all([
    env.DB.prepare(`${base} AND s.role = 'tasks' AND i.owner_id = ? ORDER BY i.due_date IS NULL, i.due_date, i.updated_at DESC LIMIT 50`).bind(ids, user.id).all<any>(),
    env.DB.prepare(`${base} AND s.role != 'tasks' AND i.owner_id = ? AND i.due_date <= ? ORDER BY i.due_date LIMIT 50`).bind(ids, user.id, week).all<any>(),
    env.DB.prepare("SELECT e.id, e.title, e.starts_at, e.venue, e.status, (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status IN ('confirmed','checked_in')) AS registered FROM events e WHERE e.status != 'closed' AND (e.starts_at IS NULL OR e.starts_at >= ?) ORDER BY e.starts_at LIMIT 6").bind(today).all<any>(),
    env.DB.prepare(`SELECT h.item_id AS id, h.field, h.at, u.name AS user_name, i.title, i.space_id FROM history h JOIN items i ON i.id = h.item_id LEFT JOIN users u ON u.id = h.user_id
      WHERE i.space_id IN (SELECT value FROM json_each(?)) AND h.field NOT IN ('imported') AND h.at > ? ORDER BY h.at DESC LIMIT 15`).bind(ids, Date.now() - 14 * 864e5).all<any>(),
  ]);
  return json({ today, tasks: tasks.results, due: due.results, events: events.results, activity: activity.results });
});

on('GET', '/api/search', async ({ env, req, user }) => {
  requireStaff(user);
  const q = str(new URL(req.url).searchParams.get('q'), 100);
  if (q.length < 2) return json({ results: [] });
  const visible = await visibleSpaceIds(env, user), only = new URL(req.url).searchParams.get('space');
  const ids = JSON.stringify(only ? visible.filter(v => v === only) : visible);
  // shortcut: LIKE scan is fine for tens of thousands of rows; switch to an FTS5 table past that.
  const words = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5);
  const titleOnly = new URL(req.url).searchParams.get('title') === '1';
  const where = words.map(() => titleOnly ? "LOWER(i.title) LIKE ? ESCAPE '\\'" : "(LOWER(i.title) LIKE ? ESCAPE '\\' OR LOWER(i.data) LIKE ? ESCAPE '\\')").join(' AND ');
  const args = words.flatMap(w => { const p = `%${w.replace(/[%_\\]/g, '\\$&')}%`; return titleOnly ? [p] : [p, p]; });
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.title, i.space_id, s.name AS space_name, s.role FROM items i JOIN spaces s ON s.id = i.space_id
     WHERE i.archived = 0 AND i.space_id IN (SELECT value FROM json_each(?)) AND ${where}
     ORDER BY CASE WHEN LOWER(i.title) = ? THEN 0 WHEN LOWER(i.title) LIKE ? THEN 1 ELSE 2 END, i.updated_at DESC LIMIT 30`
  ).bind(ids, ...args, q.toLowerCase(), `${words[0]}%`).all<any>();
  const type = new URL(req.url).searchParams.get('type');
  const directory = only || (type && type !== 'organization' && type !== 'person') ? [] : await searchDirectory(env, q, type === 'organization' ? 'organizations' : type === 'person' ? 'people' : 'all', undefined, type ? 25 : 10);
  const events = only || (type && type !== 'event') ? [] : (await env.DB.prepare(`SELECT id, title, starts_at, status FROM events WHERE status != 'draft' OR created_by = ? OR ? = 1
    ${words.map(() => "AND LOWER(title) LIKE ? ESCAPE '\\'").join(' ')} ORDER BY starts_at DESC LIMIT ?`)
    .bind(user.id, isAdmin(user) ? 1 : 0, ...words.map(w => `%${w.replace(/[%_\\]/g, '\\$&')}%`), type ? 25 : 6).all<any>()).results.map(e => ({ ...e, type: 'event' }));
  return json({ results: [...directory, ...events, ...(type && type !== 'record' ? [] : results)] });
});

// Advanced search: one entity, one field, one operator. Field lists are fixed so no column name ever comes from the request.
const ADV_FIELDS: Record<string, { table: string; title: string; sub: string; fields: Record<string, string>; where: string }> = {
  organizations: { table: 'organizations o', title: 'o.name', sub: "COALESCE(NULLIF(o.sector, ''), o.kind)", where: 'o.archived = 0',
    fields: { name: 'o.name', legal_name: 'o.legal_name', sector: 'o.sector', sub_sector: 'o.sub_sector', city: 'o.city', state: 'o.state', country: 'o.country', website: 'o.website', tags: 'o.tags', description: 'o.description' } },
  people: { table: 'people p LEFT JOIN organizations po ON po.id = p.organization_id', title: 'p.full_name', sub: "COALESCE(NULLIF(p.designation, ''), po.name)", where: 'p.archived = 0',
    fields: { name: 'p.full_name', designation: 'p.designation', email: 'p.email', organization: 'po.name', location: 'p.location', expertise: 'p.expertise', tags: 'p.tags' } },
  events: { table: 'events e', title: 'e.title', sub: 'e.starts_at', where: "e.status != 'draft'",
    fields: { title: 'e.title', venue: 'e.venue', category: 'e.category', organiser: 'e.organiser_name' } },
};
on('GET', '/api/search/advanced', async ({ env, req, user }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams;
  const ent = ADV_FIELDS[p.get('entity') || ''];
  if (!ent) throw new HttpError(400, 'Choose what to search');
  const col = ent.fields[p.get('field') || ''];
  if (!col) throw new HttpError(400, 'Choose a field');
  const term = str(p.get('q'), 100).toLowerCase();
  if (!term) throw new HttpError(400, 'Enter a keyword');
  const esc = term.replace(/[%_\\]/g, '\\$&'), op = p.get('op') || 'contains';
  const cond = op === 'exact' ? `LOWER(COALESCE(${col}, '')) = ?` : op === 'starts' ? `LOWER(COALESCE(${col}, '')) LIKE ? ESCAPE '\\'` : op === 'excludes' ? `LOWER(COALESCE(${col}, '')) NOT LIKE ? ESCAPE '\\'` : `LOWER(COALESCE(${col}, '')) LIKE ? ESCAPE '\\'`;
  const arg = op === 'exact' ? term : op === 'starts' ? `${esc}%` : `%${esc}%`;
  const kind = p.get('entity') === 'organizations' ? 'organization' : p.get('entity') === 'people' ? 'person' : 'event';
  const { results } = await env.DB.prepare(`SELECT ${ent.title.split(' ')[0].split('.')[0]}.id AS id, ${ent.title} AS title, ${ent.sub} AS sub, ${col} AS matched FROM ${ent.table}
    WHERE ${ent.where} AND ${cond} ORDER BY ${ent.title} LIMIT 101`).bind(arg).all<any>();
  return json({ results: results.slice(0, 100).map(r => ({ ...r, type: kind })), more: results.length > 100 });
});

// ---------------------------------------------------------------------------------------------- people and audit

on('GET', '/api/users', async ({ env, user }) => {
  requireAdmin(user);
  const { results } = await env.DB.prepare('SELECT id, email, name, role, roles, disabled, created_at, last_login, totp_on FROM users ORDER BY role = \'applicant\', name').all<any>();
  return json({ users: results.map(u => ({ ...u, roles: parse(u.roles) })) });
});

on('POST', '/api/users', async ({ env, req, user }) => {
  requireAdmin(user);
  const b = await body(req);
  const email = str(b.email, 254).toLowerCase(), role = b.role;
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address');
  requireOwner(user);
  if (!['owner', 'admin', 'applicant'].includes(role)) throw new HttpError(400, 'Choose a role');
  if (await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) throw new HttpError(409, 'This person already has access');
  const id = uid();
  await env.DB.prepare('INSERT INTO users (id,email,name,role,created_at) VALUES (?,?,?,?,?)').bind(id, email, str(b.name, 80) || email.split('@')[0], role, now()).run();
  await audit(env, req, user.id, 'user.invite', email, { role });
  return json({ id });
});

on('PATCH', '/api/users/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<any>();
  if (!target) throw new HttpError(404, 'User not found');
  const b = await body(req);
  if ('roles' in b) {
    // Roles are audience labels, not access, so any admin may set them.
    const roles = [...new Set((Array.isArray(b.roles) ? b.roles : []).map((r: unknown) => str(r, 40)).filter((r: string) => ROLES.includes(r)))];
    await env.DB.prepare('UPDATE users SET roles = ? WHERE id = ?').bind(JSON.stringify(roles), id).run();
    await audit(env, req, user.id, 'user.roles', target.email, { roles });
    if (!('role' in b) && !('disabled' in b) && !('name' in b)) return json({ ok: true });
  }
  requireOwner(user);
  if (target.id === user.id && ('role' in b || b.disabled)) throw new HttpError(400, 'You cannot change your own role or turn off your own access');
  const role = 'role' in b ? b.role : target.role;
  if (!['owner', 'admin', 'applicant'].includes(role)) throw new HttpError(400, 'Unknown role');
  const disabled = 'disabled' in b ? +!!b.disabled : target.disabled;
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET role = ?, disabled = ?, name = ? WHERE id = ?').bind(role, disabled, str(b.name ?? target.name, 80), id),
    // Signing someone out everywhere is part of changing what they can do.
    ...(role !== target.role || disabled ? [env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id)] : []),
  ]);
  await audit(env, req, user.id, 'user.update', target.email, { role, disabled });
  return json({ ok: true });
});

// Newest first, keyset on the autoincrement id (ties on `at` cannot drop rows). `q` matches the action or target; `action` is a prefix such as "auth.".
on('GET', '/api/audit', async ({ env, req, user }) => {
  requireAdmin(user);
  const p = new URL(req.url).searchParams, limit = Math.max(1, Math.min(200, Number(p.get('limit')) || 100));
  const after = Number(p.get('after')) || 0, term = str(p.get('q'), 100), action = str(p.get('action'), 40);
  const where: string[] = [], args: unknown[] = [];
  if (term) { where.push("(a.action LIKE ? ESCAPE '\\' OR a.target LIKE ? ESCAPE '\\')"); const like = `%${term.replace(/[\\%_]/g, m => '\\' + m)}%`; args.push(like, like); }
  if (action) { where.push("a.action LIKE ? ESCAPE '\\'"); args.push(`${action.replace(/[\\%_]/g, m => '\\' + m)}%`); }
  const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [{ results }, total] = await Promise.all([
    env.DB.prepare(`SELECT a.*, u.name AS user_name, u.email AS user_email FROM audit a LEFT JOIN users u ON u.id = a.user_id ${filter ? filter + ' AND' : 'WHERE'} (? = 0 OR a.id < ?) ORDER BY a.id DESC LIMIT ?`)
      .bind(...args, after, after, limit + 1).all<any>(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM audit a ${filter}`).bind(...args).first<{ n: number }>(),
  ]);
  const rows = results.slice(0, limit).map(r => ({ ...r, id: String(r.id) }));
  return json({ rows, total: total?.n ?? 0, next: results.length > limit ? rows[rows.length - 1]!.id : null });
});

// ---------------------------------------------------------------------------------------------- programs

on('PUT', '/api/items/:id/evaluation', async ({ env, req, user, params: [id] }) => {
  const { item, space } = await itemWithSpace(env, user, id, 'edit');
  if (space.kind !== 'program') throw new HttpError(400, 'Only program applications are evaluated');
  if (item.status !== 'active') throw new HttpError(409, 'Only active applications are evaluated');
  const criteria: { key: string; max: number }[] = parse(space.settings).criteria || [];
  const b = await body(req);
  const scores: Record<string, number> = {};
  for (const c of criteria) {
    const v = Number(b.scores?.[c.key]);
    if (Number.isFinite(v)) scores[c.key] = Math.max(0, Math.min(c.max, v));
  }
  const total = Object.values(scores).reduce((a, x) => a + x, 0);
  await env.DB.prepare(`INSERT INTO evaluations (id,item_id,stage_id,user_id,scores,total,comment,at) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT (item_id, stage_id, user_id) DO UPDATE SET scores = excluded.scores, total = excluded.total, comment = excluded.comment, at = excluded.at`)
    .bind(uid(), id, item.stage_id, user.id, JSON.stringify(scores), total, str(b.comment, 4000), now()).run();
  const promoted = await autoPromote(env, user, space, item);
  await notify(env, space.id, { t: 'item', id });
  return json({ ok: true, total, promoted });
});

// Applicant portal. Program info is readable by any signed-in person; only open programs accept applications.
async function openProgram(env: Env, key: string) {
  const space = await env.DB.prepare("SELECT * FROM spaces WHERE key = ? AND kind = 'program' AND archived = 0").bind(key.toUpperCase()).first<any>();
  if (!space) throw new HttpError(404, 'Program not found');
  return { space, settings: parse(space.settings) };
}

export async function publicProgram(env: Env, key: string) {
  const { space, settings } = await openProgram(env, key);
  const fields = (await loadFields(env, space.id)).filter(f => f.public).map(({ key, label, type, options, required }) => ({ key, label, type, options, required }));
  return json({ name: space.name, key: space.key, intro: settings.intro || space.description, open: !!settings.open, fields });
}

on('POST', '/api/portal/:key/apply', async ({ env, req, user, params: [key] }) => {
  const { space, settings } = await openProgram(env, key);
  if (!settings.open) throw new HttpError(403, 'Applications for this program are closed');
  const stage = await admission(env, space, user.id);
  const fields = await loadFields(env, space.id);
  const data = cleanData(fields, (await body(req)).data || {}, { publicOnly: true, requireAll: true });
  const title = composeTitle(space, fields, data, {}) || user.email;
  const seq = (await env.DB.prepare('UPDATE spaces SET seq = seq + 1 WHERE id = ? RETURNING seq').bind(space.id).first<any>())!.seq;
  const itemId = uid(), t = now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO items (id,space_id,seq,title,stage_id,data,position,applicant_id,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .bind(itemId, space.id, seq, title.slice(0, 300), stage?.id ?? null, JSON.stringify(data), t, user.id, user.id, t, t),
    env.DB.prepare('INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)').bind(itemId, user.id, t, 'applied', null, JSON.stringify(title)),
  ]);
  await audit(env, req, user.id, 'program.apply', space.key, title);
  await onSubmitted(env, user, space.id, itemId, stage?.id ?? null);
  await notify(env, space.id, { t: 'item', id: itemId });
  return json({ id: itemId });
});

on('GET', '/api/portal/mine', async ({ env, user }) => {
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.title, i.data, i.created_at, i.stage_id, i.status AS app_status, i.edit_until, s.id AS space_id, s.key, s.name AS program,
       (SELECT status FROM edit_requests r WHERE r.item_id = i.id ORDER BY r.at DESC LIMIT 1) AS request FROM items i JOIN spaces s ON s.id = i.space_id
     WHERE i.applicant_id = ? AND s.archived = 0 AND s.role != 'cohort' ORDER BY i.created_at DESC`).bind(user.id).all<any>();
  const apps = [];
  for (const r of results) {
    const [stages, fields] = await Promise.all([loadStages(env, r.space_id), loadFields(env, r.space_id)]);
    // Applicants see public labels only, never internal stage names, fields, notes or scores.
    const steps: string[] = [];
    for (const s of stages) if (s.kind !== 'closed' && s.public_label && steps.at(-1) !== s.public_label) steps.push(s.public_label);
    const cur = stages.find(s => s.id === r.stage_id);
    const data = parse(r.data);
    // Messages the team marked for the applicant; internal comments and evaluations never leave the staff side.
    const { results: messages } = await env.DB.prepare(`SELECT c.id, c.body, c.at, u.name AS user_name FROM comments c LEFT JOIN users u ON u.id = c.user_id
      WHERE c.item_id = ? AND c.visibility = 'applicant' ORDER BY c.at DESC LIMIT 50`).bind(r.id).all();
    const outcome = r.app_status === 'rejected' ? 'Not selected' : r.app_status === 'withdrawn' ? 'Withdrawn' : r.app_status === 'onboarded' ? 'Onboarded' : null;
    apps.push({
      id: r.id, title: r.title, program: r.program, key: r.key, submitted: r.created_at,
      status: outcome || cur?.public_label || 'Submitted', closed: !!outcome && r.app_status !== 'onboarded' || cur?.kind === 'closed', steps,
      canEdit: r.app_status === 'active' && !!r.edit_until && r.edit_until > now(), editUntil: r.edit_until, request: r.request, active: r.app_status === 'active', messages,
      answers: fields.filter(f => f.public).map(f => ({ key: f.key, label: f.label, type: f.type, options: f.options, value: data[f.key] ?? null })),
    });
  }
  return json({ applications: apps });
});

// ---------------------------------------------------------------------------------------------- CRM campaigns

on('GET', '/api/spaces/:id/campaigns', async ({ env, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  const { results } = await env.DB.prepare(
    `SELECT c.*, u.name AS author,
      (SELECT COUNT(*) FROM campaign_recipients r WHERE r.campaign_id = c.id) AS total,
      (SELECT COUNT(*) FROM campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'sent') AS sent,
      (SELECT COUNT(*) FROM campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'failed') AS failed
     FROM campaigns c LEFT JOIN users u ON u.id = c.created_by WHERE c.space_id = ? ORDER BY c.created_at DESC`).bind(id).all<any>();
  return json({ campaigns: results.map(c => ({ ...c, filter: parse(c.filter) })), mail: mailConfigured(env) });
});

on('POST', '/api/spaces/:id/campaigns', async ({ env, user, req, params: [id] }) => {
  await requireSpace(env, user, id, 'edit');
  const b = await body(req);
  const cid = b.id ? str(b.id, 40) : uid();
  const existing = b.id ? await env.DB.prepare('SELECT status FROM campaigns WHERE id = ? AND space_id = ?').bind(cid, id).first<any>() : null;
  if (b.id && !existing) throw new HttpError(404, 'Campaign not found');
  if (existing && existing.status !== 'draft') throw new HttpError(409, 'This campaign has already been sent');
  await env.DB.prepare(`INSERT INTO campaigns (id,space_id,subject,body,filter,created_by,created_at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET subject = excluded.subject, body = excluded.body, filter = excluded.filter`)
    .bind(cid, id, str(b.subject, 300), String(b.body ?? '').slice(0, 50_000), JSON.stringify(b.filter || {}).slice(0, 2000), user.id, now()).run();
  return json({ id: cid });
});

async function campaignRecipients(env: Env, space: any, filter: any) {
  const emailKey = parse(space.settings).emailField || 'email';
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.title, i.data, i.stage_id, LOWER(json_extract(i.data, '$.' || ?)) AS email FROM items i
     WHERE i.space_id = ? AND i.archived = 0 AND json_extract(i.data, '$.' || ?) IS NOT NULL
       AND LOWER(json_extract(i.data, '$.' || ?)) NOT IN (SELECT email FROM unsubscribes)`).bind(emailKey, space.id, emailKey, emailKey).all<any>();
  const tag = filter?.tag, stage = filter?.stage_id;
  const seen = new Set<string>();
  return results.filter(r => {
    if (stage && r.stage_id !== stage) return false;
    if (tag) { const d = parse(r.data); if (![...(d.tags || []), ...(d.groups || [])].includes(tag)) return false; }
    if (seen.has(r.email)) return false;   // one email per address even if a contact is listed twice
    seen.add(r.email);
    return true;
  });
}

on('POST', '/api/campaigns/:id/preview', async ({ env, user, params: [id] }) => {
  const c = await env.DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first<any>();
  if (!c) throw new HttpError(404, 'Campaign not found');
  const { space } = await requireSpace(env, user, c.space_id, 'view');
  const rec = await campaignRecipients(env, space, parse(c.filter));
  const first = rec[0] && { title: rec[0].title, data: parse(rec[0].data) };
  return json({ count: rec.length, sample: first ? { to: rec[0].email, subject: render(c.subject, first), body: render(c.body, first) } : null });
});

on('POST', '/api/campaigns/:id/test', async ({ env, req, user, params: [id] }) => {
  const c = await env.DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first<any>();
  if (!c) throw new HttpError(404, 'Campaign not found');
  const { space } = await requireSpace(env, user, c.space_id, 'edit');
  if (!mailConfigured(env)) throw new HttpError(503, 'Sending is not set up yet. An administrator needs to connect the mail sender.');
  const rec = (await campaignRecipients(env, space, parse(c.filter)))[0];
  const item = rec ? { title: rec.title, data: parse(rec.data) } : { title: user.name, data: {} };
  await sendTest(env, user.email, render(c.subject, item), `${render(c.body, item)}\n\n--\nTo stop receiving these emails: ${await unsubscribeLink(env, user.email)}`);
  await audit(env, req, user.id, 'campaign.test', id);
  return json({ ok: true });
});

on('POST', '/api/campaigns/:id/send', async ({ env, req, user, params: [id] }) => {
  const c = await env.DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first<any>();
  if (!c) throw new HttpError(404, 'Campaign not found');
  const { space } = await requireSpace(env, user, c.space_id, 'edit');
  if (c.status !== 'draft') throw new HttpError(409, 'This campaign has already been sent');
  if (!mailConfigured(env)) throw new HttpError(503, 'Sending is not set up yet. An administrator needs to connect the mail sender.');
  if (!c.subject.trim() || !c.body.trim()) throw new HttpError(400, 'Add a subject and a message first');
  const rec = await campaignRecipients(env, space, parse(c.filter));
  if ((await body(req)).count !== rec.length) throw new HttpError(409, 'The recipient list changed. Review it and send again.');
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO campaign_recipients (campaign_id, item_id, email) SELECT ?, json_extract(value,'$.id'), json_extract(value,'$.email') FROM json_each(?)`)
      .bind(id, JSON.stringify(rec.map(r => ({ id: r.id, email: r.email })))),
    env.DB.prepare("UPDATE campaigns SET status = 'sending', sender = ? WHERE id = ?").bind(user.email, id),
  ]);
  await audit(env, req, user.id, 'campaign.send', id, { recipients: rec.length, subject: c.subject });
  return json({ ok: true, recipients: rec.length });
});

on('POST', '/api/campaigns/:id/cancel', async ({ env, req, user, params: [id] }) => {
  const c = await env.DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first<any>();
  if (!c) throw new HttpError(404, 'Campaign not found');
  await requireSpace(env, user, c.space_id, 'edit');
  await env.DB.prepare("UPDATE campaigns SET status = 'cancelled' WHERE id = ? AND status IN ('draft','sending')").bind(id).run();
  await audit(env, req, user.id, 'campaign.cancel', id);
  return json({ ok: true });
});


// ---------------------------------------------------------------------------------------------- Public pages
// No sign-in. Only published directories and open programs; only fields marked public; never records in a stage with no public label.

export async function publicHome(env: Env) {
  const { results } = await env.DB.prepare("SELECT id, key, name, kind, section, description, settings FROM spaces WHERE archived = 0 ORDER BY position").all<any>();
  const repositories = [], calls = [];
  for (const s of results) {
    const st = parse(s.settings);
    if (s.kind === 'directory' && st.publish) {
      const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM items i JOIN stages g ON g.id = i.stage_id WHERE i.space_id = ? AND i.archived = 0 AND g.public_label != ''").bind(s.id).first<any>();
      repositories.push({ key: s.key, name: s.name, description: s.description, count: n.n });
    } else if (s.kind === 'program' && st.open) calls.push({ key: s.key, name: s.name, section: s.section || sectionFor(s.kind), description: st.intro || s.description });
  }
  const all = await readSettings(env), site = { org_name: all.org_name, support_email: all.support_email, website: all.website, linkedin: all.linkedin, x_url: all.x_url };
  // Privacy and terms appear in every public footer once staff publish site pages with those addresses.
  const legal = (await env.DB.prepare("SELECT slug, title FROM site_pages WHERE slug IN ('privacy','terms','contact') ORDER BY slug").all<any>()).results;
  return json({ repositories, calls, events: await publicEvents(env), site, calendar: !!all.calendar_public, menu: (all as any).public_menu, legal }, 200, { 'cache-control': 'public, max-age=60' });
}

export async function publicCatalog(env: Env, key: string) {
  const space = await env.DB.prepare("SELECT * FROM spaces WHERE key = ? AND kind = 'directory' AND archived = 0").bind(key.toUpperCase()).first<any>();
  if (!space || !parse(space.settings).publish) throw new HttpError(404, 'Not found');
  const fields = (await loadFields(env, space.id)).filter(f => f.public && f.type !== 'link' && f.type !== 'user');
  // shortcut: sends the whole catalogue (capped at 5,000) and filters in the browser; page on the server if a repository outgrows that.
  const { results } = await env.DB.prepare(
    `SELECT i.seq, i.title, i.data, i.updated_at, g.public_label AS status FROM items i JOIN stages g ON g.id = i.stage_id
     WHERE i.space_id = ? AND i.archived = 0 AND g.public_label != '' ORDER BY i.title LIMIT 5000`).bind(space.id).all<any>();
  const items = results.map(r => {
    const d = parse(r.data);
    return { id: r.seq, title: r.title, status: r.status, updated_at: r.updated_at, data: Object.fromEntries(fields.map(f => [f.key, d[f.key] ?? null])) };
  });
  return json({ name: space.name, key: space.key, description: space.description, titleLabel: parse(space.settings).titleLabel || 'Title',
    fields: fields.map(({ key, label, type, options }) => ({ key, label, type, options })), items }, 200, { 'cache-control': 'public, max-age=60' });
}
