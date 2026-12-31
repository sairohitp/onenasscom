// Funding (SRS 9.3): grant, equity and debt funds; startup fundings linked to a fund from any startup pipeline;
// disbursement tranches; and founders' funding requests from the portal. Totals are always derived from the rows.
import { isStaff, requireAdmin, requireSpace, requireStaff, visibleSpaceIds } from './access';
import { notify } from './api';
import { notifyUsers, spaceTeam } from './comms';
import { nameKey } from './dirmove';
import { like, on, str } from './router';
import { startupAccess } from './startups';
import { audit, body, Env, HttpError, isConflict, istDay, json, now, uid } from './util';

/** A batch's first statement: aborts the whole batch (one transaction) unless the condition still holds. */
const guard = (env: Env, holds: string, ...args: unknown[]) => env.DB.prepare(`SELECT json_extract('{}', '$conflict') WHERE NOT (${holds})`).bind(...args);

const KINDS = ['grant', 'equity', 'debt'];
const STATUSES = ['upcoming', 'open', 'closed'];
const SOURCES = ['nasscom', 'government', 'corporate', 'investor', 'other'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = (v: unknown) => { const d = str(v, 10); return DAY.test(d) ? d : null; };
const amount = (v: unknown, label: string) => {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(/[, ]/g, ''));
  if (!Number.isFinite(n) || n < 0) throw new HttpError(400, `Enter the ${label} as a number`);
  return n;
};
const history = (env: Env, itemId: string, userId: string | null, field: string, before: unknown, after: unknown) =>
  env.DB.prepare('INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)')
    .bind(itemId, userId, now(), field, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after));

/** What each fund has committed and paid out, read from its fundings and their tranches. */
const TOTALS = `
  (SELECT COUNT(*) FROM fundings g WHERE g.fund_id = f.id AND g.kind = 'nomination' AND g.status != 'rejected') AS nominations,
  (SELECT COUNT(*) FROM fundings g WHERE g.fund_id = f.id AND g.kind = 'recipient' AND g.status != 'rejected') AS recipients,
  (SELECT COALESCE(SUM(g.amount),0) FROM fundings g WHERE g.fund_id = f.id AND g.kind = 'recipient' AND g.status != 'rejected') AS committed,
  (SELECT COALESCE(SUM(t.amount),0) FROM funding_tranches t JOIN fundings g ON g.id = t.funding_id WHERE g.fund_id = f.id AND g.status != 'rejected') AS disbursed,
  (SELECT COUNT(*) FROM funding_requests r WHERE r.fund_id = f.id AND r.status = 'pending') AS pending`;

function fundValues(b: any, cur: any = {}) {
  const v = { ...cur, ...b };
  const name = str(v.name, 120);
  if (!name) throw new HttpError(400, 'Name the fund');
  if (!KINDS.includes(v.kind)) throw new HttpError(400, 'Choose grant, equity or debt');
  const opens_on = day(v.opens_on), closes_on = day(v.closes_on);
  if (opens_on && closes_on && closes_on < opens_on) throw new HttpError(400, 'The closing date is before the opening date');
  return {
    name, name_key: nameKey(name), kind: v.kind, status: STATUSES.includes(v.status) ? v.status : 'upcoming',
    source_type: SOURCES.includes(v.source_type) ? v.source_type : 'nasscom', source: str(v.source, 200),
    corpus: amount(v.corpus, 'corpus'), currency: /^[A-Z]{3}$/.test(String(v.currency)) ? v.currency : 'INR',
    description: str(v.description, 4000), eligibility: str(v.eligibility, 4000), opens_on, closes_on,
    program_id: v.program_id ? str(v.program_id, 40) : null, archived: v.archived ? 1 : 0,
  };
}
async function loadFund(env: Env, id: string) {
  const f = await env.DB.prepare('SELECT * FROM funds WHERE id = ?').bind(id).first<any>();
  if (!f) throw new HttpError(404, 'Fund not found');
  return f;
}
async function sameName(env: Env, key: string, id = '') {
  const hit = await env.DB.prepare('SELECT id, name FROM funds WHERE name_key = ? AND id != ?').bind(key, id).first<any>();
  if (hit) throw new HttpError(409, `A fund named "${hit.name}" already exists`);
}

// ---------------------------------------------------------------------------------------------- funds

on('GET', '/api/funds', async ({ env, req, user }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, status = p.get('status') || '', q = str(p.get('q'), 80);
  const { results } = await env.DB.prepare(`SELECT f.*, ${TOTALS} FROM funds f WHERE f.archived = ?1 AND (?2 = '' OR f.status = ?2) AND (f.name LIKE ?3 ESCAPE '\\' OR f.source LIKE ?3 ESCAPE '\\')
    ORDER BY f.status = 'open' DESC, f.status = 'upcoming' DESC, f.name_key`).bind(p.get('archived') === '1' ? 1 : 0, status, like(q)).all();
  return json({ rows: results });
});

on('POST', '/api/funds', async ({ env, req, user }) => {
  requireAdmin(user);
  const v = fundValues(await body(req)), id = uid(), t = now();
  await sameName(env, v.name_key);
  await env.DB.prepare(`INSERT INTO funds (id,name,name_key,kind,status,source_type,source,corpus,currency,description,eligibility,opens_on,closes_on,program_id,archived,created_by,at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, v.name, v.name_key, v.kind, v.status, v.source_type, v.source, v.corpus, v.currency, v.description, v.eligibility,
    v.opens_on, v.closes_on, v.program_id, 0, user.id, t, t).run();
  await audit(env, req, user.id, 'fund.create', v.name);
  return json({ id });
});

on('GET', '/api/funds/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const fund = await env.DB.prepare(`SELECT f.*, ${TOTALS} FROM funds f WHERE f.id = ?`).bind(id).first<any>();
  if (!fund) throw new HttpError(404, 'Fund not found');
  const visible = new Set(await visibleSpaceIds(env, user));
  const [fundings, tranches, requests] = await Promise.all([
    env.DB.prepare(`SELECT g.*, i.title AS startup, s.name AS pipeline, (SELECT COALESCE(SUM(t.amount),0) FROM funding_tranches t WHERE t.funding_id = g.id) AS disbursed
      FROM fundings g JOIN items i ON i.id = g.item_id JOIN spaces s ON s.id = g.space_id WHERE g.fund_id = ? ORDER BY g.at DESC`).bind(id).all<any>(),
    env.DB.prepare(`SELECT t.* FROM funding_tranches t JOIN fundings g ON g.id = t.funding_id WHERE g.fund_id = ? ORDER BY t.on_date, t.at`).bind(id).all<any>(),
    env.DB.prepare(`SELECT r.*, i.title AS startup, s.name AS pipeline, f.name AS fund, COALESCE(f.currency, 'INR') AS currency, u.name AS user_name FROM funding_requests r JOIN funds f ON f.id = r.fund_id JOIN items i ON i.id = r.item_id JOIN spaces s ON s.id = r.space_id
      LEFT JOIN users u ON u.id = r.requested_by WHERE r.fund_id = ? ORDER BY r.status = 'pending' DESC, r.at DESC`).bind(id).all<any>(),
  ]);
  return json({
    fund,
    fundings: fundings.results.filter(g => visible.has(g.space_id)),
    tranches: tranches.results,
    requests: requests.results.filter(r => visible.has(r.space_id)),
  });
});

/** Edits carry the version they were based on (If-Match); a save from an older copy is refused with 412. */
on('PATCH', '/api/funds/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const cur = await loadFund(env, id);
  const seen = Number((req.headers.get('if-match') || '').replace(/"/g, '')) || null;
  const v = fundValues(await body(req), cur), t = now();
  if (v.name_key !== cur.name_key) await sameName(env, v.name_key, id);
  const r = await env.DB.prepare(`UPDATE funds SET name=?, name_key=?, kind=?, status=?, source_type=?, source=?, corpus=?, currency=?, description=?, eligibility=?, opens_on=?, closes_on=?,
    program_id=?, archived=?, updated_at=? WHERE id = ? AND updated_at = ?`).bind(v.name, v.name_key, v.kind, v.status, v.source_type, v.source, v.corpus, v.currency, v.description,
    v.eligibility, v.opens_on, v.closes_on, v.program_id, v.archived, t, id, seen ?? cur.updated_at).run();
  if (!r.meta.changes) throw new HttpError(412, 'Someone else changed this fund. Reload to see their changes.');
  if (v.name !== cur.name) await env.DB.prepare('UPDATE fundings SET fund = ? WHERE fund_id = ?').bind(v.name, id).run();
  await audit(env, req, user.id, cur.archived !== v.archived ? (v.archived ? 'fund.archive' : 'fund.restore') : 'fund.update', v.name);
  return json({ ok: true, updated_at: t });
});

on('DELETE', '/api/funds/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const f = await loadFund(env, id);
  const used = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM fundings WHERE fund_id = ?) + (SELECT COUNT(*) FROM funding_requests WHERE fund_id = ?) AS n').bind(id, id).first<any>();
  if (used?.n) throw new HttpError(409, 'This fund has nominations, recipients or requests. Archive it instead of deleting it.');
  await env.DB.prepare('DELETE FROM funds WHERE id = ?').bind(id).run();
  await audit(env, req, user.id, 'fund.delete', f.name);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- tranches

async function fundingFor(env: Env, user: any, id: string) {
  const g = await env.DB.prepare('SELECT * FROM fundings WHERE id = ?').bind(id).first<any>();
  if (!g) throw new HttpError(404, 'Funding not found');
  await requireSpace(env, user, g.space_id, 'edit');
  return g;
}

/** A tranche records money paid out. When the tranches reach the committed amount the funding becomes disbursed. */
on('POST', '/api/fundings/:id/tranches', async ({ env, req, user, params: [id] }) => {
  const g = await fundingFor(env, user, id);
  if (g.status === 'rejected') throw new HttpError(409, 'A rejected funding cannot be paid out');
  const b = await body(req), a = amount(b.amount, 'amount'), on_date = day(b.on_date);
  if (!a) throw new HttpError(400, 'Enter the amount paid');
  if (!on_date) throw new HttpError(400, 'Enter the date of payment');
  const paid = (await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM funding_tranches WHERE funding_id = ?').bind(id).first<any>())!.s as number;
  if (g.amount != null && paid + a > g.amount + 0.005) throw new HttpError(409, `This would pay ${paid + a} against a commitment of ${g.amount}. Raise the commitment first.`);
  const tid = uid(), full = g.amount != null && paid + a >= g.amount - 0.005;
  const ops = [
    guard(env, '(SELECT COALESCE(SUM(amount),0) FROM funding_tranches WHERE funding_id = ?) = ?', id, paid),
    env.DB.prepare('INSERT INTO funding_tranches (id,funding_id,amount,on_date,conditions,created_by,at) VALUES (?,?,?,?,?,?,?)').bind(tid, id, a, on_date, str(b.conditions, 1000), user.id, now()),
    history(env, g.item_id, user.id, 'tranche', null, `${g.fund}: ${a} on ${on_date}`),
  ];
  if (g.kind !== 'recipient') ops.push(env.DB.prepare("UPDATE fundings SET kind = 'recipient' WHERE id = ?").bind(id));
  if (full && g.status !== 'disbursed') ops.push(env.DB.prepare("UPDATE fundings SET status = 'disbursed' WHERE id = ?").bind(id), history(env, g.item_id, user.id, 'funding status', g.status, 'disbursed'));
  try { await env.DB.batch(ops); } catch (e) { if (isConflict(e)) throw new HttpError(409, 'Another payment was recorded at the same moment. Reload and try again.'); throw e; }
  return json({ id: tid, disbursed: full });
});

on('DELETE', '/api/tranches/:id', async ({ env, user, params: [id] }) => {
  const t = await env.DB.prepare('SELECT * FROM funding_tranches WHERE id = ?').bind(id).first<any>();
  if (!t) throw new HttpError(404, 'Tranche not found');
  const g = await fundingFor(env, user, t.funding_id);
  const ops = [env.DB.prepare('DELETE FROM funding_tranches WHERE id = ?').bind(id), history(env, g.item_id, user.id, 'tranche', `${g.fund}: ${t.amount} on ${t.on_date}`, null)];
  if (g.status === 'disbursed') ops.push(env.DB.prepare("UPDATE fundings SET status = 'approved' WHERE id = ?").bind(g.id), history(env, g.item_id, user.id, 'funding status', 'disbursed', 'approved'));
  await env.DB.batch(ops);
  return json({ ok: true });
});

on('GET', '/api/fundings/:id/tranches', async ({ env, user, params: [id] }) => {
  const g = await env.DB.prepare('SELECT * FROM fundings WHERE id = ?').bind(id).first<any>();
  if (!g) throw new HttpError(404, 'Funding not found');
  await requireSpace(env, user, g.space_id, 'view');
  const { results } = await env.DB.prepare('SELECT * FROM funding_tranches WHERE funding_id = ? ORDER BY on_date, at').bind(id).all();
  return json({ rows: results });
});

// ---------------------------------------------------------------------------------------------- requests

/** Open funds a founder can ask for: only what the portal needs to show. */
on('GET', '/api/portal/funds', async ({ env, user }) => {
  const { results } = await env.DB.prepare("SELECT id, name, kind, description, eligibility, closes_on, currency FROM funds WHERE archived = 0 AND status = 'open' ORDER BY name_key").all();
  return json({ funds: results });
});

on('GET', '/api/items/:id/funding-requests', async ({ env, user, params: [id] }) => {
  await startupAccess(env, user, id, 'view');
  const { results } = await env.DB.prepare(`SELECT r.id, r.fund_id, f.name AS fund, COALESCE(f.currency, 'INR') AS currency, r.amount, r.purpose, r.status, r.response, r.at, r.decided_at FROM funding_requests r
    LEFT JOIN funds f ON f.id = r.fund_id WHERE r.item_id = ? ORDER BY r.at DESC`).bind(id).all();
  return json({ rows: results });
});

on('POST', '/api/items/:id/funding-requests', async ({ env, req, user, params: [id] }) => {
  const { item, space } = await startupAccess(env, user, id, 'view');
  const b = await body(req), purpose = str(b.purpose, 2000), a = amount(b.amount, 'amount');
  if (!purpose) throw new HttpError(400, 'Say what the funding is for');
  let fundId: string | null = null;
  if (b.fund_id) {
    const f = await env.DB.prepare("SELECT id FROM funds WHERE id = ? AND archived = 0 AND status = 'open'").bind(str(b.fund_id, 40)).first<any>();
    if (!f) throw new HttpError(400, 'That fund is not open for requests');
    fundId = f.id;
  }
  const open = await env.DB.prepare("SELECT 1 FROM funding_requests WHERE item_id = ? AND status = 'pending' AND IFNULL(fund_id,'') = IFNULL(?,'')").bind(item.id, fundId).first();
  if (open) throw new HttpError(409, 'A request for this fund is already waiting for a decision');
  const rid = uid();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO funding_requests (id,fund_id,space_id,item_id,amount,purpose,requested_by,at) VALUES (?,?,?,?,?,?,?,?)').bind(rid, fundId, space.id, item.id, a, purpose, user.id, now()),
    history(env, item.id, user.id, 'funding request', null, purpose.slice(0, 120)),
  ]);
  if (!isStaff(user)) await notifyUsers(env, await spaceTeam(env, space.id), { kind: 'funding', title: `Funding request from ${item.title}`, body: purpose.slice(0, 300), link: '/funding?tab=requests' });
  await notify(env, space.id, { t: 'funding' });
  return json({ id: rid });
});

/** Every request the user can see, for the Funding page; filter by status. */
on('GET', '/api/funding-requests', async ({ env, req, user }) => {
  requireStaff(user);
  const status = new URL(req.url).searchParams.get('status') || '';
  const ids = new Set(await visibleSpaceIds(env, user));
  const where = ['1 = 1'], args: unknown[] = [];
  if (['pending', 'approved', 'rejected'].includes(status)) { where.push('r.status = ?'); args.push(status); }
  const { results } = await env.DB.prepare(`SELECT r.*, i.title AS startup, s.name AS pipeline, f.name AS fund, COALESCE(f.currency, 'INR') AS currency, u.name AS user_name FROM funding_requests r
    JOIN items i ON i.id = r.item_id JOIN spaces s ON s.id = r.space_id LEFT JOIN funds f ON f.id = r.fund_id LEFT JOIN users u ON u.id = r.requested_by
    WHERE ${where.join(' AND ')} ORDER BY r.status = 'pending' DESC, r.at DESC LIMIT 1000`).bind(...args).all<any>();
  return json({ rows: results.filter(r => ids.has(r.space_id)) });
});

/** Approving creates a nomination in the startup's pipeline, linked to the fund; the founder is told either way. */
on('POST', '/api/funding-requests/:id', async ({ env, req, user, params: [id] }) => {
  const r = await env.DB.prepare('SELECT * FROM funding_requests WHERE id = ?').bind(id).first<any>();
  if (!r) throw new HttpError(404, 'Request not found');
  await requireSpace(env, user, r.space_id, 'edit');
  if (r.status !== 'pending') throw new HttpError(409, 'This request has already been decided');
  const b = await body(req), status = b.status === 'approved' ? 'approved' : b.status === 'rejected' ? 'rejected' : null;
  if (!status) throw new HttpError(400, 'Approve or reject the request');
  const response = str(b.response, 2000), t = now();
  let fund = r.fund_id ? await env.DB.prepare('SELECT * FROM funds WHERE id = ?').bind(r.fund_id).first<any>() : null;
  if (status === 'approved' && !fund) {
    if (!b.fund_id) throw new HttpError(400, 'Choose the fund this request is approved under');
    fund = await loadFund(env, str(b.fund_id, 40));
  }
  const ops = [guard(env, "EXISTS (SELECT 1 FROM funding_requests WHERE id = ? AND status = 'pending')", id), env.DB.prepare("UPDATE funding_requests SET status = ?, response = ?, decided_by = ?, decided_at = ?, fund_id = COALESCE(fund_id, ?) WHERE id = ? AND status = 'pending'")
    .bind(status, response, user.id, t, fund?.id ?? null, id)];
  let fundingId: string | null = null;
  if (status === 'approved') {
    fundingId = uid();
    const a = b.amount === undefined ? r.amount : amount(b.amount, 'amount');
    ops.push(
      env.DB.prepare("INSERT INTO fundings (id,space_id,item_id,kind,fund,fund_id,amount,status,on_date,notes,created_by,at) VALUES (?,?,?,'nomination',?,?,?,'approved',?,?,?,?)")
        .bind(fundingId, r.space_id, r.item_id, fund.name, fund.id, a, istDay(t), `From the founder's request: ${r.purpose}`.slice(0, 2000), user.id, t),
      env.DB.prepare('UPDATE funding_requests SET funding_id = ? WHERE id = ?').bind(fundingId, id),
      history(env, r.item_id, user.id, 'nomination', null, fund.name),
    );
  }
  ops.push(history(env, r.item_id, user.id, 'funding request', 'pending', status));
  try { await env.DB.batch(ops); } catch (e) { if (isConflict(e)) throw new HttpError(409, 'This request has already been decided'); throw e; }
  await notifyUsers(env, [r.requested_by], { kind: 'funding', title: `Funding request ${status}`, body: response.slice(0, 300) || fund?.name || '', link: '/portal' });
  await audit(env, req, user.id, `funding_request.${status}`, fund?.name ?? '', { startup: r.item_id });
  await notify(env, r.space_id, { t: 'funding' });
  return json({ ok: true, funding_id: fundingId });
});

