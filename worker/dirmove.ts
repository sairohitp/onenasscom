import { parse } from './router';
import { EMAIL_RE, Env, now, uid } from './util';

// Moves the Startups, Corporates and Contacts spaces into the organizations / people / teams relations
// (docs/SCHEMA.md). Record ids are kept, so every existing link keeps pointing at the same thing. Free-text
// people (SPOC names, signatories, contact persons) become people rows and the text fields become links (D1).
// Each step is idempotent and small enough for one cron invocation.

export const nameKey = (s: unknown) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const q = (env: Env, sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a);
const spaceByKey = (env: Env, key: string) => q(env, 'SELECT * FROM spaces WHERE key = ?', key).first<any>();
const itemsOf = async (env: Env, spaceId: string) =>
  (await q(env, 'SELECT id, title, data, created_by, created_at, updated_at FROM items WHERE space_id = ?', spaceId).all<any>()).results.map(i => ({ ...i, data: parse(i.data) }));
const txt = (v: unknown, max = 500) => (Array.isArray(v) ? v.join(', ') : String(v ?? '')).trim().slice(0, max);
const first = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string | undefined;
const staffNames = (v: unknown) => (Array.isArray(v) ? v : String(v ?? '').split(/[,&/]| and /i)).map(s => String(s).trim()).filter(s => s.length > 1);

const TEAMS: [string, string][] = [
  ['NIPP', 'Nasscom Innovation Partnership Program'], ['DeepTech Club', 'Deep technology startups'], ['AI CoE', 'AI Centre of Excellence'],
  ['IoT CoE', 'IoT Centre of Excellence'], ['InnoTrek', 'Global immersion program'], ['Membership', 'Nasscom membership'], ['GTM', 'Go-to-market'],
];
const TEAM_ALIAS: Record<string, string> = { deeptech: 'DeepTech Club', 'deeptech club': 'DeepTech Club', 'ai coe': 'AI CoE', 'iot coe': 'IoT CoE', nipp: 'NIPP' };

async function teamIds(env: Env) {
  const { results } = await q(env, 'SELECT id, name FROM teams').all<any>();
  const m = new Map<string, string>(results.map(r => [r.name.toLowerCase(), r.id]));
  return (name: string) => m.get((TEAM_ALIAS[name.toLowerCase()] || name).toLowerCase()) ?? null;
}
const nasscomId = async (env: Env) => (await q(env, "SELECT id FROM organizations WHERE kind = 'nasscom'").first<any>())?.id as string;

// ------------------------------------------------------------------------------------------ step: teams and staff
async function teamsAndStaff(env: Env) {
  if (await q(env, 'SELECT 1 FROM teams LIMIT 1').first()) return;
  const t = now(), nasscom = uid();
  const teamRows = TEAMS.map(([name, description], i) => ({ id: uid(), name, description, i }));
  const team = (name: string) => teamRows.find(r => r.name.toLowerCase() === (TEAM_ALIAS[name.toLowerCase()] || name).toLowerCase())?.id ?? null;
  // Staff named in the trackers: count which team each one works for.
  const votes = new Map<string, { name: string; teams: Map<string, number> }>();
  const vote = (name: string, teamName: string) => {
    const k = nameKey(name);
    const v = votes.get(k) || { name: name.trim(), teams: new Map() };
    v.teams.set(teamName, (v.teams.get(teamName) || 0) + 1);
    votes.set(k, v);
  };
  for (const [key, field, teamOf] of [['COR', 'nipp_spoc', () => 'NIPP'], ['PRT', 'spoc', () => 'NIPP'], ['ENG', 'nasscom_spoc', (d: any) => d.team || 'DeepTech']] as const) {
    const s = await spaceByKey(env, key);
    if (s) for (const it of await itemsOf(env, s.id)) for (const n of staffNames(it.data[field])) vote(n, (teamOf as any)(it.data));
  }
  const rows = [...votes.entries()].map(([k, v]) => {
    const best = [...v.teams.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return { id: uid(), full_name: v.name, name_key: k, team_id: team(best) };
  });
  await env.DB.batch([
    ...teamRows.map(r => q(env, 'INSERT INTO teams (id,name,description,position,created_at) VALUES (?,?,?,?,?)', r.id, r.name, r.description, r.i, t)),
    q(env, "INSERT INTO organizations (id,name,name_key,kind,website,created_at,updated_at) VALUES (?,'Nasscom','nasscom','nasscom','https://nasscom.in',?,?)", nasscom, t, t),
    q(env, `INSERT INTO people (id,full_name,name_key,organization_id,team_id,source,created_at,updated_at)
      SELECT json_extract(value,'$.id'), json_extract(value,'$.full_name'), json_extract(value,'$.name_key'), ?, json_extract(value,'$.team_id'), 'Nasscom team', ?, ? FROM json_each(?)`,
      nasscom, t, t, JSON.stringify(rows)),
  ]);
}

// ------------------------------------------------------------------------------------------ step: organisations
async function organizations(env: Env) {
  const stu = await spaceByKey(env, 'STU'), cor = await spaceByKey(env, 'COR');
  if (!stu && !cor) return;
  // Done once dir_merged exists (written in the same transaction). Organisations added by hand before this step ran do not count as done.
  if (await q(env, "SELECT 1 FROM meta WHERE key = 'dir_merged'").first()) return;
  const existing = new Map((await q(env, 'SELECT id, name_key FROM organizations').all<any>()).results.map(r => [r.name_key, r.id]));
  const team = await teamIds(env), nipp = team('NIPP'), nasscom = await nasscomId(env);
  const staff = new Map((await q(env, 'SELECT id, name_key FROM people WHERE organization_id = ?', nasscom).all<any>()).results.map(r => [r.name_key, r.id]));
  const byKey = new Map<string, any>(), idmap: Record<string, string> = {};
  const fill = (o: any, k: string, v: unknown) => { const s = txt(v, 2000); if (s && !o[k]) o[k] = s; };
  const items = [...(cor ? (await itemsOf(env, cor.id)).map(i => ({ ...i, isCor: true })) : []), ...(stu ? (await itemsOf(env, stu.id)).map(i => ({ ...i, isCor: false })) : [])];
  for (const it of items) {
    const k = nameKey(it.title) || `untitled ${it.id}`, d = it.data;
    let o = byKey.get(k);
    const have = !o && existing.get(k);
    if (have) { idmap[it.id] = have; continue; }   // same name already in the directory: point the record there, keep that entry as it is
    if (!o) {
      o = { id: it.id, name: String(it.title).trim().slice(0, 300) || 'Untitled', name_key: k, kind: it.isCor ? 'corporate' : 'startup', tags: '[]', created_by: it.created_by, created_at: it.created_at, updated_at: it.updated_at };
      byKey.set(k, o);
    } else idmap[it.id] = o.id;
    for (const f of ['sector', 'sub_sector', 'website', 'linkedin', 'notes']) fill(o, f, d[f]);
    if (it.isCor) {
      o.corporate = o.corporate || {};
      fill(o.corporate, 'global_hq', d.global_hq); fill(o.corporate, 'india_hq', d.india_hq); fill(o.corporate, 'focus', d.vertical_technology_focus);
      fill(o.corporate, 'partnership_term', d.partnership_term);
      if (d.nipp_partner) o.corporate.partner_status = 'current';
      if (d.nasscom_member) o.nasscom_member = 1;
      o.team_id = o.team_id || nipp;
      const spoc = staffNames(d.nipp_spoc)[0];
      if (spoc && !o.spoc_id) o.spoc_id = staff.get(nameKey(spoc)) ?? null;
    } else {
      o.startup = o.startup || { groups: '[]' };
      if (Array.isArray(d.groups) && d.groups.length) o.startup.groups = JSON.stringify(d.groups);
    }
  }
  const orgs = [...byKey.values()], ops: D1PreparedStatement[] = [];
  const add = <T,>(rows: T[], n: number, fn: (c: T[]) => D1PreparedStatement) => { for (let i = 0; i < rows.length; i += n) ops.push(fn(rows.slice(i, i + n))); };
  add(orgs, 250, c => q(env, `INSERT INTO organizations (id,name,name_key,kind,sector,sub_sector,website,linkedin,notes,nasscom_member,team_id,spoc_id,tags,created_by,created_at,updated_at)
    SELECT json_extract(value,'$.id'), json_extract(value,'$.name'), json_extract(value,'$.name_key'), json_extract(value,'$.kind'),
      COALESCE(json_extract(value,'$.sector'),''), COALESCE(json_extract(value,'$.sub_sector'),''), COALESCE(json_extract(value,'$.website'),''),
      COALESCE(json_extract(value,'$.linkedin'),''), COALESCE(json_extract(value,'$.notes'),''), COALESCE(json_extract(value,'$.nasscom_member'),0),
      json_extract(value,'$.team_id'), json_extract(value,'$.spoc_id'), '[]', json_extract(value,'$.created_by'), json_extract(value,'$.created_at'), json_extract(value,'$.updated_at')
    FROM json_each(?)`, JSON.stringify(c)));
  const corp = orgs.filter(o => o.corporate).map(o => ({ id: o.id, ...o.corporate }));
  const start = orgs.filter(o => o.startup).map(o => ({ id: o.id, ...o.startup }));
  add(corp, 400, c => q(env, `INSERT INTO corporate_profiles (org_id,global_hq,india_hq,focus,partner_status,partnership_term)
    SELECT json_extract(value,'$.id'), COALESCE(json_extract(value,'$.global_hq'),''), COALESCE(json_extract(value,'$.india_hq'),''), COALESCE(json_extract(value,'$.focus'),''),
      COALESCE(json_extract(value,'$.partner_status'),''), COALESCE(json_extract(value,'$.partnership_term'),'') FROM json_each(?)`, JSON.stringify(c)));
  add(start, 800, c => q(env, `INSERT INTO startup_profiles (org_id,groups) SELECT json_extract(value,'$.id'), json_extract(value,'$.groups') FROM json_each(?)`, JSON.stringify(c)));
  ops.push(q(env, "INSERT INTO meta (key,value) VALUES ('dir_merged', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(idmap)));
  await env.DB.batch(ops);   // one transaction: all organisations or none
}

async function remapMerged(env: Env) {
  await remapIds(env, parse((await q(env, "SELECT value FROM meta WHERE key = 'dir_merged'").first<any>())?.value ?? '{}'));
}

/** Points every reference at the kept id (links, history and the link arrays inside record data). */
export async function remapIds(env: Env, idmap: Record<string, string>) {
  const ops = await planRemap(env, idmap);
  if (ops.length) await env.DB.batch(ops);
}

/** The statements that point every reference at the kept id; the caller runs them in its own batch (one transaction). */
export async function planRemap(env: Env, idmap: Record<string, string>): Promise<D1PreparedStatement[]> {
  const pairs = Object.entries(idmap).map(([o, n]) => ({ o, n }));
  if (!pairs.length) return [];
  const J = JSON.stringify(pairs), olds = JSON.stringify(pairs.map(p => p.o));
  const { results: touched } = await q(env, 'SELECT DISTINCT i.id, i.data FROM links l JOIN items i ON i.id = l.from_item WHERE l.to_item IN (SELECT value FROM json_each(?))', olds).all<any>();
  const ops = [
    q(env, `UPDATE OR IGNORE links SET to_item = (SELECT json_extract(value,'$.n') FROM json_each(?1) WHERE json_extract(value,'$.o') = links.to_item)
      WHERE to_item IN (SELECT json_extract(value,'$.o') FROM json_each(?1))`, J),
    q(env, 'DELETE FROM links WHERE to_item IN (SELECT value FROM json_each(?))', olds),
    q(env, `UPDATE history SET item_id = (SELECT json_extract(value,'$.n') FROM json_each(?1) WHERE json_extract(value,'$.o') = history.item_id)
      WHERE item_id IN (SELECT json_extract(value,'$.o') FROM json_each(?1))`, J),
  ];
  const rows = touched.map(r => {
    const d = parse(r.data);
    for (const [k, v] of Object.entries(d)) if (Array.isArray(v)) d[k] = [...new Set(v.map(x => idmap[x as string] || x))];
    return { id: r.id, d };
  });
  for (let i = 0; i < rows.length; i += 300)
    ops.push(q(env, "UPDATE items SET data = json_extract(j.value,'$.d') FROM json_each(?) j WHERE items.id = json_extract(j.value,'$.id')", JSON.stringify(rows.slice(i, i + 300))));
  return ops;
}

// ------------------------------------------------------------------------------------------ step: people
type P = { id: string; full_name: string; name_key: string; organization_id: string | null; email: string | null; [k: string]: any };
class Registry {
  byEmail = new Map<string, P>(); byName = new Map<string, P>(); fresh: P[] = [];
  constructor(existing: P[]) { existing.forEach(p => this.index(p)); }
  private index(p: P) { if (p.email) this.byEmail.set(p.email, p); this.byName.set(`${p.organization_id || ''}|${p.name_key}`, p); }
  find(org: string | null, name: string) { return this.byName.get(`${org || ''}|${nameKey(name)}`); }
  upsert(org: string | null, raw: { full_name?: unknown; email?: unknown; [k: string]: unknown }): P | null {
    let email = txt(raw.email, 254).toLowerCase();
    let full = txt(raw.full_name, 200).replace(/\s+/g, ' ');
    if (email && !EMAIL_RE.test(email)) email = '';
    if (!full && email) full = email.split('@')[0];
    if (!full || /^(na|n\/a|nil|none|-|tbd)$/i.test(full)) return null;
    const nk = nameKey(full);
    let p = (email && this.byEmail.get(email)) || this.byName.get(`${org || ''}|${nk}`);
    if (!p) {
      p = { id: (raw.id as string) || uid(), full_name: full, name_key: nk, organization_id: org, email: email || null, designation: '', phone: '', phone_alt: '', linkedin: '', location: '', expertise: '', source: '', notes: '', tags: '[]', is_speaker: 0, is_signatory: 0, team_id: null, spoc_id: null };
      this.fresh.push(p); this.index(p);
    } else if (email && !p.email && !this.byEmail.has(email)) { p.email = email; this.byEmail.set(email, p); }
    else if (email && p.email && p.email !== email && !String(p.notes).includes(email)) p.notes = [p.notes, `Other email: ${email}`].filter(Boolean).join('\n');
    for (const k of ['designation', 'phone', 'phone_alt', 'linkedin', 'location', 'expertise', 'source', 'notes']) { const v = txt(raw[k], 1000); if (v && !p[k]) p[k] = v; }
    for (const k of ['is_speaker', 'is_signatory']) if (raw[k]) p[k] = 1;
    for (const k of ['team_id', 'spoc_id']) if (raw[k] && !p[k]) p[k] = raw[k];
    if (Array.isArray(raw.tags) && raw.tags.length) p.tags = JSON.stringify([...new Set([...JSON.parse(p.tags), ...raw.tags])]);
    return p;
  }
}

async function people(env: Env) {
  const cnt = await spaceByKey(env, 'CNT');
  if (await q(env, "SELECT 1 FROM meta WHERE key = 'dir_people'").first()) return;
  const team = await teamIds(env), nipp = team('NIPP'), nasscom = await nasscomId(env);
  const idmap: Record<string, string> = parse((await q(env, "SELECT value FROM meta WHERE key = 'dir_merged'").first<any>())?.value ?? '{}');
  const org = (v: unknown) => { const id = first(v); return id ? idmap[id] || id : null; };
  const orgRows = (await q(env, 'SELECT id, name_key, spoc_id FROM organizations').all<any>()).results;
  const orgSpoc = new Map(orgRows.map(o => [o.id, o.spoc_id])), orgByKey = new Map(orgRows.map(o => [o.name_key, o.id]));
  const staffRows = (await q(env, 'SELECT * FROM people WHERE organization_id = ?', nasscom).all<P>()).results;
  const reg = new Registry(staffRows);
  const staffId = (name: string) => reg.find(nasscom, name)?.id ?? null;

  if (cnt) for (const it of await itemsOf(env, cnt.id)) {
    const d = it.data, o = org(d.organization);
    reg.upsert(o, { id: it.id, full_name: it.title, email: d.email, designation: d.designation, phone: d.phone_1, phone_alt: d.phone_2, linkedin: d.linkedin,
      location: d.location, expertise: d.domain_expertise, source: d.engagement_source, notes: d.sub_activity ? `Sub activity: ${txt(d.sub_activity)}` : '',
      is_speaker: d.speaker, tags: d.groups, team_id: nipp, spoc_id: o ? orgSpoc.get(o) : null });
  }
  const cor = await spaceByKey(env, 'COR');
  if (cor) for (const it of await itemsOf(env, cor.id)) {
    const d = it.data, o = org(it.id);
    if (d.signatory) reg.upsert(o, { full_name: d.signatory, designation: d.signatory_designation, email: d.signatory_email, phone: d.signatory_phone, is_signatory: 1, source: 'NIPP corporate database', team_id: nipp, spoc_id: o ? orgSpoc.get(o) : null });
  }

  // Record-level conversions: text names become links to people (and organisations where the name matches exactly).
  const updates: { id: string; d: any }[] = [], links: { f: string; i: string; t: string }[] = [];
  const fieldOps: D1PreparedStatement[] = [];
  const addLinkField = (spaceId: string, key: string, label: string, position: number, options: any) => {
    const id = uid();
    fieldOps.push(q(env, "INSERT INTO fields (id,space_id,key,label,type,options,position,on_card,required,public) VALUES (?,?,?,?,'link',?,?,0,0,0)", id, spaceId, key, label, JSON.stringify(options), position));
    return id;
  };
  const fieldsOf = async (spaceId: string) => (await q(env, 'SELECT * FROM fields WHERE space_id = ?', spaceId).all<any>()).results;
  const pos = (fs: any[], key: string) => (fs.find(f => f.key === key)?.position ?? 0) + 0.5;

  const ecn = await spaceByKey(env, 'ECN');
  if (ecn) {
    const fs = await fieldsOf(ecn.id);
    const fS = addLinkField(ecn.id, 'startup_contact', 'Startup contact', pos(fs, 'startup'), { target: 'people', multiple: false });
    const fC = addLinkField(ecn.id, 'corporate_contact', 'Corporate contact', pos(fs, 'corporate'), { target: 'people', multiple: false });
    const gone = ['startup_spoc', 'startup_spoc_email', 'startup_spoc_phone', 'corporate_spoc', 'corporate_spoc_email', 'corporate_spoc_phone'];
    fieldOps.push(q(env, 'DELETE FROM fields WHERE space_id = ? AND key IN (SELECT value FROM json_each(?))', ecn.id, JSON.stringify(gone)));
    for (const it of await itemsOf(env, ecn.id)) {
      const d = it.data, s = org(d.startup), c = org(d.corporate);
      const ps = reg.upsert(s, { full_name: d.startup_spoc, email: d.startup_spoc_email, phone: d.startup_spoc_phone, source: 'Enterprise connects', team_id: nipp });
      const pc = reg.upsert(c, { full_name: d.corporate_spoc, email: d.corporate_spoc_email, phone: d.corporate_spoc_phone, source: 'Enterprise connects', team_id: nipp, spoc_id: c ? orgSpoc.get(c) : null });
      gone.forEach(k => delete d[k]);
      d.startup_contact = ps ? [ps.id] : []; d.corporate_contact = pc ? [pc.id] : [];
      if (ps) links.push({ f: fS, i: it.id, t: ps.id });
      if (pc) links.push({ f: fC, i: it.id, t: pc.id });
      updates.push({ id: it.id, d });
    }
  }
  const mic = await spaceByKey(env, 'MIC25');
  if (mic) for (const it of await itemsOf(env, mic.id)) {
    const d = it.data;
    reg.upsert(org(d.startup), { full_name: d.founder_name, email: d.email, phone: d.phone, designation: 'Founder', source: 'MIC 2025 application', team_id: nipp });
  }
  const dlv = await spaceByKey(env, 'DLV');
  if (dlv) {
    const fs = await fieldsOf(dlv.id);
    const fP = addLinkField(dlv.id, 'contact', 'Contact person', pos(fs, 'contact_person'), { target: 'people', multiple: false });
    fieldOps.push(q(env, "DELETE FROM fields WHERE space_id = ? AND key = 'contact_person'", dlv.id));
    for (const it of await itemsOf(env, dlv.id)) {
      const d = it.data, p = reg.upsert(org(d.partner), { full_name: d.contact_person, source: 'Deliverables', team_id: nipp });
      delete d.contact_person; d.contact = p ? [p.id] : [];
      if (p) links.push({ f: fP, i: it.id, t: p.id });
      updates.push({ id: it.id, d });
    }
  }
  const prt = await spaceByKey(env, 'PRT');
  if (prt) {
    const f = (await fieldsOf(prt.id)).find(x => x.key === 'spoc');
    if (f) {
      fieldOps.push(q(env, "UPDATE fields SET type = 'link', label = 'SPOC', options = ? WHERE id = ?", JSON.stringify({ target: 'people', multiple: true, staff: true }), f.id));
      for (const it of await itemsOf(env, prt.id)) {
        const ids = staffNames(it.data.spoc).map(staffId).filter(Boolean) as string[];
        it.data.spoc = ids; ids.forEach(t => links.push({ f: f.id, i: it.id, t }));
        updates.push({ id: it.id, d: it.data });
      }
    }
  }
  let matched = 0, unmatched = 0;
  for (const key of ['ENG', 'ENGAI', 'ENGIOT']) {
    const s = await spaceByKey(env, key);
    if (!s) continue;
    const fs = await fieldsOf(s.id), spocF = fs.find(x => x.key === 'nasscom_spoc'), corpF = fs.find(x => x.key === 'corporate_investor');
    const fO = addLinkField(s.id, 'counterpart', 'Corporate / investor', pos(fs, 'corporate_investor') - 0.25, { target: 'organizations', multiple: false });
    if (corpF) fieldOps.push(q(env, "UPDATE fields SET label = 'Corporate / investor (not in directory)' WHERE id = ?", corpF.id));
    if (spocF) fieldOps.push(q(env, "UPDATE fields SET type = 'link', label = 'Nasscom SPOC', options = ? WHERE id = ?", JSON.stringify({ target: 'people', multiple: false, staff: true }), spocF.id));
    for (const it of await itemsOf(env, s.id)) {
      const d = it.data;
      if (spocF) {
        const sid = staffNames(d.nasscom_spoc).map(staffId).find(Boolean) as string | undefined;
        d.nasscom_spoc = sid ? [sid] : [];
        if (sid) links.push({ f: spocF.id, i: it.id, t: sid });
      }
      const oid = d.corporate_investor ? orgByKey.get(nameKey(d.corporate_investor)) : undefined;
      if (oid) { d.counterpart = [oid]; delete d.corporate_investor; links.push({ f: fO, i: it.id, t: oid }); matched++; }
      else if (d.corporate_investor) unmatched++;
      updates.push({ id: it.id, d });
    }
  }

  const fresh = reg.fresh, t = now(), ops: D1PreparedStatement[] = [];
  const add = <T,>(rows: T[], n: number, fn: (c: T[]) => D1PreparedStatement) => { for (let i = 0; i < rows.length; i += n) ops.push(fn(rows.slice(i, i + n))); };
  add(fresh, 150, c => q(env, `INSERT INTO people (id,full_name,name_key,organization_id,designation,email,phone,phone_alt,linkedin,location,expertise,source,is_speaker,is_signatory,team_id,spoc_id,tags,notes,created_at,updated_at)
    SELECT json_extract(value,'$.id'), json_extract(value,'$.full_name'), json_extract(value,'$.name_key'), json_extract(value,'$.organization_id'), json_extract(value,'$.designation'),
      json_extract(value,'$.email'), json_extract(value,'$.phone'), json_extract(value,'$.phone_alt'), json_extract(value,'$.linkedin'), json_extract(value,'$.location'),
      json_extract(value,'$.expertise'), json_extract(value,'$.source'), json_extract(value,'$.is_speaker'), json_extract(value,'$.is_signatory'), json_extract(value,'$.team_id'),
      json_extract(value,'$.spoc_id'), json_extract(value,'$.tags'), json_extract(value,'$.notes'), ?, ? FROM json_each(?)`, t, t, JSON.stringify(c)));
  ops.push(...fieldOps);
  add(updates, 400, c => q(env, "UPDATE items SET data = json_extract(j.value,'$.d') FROM json_each(?) j WHERE items.id = json_extract(j.value,'$.id')", JSON.stringify(c)));
  add(links, 1500, c => q(env, `INSERT OR IGNORE INTO links (from_item, field_id, to_item) SELECT json_extract(value,'$.i'), json_extract(value,'$.f'), json_extract(value,'$.t') FROM json_each(?)`, JSON.stringify(c)));
  ops.push(q(env, "INSERT INTO meta (key,value) VALUES ('dir_people', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    JSON.stringify({ people: fresh.length, counterpartMatched: matched, counterpartUnmatched: unmatched })));
  await env.DB.batch(ops);   // one transaction
}

// ------------------------------------------------------------------------------------------ step: retarget and retire the old spaces
async function retire(env: Env) {
  const old = (await q(env, "SELECT id, key FROM spaces WHERE key IN ('STU','COR','CNT')").all<any>()).results;
  if (!old.length) return;
  const by = Object.fromEntries(old.map(s => [s.key, s.id]));
  const { results: linkFields } = await q(env, "SELECT id, key, label, options FROM fields WHERE type = 'link'").all<any>();
  const ops: D1PreparedStatement[] = [];
  for (const f of linkFields) {
    const o = parse(f.options);
    const target = o.space === by.STU ? { target: 'organizations', kind: 'startup' } : o.space === by.COR ? { target: 'organizations', kind: 'corporate' } : o.space === by.CNT ? { target: 'people' } : null;
    if (!target) continue;
    const isUseCaseCorp = f.key === 'corporate' && f.label === 'Corporate' && (await q(env, "SELECT 1 FROM fields x JOIN spaces s ON s.id = x.space_id WHERE x.id = ? AND s.role = 'usecases'", f.id).first());
    const opts = { ...target, multiple: !!o.multiple, ...(isUseCaseCorp ? { kind: undefined } : {}) };
    ops.push(q(env, 'UPDATE fields SET options = ?, label = ? WHERE id = ?', JSON.stringify(opts), isUseCaseCorp ? 'Corporate/Startup' : f.label, f.id));
  }
  if (ops.length) await env.DB.batch(ops);
  const ids = JSON.stringify(old.map(s => s.id));
  await q(env, 'DELETE FROM items WHERE space_id IN (SELECT value FROM json_each(?))', ids).run();
  await q(env, 'DELETE FROM spaces WHERE id IN (SELECT value FROM json_each(?))', ids).run();
}

export const DIRECTORY_STEPS: ((env: Env) => Promise<void>)[] = [teamsAndStaff, organizations, remapMerged, people, retire];
