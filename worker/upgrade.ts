import { createFromTemplate, TASKS_TEMPLATE } from './templates';
import { Env, now, uid } from './util';
import { DIRECTORY_STEPS } from './dirmove';

// One-time reshaping of the version 1 data into programs. Runs one step per cron tick (every minute) so each
// invocation stays far below D1's per-invocation query limit; every step is safe to run twice.

const PROGRAMS: [string, string, string][] = [
  ['NIPP', 'Nasscom Innovation Partnership Program', 'Corporate partnerships, enterprise connects, deliverables and industry challenges.'],
  ['DeepTech Club', 'DeepTech Club', 'Deep technology startups: engagements, cohorts and events.'],
  ['AI CoE', 'AI Centre of Excellence', 'AI startups and industry engagements.'],
  ['IoT CoE', 'IoT Centre of Excellence', 'IoT startups and industry engagements.'],
  ['InnoTrek', 'InnoTrek', 'Global immersion program for Indian startups.'],
];
// space key -> [program short name or '', role, new name or '']
const ASSIGN: Record<string, [string, string, string]> = {
  ECN: ['NIPP', 'engagements', 'Enterprise connects'], DLV: ['NIPP', 'deliverables', 'Deliverables'], PRT: ['NIPP', 'partnerships', 'Partnerships'],
  MIC25: ['NIPP', 'campaign', ''], MIC26: ['NIPP', 'campaign', ''], RIC26: ['NIPP', 'campaign', ''],
  ENG: ['DeepTech Club', 'engagements', 'Startup engagements'], DTC: ['DeepTech Club', 'campaign', 'DeepTech Club cohort'], INT: ['InnoTrek', 'campaign', 'InnoTrek 2026'],
  STU: ['', 'startups', ''], COR: ['', 'corporates', ''], CNT: ['', 'contacts', ''], MLS: ['', 'mailing', ''], GRT: ['', 'grants', ''], UCR: ['', 'usecases', ''], SVY: ['', 'legacy', ''],
};

const q = (env: Env, sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args);
const programId = async (env: Env, short: string) => (await q(env, 'SELECT id FROM programs WHERE short = ?', short).first<any>())?.id as string | undefined;
const spaceByKey = (env: Env, key: string) => q(env, 'SELECT * FROM spaces WHERE key = ?', key).first<any>();

const STEPS: ((env: Env) => Promise<void>)[] = [
  async env => {   // 1. programs
    if (await q(env, 'SELECT 1 FROM programs LIMIT 1').first()) return;
    await env.DB.batch(PROGRAMS.map(([short, name, description], i) =>
      q(env, 'INSERT INTO programs (id,name,short,description,position,created_at) VALUES (?,?,?,?,?,?)', uid(), name, short, description, i, now())));
  },
  async env => {   // 2. attach spaces to programs
    const progs = (await q(env, 'SELECT id, short FROM programs').all<any>()).results;
    const pid = new Map(progs.map(p => [p.short, p.id]));
    await env.DB.batch(Object.entries(ASSIGN).map(([key, [prog, role, name]]) =>
      q(env, "UPDATE spaces SET program_id = ?, role = ?, name = CASE WHEN ? = '' THEN name ELSE ? END, archived = CASE WHEN ? = 'legacy' THEN 1 ELSE archived END WHERE key = ? AND role = ''",
        pid.get(prog) ?? null, role, name, name, role, key)));
  },
  async env => splitEngagements(env, 'AI CoE', 'ENGAI'),
  async env => splitEngagements(env, 'IoT CoE', 'ENGIOT'),
  async env => {   // 5. a team task board per program
    const progs = (await q(env, "SELECT p.id, p.short FROM programs p WHERE NOT EXISTS (SELECT 1 FROM spaces s WHERE s.program_id = p.id AND s.role = 'tasks')").all<any>()).results;
    for (const p of progs) await createFromTemplate(env, TASKS_TEMPLATE, { name: 'Team tasks', key: 'TSK', programId: p.id, role: 'tasks' });
  },
  async env => {   // 6. partnerships: status, SPOC and next step out of the free-text column
    const prt = await spaceByKey(env, 'PRT');
    if (!prt) return;
    const fields = (await q(env, 'SELECT key FROM fields WHERE space_id = ?', prt.id).all<any>()).results.map(f => f.key);
    const add = (key: string, label: string, type: string, options: unknown, onCard = 0) => fields.includes(key) ? null
      : q(env, 'INSERT INTO fields (id,space_id,key,label,type,options,position,on_card,required,public) VALUES (?,?,?,?,?,?,?,?,0,0)', uid(), prt.id, key, label, type, JSON.stringify(options), 50 + fields.length, onCard);
    const stageNames = ['Lead', 'In discussion', 'Proposal sent', 'Not responsive', 'Active partner', 'Renewal due', 'Closed'];
    const { results: stages } = await q(env, 'SELECT * FROM stages WHERE space_id = ?', prt.id).all<any>();
    const stageId = new Map(stages.map(s => [s.name, s.id]));
    const stmts: D1PreparedStatement[] = [];
    stageNames.forEach((name, i) => {
      if (!stageId.has(name)) { const id = uid(); stageId.set(name, id); stmts.push(q(env, 'INSERT INTO stages (id,space_id,name,color,kind,public_label,position) VALUES (?,?,?,?,?,?,?)', id, prt.id, name, 'gray', name === 'Active partner' ? 'done' : name === 'Closed' || name === 'Not responsive' ? 'closed' : name === 'Lead' ? 'open' : 'active', name, i)); }
      else stmts.push(q(env, 'UPDATE stages SET position = ? WHERE id = ?', i, stageId.get(name)));
    });
    const { results: items } = await q(env, 'SELECT id, data, stage_id FROM items WHERE space_id = ?', prt.id).all<any>();
    const spocs = new Set<string>(), rows: any[] = [];
    for (const it of items) {
      const d = JSON.parse(it.data || '{}'), p = parsePartnership(d.next_action);
      if (!p) continue;
      p.spoc.forEach(s => spocs.add(s));
      const cur = stages.find(s => s.id === it.stage_id)?.name;
      const stage = cur === 'Lead' ? p.status : cur;
      rows.push({ id: it.id, stage: stageId.get(stage!) ?? it.stage_id, data: JSON.stringify({ ...d, next_action: p.next || null, spoc: p.spoc.length ? p.spoc : null, term_ends: p.termEnds ?? d.term_ends ?? null, renewal_due: p.renewal ?? d.renewal_due ?? null, notes: [d.notes, p.notes].filter(Boolean).join('\n') || null }) });
    }
    stmts.push(...[
      add('spoc', 'SPOC', 'multiselect', { choices: [...spocs].sort() }, 1), add('term_ends', 'Term ends', 'date', {}), add('renewal_due', 'Renewal or payment due', 'text', {}), add('notes', 'Notes', 'longtext', {}),
    ].filter(Boolean) as D1PreparedStatement[]);
    stmts.push(q(env, "UPDATE fields SET label = 'Next step', type = 'text', on_card = 1 WHERE space_id = ? AND key = 'next_action'", prt.id));
    stmts.push(q(env, "UPDATE fields SET on_card = 0 WHERE space_id = ? AND key = 'corporate'", prt.id));
    if (rows.length) stmts.push(q(env, `UPDATE items SET data = (SELECT json_extract(value,'$.data') FROM json_each(?1) WHERE json_extract(value,'$.id') = items.id),
      stage_id = (SELECT json_extract(value,'$.stage') FROM json_each(?1) WHERE json_extract(value,'$.id') = items.id) WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(?1))`, JSON.stringify(rows)));
    await env.DB.batch(stmts);
  },
  async env => {   // 7. deliverables are logged once delivered: a date, not a due date, and no stages
    const dlv = await spaceByKey(env, 'DLV');
    if (!dlv) return;
    const has = await q(env, "SELECT 1 FROM fields WHERE space_id = ? AND key = 'date'", dlv.id).first();
    const settings = { ...JSON.parse(dlv.settings || '{}'), defaultView: 'list', listOnly: true, hideStages: true };
    await env.DB.batch([
      ...(has ? [] : [q(env, "INSERT INTO fields (id,space_id,key,label,type,options,position,on_card,required,public) VALUES (?,?,'date','Date','date','{}',-1,1,0,0)", uid(), dlv.id)]),
      q(env, "UPDATE items SET data = json_set(data, '$.date', due_date), due_date = NULL WHERE space_id = ? AND due_date IS NOT NULL", dlv.id),
      q(env, "UPDATE fields SET on_card = 1 WHERE space_id = ? AND key IN ('partner','deliverable','number_of_startups')", dlv.id),
      q(env, 'UPDATE spaces SET settings = ? WHERE id = ?', JSON.stringify(settings), dlv.id),
    ]);
  },
  async env => {   // 8. engagement and directory spaces read best as tables
    await env.DB.batch([
      q(env, "UPDATE spaces SET settings = json_set(settings, '$.defaultView', 'list') WHERE role IN ('engagements','startups','corporates','contacts','mailing','grants','usecases','campaign')"),
      q(env, "UPDATE spaces SET settings = json_set(settings, '$.defaultView', 'kanban') WHERE role IN ('tasks','partnerships')"),
      q(env, "UPDATE spaces SET section = CASE role WHEN 'campaign' THEN 'campaigns' WHEN 'startups' THEN 'startups' WHEN 'grants' THEN 'repositories' WHEN 'usecases' THEN 'repositories' ELSE section END"),
    ]);
  },
  ...DIRECTORY_STEPS,   // 9-13. master directory as relations (migration 0004)
];

/** Moves one team's records out of the shared engagements tracker into that program's own copy. */
async function splitEngagements(env: Env, short: string, key: string) {
  const [eng, pid] = [await spaceByKey(env, 'ENG'), await programId(env, short)];
  if (!eng || !pid || await spaceByKey(env, key)) return;
  const [{ results: stages }, { results: fields }] = await Promise.all([
    q(env, 'SELECT * FROM stages WHERE space_id = ? ORDER BY position', eng.id).all<any>(),
    q(env, 'SELECT * FROM fields WHERE space_id = ? ORDER BY position', eng.id).all<any>(),
  ]);
  const id = uid(), stageMap = stages.map(s => ({ ...s, nid: uid() })), fieldMap = fields.map(f => ({ ...f, nid: uid() }));
  const max = (await q(env, "SELECT COALESCE(MAX(seq),0) AS m FROM items WHERE space_id = ? AND json_extract(data,'$.team') = ?", eng.id, short).first<any>())!.m;
  const pos = (await q(env, 'SELECT COALESCE(MAX(position),0)+1 AS p FROM spaces').first<any>())!.p;
  const offset = 1_000_000;   // keeps (space_id, seq) unique while items move; renumbered below
  await env.DB.batch([
    q(env, 'INSERT INTO spaces (id,key,name,kind,section,icon,color,description,settings,position,seq,created_at,program_id,role) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, key, 'Startup engagements', eng.kind, eng.section, eng.icon, eng.color, eng.description, eng.settings, pos, max, now(), pid, 'engagements'),
    ...stageMap.map(s => q(env, 'INSERT INTO stages (id,space_id,name,color,kind,public_label,position) VALUES (?,?,?,?,?,?,?)', s.nid, id, s.name, s.color, s.kind, s.public_label, s.position)),
    ...fieldMap.map(f => q(env, 'INSERT INTO fields (id,space_id,key,label,type,options,position,on_card,required,public) VALUES (?,?,?,?,?,?,?,?,?,?)', f.nid, id, f.key, f.label, f.type, f.options, f.position, f.on_card, f.required, f.public)),
    q(env, `UPDATE items SET space_id = ?1, seq = seq + ${offset},
      stage_id = (SELECT json_extract(value,'$.n') FROM json_each(?2) WHERE json_extract(value,'$.o') = items.stage_id)
      WHERE space_id = ?3 AND json_extract(data,'$.team') = ?4`, id, JSON.stringify(stageMap.map(s => ({ o: s.id, n: s.nid }))), eng.id, short),
    q(env, `UPDATE items SET seq = seq - ${offset} WHERE space_id = ?`, id),
    q(env, `UPDATE links SET field_id = (SELECT json_extract(value,'$.n') FROM json_each(?1) WHERE json_extract(value,'$.o') = links.field_id)
      WHERE from_item IN (SELECT id FROM items WHERE space_id = ?2)`, JSON.stringify(fieldMap.map(f => ({ o: f.id, n: f.nid }))), id),
  ]);
}

/** "Not responsive\nNIPP SPOC: Shivam, Kritika" -> status, SPOC names, next step, term and renewal dates. */
export function parsePartnership(text: unknown) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const out = { status: 'Lead', spoc: [] as string[], next: '', termEnds: undefined as string | undefined, renewal: undefined as string | undefined, notes: '' };
  const rest: string[] = [], notes: string[] = [];
  for (const raw of text.split('\n').map(l => l.trim()).filter(Boolean)) {
    let m;
    if ((m = raw.match(/^NIPP SPOC:\s*(.+)$/i))) out.spoc.push(...m[1].split(/[,&/]| and /).map(s => s.trim()).filter(Boolean));
    else if ((m = raw.match(/^Current term ends\s+(\d{4}-\d{2}-\d{2})$/i))) out.termEnds = m[1];
    else if ((m = raw.match(/^Renewal \/ payment due:\s*(.+)$/i))) out.renewal = m[1];
    else if ((m = raw.match(/^Start date as written:\s*(.+)$/i))) notes.push(`Start date in the original sheet: ${m[1]}`);
    else rest.push(raw);
  }
  const next = rest.join('; ');
  if (/not responsive|no response|unresponsive/i.test(next)) out.status = 'Not responsive';
  else if (/proposal/i.test(next)) out.status = 'Proposal sent';
  else if (/call (is )?done|met |meeting|shared|details sent|connected|active with/i.test(next)) out.status = 'In discussion';
  out.next = /^not responsive$/i.test(next) ? '' : next;
  out.notes = notes.join('\n');
  return out;
}

/**
 * Wraps the database so every write's rows (D1's meta.rows_written, index updates included) are counted.
 * Statements are proxied for run(); batch() unwraps them, since D1 only accepts its own statement objects.
 */
export function metered(db: D1Database) {
  const real = new WeakMap<object, D1PreparedStatement>();
  const counter = { rows: 0 };
  const add = (r: any) => { counter.rows += r?.meta?.rows_written ?? 0; return r; };
  const wrap = (st: D1PreparedStatement): D1PreparedStatement => {
    const p = new Proxy(st, { get: (t, k) => k === 'run' ? async () => add(await t.run()) : k === 'bind' ? (...a: unknown[]) => wrap(t.bind(...a)) : typeof (t as any)[k] === 'function' ? (t as any)[k].bind(t) : (t as any)[k] });
    real.set(p, st); return p;
  };
  const proxy = new Proxy(db, { get: (t, k) => k === 'prepare' ? (sql: string) => wrap(t.prepare(sql))
    : k === 'batch' ? async (sts: D1PreparedStatement[]) => { const r = await t.batch(sts.map(x => real.get(x) ?? x)); r.forEach(add); return r; }
    : typeof (t as any)[k] === 'function' ? (t as any)[k].bind(t) : (t as any)[k] });
  return { db: proxy as D1Database, counter };
}

// The Workers Free plan allows 100,000 written rows a day for the whole account (index updates count). Background data
// moves may use at most this share; a step starts only if the day's total plus its expected size stays inside it, else it waits for the next UTC day.
export const UPGRADE_DAILY_ROWS = 75_000;
// Rows each step writes, measured on a copy of production on 21.12.2026 (directory move). Unlisted steps count as 5,000.
const STEP_ROWS: Record<number, number> = { 9: 34_000, 10: 500, 11: 66_000, 12: 7_500 };

export async function runUpgrade(env: Env) {
  const m = Object.fromEntries((await q(env, "SELECT key, value FROM meta WHERE key IN ('upgrade_step','upgrade_fails','upgrade_retry_at','upgrade_day','upgrade_rows')").all<any>()).results.map(r => [r.key, r.value]));
  const step = Number(m.upgrade_step ?? 0), fails = Number(m.upgrade_fails ?? 0), day = new Date().toISOString().slice(0, 10);
  const used = m.upgrade_day === day ? Number(m.upgrade_rows ?? 0) : 0;
  if (step >= STEPS.length || Number(m.upgrade_retry_at ?? 0) > now() || used + (STEP_ROWS[step] ?? 5_000) > UPGRADE_DAILY_ROWS) return false;
  // Book the next retry before the step's heavy reads: a failing step then waits 5, 10, 20 ... up to 360 minutes instead of
  // re-reading every row each minute, and when D1 refuses writes this cheap write fails first, so nothing heavy runs.
  const set = (k: string, v: string) => q(env, 'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, v);
  await env.DB.batch([set('upgrade_fails', String(fails + 1)), set('upgrade_retry_at', String(now() + Math.min(5 * 2 ** fails, 360) * 60_000))]);
  const { db, counter } = metered(env.DB);
  try {
    await STEPS[step]({ ...env, DB: db });
  } finally {
    console.log('upgrade step', step, 'rows written', counter.rows);
    await env.DB.batch([set('upgrade_day', day), set('upgrade_rows', String(used + counter.rows))]);
  }
  await env.DB.batch([set('upgrade_step', String(step + 1)), set('upgrade_fails', '0'), set('upgrade_retry_at', '0')]);
  return true;
}
