import { requireAdmin, requireStaff } from './access';
import { on, str } from './router';
import { audit, body, EMAIL_RE, Env, HttpError, json, now, uid } from './util';

// Events, ticket types and registrations. Paid tickets use Razorpay Payment Links: the buyer pays on Razorpay's
// hosted page, and we confirm by reading the link's status from Razorpay with our secret key (never trusting the redirect alone).

const paymentsReady = (env: Env) => !!(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
const code = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
const HOLD_MS = 30 * 60_000;   // an unpaid registration holds its seat for 30 minutes

async function loadEvent(env: Env, id: string) {
  const e = await env.DB.prepare('SELECT * FROM events WHERE id = ?').bind(id).first<any>();
  if (!e) throw new HttpError(404, 'Event not found');
  return e;
}
async function ticketsWithAvailability(env: Env, eventId: string) {
  const { results } = await env.DB.prepare(`SELECT t.*, (SELECT COUNT(*) FROM registrations r WHERE r.ticket_type_id = t.id AND
      (r.status IN ('confirmed','checked_in') OR (r.status = 'pending' AND r.created_at > ?))) AS taken FROM ticket_types t WHERE t.event_id = ? ORDER BY t.position`).bind(Date.now() - HOLD_MS, eventId).all<any>();
  return results.map(t => ({ ...t, left: t.capacity == null ? null : Math.max(0, t.capacity - t.taken) }));
}
function cleanEvent(b: any, old: any = {}) {
  const pick = (k: string, max: number) => k in b ? str(b[k], max) : old[k] ?? '';
  const when = (k: string) => { const v = pick(k, 16); return v && !isNaN(Date.parse(v)) ? v : null; };
  return {
    title: pick('title', 200) || old.title || 'Untitled event', program_id: ('program_id' in b ? str(b.program_id, 40) : old.program_id) || null,
    starts_at: 'starts_at' in b ? when('starts_at') : old.starts_at ?? null, ends_at: 'ends_at' in b ? when('ends_at') : old.ends_at ?? null,
    venue: pick('venue', 300), description: pick('description', 8000),
    mode: ['in_person', 'online', 'hybrid'].includes(b.mode) ? b.mode : old.mode || 'in_person',
    status: ['draft', 'published', 'closed'].includes(b.status) ? b.status : old.status || 'draft',
  };
}

// ---------------------------------------------------------------------------------------------- team

on('GET', '/api/events', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`SELECT e.*, (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status IN ('confirmed','checked_in')) AS registered,
    (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'checked_in') AS checked_in FROM events e ORDER BY e.starts_at IS NULL, e.starts_at DESC`).all();
  return json({ events: results, payments: paymentsReady(env) });
});

on('POST', '/api/events', async ({ env, req, user }) => {
  requireAdmin(user);
  const e = cleanEvent(await body(req)), id = uid(), t = now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO events (id,title,program_id,starts_at,ends_at,venue,mode,description,status,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, e.title, e.program_id, e.starts_at, e.ends_at, e.venue, e.mode, e.description, 'draft', user.id, t, t),
    env.DB.prepare('INSERT INTO ticket_types (id,event_id,name,price,capacity,position) VALUES (?,?,?,0,NULL,0)').bind(uid(), id, 'General admission'),
  ]);
  await audit(env, req, user.id, 'event.create', e.title);
  return json({ id });
});

on('GET', '/api/events/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const event = await loadEvent(env, id);
  const { results: regs } = await env.DB.prepare('SELECT * FROM registrations WHERE event_id = ? ORDER BY created_at DESC LIMIT 5000').bind(id).all();
  return json({ event, tickets: await ticketsWithAvailability(env, id), registrations: regs, payments: paymentsReady(env) });
});

on('PATCH', '/api/events/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const old = await loadEvent(env, id), e = cleanEvent(await body(req), old);
  await env.DB.prepare('UPDATE events SET title=?, program_id=?, starts_at=?, ends_at=?, venue=?, mode=?, description=?, status=?, updated_at=? WHERE id=?')
    .bind(e.title, e.program_id, e.starts_at, e.ends_at, e.venue, e.mode, e.description, e.status, now(), id).run();
  if (e.status !== old.status) await audit(env, req, user.id, `event.${e.status}`, e.title);
  return json({ ok: true });
});

on('DELETE', '/api/events/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const e = await loadEvent(env, id);
  if (await env.DB.prepare("SELECT 1 FROM registrations WHERE event_id = ? AND amount > 0 AND status IN ('confirmed','checked_in')").bind(id).first())
    throw new HttpError(409, 'This event has paid registrations. Close it instead of deleting it.');
  await env.DB.prepare('DELETE FROM events WHERE id = ?').bind(id).run();
  await audit(env, req, user.id, 'event.delete', e.title);
  return json({ ok: true });
});

on('PUT', '/api/events/:id/tickets', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  await loadEvent(env, id);
  const list: any[] = (await body(req)).tickets;
  if (!Array.isArray(list) || !list.length || list.length > 20) throw new HttpError(400, 'An event needs between 1 and 20 ticket types');
  const old = (await env.DB.prepare('SELECT id FROM ticket_types WHERE event_id = ?').bind(id).all<any>()).results.map(t => t.id);
  const rows = list.map((t, i) => ({
    id: old.includes(t.id) ? t.id : uid(), name: str(t.name, 80) || `Ticket ${i + 1}`, price: Math.max(0, Math.round(Number(t.price_rupees || 0) * 100)),
    capacity: Number(t.capacity) > 0 ? Math.floor(Number(t.capacity)) : null, active: t.active === false ? 0 : 1, position: i,
  }));
  if (rows.some(r => r.price > 0 && r.price < 100)) throw new HttpError(400, 'Paid tickets cost at least ₹1');
  const removed = old.filter(o => !rows.some(r => r.id === o));
  if (removed.length && await env.DB.prepare("SELECT 1 FROM registrations WHERE ticket_type_id IN (SELECT value FROM json_each(?)) AND status != 'cancelled'").bind(JSON.stringify(removed)).first())
    throw new HttpError(409, 'A ticket type with registrations cannot be removed. Turn it off instead.');
  await env.DB.batch([
    ...rows.map(r => env.DB.prepare('INSERT INTO ticket_types (id,event_id,name,price,capacity,active,position) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, price=excluded.price, capacity=excluded.capacity, active=excluded.active, position=excluded.position')
      .bind(r.id, id, r.name, r.price, r.capacity, r.active, r.position)),
    env.DB.prepare('DELETE FROM ticket_types WHERE event_id = ? AND id IN (SELECT value FROM json_each(?))').bind(id, JSON.stringify(removed)),
  ]);
  await audit(env, req, user.id, 'event.tickets', id, { count: rows.length });
  return json({ ok: true });
});

// Check in by ticket code (typed or scanned) or straight from the list.
on('POST', '/api/events/:id/checkin', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const b = await body(req);
  const r = await env.DB.prepare('SELECT * FROM registrations WHERE event_id = ? AND (code = ? OR id = ?)').bind(id, str(b.code, 20).toUpperCase(), str(b.id, 40)).first<any>();
  if (!r) throw new HttpError(404, 'No ticket with that code for this event');
  if (r.status === 'checked_in') return json({ ok: true, already: true, registration: r });
  if (r.status !== 'confirmed') throw new HttpError(409, r.status === 'pending' ? 'This ticket is not paid yet' : 'This ticket was cancelled');
  const at = now();
  await env.DB.prepare("UPDATE registrations SET status = 'checked_in', checked_in_at = ? WHERE id = ?").bind(at, r.id).run();
  return json({ ok: true, registration: { ...r, status: 'checked_in', checked_in_at: at } });
});

on('PATCH', '/api/registrations/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const r = await env.DB.prepare('SELECT * FROM registrations WHERE id = ?').bind(id).first<any>();
  if (!r) throw new HttpError(404, 'Registration not found');
  const status = (await body(req)).status;
  if (!['confirmed', 'cancelled', 'checked_in'].includes(status)) throw new HttpError(400, 'Unknown status');
  if (status === 'confirmed' && r.amount > 0 && !r.payment_id) throw new HttpError(409, 'Unpaid tickets are confirmed by payment, not by hand');
  await env.DB.prepare('UPDATE registrations SET status = ?, checked_in_at = CASE WHEN ? = \'checked_in\' THEN ? ELSE checked_in_at END WHERE id = ?').bind(status, status, now(), id).run();
  await audit(env, req, user.id, `registration.${status}`, r.email, { event: r.event_id });
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- public and attendees

export async function publicEvent(env: Env, id: string) {
  const e = await loadEvent(env, id);
  if (e.status === 'draft') throw new HttpError(404, 'Event not found');
  const tickets = (await ticketsWithAvailability(env, id)).filter(t => t.active).map(({ id, name, price, left }) => ({ id, name, price, left }));
  return json({ id: e.id, title: e.title, starts_at: e.starts_at, ends_at: e.ends_at, venue: e.venue, mode: e.mode, description: e.description, open: e.status === 'published', tickets, payments: paymentsReady(env) });
}

on('POST', '/api/portal/events/:id/register', async ({ env, req, user, params: [id] }) => {
  const e = await loadEvent(env, id);
  if (e.status !== 'published') throw new HttpError(403, 'Registrations for this event are closed');
  const b = await body(req);
  const t = (await ticketsWithAvailability(env, id)).find(x => x.id === b.ticket_type_id && x.active);
  if (!t) throw new HttpError(400, 'Choose a ticket');
  if (t.left === 0) throw new HttpError(409, 'This ticket is sold out');
  const name = str(b.name, 120) || user.name, email = user.email, phone = str(b.phone, 30), org = str(b.organization, 200);
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Your account has no valid email address');
  const live = await env.DB.prepare("SELECT * FROM registrations WHERE event_id = ? AND user_id = ? AND (status IN ('confirmed','checked_in') OR (status = 'pending' AND created_at > ?))").bind(id, user.id, Date.now() - HOLD_MS).first<any>();
  if (live && live.status !== 'pending') throw new HttpError(409, 'You are already registered for this event');
  if (t.price > 0 && !paymentsReady(env)) throw new HttpError(503, 'Online payment is not set up yet for paid tickets. Please contact the organisers.');
  const rid = live?.id || uid();
  if (!live) await env.DB.prepare('INSERT INTO registrations (id,event_id,ticket_type_id,user_id,name,email,phone,organization,status,amount,code,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(rid, id, t.id, user.id, name, email, phone, org, t.price > 0 ? 'pending' : 'confirmed', t.price, code(), now()).run();
  if (t.price === 0) { await audit(env, req, user.id, 'event.register', e.title); return json({ ok: true, status: 'confirmed' }); }

  const link = await razorpay(env, 'POST', '/v1/payment_links', {
    amount: t.price, currency: 'INR', reference_id: rid, description: `${e.title}: ${t.name}`.slice(0, 2000),
    customer: { name, email, ...(phone ? { contact: phone } : {}) }, notify: { sms: false, email: false }, reminder_enable: false,
    expire_by: Math.floor((Date.now() + 20 * 60_000 + HOLD_MS) / 1000),
    callback_url: `${env.APP_ORIGIN}/pay/return`, callback_method: 'get',
  });
  await env.DB.prepare('UPDATE registrations SET payment_ref = ?, ticket_type_id = ?, amount = ? WHERE id = ?').bind(link.id, t.id, t.price, rid).run();
  await audit(env, req, user.id, 'event.checkout', e.title, { amount: t.price });
  return json({ ok: true, status: 'pending', pay_url: link.short_url });
});

on('GET', '/api/portal/registrations', async ({ env, user }) => {
  const { results } = await env.DB.prepare(`SELECT r.id, r.status, r.code, r.amount, r.created_at, r.event_id, e.title, e.starts_at, e.venue, t.name AS ticket
    FROM registrations r JOIN events e ON e.id = r.event_id JOIN ticket_types t ON t.id = r.ticket_type_id WHERE r.user_id = ? AND r.status != 'cancelled' ORDER BY e.starts_at DESC`).bind(user.id).all();
  return json({ registrations: results });
});

async function razorpay(env: Env, method: string, path: string, payload?: unknown) {
  const res = await fetch(`https://api.razorpay.com${path}`, {
    method, headers: { authorization: `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`, ...(payload ? { 'content-type': 'application/json' } : {}) },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) { console.error('razorpay', res.status, data?.error?.code); throw new HttpError(502, 'The payment service did not respond. Please try again.'); }
  return data;
}

/** Razorpay sends the buyer back here. The registration is confirmed only if Razorpay itself says the link is paid in full. */
export async function paymentReturn(env: Env, req: Request) {
  const u = new URL(req.url);
  const linkId = str(u.searchParams.get('razorpay_payment_link_id'), 60);
  const r = linkId && await env.DB.prepare('SELECT * FROM registrations WHERE payment_ref = ?').bind(linkId).first<any>();
  if (!r || !paymentsReady(env)) return Response.redirect(`${env.APP_ORIGIN}/portal?payment=unknown`, 302);
  const link = await razorpay(env, 'GET', `/v1/payment_links/${encodeURIComponent(linkId)}`);
  const paid = link.status === 'paid' && link.reference_id === r.id && Number(link.amount_paid) >= r.amount;
  if (paid && r.status === 'pending') {
    const paymentId = str(link.payments?.[0]?.payment_id || u.searchParams.get('razorpay_payment_id'), 60);
    await env.DB.prepare("UPDATE registrations SET status = 'confirmed', payment_id = ? WHERE id = ? AND status = 'pending'").bind(paymentId, r.id).run();
    await audit(env, req, r.user_id, 'event.paid', r.event_id, { amount: r.amount });
  }
  return Response.redirect(`${env.APP_ORIGIN}/e/${r.event_id}?payment=${paid ? 'ok' : 'pending'}`, 302);
}

