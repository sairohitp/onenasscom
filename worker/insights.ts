import { isAdmin, requireStaff, User } from './access';
import { on, parse, str } from './router';
import { audit, body, Env, HttpError, json, now, uid } from './util';

// Insights Studio (feature wave 5): reports built from a fixed catalogue of data sources. Every column a report can
// group, measure or filter by is an SQL expression written here, so a report can never reach a table or column that
// is not listed. Reports are staff-only, like every screen they draw from.

type Dim = { label: string; expr: string };
type Measure = { label: string; expr: string; unit: 'count' | 'inr' | 'minutes' };
export type Source = { label: string; noun: string; from: string; where: string; date: string; dateLabel: string; dims: Record<string, Dim>; measures: Record<string, Measure> };

const month = (ms: string) => `strftime('%Y-%m', ${ms} / 1000, 'unixepoch', '+330 minutes')`;
const year = (ms: string) => `strftime('%Y', ${ms} / 1000, 'unixepoch', '+330 minutes')`;
const day = (ms: string) => `date(${ms} / 1000, 'unixepoch', '+330 minutes')`;
const yesNo = (e: string) => `CASE WHEN ${e} THEN 'Yes' ELSE 'No' END`;
const COUNT: Measure = { label: 'Count', expr: 'COUNT(*)', unit: 'count' };

export const SOURCES: Record<string, Source> = {
  organizations: {
    label: 'Organizations', noun: 'organization',
    from: 'organizations o LEFT JOIN startup_profiles st ON st.org_id = o.id LEFT JOIN corporate_profiles cp ON cp.org_id = o.id LEFT JOIN teams t ON t.id = o.team_id',
    where: "o.archived = 0 AND o.kind != 'nasscom'", date: day('o.created_at'), dateLabel: 'Added on',
    dims: {
      type: { label: 'Type', expr: "CASE WHEN st.org_id IS NOT NULL THEN 'Startup' WHEN cp.org_id IS NOT NULL THEN 'Corporate' ELSE upper(substr(o.kind,1,1)) || substr(o.kind,2) END" },
      sector: { label: 'Sector', expr: 'o.sector' },
      sub_sector: { label: 'Sub-sector', expr: 'o.sub_sector' },
      city: { label: 'City', expr: 'o.city' },
      state: { label: 'State', expr: 'o.state' },
      country: { label: 'Country', expr: 'o.country' },
      member: { label: 'Nasscom member', expr: yesNo('o.nasscom_member = 1') },
      stage: { label: 'Funding stage', expr: 'st.funding_stage' },
      business_model: { label: 'Business model', expr: 'st.business_model' },
      founded: { label: 'Founded', expr: 'CAST(st.founded_year AS TEXT)' },
      partner_status: { label: 'Partner status', expr: 'cp.partner_status' },
      team: { label: 'Team', expr: 't.name' },
      listed: { label: 'In public directory', expr: yesNo('st.listed = 1') },
      added_month: { label: 'Month added', expr: month('o.created_at') },
      added_year: { label: 'Year added', expr: year('o.created_at') },
    },
    measures: { count: COUNT },
  },
  people: {
    label: 'People', noun: 'person',
    from: 'people p LEFT JOIN organizations o ON o.id = p.organization_id LEFT JOIN teams t ON t.id = p.team_id',
    where: 'p.archived = 0', date: day('p.created_at'), dateLabel: 'Added on',
    dims: {
      organization: { label: 'Organization', expr: 'o.name' },
      sector: { label: 'Organization sector', expr: 'o.sector' },
      designation: { label: 'Designation', expr: 'p.designation' },
      location: { label: 'Location', expr: 'p.location' },
      source: { label: 'Source', expr: 'p.source' },
      speaker: { label: 'Speaker', expr: yesNo('p.is_speaker = 1') },
      signatory: { label: 'Signatory', expr: yesNo('p.is_signatory = 1') },
      team: { label: 'Team', expr: 't.name' },
      added_month: { label: 'Month added', expr: month('p.created_at') },
    },
    measures: { count: COUNT },
  },
  applications: {
    label: 'Applications', noun: 'application',
    from: "items i JOIN spaces s ON s.id = i.space_id AND s.kind = 'program' AND s.archived = 0 LEFT JOIN stages g ON g.id = i.stage_id",
    where: 'i.archived = 0', date: day('i.created_at'), dateLabel: 'Submitted on',
    dims: {
      campaign: { label: 'Campaign', expr: 's.name' },
      stage: { label: 'Round', expr: 'g.name' },
      status: { label: 'Status', expr: 'i.status' },
      month: { label: 'Month submitted', expr: month('i.created_at') },
    },
    measures: { count: COUNT },
  },
  records: {
    label: 'Tracker records', noun: 'record',
    from: "items i JOIN spaces s ON s.id = i.space_id AND s.kind = 'tracker' AND s.archived = 0 LEFT JOIN stages g ON g.id = i.stage_id LEFT JOIN users u ON u.id = i.owner_id",
    where: 'i.archived = 0', date: day('i.created_at'), dateLabel: 'Created on',
    dims: {
      tracker: { label: 'Tracker', expr: 's.name' },
      stage: { label: 'Stage', expr: 'g.name' },
      status: { label: 'Status', expr: 'i.status' },
      owner: { label: 'Owner', expr: 'u.name' },
      month: { label: 'Month created', expr: month('i.created_at') },
      due_month: { label: 'Month due', expr: "substr(i.due_date, 1, 7)" },
    },
    measures: { count: COUNT },
  },
  events: {
    label: 'Events', noun: 'event', from: 'events e', where: '1 = 1', date: 'substr(e.starts_at, 1, 10)', dateLabel: 'Starts on',
    dims: {
      status: { label: 'Status', expr: 'e.status' },
      category: { label: 'Category', expr: 'e.category' },
      mode: { label: 'Mode', expr: "CASE e.mode WHEN 'in_person' THEN 'In person' WHEN 'online' THEN 'Online' ELSE 'Hybrid' END" },
      month: { label: 'Month', expr: 'substr(e.starts_at, 1, 7)' },
      year: { label: 'Year', expr: 'substr(e.starts_at, 1, 4)' },
    },
    measures: {
      count: COUNT,
      registrations: { label: 'Registrations', expr: "SUM((SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status NOT IN ('cancelled','rejected')))", unit: 'count' },
    },
  },
  registrations: {
    label: 'Event registrations', noun: 'registration',
    from: 'registrations r JOIN events e ON e.id = r.event_id LEFT JOIN ticket_types tt ON tt.id = r.ticket_type_id',
    where: '1 = 1', date: day('r.created_at'), dateLabel: 'Registered on',
    dims: {
      event: { label: 'Event', expr: 'e.title' },
      status: { label: 'Status', expr: 'r.status' },
      ticket: { label: 'Ticket type', expr: 'tt.name' },
      source: { label: 'Source', expr: 'r.source' },
      checked_in: { label: 'Checked in', expr: yesNo('r.checked_in_at IS NOT NULL') },
      month: { label: 'Month registered', expr: month('r.created_at') },
    },
    measures: { count: COUNT, amount: { label: 'Amount', expr: 'SUM(COALESCE(r.amount, 0)) / 100.0', unit: 'inr' } },
  },
  orders: {
    label: 'Event orders', noun: 'order', from: 'orders x JOIN events e ON e.id = x.event_id', where: '1 = 1', date: day('x.created_at'), dateLabel: 'Ordered on',
    dims: {
      event: { label: 'Event', expr: 'e.title' },
      status: { label: 'Status', expr: 'x.status' },
      method: { label: 'Payment method', expr: 'x.method' },
      utm_source: { label: 'Campaign source', expr: 'x.utm_source' },
      month: { label: 'Month ordered', expr: month('x.created_at') },
    },
    measures: {
      count: COUNT,
      total: { label: 'Order value', expr: 'SUM(x.total) / 100.0', unit: 'inr' },
      refunds: { label: 'Refunded', expr: 'SUM(COALESCE(x.refund_amount, 0)) / 100.0', unit: 'inr' },
    },
  },
  announcements: {
    label: 'Announcements', noun: 'announcement', from: 'announcements a', where: '1 = 1', date: day('COALESCE(a.sent_at, a.created_at)'), dateLabel: 'Sent or drafted on',
    dims: {
      status: { label: 'Status', expr: 'a.status' },
      kind: { label: 'Kind', expr: 'a.kind' },
      month: { label: 'Month', expr: month('COALESCE(a.sent_at, a.created_at)') },
    },
    measures: { count: COUNT, recipients: { label: 'Recipients', expr: 'SUM((SELECT COUNT(*) FROM announcement_recipients r WHERE r.announcement_id = a.id))', unit: 'count' } },
  },
  funding: {
    label: 'Funding nominations and recipients', noun: 'funding record', from: 'fundings f LEFT JOIN funds fd ON fd.id = f.fund_id', where: '1 = 1',
    date: 'f.on_date', dateLabel: 'Dated',
    dims: {
      fund: { label: 'Fund', expr: 'COALESCE(fd.name, f.fund)' },
      fund_kind: { label: 'Fund kind', expr: 'fd.kind' },
      kind: { label: 'Nomination or recipient', expr: 'f.kind' },
      status: { label: 'Status', expr: 'f.status' },
      month: { label: 'Month', expr: 'substr(f.on_date, 1, 7)' },
    },
    measures: { count: COUNT, amount: { label: 'Amount', expr: 'SUM(COALESCE(f.amount, 0))', unit: 'inr' } },
  },
  meetings: {
    label: 'Mentoring meetings', noun: 'meeting', from: 'mentoring_meetings m JOIN relationships r ON r.id = m.relationship_id JOIN spaces s ON s.id = r.space_id',
    where: 's.archived = 0', date: 'substr(m.starts_at, 1, 10)', dateLabel: 'Held on',
    dims: {
      pipeline: { label: 'Mentoring pipeline', expr: 's.name' },
      status: { label: 'Status', expr: 'm.status' },
      kind: { label: 'Relationship kind', expr: 'r.kind' },
      month: { label: 'Month', expr: 'substr(m.starts_at, 1, 7)' },
    },
    measures: { count: COUNT, minutes: { label: 'Minutes', expr: 'SUM(COALESCE(m.minutes, 0))', unit: 'minutes' } },
  },
  crm: {
    label: 'Relationship pipeline deals', noun: 'deal', from: 'crm_deals d JOIN crm_pipelines p ON p.id = d.pipeline_id LEFT JOIN users u ON u.id = d.owner_id LEFT JOIN organizations o ON o.id = d.org_id',
    where: '1 = 1', date: day('d.created_at'), dateLabel: 'Created on',
    dims: {
      pipeline: { label: 'Pipeline', expr: 'p.name' },
      stage: { label: 'Stage', expr: 'd.stage' },
      owner: { label: 'Owner', expr: 'u.name' },
      sector: { label: 'Organization sector', expr: 'o.sector' },
      month: { label: 'Month created', expr: month('d.created_at') },
    },
    measures: { count: COUNT, value: { label: 'Value', expr: 'SUM(COALESCE(d.value, 0)) / 100.0', unit: 'inr' } },
  },
  tickets: {
    label: 'Help tickets and grievances', noun: 'ticket', from: 'tickets k', where: '1 = 1', date: day('k.at'), dateLabel: 'Raised on',
    dims: {
      kind: { label: 'Kind', expr: "CASE k.kind WHEN 'grievance' THEN 'Grievance' ELSE 'Help ticket' END" },
      status: { label: 'Status', expr: 'k.status' },
      issue_type: { label: 'Issue type', expr: 'k.issue_type' },
      month: { label: 'Month raised', expr: month('k.at') },
    },
    measures: { count: COUNT },
  },
};

// ================================================================================================ the report spec

export type Filter = { field: string; op: 'is' | 'is_not' | 'contains' | 'empty' | 'not_empty'; value?: string | string[] };
export type Spec = {
  source: string; dims: string[]; measure: string; filters: Filter[];
  from?: string; to?: string; chart: 'table' | 'bar' | 'column' | 'line'; sort: 'value_desc' | 'value_asc' | 'label'; limit: number;
};
const OPS = ['is', 'is_not', 'contains', 'empty', 'not_empty'];
const isDay = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
export const MAX_ROWS_READ = 100_000;   // a report that would read more asks for a narrower filter

export function cleanSpec(v: any): Spec {
  const src = SOURCES[v?.source];
  if (!src) throw new HttpError(400, 'Choose a data source');
  const dims = [...new Set<string>((Array.isArray(v.dims) ? v.dims : []).map((d: unknown) => String(d)))].filter(d => d in src.dims).slice(0, 2) as string[];
  const measure = v.measure in src.measures ? v.measure : 'count';
  const filters: Filter[] = (Array.isArray(v.filters) ? v.filters : []).slice(0, 10).flatMap((f: any) => {
    if (!(f?.field in src.dims) || !OPS.includes(f.op)) return [];
    if (f.op === 'empty' || f.op === 'not_empty') return [{ field: f.field, op: f.op }];
    const value = Array.isArray(f.value) ? f.value.map((x: unknown) => str(x, 200)).filter(Boolean).slice(0, 50) : str(f.value, 200);
    return (Array.isArray(value) ? value.length : value) ? [{ field: f.field, op: f.op, value }] : [];
  });
  const chart = ['table', 'bar', 'column', 'line'].includes(v.chart) ? v.chart : 'bar';
  const sort = ['value_desc', 'value_asc', 'label'].includes(v.sort) ? v.sort : 'value_desc';
  const limit = Math.max(1, Math.min(100, Math.round(Number(v.limit) || 25)));
  const from = isDay(v.from) ? v.from : undefined, to = isDay(v.to) ? v.to : undefined;
  if (from && to && from > to) throw new HttpError(400, 'The period ends before it starts');
  return { source: v.source, dims, measure, filters, from, to, chart, sort, limit };
}

function whereOf(spec: Spec): [string, unknown[]] {
  const src = SOURCES[spec.source], parts = [src.where], args: unknown[] = [];
  for (const f of spec.filters) {
    const e = `COALESCE(${src.dims[f.field].expr}, '')`;
    const vals = Array.isArray(f.value) ? f.value : f.value ? [f.value] : [];
    if (f.op === 'empty') parts.push(`${e} = ''`);
    else if (f.op === 'not_empty') parts.push(`${e} != ''`);
    else if (f.op === 'contains') { parts.push(`LOWER(${e}) LIKE ? ESCAPE '\\'`); args.push(`%${String(vals[0] ?? '').toLowerCase().replace(/[\\%_]/g, m => '\\' + m)}%`); }
    else {
      parts.push(`LOWER(${e}) ${f.op === 'is_not' ? 'NOT ' : ''}IN (SELECT LOWER(value) FROM json_each(?))`);
      args.push(JSON.stringify(vals));
    }
  }
  if (spec.from) { parts.push(`${src.date} >= ?`); args.push(spec.from); }
  if (spec.to) { parts.push(`${src.date} <= ?`); args.push(spec.to); }
  return [parts.join(' AND '), args];
}

export type Result = { columns: string[]; rows: (string | number)[][]; unit: Measure['unit']; total: number; groups: number; shown: number; read: number; computed_at: number };

/** Runs a cleaned spec. Rows are [dim labels..., value]; blank labels read "(blank)". */
export async function runSpec(env: Env, spec: Spec): Promise<Result> {
  const src = SOURCES[spec.source], m = src.measures[spec.measure];
  const [where, args] = whereOf(spec);
  const read = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${src.from} WHERE ${where}`).bind(...args).first<any>())!.n as number;
  if (read > MAX_ROWS_READ) throw new HttpError(400, `This report would read ${read.toLocaleString('en-IN')} rows. Add a filter or a period to narrow it.`);
  const columns = [...spec.dims.map(d => src.dims[d].label), m.label];
  if (!spec.dims.length) {
    const v = (await env.DB.prepare(`SELECT ${m.expr} AS v FROM ${src.from} WHERE ${where}`).bind(...args).first<any>())!.v ?? 0;
    return { columns, rows: [[Number(v)]], unit: m.unit, total: Number(v), groups: 1, shown: 1, read, computed_at: now() };
  }
  const sel = spec.dims.map((d, i) => `COALESCE(NULLIF(TRIM(${src.dims[d].expr}), ''), '(blank)') AS d${i}`).join(', ');
  const grp = spec.dims.map((_, i) => `d${i}`).join(', ');
  const order = spec.sort === 'label' ? `${grp}` : `v ${spec.sort === 'value_asc' ? 'ASC' : 'DESC'}, ${grp}`;
  // With two dimensions the first one's top groups are kept whole, so every series is complete for the groups shown.
  const cap = spec.dims.length === 2 ? 2000 : spec.limit;
  const { results } = await env.DB.prepare(`SELECT ${sel}, ${m.expr} AS v FROM ${src.from} WHERE ${where} GROUP BY ${grp} ORDER BY ${order} LIMIT ?`).bind(...args, cap + 1).all<any>();
  const totalRow = await env.DB.prepare(`SELECT ${m.expr} AS v, COUNT(DISTINCT ${spec.dims.map(d => `COALESCE(NULLIF(TRIM(${src.dims[d].expr}), ''), '(blank)')`).join(" || '\u0001' || ")}) AS g FROM ${src.from} WHERE ${where}`).bind(...args).first<any>();
  let rows = results.slice(0, cap).map(r => [...spec.dims.map((_, i) => String(r[`d${i}`])), Math.round(Number(r.v ?? 0) * 100) / 100]);
  if (spec.dims.length === 2) {
    const firstTotals = new Map<string, number>();
    for (const r of rows) firstTotals.set(r[0] as string, (firstTotals.get(r[0] as string) ?? 0) + (r[2] as number));
    const keep = new Set([...firstTotals.entries()].sort((a, b) => spec.sort === 'label' ? String(a[0]).localeCompare(String(b[0])) : spec.sort === 'value_asc' ? a[1] - b[1] : b[1] - a[1]).slice(0, spec.limit).map(e => e[0]));
    rows = rows.filter(r => keep.has(r[0] as string));
  }
  return { columns, rows, unit: m.unit, total: Math.round(Number(totalRow?.v ?? 0) * 100) / 100, groups: Number(totalRow?.g ?? 0), shown: rows.length, read, computed_at: now() };
}

/** The records behind a report, for the assistant's lists: organisations and people only, first by name. */
export async function listRecords(env: Env, spec: Spec, limit = 50) {
  if (spec.source !== 'organizations' && spec.source !== 'people') return null;
  const src = SOURCES[spec.source], [where, args] = whereOf(spec);
  const sql = spec.source === 'organizations'
    ? `SELECT o.id, o.name AS title, o.sector, o.city, st.funding_stage AS stage, 'organization' AS type FROM ${src.from} WHERE ${where} ORDER BY o.name_key LIMIT ?`
    : `SELECT p.id, p.full_name AS title, p.designation, o.name AS organization, 'person' AS type FROM ${src.from} WHERE ${where} ORDER BY p.name_key LIMIT ?`;
  return (await env.DB.prepare(sql).bind(...args, limit).all<any>()).results;
}

// ================================================================================================ routes

on('GET', '/api/insights/catalog', async ({ user }) => {
  requireStaff(user);
  return json({ sources: Object.entries(SOURCES).map(([key, s]) => ({
    key, label: s.label, dateLabel: s.dateLabel,
    dims: Object.entries(s.dims).map(([k, d]) => ({ key: k, label: d.label })),
    measures: Object.entries(s.measures).map(([k, m]) => ({ key: k, label: m.label, unit: m.unit })),
  })), maxRows: MAX_ROWS_READ });
});

/** The most common values of one field, for the filter picker. */
on('GET', '/api/insights/values', async ({ env, req, user }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, src = SOURCES[p.get('source') ?? ''], dim = src?.dims[p.get('field') ?? ''];
  if (!src || !dim) throw new HttpError(400, 'Unknown field');
  const { results } = await env.DB.prepare(`SELECT ${dim.expr} AS v, COUNT(*) AS n FROM ${src.from} WHERE ${src.where} AND COALESCE(TRIM(${dim.expr}), '') != '' GROUP BY v ORDER BY n DESC LIMIT 200`).all<any>();
  return json({ values: results.map(r => ({ value: String(r.v), count: r.n })) });
});

on('POST', '/api/insights/run', async ({ env, req, user }) => {
  requireStaff(user);
  return json(await runSpec(env, cleanSpec((await body(req)).spec)));
});

const REPORT_COLS = 'r.id, r.name, r.description, r.spec, r.shared, r.owner_id, r.created_at, r.updated_at, r.computed_at, u.name AS owner_name';
async function readable(env: Env, user: User, id: string) {
  const r = await env.DB.prepare(`SELECT r.*, u.name AS owner_name FROM insight_reports r LEFT JOIN users u ON u.id = r.owner_id WHERE r.id = ?`).bind(id).first<any>();
  if (!r || (!r.shared && r.owner_id !== user.id)) throw new HttpError(404, 'Report not found');
  return r;
}
const canEdit = (user: User, r: any) => r.owner_id === user.id || (r.shared && isAdmin(user));
const shape = (user: User, r: any, pinned?: boolean) => ({ id: r.id, name: r.name, description: r.description, spec: parse(r.spec), shared: !!r.shared, owner_name: r.owner_name,
  mine: r.owner_id === user.id, can_edit: canEdit(user, r), pinned: !!pinned, created_at: r.created_at, updated_at: r.updated_at });
function reportValues(b: any) {
  const name = str(b.name, 120);
  if (!name) throw new HttpError(400, 'Name the report');
  return { name, description: str(b.description, 500), spec: cleanSpec(b.spec), shared: b.shared ? 1 : 0 };
}

on('GET', '/api/insights/reports', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`SELECT ${REPORT_COLS}, (SELECT 1 FROM insight_pins x WHERE x.report_id = r.id AND x.user_id = ?1) AS pinned
    FROM insight_reports r LEFT JOIN users u ON u.id = r.owner_id WHERE r.owner_id = ?1 OR r.shared = 1 ORDER BY r.updated_at DESC LIMIT 500`).bind(user.id).all<any>();
  return json({ rows: results.map(r => shape(user, r, !!r.pinned)) });
});

on('POST', '/api/insights/reports', async ({ env, req, user }) => {
  requireStaff(user);
  const v = reportValues(await body(req)), id = uid(), t = now();
  await env.DB.prepare('INSERT INTO insight_reports (id,name,description,spec,shared,owner_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(id, v.name, v.description, JSON.stringify(v.spec), v.shared, user.id, t, t).run();
  await audit(env, req, user.id, 'insights.report.create', id, { name: v.name });
  return json({ id }, 201);
});

/** A report with a fresh result; the result is kept for pins on Home. */
on('GET', '/api/insights/reports/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const r = await readable(env, user, id);
  const result = await runSpec(env, cleanSpec(parse(r.spec)));
  await env.DB.prepare('UPDATE insight_reports SET result = ?, computed_at = ? WHERE id = ?').bind(JSON.stringify(result), result.computed_at, id).run();
  const pinned = await env.DB.prepare('SELECT 1 FROM insight_pins WHERE report_id = ? AND user_id = ?').bind(id, user.id).first();
  return json({ report: shape(user, r, !!pinned), result });
});

on('PATCH', '/api/insights/reports/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const r = await readable(env, user, id);
  if (!canEdit(user, r)) throw new HttpError(403, 'Only the owner can change this report');
  const b = await body(req);
  if (b.updated_at && b.updated_at !== r.updated_at) throw new HttpError(412, 'Someone changed this report since you opened it. Reload to see their version.');
  const v = reportValues({ name: r.name, description: r.description, spec: parse(r.spec), shared: r.shared, ...b });
  if (r.owner_id !== user.id) v.shared = 1;   // an admin editing a shared report cannot make it private to someone else
  const t = now();
  await env.DB.prepare('UPDATE insight_reports SET name = ?, description = ?, spec = ?, shared = ?, result = NULL, computed_at = NULL, updated_at = ? WHERE id = ?')
    .bind(v.name, v.description, JSON.stringify(v.spec), v.shared, t, id).run();
  if (!v.shared) await env.DB.prepare('DELETE FROM insight_pins WHERE report_id = ? AND user_id != ?').bind(id, r.owner_id).run();
  await audit(env, req, user.id, 'insights.report.update', id, { name: v.name, shared: !!v.shared });
  return json({ ok: true, updated_at: t });
});

on('DELETE', '/api/insights/reports/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const r = await readable(env, user, id);
  if (!canEdit(user, r)) throw new HttpError(403, 'Only the owner can delete this report');
  await env.DB.batch([env.DB.prepare('DELETE FROM insight_pins WHERE report_id = ?').bind(id), env.DB.prepare('DELETE FROM insight_reports WHERE id = ?').bind(id)]);
  await audit(env, req, user.id, 'insights.report.delete', id, { name: r.name });
  return json({ ok: true });
});

on('PUT', '/api/insights/reports/:id/pin', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  await readable(env, user, id);
  const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM insight_pins WHERE user_id = ?').bind(user.id).first<any>())!.n;
  if (n >= 6) throw new HttpError(400, 'Up to six reports can be pinned to Home. Unpin one first.');
  await env.DB.prepare('INSERT OR IGNORE INTO insight_pins (user_id, report_id, at) VALUES (?,?,?)').bind(user.id, id, now()).run();
  return json({ ok: true });
});
on('DELETE', '/api/insights/reports/:id/pin', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  await env.DB.prepare('DELETE FROM insight_pins WHERE user_id = ? AND report_id = ?').bind(user.id, id).run();
  return json({ ok: true });
});

const PIN_FRESH_MS = 60 * 60 * 1000;   // a pin shows the last result for up to an hour, to keep Home light on reads
on('GET', '/api/insights/pins', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`SELECT r.*, u.name AS owner_name FROM insight_pins x JOIN insight_reports r ON r.id = x.report_id LEFT JOIN users u ON u.id = r.owner_id
    WHERE x.user_id = ? AND (r.shared = 1 OR r.owner_id = x.user_id) ORDER BY x.at`).bind(user.id).all<any>();
  const out = [];
  for (const r of results) {
    let result: Result | null = r.result ? parse(r.result) : null;
    if (!result || !r.computed_at || now() - r.computed_at > PIN_FRESH_MS) {
      try {
        result = await runSpec(env, cleanSpec(parse(r.spec)));
        await env.DB.prepare('UPDATE insight_reports SET result = ?, computed_at = ? WHERE id = ?').bind(JSON.stringify(result), result.computed_at, r.id).run();
      } catch { result = null; }
    }
    out.push({ report: shape(user, r, true), result });
  }
  return json({ rows: out });
});
