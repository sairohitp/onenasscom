import { isStaff, requireAdmin, requireStaff, User } from './access';
import { notifyUsers } from './comms';
import { on, parse, str } from './router';
import { readSettings } from './setup';
import { audit, body, EMAIL_RE, Env, HttpError, json, now, uid } from './util';

// The deal room (feature wave 5). Startups (or staff for them) list a fundraise; staff review it and make it live;
// people whose account carries the Investor role read live listings after accepting the disclaimer, and say they are
// interested. Interest reaches the person who listed the deal as an in-app notification with the investor's contact.
// Nothing here sends email.

const STATUS = ['review', 'live', 'closed', 'withdrawn'] as const;
const FREE_MAIL = /@(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|icloud|me|aol|proton|protonmail|rediffmail|zoho)\.[a-z.]+$/i;

async function rolesOf(env: Env, userId: string): Promise<string[]> {
  const r = await env.DB.prepare('SELECT roles FROM users WHERE id = ?').bind(userId).first<any>();
  const v = parse(r?.roles);
  return Array.isArray(v) ? v.map(String) : [];
}
const isInvestor = async (env: Env, u: User) => (await rolesOf(env, u.id)).includes('Investor');
async function accepted(env: Env, u: User) {
  const r = await env.DB.prepare("SELECT value FROM user_prefs WHERE user_id = ? AND key = 'deal_disclaimer'").bind(u.id).first<any>();
  return r ? parse(r.value) as { at: number } : null;
}
/** The startups a founder owns through cohort records, for the listing form. */
async function foundersOrgs(env: Env, u: User) {
  const { results } = await env.DB.prepare(`SELECT DISTINCT o.id, o.name, o.website, o.sector FROM items i JOIN spaces s ON s.id = i.space_id
    JOIN organizations o ON o.id = json_extract(i.data, '$.startup[0]') WHERE i.applicant_id = ? AND s.role = 'cohort' AND i.archived = 0 AND o.archived = 0`).bind(u.id).all<any>();
  return results;
}

function dealValues(b: any, partial = false) {
  const v: Record<string, unknown> = {};
  const set = (k: string, max: number) => { if (!partial || k in b) v[k] = str(b[k], max); };
  set('title', 160); set('round', 60); set('summary', 2000); set('traction', 2000); set('use_of_funds', 1500); set('contact_name', 120); set('contact_phone', 30);
  if (!partial || 'website' in b) { const w = str(b.website, 300); if (w && !/^https?:\/\/\S+$/i.test(w)) throw new HttpError(400, 'The website must start with https://'); v.website = w; }
  if (!partial || 'deck_url' in b) { const d = str(b.deck_url, 500); if (d && !/^https:\/\/\S+$/i.test(d)) throw new HttpError(400, 'The deck link must start with https://'); v.deck_url = d; }
  if (!partial || 'contact_email' in b) { const e = str(b.contact_email, 254).toLowerCase(); if (e && !EMAIL_RE.test(e)) throw new HttpError(400, 'Enter a valid contact email'); v.contact_email = e; }
  if (!partial || 'amount' in b) { const a = b.amount === '' || b.amount == null ? null : Number(b.amount); if (a != null && (!Number.isFinite(a) || a < 0 || a > 1e12)) throw new HttpError(400, 'Enter the amount sought in rupees'); v.amount = a == null ? null : Math.round(a * 100); }
  if (!partial || 'currency' in b) { const c = str(b.currency, 3).toUpperCase() || 'INR'; if (!/^[A-Z]{3}$/.test(c)) throw new HttpError(400, 'Use a three-letter currency code'); v.currency = c; }
  if (!partial && !v.title) throw new HttpError(400, 'Name the company');
  if (partial && 'title' in v && !v.title) throw new HttpError(400, 'Name the company');
  return v;
}
const row = (d: any, opts: { contact: boolean }) => ({
  id: d.id, group_id: d.group_id, group_name: d.group_name, stage: d.stage, status: d.status, org_id: d.org_id, org_name: d.org_name, title: d.title, round: d.round,
  amount: d.amount == null ? null : d.amount / 100, currency: d.currency, summary: d.summary, traction: d.traction, use_of_funds: d.use_of_funds, deck_url: d.deck_url, website: d.website,
  sector: d.sector, city: d.city, interest: d.interest ?? 0, mine: !!d.mine, interested: !!d.interested, listed_by_name: d.listed_by_name, created_at: d.created_at, updated_at: d.updated_at,
  ...(opts.contact ? { contact_name: d.contact_name, contact_email: d.contact_email, contact_phone: d.contact_phone } : {}),
});
const SELECT = `SELECT d.*, g.name AS group_name, o.name AS org_name, o.sector, o.city, u.name AS listed_by_name, (SELECT COUNT(*) FROM deal_interest x WHERE x.deal_id = d.id) AS interest
  FROM deals d JOIN deal_groups g ON g.id = d.group_id LEFT JOIN organizations o ON o.id = d.org_id LEFT JOIN users u ON u.id = d.listed_by`;

async function groups(env: Env) {
  const { results } = await env.DB.prepare('SELECT id, name, stages, position FROM deal_groups WHERE archived = 0 ORDER BY position, name').all<any>();
  return results.map(g => ({ id: g.id, name: g.name, stages: parse(g.stages) as string[] }));
}
async function staffIds(env: Env) {
  return (await env.DB.prepare("SELECT id FROM users WHERE role IN ('owner','admin') AND disabled = 0").all<any>()).results.map(r => r.id as string);
}

// ================================================================================================ staff

on('GET', '/api/deals', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`${SELECT} ORDER BY d.updated_at DESC LIMIT 1000`).all<any>();
  return json({ groups: await groups(env), rows: results.map(d => row(d, { contact: true })) });
});

on('GET', '/api/deals/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const d = await env.DB.prepare(`${SELECT} WHERE d.id = ?`).bind(id).first<any>();
  if (!d) throw new HttpError(404, 'Deal not found');
  const { results } = await env.DB.prepare(`SELECT x.firm, x.note, x.at, u.id AS user_id, u.name, u.email FROM deal_interest x JOIN users u ON u.id = x.user_id WHERE x.deal_id = ? ORDER BY x.at DESC`).bind(id).all<any>();
  return json({ deal: row(d, { contact: true }), interest: results, groups: await groups(env) });
});

on('POST', '/api/deals', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req), v = dealValues(b);
  const g = (await groups(env)).find(x => x.id === b.group_id) ?? (await groups(env))[0];
  if (!g) throw new HttpError(400, 'Create a deal group first');
  const orgId = typeof b.org_id === 'string' && b.org_id ? b.org_id : null;
  if (orgId && !(await env.DB.prepare('SELECT 1 FROM organizations WHERE id = ? AND archived = 0').bind(orgId).first())) throw new HttpError(400, 'That organisation is not in the directory');
  const status = b.status === 'live' ? 'live' : 'review', id = uid(), t = now();
  await env.DB.prepare(`INSERT INTO deals (id,group_id,stage,org_id,title,round,amount,currency,summary,traction,use_of_funds,deck_url,website,contact_name,contact_email,contact_phone,status,listed_by,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, g.id, g.stages[0], orgId, v.title, v.round, v.amount, v.currency, v.summary, v.traction, v.use_of_funds, v.deck_url, v.website,
    v.contact_name, v.contact_email, v.contact_phone, status, user.id, t, t).run();
  await audit(env, req, user.id, 'deal.create', id, { title: v.title, status });
  return json({ id }, 201);
});

on('PATCH', '/api/deals/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const b = await body(req);
  const d = await env.DB.prepare('SELECT * FROM deals WHERE id = ?').bind(id).first<any>();
  if (!d) throw new HttpError(404, 'Deal not found');
  if (b.updated_at != null && Number(b.updated_at) !== d.updated_at) throw new HttpError(412, 'Someone changed this deal since you opened it. Reload to see their changes.');
  const v = dealValues(b, true);
  if ('group_id' in b || 'stage' in b) {
    const g = (await groups(env)).find(x => x.id === (b.group_id ?? d.group_id));
    if (!g) throw new HttpError(400, 'Choose a deal group');
    const stage = 'stage' in b ? str(b.stage, 60) : g.id === d.group_id ? d.stage : g.stages[0];
    if (!g.stages.includes(stage)) throw new HttpError(400, 'Choose a stage of this group');
    v.group_id = g.id; v.stage = stage;
  }
  if ('status' in b) { if (!STATUS.includes(b.status)) throw new HttpError(400, 'Choose a status'); v.status = b.status; }
  if ('org_id' in b) v.org_id = b.org_id || null;
  if (!Object.keys(v).length) return json({ ok: true, updated_at: d.updated_at });
  const t = now();
  await env.DB.prepare(`UPDATE deals SET ${Object.keys(v).map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...Object.values(v), t, id).run();
  await audit(env, req, user.id, 'deal.update', id, Object.keys(v));
  if (v.status === 'live' && d.status === 'review' && d.listed_by && d.listed_by !== user.id)
    await notifyUsers(env, [d.listed_by], { kind: 'deal', title: `${d.title} is live in the deal room`, body: 'Investors on onenasscom can now read the listing. Interest reaches you here.', link: '/portal#deals' });
  return json({ ok: true, updated_at: t });
});

on('DELETE', '/api/deals/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  await env.DB.batch([env.DB.prepare('DELETE FROM deal_interest WHERE deal_id = ?').bind(id), env.DB.prepare('DELETE FROM deals WHERE id = ?').bind(id)]);
  await audit(env, req, user.id, 'deal.delete', id, null);
  return json({ ok: true });
});

on('POST', '/api/deals/groups', async ({ env, req, user }) => {
  requireAdmin(user);
  const b = await body(req), name = str(b.name, 80);
  const stages = [...new Set((Array.isArray(b.stages) ? b.stages : []).map((s: unknown) => str(s, 60)).filter(Boolean))].slice(0, 12);
  if (!name || stages.length < 2) throw new HttpError(400, 'Name the group and give it at least two stages');
  const id = uid();
  try { await env.DB.prepare('INSERT INTO deal_groups (id,name,stages,position,created_at) VALUES (?,?,?,?,?)').bind(id, name, JSON.stringify(stages), now(), now()).run(); }
  catch { throw new HttpError(409, 'A group with that name exists'); }
  await audit(env, req, user.id, 'deal.group.create', id, { name });
  return json({ id }, 201);
});

on('PATCH', '/api/deals/groups/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const b = await body(req);
  const g = await env.DB.prepare('SELECT * FROM deal_groups WHERE id = ?').bind(id).first<any>();
  if (!g) throw new HttpError(404, 'Group not found');
  const name = 'name' in b ? str(b.name, 80) : g.name;
  const stages = 'stages' in b ? [...new Set((Array.isArray(b.stages) ? b.stages : []).map((s: unknown) => str(s, 60)).filter(Boolean))].slice(0, 12) as string[] : parse(g.stages) as string[];
  if (!name || stages.length < 2) throw new HttpError(400, 'Name the group and give it at least two stages');
  const used = (await env.DB.prepare('SELECT DISTINCT stage FROM deals WHERE group_id = ?').bind(id).all<any>()).results.map(r => r.stage as string).filter(s => !stages.includes(s));
  if (used.length) throw new HttpError(409, `Move the deals in ${used.join(', ')} to another stage before removing it`);
  await env.DB.prepare('UPDATE deal_groups SET name = ?, stages = ?, archived = ? WHERE id = ?').bind(name, JSON.stringify(stages), b.archived ? 1 : 0, id).run();
  await audit(env, req, user.id, 'deal.group.update', id, { name });
  return json({ ok: true });
});

// ================================================================================================ portal: investors and founders

on('GET', '/api/portal/deals', async ({ env, user }) => {
  const [investor, acc, settings, orgs] = await Promise.all([isInvestor(env, user), accepted(env, user), readSettings(env), foundersOrgs(env, user)]);
  const mine = (await env.DB.prepare(`${SELECT} WHERE d.listed_by = ? ORDER BY d.updated_at DESC`).bind(user.id).all<any>()).results;
  const live = investor && acc ? (await env.DB.prepare(`${SELECT.replace('FROM deals d', ', EXISTS (SELECT 1 FROM deal_interest y WHERE y.deal_id = d.id AND y.user_id = ?1) AS interested FROM deals d')}
    WHERE d.status = 'live' ORDER BY d.updated_at DESC LIMIT 500`).bind(user.id).all<any>()).results : [];
  const email = user.email.toLowerCase(), domain = email.split('@')[1] ?? '';
  return json({
    investor, accepted: acc?.at ?? null, disclaimer: settings.deal_disclaimer, staff: isStaff(user),
    deals: live.map(d => row(d, { contact: !!d.interested })),
    mine: mine.map(d => ({ ...row(d, { contact: true }), mine: true })),
    startups: orgs, suggest_website: !FREE_MAIL.test(email) && domain ? `https://${domain}` : '',
  });
});

on('POST', '/api/portal/deals/disclaimer', async ({ env, req, user }) => {
  if (!(await isInvestor(env, user))) throw new HttpError(403, 'The deal room is open to accounts with the Investor role. Ask the nasscom team to add it to yours.');
  await env.DB.prepare("INSERT INTO user_prefs (user_id,key,value,updated_at) VALUES (?, 'deal_disclaimer', ?, ?) ON CONFLICT(user_id,key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(user.id, JSON.stringify({ at: now() }), now()).run();
  await audit(env, req, user.id, 'deal.disclaimer', user.id, null);
  return json({ ok: true });
});

on('POST', '/api/portal/deals', async ({ env, req, user }) => {
  const b = await body(req), v = dealValues(b);
  const g = (await groups(env))[0];
  if (!g) throw new HttpError(503, 'The deal room is not set up yet');
  let orgId: string | null = null;
  if (b.org_id) {
    const own = (await foundersOrgs(env, user)).some(o => o.id === b.org_id);
    if (!own && !isStaff(user)) throw new HttpError(403, 'List deals for your own startup');
    orgId = b.org_id;
  }
  const recent = (await env.DB.prepare('SELECT COUNT(*) AS n FROM deals WHERE listed_by = ? AND created_at > ?').bind(user.id, now() - 86400_000).first<any>())!.n;
  if (recent >= 5) throw new HttpError(429, 'You have listed five deals today. Try again tomorrow.');
  const id = uid(), t = now();
  await env.DB.prepare(`INSERT INTO deals (id,group_id,stage,org_id,title,round,amount,currency,summary,traction,use_of_funds,deck_url,website,contact_name,contact_email,contact_phone,status,listed_by,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'review',?,?,?)`).bind(id, g.id, g.stages[0], orgId, v.title, v.round, v.amount, v.currency, v.summary, v.traction, v.use_of_funds, v.deck_url, v.website,
    v.contact_name || user.name, v.contact_email || user.email, v.contact_phone, user.id, t, t).run();
  await audit(env, req, user.id, 'deal.submit', id, { title: v.title });
  await notifyUsers(env, await staffIds(env), { kind: 'deal', title: `New deal listing to review: ${v.title}`, body: `${user.name} listed a ${v.round || 'fundraise'}. Make it live from the deal room.`, link: `/deals/${id}` });
  return json({ id }, 201);
});

on('PATCH', '/api/portal/deals/:id', async ({ env, req, user, params: [id] }) => {
  const d = await env.DB.prepare('SELECT * FROM deals WHERE id = ? AND listed_by = ?').bind(id, user.id).first<any>();
  if (!d) throw new HttpError(404, 'Listing not found');
  const b = await body(req);
  if (b.status === 'withdrawn') {
    await env.DB.prepare("UPDATE deals SET status = 'withdrawn', updated_at = ? WHERE id = ?").bind(now(), id).run();
    await audit(env, req, user.id, 'deal.withdraw', id, null);
    return json({ ok: true });
  }
  if (d.status === 'closed' || d.status === 'withdrawn') throw new HttpError(409, 'This listing is closed');
  const v = dealValues(b, true);
  if (!Object.keys(v).length) return json({ ok: true });
  await env.DB.prepare(`UPDATE deals SET ${Object.keys(v).map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...Object.values(v), now(), id).run();
  await audit(env, req, user.id, 'deal.edit', id, Object.keys(v));
  return json({ ok: true });
});

/** "I'm interested": the person who listed the deal is told in the app, with the investor's name, firm and email. */
on('PUT', '/api/portal/deals/:id/interest', async ({ env, req, user, params: [id] }) => {
  if (!(await isInvestor(env, user))) throw new HttpError(403, 'The deal room is open to accounts with the Investor role');
  if (!(await accepted(env, user))) throw new HttpError(403, 'Accept the deal room disclaimer first');
  const d = await env.DB.prepare("SELECT * FROM deals WHERE id = ? AND status = 'live'").bind(id).first<any>();
  if (!d) throw new HttpError(404, 'This listing is not open');
  const b = await body(req), firm = str(b.firm, 120), note = str(b.note, 1000);
  const had = await env.DB.prepare('SELECT 1 FROM deal_interest WHERE deal_id = ? AND user_id = ?').bind(id, user.id).first();
  await env.DB.prepare('INSERT INTO deal_interest (deal_id,user_id,firm,note,at) VALUES (?,?,?,?,?) ON CONFLICT(deal_id,user_id) DO UPDATE SET firm = excluded.firm, note = excluded.note')
    .bind(id, user.id, firm, note, now()).run();
  await audit(env, req, user.id, 'deal.interest', id, { firm });
  if (!had) {
    const who = `${user.name}${firm ? ` (${firm})` : ''}, ${user.email}`;
    const lister = await env.DB.prepare('SELECT role FROM users WHERE id = ?').bind(d.listed_by).first<any>();
    await notifyUsers(env, [d.listed_by], { kind: 'deal', title: `An investor is interested in ${d.title}`, body: `${who}${note ? `: "${note}"` : ''}. Reply to them directly.`, link: lister && lister.role !== 'applicant' ? `/deals/${id}` : '/portal#deals' });
  }
  const full = await env.DB.prepare(`${SELECT} WHERE d.id = ?`).bind(id).first<any>();
  return json({ deal: row({ ...full, interested: 1 }, { contact: true }) });
});

on('DELETE', '/api/portal/deals/:id/interest', async ({ env, req, user, params: [id] }) => {
  await env.DB.prepare('DELETE FROM deal_interest WHERE deal_id = ? AND user_id = ?').bind(id, user.id).run();
  await audit(env, req, user.id, 'deal.interest.remove', id, null);
  return json({ ok: true });
});

