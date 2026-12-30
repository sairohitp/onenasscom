import { requireAdmin, requireStaff, User } from './access';
import { fireWebhooks } from './webhooks';
import { notifyUsers } from './comms';
import { GSTIN, HOLD_MS, TAKEN, code, eventTeam, loadEvent, logActivity, nowIn, paymentsReady, razorpay, saleState, requireEventAdmin, requireEventAdminOf, ticketsWithAvailability } from './events';
import { cleanAnswers } from './forms';
import { outboundMail, sendTransactional } from './mail';
import { on, parse, str } from './router';
import { audit, body, EMAIL_RE, Env, HttpError, json, now, uid } from './util';

// Event commerce: orders of one or more tickets, discounts, offline payments, cancellation and refunds, attendees added by
// hand, contacts, organiser questions, private-event access and the event activity log (feature repository: events.*).

// shortcut: the gateway fee kept back on a "full less fee" refund is Razorpay's standard 2% plus 18% GST; make it a site setting if Nasscom's contract differs.
const FEE_BPS = 236;
const rupees = (p: number) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const EVENT_ISSUES = ['content', 'payment', 'access', 'abuse', 'other'];
const LIVE = "status IN ('confirmed','checked_in','awaiting_approval','pending')";

async function nextNumber(env: Env) {
  const r = await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('order_seq', '1') ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1 RETURNING value").first<any>();
  return 'ON' + String(r.value).padStart(6, '0');
}
const allowed = (list: string, email: string) => !list || list.split('\n').some(x => x.startsWith('@') ? email.endsWith(x) : x === email);
const loadOrder = async (env: Env, id: string) => {
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first<any>();
  if (!o) throw new HttpError(404, 'Order not found');
  return o;
};

/** Keeps an order's status in step with its tickets after a ticket is approved, declined or cancelled on its own. */
export async function syncOrder(env: Env, orderId: string) {
  const { results } = await env.DB.prepare('SELECT status FROM registrations WHERE order_id = ?').bind(orderId).all<any>();
  const o = await env.DB.prepare('SELECT status FROM orders WHERE id = ?').bind(orderId).first<any>();
  if (!o || !results.length) return;
  if (results.every(r => r.status === 'cancelled')) await env.DB.prepare("UPDATE orders SET status = 'cancelled', cancelled_at = COALESCE(cancelled_at, ?) WHERE id = ?").bind(now(), orderId).run();
  else if (o.status === 'awaiting_approval' && results.some(r => r.status === 'confirmed' || r.status === 'checked_in'))
    await env.DB.prepare("UPDATE orders SET status = 'completed', completed_at = ? WHERE id = ?").bind(now(), orderId).run();
}

/** Emails the buyer the order's tickets; each attendee with another address gets their own ticket too. */
export async function sendTickets(env: Env, orderId: string) {
  const o = await loadOrder(env, orderId), e = await loadEvent(env, o.event_id);
  const { results: regs } = await env.DB.prepare("SELECT r.*, t.name AS ticket FROM registrations r JOIN ticket_types t ON t.id = r.ticket_type_id WHERE r.order_id = ? AND r.status IN ('confirmed','checked_in')").bind(orderId).all<any>();
  if (!regs.length) return false;
  const when = [e.starts_at?.replace('T', ' '), e.timezone].filter(Boolean).join(' ');
  const line = (r: any) => `${r.ticket} for ${r.name}: ticket code ${r.code}`;
  const text = (list: any[]) => `Your tickets for ${e.title}\n\nOrder ${o.number}${o.total ? `, paid ${rupees(o.total)}` : o.payment_ref === 'complimentary' ? ', complimentary from the organisers' : ''}\n${when ? `When: ${when}\n` : ''}${e.venue && e.show_address ? `Where: ${e.venue}\n` : ''}\n${list.map(line).join('\n')}\n\nShow the ticket code at the entrance. Event page: ${env.APP_ORIGIN}/e/${e.id}`;
  const sent = await sendTransactional(env, o.buyer_email, `Your tickets for ${e.title}`, text(regs));
  for (const r of regs.filter(r => r.email.toLowerCase() !== o.buyer_email.toLowerCase())) await sendTransactional(env, r.email, `Your ticket for ${e.title}`, text([r]));
  if (o.user_id) await notifyUsers(env, [o.user_id], { kind: 'events', title: `Your tickets for ${e.title}`, body: `Order ${o.number}`, link: '/portal#orders' });
  return sent;
}

// ---------------------------------------------------------------------------------------------- pricing

type Line = { t: any; qty: number; unit: number };
async function findDiscount(env: Env, e: any, lines: Line[], codeIn: string) {
  const qty = lines.reduce((a, l) => a + l.qty, 0), base = lines.filter(l => l.t.kind === 'standard').reduce((a, l) => a + l.unit * l.qty, 0);
  if (!base) return { discount: null as any, off: 0 };
  const today = nowIn(e.timezone).slice(0, 10);
  const { results } = await env.DB.prepare(`SELECT d.*, (SELECT COUNT(*) FROM orders o WHERE o.discount_id = d.id AND o.status NOT IN ('cancelled','incomplete')) AS used FROM discounts d
    WHERE d.event_id = ? AND d.active = 1`).bind(e.id).all<any>();
  const fits = (d: any) => (!d.starts_on || d.starts_on <= today) && (!d.ends_on || d.ends_on >= today) && (d.max_uses == null || d.used < d.max_uses) && qty >= d.min_qty;
  const value = (d: any) => Math.min(base, d.percent ? Math.round(base * d.percent / 100) : d.amount);
  const c = codeIn.trim();
  if (c) {
    const d = results.find(x => x.kind === 'code' && x.code.toLowerCase() === c.toLowerCase());
    if (!d) throw new HttpError(400, 'This discount code is not valid for this event');
    if (!fits(d)) throw new HttpError(400, d.min_qty > qty ? `This code needs at least ${d.min_qty} tickets` : 'This discount code has expired or been used up');
    return { discount: d, off: value(d) };
  }
  const best = results.filter(d => d.kind !== 'code' && fits(d)).sort((a, b) => value(b) - value(a))[0];
  return { discount: best ?? null, off: best ? value(best) : 0 };
}

async function priceOrder(env: Env, e: any, b: any) {
  const tickets = await ticketsWithAvailability(env, e.id);
  const want = (Array.isArray(b.lines) ? b.lines : []).map((l: any) => ({ id: str(l.ticket_type_id, 40), qty: Math.floor(Number(l.qty) || 0), amount: Number(l.amount) || 0 })).filter((l: any) => l.qty > 0);
  if (!want.length) throw new HttpError(400, 'Choose at least one ticket');
  const max = e.event_type === 'rsvp' ? 1 : e.max_per_order;
  const lines: Line[] = want.map((w: any) => {
    const t = tickets.find(x => x.id === w.id);
    if (!t) throw new HttpError(400, 'A chosen ticket is no longer offered');
    const st = saleState(t, e);
    if (st !== 'live') throw new HttpError(409, `${t.name}: ${st === 'sold_out' ? 'sold out' : st === 'upcoming' ? 'sale has not started' : st === 'paused' ? 'sale is paused' : 'sale has closed'}`);
    if (t.left != null && w.qty > t.left) throw new HttpError(409, `${t.name}: only ${t.left} left`);
    const unit = t.kind === 'donation' ? Math.round(w.amount * 100) : t.price;
    if (t.kind === 'donation' && (!Number.isFinite(unit) || unit > 1e10)) throw new HttpError(400, `${t.name}: enter an amount up to 10 crore rupees`);
    if (t.kind === 'donation' && (unit < Math.max(100, t.price))) throw new HttpError(400, `${t.name}: the smallest amount is ${rupees(Math.max(100, t.price))}`);
    return { t, qty: w.qty, unit };
  });
  const qty = lines.reduce((a, l) => a + l.qty, 0);
  if (qty > max) throw new HttpError(400, `One order can hold up to ${max} ticket${max === 1 ? '' : 's'}`);
  const subtotal = lines.reduce((a, l) => a + l.unit * l.qty, 0);
  const { discount, off } = await findDiscount(env, e, lines, str(b.code, 40));
  return { lines, qty, subtotal, discount, off, total: subtotal - off };
}

on('POST', '/api/portal/events/:id/quote', async ({ env, req, params: [id] }) => {
  const e = await loadEvent(env, id);
  if (e.status !== 'published') throw new HttpError(403, 'Registrations for this event are closed');
  const p = await priceOrder(env, e, await body(req));
  return json({ subtotal: p.subtotal, discount: p.off, total: p.total, discount_label: p.discount ? (p.discount.code || (p.discount.kind === 'bulk' ? `Bulk discount from ${p.discount.min_qty} tickets` : 'Discount')) : '' });
});

// ---------------------------------------------------------------------------------------------- checkout

on('POST', '/api/portal/events/:id/order', async ({ env, req, user, params: [id] }) => {
  const e = await loadEvent(env, id);
  if (e.status !== 'published') throw new HttpError(403, 'Registrations for this event are closed');
  if (e.registration === 'external') throw new HttpError(409, "This event takes registrations on the organiser's own site");
  const staff = user.role !== 'applicant';
  if (e.visibility === 'private' && !staff) {
    const inv = await env.DB.prepare("SELECT status FROM event_invites WHERE event_id = ? AND email = ?").bind(id, user.email).first<any>();
    if (inv?.status !== 'invited') throw new HttpError(403, 'This event is by invitation. Ask the organisers for access.');
  }
  const b = await body(req);
  const p = await priceOrder(env, e, b);
  const buyer = { name: str(b.buyer?.name, 120) || user.name, email: user.email.toLowerCase(), phone: str(b.buyer?.phone, 30), organization: str(b.buyer?.organization, 200) };
  if (!EMAIL_RE.test(buyer.email)) throw new HttpError(400, 'Your account has no valid email address');
  // One attendee per ticket; the buyer is the first attendee unless they name someone else.
  const form = e.attendee_form_id ? await env.DB.prepare('SELECT questions FROM forms WHERE id = ?').bind(e.attendee_form_id).first<any>() : null;
  const qs = form ? parse(form.questions) as any[] : [];
  const given: any[] = Array.isArray(b.attendees) ? b.attendees : [];
  const people = Array.from({ length: p.qty }, (_, i) => {
    const a = given[i] || {}, first = i === 0;
    const email = (str(a.email, 200) || (first ? buyer.email : '')).toLowerCase();
    const name = str(a.name, 120) || (first ? buyer.name : '');
    if (!name) throw new HttpError(400, `Ticket ${i + 1}: enter the attendee's name`);
    if (!EMAIL_RE.test(email)) throw new HttpError(400, `Ticket ${i + 1}: enter a valid email address`);
    if (!allowed(e.allowed_emails, email)) throw new HttpError(403, `${email} is not on this event's list of allowed addresses`);
    return { name, email, phone: str(a.phone, 30) || (first ? buyer.phone : ''), organization: str(a.organization, 200) || (first ? buyer.organization : ''), answers: qs.length ? cleanAnswers(qs, a.answers || {}) : {} };
  });
  if (e.unique_attendee) {
    const emails = people.map(x => x.email);
    if (new Set(emails).size !== emails.length) throw new HttpError(400, 'Each ticket needs a different attendee email on this event');
    const dup = await env.DB.prepare(`SELECT email FROM registrations r WHERE event_id = ?2 AND email IN (SELECT value FROM json_each(?3)) AND ${TAKEN}`).bind(Date.now() - HOLD_MS, id, JSON.stringify(emails)).first<any>();
    if (dup) throw new HttpError(409, `${dup.email} already has a ticket for this event`);
  }
  if (e.unique_buyer && await env.DB.prepare("SELECT 1 FROM orders WHERE event_id = ? AND buyer_email = ? AND status IN ('completed','offline','awaiting_approval')").bind(id, buyer.email).first())
    throw new HttpError(409, 'You have already ordered for this event. One order per buyer.');
  const method = p.total === 0 ? 'free' : b.method === 'offline' ? 'offline' : 'online';
  if (method === 'offline' && !e.offline_payment) throw new HttpError(400, 'This event does not take offline payment');
  if (method === 'online' && !paymentsReady(env)) throw new HttpError(503, e.offline_payment ? 'Online payment is not set up yet. Choose offline payment.' : 'Online payment is not set up yet for paid tickets. Please contact the organisers.');
  if (e.requires_approval && p.total > 0) throw new HttpError(409, 'This event approves registrations, which works with free tickets only');
  let gst = { gstin: '', company: '', address: '', state: '', pin: '' };
  if (b.gst?.gstin) {
    gst = { gstin: str(b.gst.gstin, 15).toUpperCase(), company: str(b.gst.company, 200), address: str(b.gst.address, 300), state: str(b.gst.state, 60), pin: str(b.gst.pin, 6) };
    if (!GSTIN.test(gst.gstin)) throw new HttpError(400, 'The GST number must be the 15-character GSTIN');
    if (!gst.company || !gst.address || !gst.state || !/^\d{6}$/.test(gst.pin)) throw new HttpError(400, 'GST details need the company, address, state and a 6-digit PIN code');
  }
  const oid = uid(), number = await nextNumber(env), t = now();
  const status = method === 'free' ? (e.requires_approval ? 'awaiting_approval' : 'completed') : method === 'offline' ? 'offline' : 'pending';
  const regStatus = status === 'completed' ? 'confirmed' : status === 'awaiting_approval' ? 'awaiting_approval' : 'pending';
  const utm = b.utm || {};
  // An affiliate's link (?ref=code) credits the order to that affiliate.
  const affiliate = b.ref ? await env.DB.prepare('SELECT id FROM event_affiliates WHERE event_id = ? AND code = ?').bind(id, str(b.ref, 40).toLowerCase()).first<any>() : null;
  const regs: { id: string; ticket: string; amount: number; person: typeof people[number] }[] = [];
  let k = 0;
  for (const l of p.lines) for (let i = 0; i < l.qty; i++) regs.push({ id: uid(), ticket: l.t.id, amount: l.unit, person: people[k++] });
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO orders (id,number,event_id,user_id,buyer_name,buyer_email,buyer_phone,organization,status,method,subtotal,discount,total,discount_id,gstin,gst_company,gst_address,gst_state,gst_pin,utm_source,utm_medium,utm_campaign,created_at,completed_at,affiliate_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(oid, number, id, user.id, buyer.name, buyer.email, buyer.phone, buyer.organization, status, method, p.subtotal, p.off, p.total,
      p.discount?.id ?? null, gst.gstin, gst.company, gst.address, gst.state, gst.pin, str(utm.source, 80), str(utm.medium, 80), str(utm.campaign, 120), t, status === 'completed' ? t : null, affiliate?.id ?? null),
    ...regs.map(r => env.DB.prepare('INSERT INTO registrations (id,event_id,ticket_type_id,user_id,name,email,phone,organization,status,amount,code,created_at,order_id,answers,source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(r.id, id, r.ticket, r.person.email === buyer.email ? user.id : null, r.person.name, r.person.email, r.person.phone, r.person.organization, regStatus, r.amount, code(), t, oid, JSON.stringify(r.person.answers), 'online')),
  ]);
  // Never oversell: re-count after writing, and withdraw this order if any ticket type or the event limit went over.
  const after = await ticketsWithAvailability(env, id);
  const over = p.lines.some(l => { const x = after.find(y => y.id === l.t.id); return x && ((x.capacity != null && x.taken > x.capacity)); })
    || (e.attendee_limit != null && after.reduce((a, x) => a + x.taken, 0) > e.attendee_limit);
  // Two buyers can apply the last use of a limited code at the same moment: the later order is withdrawn.
  const codeOver = p.discount?.max_uses != null && ((await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE discount_id = ? AND status NOT IN ('cancelled','incomplete')").bind(p.discount.id).first<any>())?.n ?? 0) > p.discount.max_uses;
  if (codeOver) {
    await env.DB.batch([env.DB.prepare('DELETE FROM registrations WHERE order_id = ?').bind(oid), env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(oid)]);
    throw new HttpError(409, 'This discount code was used up a moment ago. Remove it and try again.');
  }
  if (over) {
    await env.DB.batch([env.DB.prepare('DELETE FROM registrations WHERE order_id = ?').bind(oid), env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(oid)]);
    throw new HttpError(409, 'Those tickets sold out a moment ago. Choose again.');
  }
  await audit(env, req, user.id, 'event.order', e.title, { order: number, total: p.total, method });
  await fireWebhooks(env, 'registration.created', id, { event: { id, title: e.title }, order: { number, status, method, total: p.total / 100, currency: 'INR' },
    attendees: regs.map(r => ({ id: r.id, name: r.person.name, email: r.person.email, organization: r.person.organization, ticket: p.lines.find(l => l.t.id === r.ticket)?.t.name ?? '' })) });
  await logActivity(env, id, user.id, 'New order', `${number}, ${p.qty} ticket${p.qty === 1 ? '' : 's'}, ${p.total ? rupees(p.total) : 'free'}, ${method}`);
  if (status === 'completed') await sendTickets(env, oid);
  if (status === 'awaiting_approval') await notifyUsers(env, await eventTeam(env, e.id), { kind: 'events', title: `${buyer.name} asked to attend ${e.title}`, body: 'Approve or decline in the Attendees tab.', link: `/events/${id}?tab=attendees` });
  if (status === 'offline') {
    await notifyUsers(env, await eventTeam(env, e.id), { kind: 'events', title: `Offline payment pending for ${e.title}`, body: `Order ${number}, ${rupees(p.total)}`, link: `/events/${id}?tab=orders` });
    await sendTransactional(env, buyer.email, `Order ${number} for ${e.title}: payment pending`, `We have reserved your tickets for ${e.title}.\n\nOrder ${number}, ${rupees(p.total)}.\n\n${e.offline_instructions || 'The organisers will share payment details.'}\n\nYour tickets are issued once the organisers confirm the payment.`);
  }
  if (status !== 'pending') return json({ ok: true, order: { id: oid, number, status } });
  const link = await razorpay(env, 'POST', '/v1/payment_links', {
    amount: p.total, currency: 'INR', reference_id: oid, description: `${e.title}: order ${number}`.slice(0, 2000),
    customer: { name: buyer.name, email: buyer.email, ...(buyer.phone ? { contact: buyer.phone } : {}) }, notify: { sms: false, email: false }, reminder_enable: false,
    expire_by: Math.floor((Date.now() + 20 * 60_000 + HOLD_MS) / 1000), callback_url: `${env.APP_ORIGIN}/pay/return`, callback_method: 'get',
  });
  await env.DB.prepare('UPDATE orders SET payment_ref = ? WHERE id = ?').bind(link.id, oid).run();
  return json({ ok: true, order: { id: oid, number, status }, pay_url: link.short_url });
});

// Online orders not paid within the hold become incomplete; they are shown as such without a write.
const shownStatus = `CASE WHEN o.status = 'pending' AND o.created_at < ${'?1'} THEN 'incomplete' ELSE o.status END`;

on('GET', '/api/portal/orders', async ({ env, user }) => {
  const { results } = await env.DB.prepare(`SELECT o.id, o.number, ${shownStatus} AS status, o.total, o.method, o.created_at, o.refund_status, o.refund_amount, e.id AS event_id, e.title, e.starts_at, e.timezone,
    (SELECT COUNT(*) FROM registrations r WHERE r.order_id = o.id AND (r.status != 'cancelled' OR o.status = 'cancelled')) AS tickets FROM orders o JOIN events e ON e.id = o.event_id WHERE o.user_id = ?2 ORDER BY o.created_at DESC LIMIT 200`)
    .bind(Date.now() - HOLD_MS, user.id).all();
  return json({ orders: results });
});

/** The receipt of one order: the buyer's own, or any order for staff. */
async function receipt(env: Env, id: string, user: User) {
  const o = await env.DB.prepare(`SELECT o.*, ${shownStatus} AS status FROM orders o WHERE o.id = ?2`).bind(Date.now() - HOLD_MS, id).first<any>();
  if (!o || (user.role === 'applicant' && o.user_id !== user.id)) throw new HttpError(404, 'Order not found');
  const e = await loadEvent(env, o.event_id);
  const { results: tickets } = await env.DB.prepare(`SELECT r.id, r.name, r.email, r.status, r.amount, CASE WHEN r.status IN ('confirmed','checked_in') THEN r.code ELSE '' END AS code, r.seat, r.bib, t.name AS ticket
    FROM registrations r JOIN ticket_types t ON t.id = r.ticket_type_id WHERE r.order_id = ? ORDER BY r.created_at, r.id`).bind(id).all();
  const site = await env.DB.prepare("SELECT value FROM site_settings WHERE key = 'site'").first<any>();
  return json({ order: o, tickets, event: { id: e.id, title: e.title, starts_at: e.starts_at, timezone: e.timezone, venue: e.show_address || o.status === 'completed' ? e.venue : '', gst_number: e.gst_number, pan: e.pan },
    seller: parse(site?.value ?? null), offline_instructions: o.status === 'offline' ? e.offline_instructions : '' });
}
on('GET', '/api/portal/orders/:id', async ({ env, user, params: [id] }) => receipt(env, id, user));
on('GET', '/api/orders/:id', async ({ env, user, params: [id] }) => { requireStaff(user); return receipt(env, id, user); });

on('POST', '/api/portal/orders/:id/cancel-request', async ({ env, req, user, params: [id] }) => {
  const o = await loadOrder(env, id);
  if (o.user_id !== user.id) throw new HttpError(404, 'Order not found');
  if (o.status === 'cancelled') throw new HttpError(409, 'This ticket order is already cancelled');
  if (await env.DB.prepare("SELECT 1 FROM event_questions WHERE order_id = ? AND kind = 'cancellation' AND status = 'open'").bind(id).first()) throw new HttpError(409, 'Your cancellation request is already with the organisers');
  const reason = str((await body(req)).reason, 2000);
  if (!reason) throw new HttpError(400, 'Say why you want to cancel');
  await env.DB.prepare("INSERT INTO event_questions (id,event_id,kind,order_id,user_id,name,email,phone,body,created_at) VALUES (?,?,'cancellation',?,?,?,?,?,?,?)")
    .bind(uid(), o.event_id, id, user.id, o.buyer_name, o.buyer_email, o.buyer_phone, reason, now()).run();
  const e = await loadEvent(env, o.event_id);
  await notifyUsers(env, await eventTeam(env, e.id), { kind: 'events', title: `Cancellation requested for ${e.title}`, body: `Order ${o.number}`, link: `/events/${o.event_id}?tab=questions` });
  await logActivity(env, o.event_id, user.id, 'Cancellation requested', o.number);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- organisers: orders

on('GET', '/api/events/:id/orders', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`SELECT o.*, ${shownStatus} AS status, d.code AS discount_code,
    (SELECT COUNT(*) FROM registrations r WHERE r.order_id = o.id AND (r.status != 'cancelled' OR o.status = 'cancelled')) AS tickets,
    (SELECT group_concat(DISTINCT t.name) FROM registrations r JOIN ticket_types t ON t.id = r.ticket_type_id WHERE r.order_id = o.id) AS ticket_names
    FROM orders o LEFT JOIN discounts d ON d.id = o.discount_id WHERE o.event_id = ?2 ORDER BY o.created_at DESC LIMIT 5000`).bind(Date.now() - HOLD_MS, id).all();
  return json({ orders: results });
});

on('POST', '/api/orders/:id/confirm', async ({ env, req, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'orders', id);
  const o = await loadOrder(env, id), ref = str((await body(req)).reference, 120);
  if (o.status !== 'offline') throw new HttpError(409, 'Only orders waiting for offline payment are confirmed by hand');
  if (!ref) throw new HttpError(400, 'Enter the cheque, deposit or receipt reference');
  const t = now();
  const res = await env.DB.prepare("UPDATE orders SET status = 'completed', offline_ref = ?, completed_at = ?, updated_by = ? WHERE id = ? AND status = 'offline'").bind(ref, t, user.id, id).run();
  if (!res.meta.changes) throw new HttpError(409, 'This order changed meanwhile. Reload and try again.');
  await env.DB.prepare("UPDATE registrations SET status = 'confirmed', payment_id = ? WHERE order_id = ? AND status = 'pending'").bind('offline:' + ref, id).run();
  await audit(env, req, user.id, 'order.confirm', o.number, { reference: ref });
  await logActivity(env, o.event_id, user.id, 'Confirmed an offline payment', `${o.number}, reference ${ref}`);
  const sent = await sendTickets(env, id);
  return json({ ok: true, mailed: sent });
});

async function cancelOrder(env: Env, req: Request, user: User, o: any, reason: string) {
  if (o.status === 'cancelled') throw new HttpError(409, 'This ticket order is already cancelled');
  const t = now();
  await env.DB.batch([
    env.DB.prepare("UPDATE orders SET status = 'cancelled', cancelled_at = ?, updated_by = ? WHERE id = ?").bind(t, user.id, o.id),
    env.DB.prepare("UPDATE registrations SET status = 'cancelled' WHERE order_id = ? AND status != 'cancelled'").bind(o.id),
  ]);
  await audit(env, req, user.id, 'order.cancel', o.number, { reason });
  await logActivity(env, o.event_id, user.id, 'Cancelled an order', `${o.number}${reason ? `: ${reason}` : ''}`);
  const e = await loadEvent(env, o.event_id);
  await sendTransactional(env, o.buyer_email, `Order ${o.number} for ${e.title} is cancelled`, `Your order ${o.number} for ${e.title} has been cancelled.${reason ? `\n\nReason: ${reason}` : ''}${o.total && o.status === 'completed' ? '\n\nIf a refund is due, the organisers will process it and write to you.' : ''}`);
  if (o.user_id) await notifyUsers(env, [o.user_id], { kind: 'events', title: `Order ${o.number} was cancelled`, body: e.title, link: '/portal#orders' });
}
on('POST', '/api/orders/:id/cancel', async ({ env, req, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'orders', id);
  await cancelOrder(env, req, user, await loadOrder(env, id), str((await body(req)).reason, 500));
  return json({ ok: true });
});

/** Refunds are recorded as requests (Explara 8.11.4); the finance team marks them processed once the money is returned. */
on('POST', '/api/orders/:id/refund', async ({ env, req, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'orders', id);
  const o = await loadOrder(env, id), b = await body(req);
  if (b.processed) {
    if (o.refund_status !== 'requested') throw new HttpError(409, 'There is no refund waiting on this order');
    await env.DB.prepare("UPDATE orders SET refund_status = 'processed', updated_by = ? WHERE id = ?").bind(user.id, id).run();
    await logActivity(env, o.event_id, user.id, 'Marked a refund processed', `${o.number}, ${rupees(o.refund_amount)}`);
    return json({ ok: true });
  }
  if (!o.total || !(o.payment_id || o.offline_ref)) throw new HttpError(409, 'Only paid orders can be refunded');
  if (o.refund_status) throw new HttpError(409, 'A refund is already recorded for this order');
  const fee = Math.round(o.total * FEE_BPS / 10_000);
  const amount = b.mode === 'full' ? o.total : b.mode === 'less_fee' ? o.total - fee : Math.round(Number(b.amount) * 100);
  if (!(amount > 0)) throw new HttpError(400, 'Enter the amount to refund');
  if (amount > o.total) throw new HttpError(400, `The refund cannot be more than the ${rupees(o.total)} paid`);
  const note = str(b.note, 500);
  await env.DB.prepare("UPDATE orders SET refund_amount = ?, refund_status = 'requested', refund_note = ?, updated_by = ? WHERE id = ?").bind(amount, note, user.id, id).run();
  await audit(env, req, user.id, 'order.refund', o.number, { amount, mode: b.mode });
  await logActivity(env, o.event_id, user.id, 'Recorded a refund', `${o.number}, ${rupees(amount)}`);
  if (b.cancel && o.status !== 'cancelled') await cancelOrder(env, req, user, o, note || 'Refunded');
  return json({ ok: true, amount });
});

on('PATCH', '/api/orders/:id/tax', async ({ env, req, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'orders', id);
  const o = await loadOrder(env, id), b = await body(req);
  const v = { gstin: str(b.gstin, 15).toUpperCase(), company: str(b.company, 200), address: str(b.address, 300), state: str(b.state, 60), pin: str(b.pin, 6) };
  if (!v.gstin || !v.company || !v.address || !v.state || !v.pin) throw new HttpError(400, 'Fill in the GST number, company, address, state and PIN code');
  if (!GSTIN.test(v.gstin)) throw new HttpError(400, 'The GST number must be the 15-character GSTIN');
  if (!/^\d{6}$/.test(v.pin)) throw new HttpError(400, 'The PIN code has 6 digits');
  await env.DB.prepare('UPDATE orders SET gstin = ?, gst_company = ?, gst_address = ?, gst_state = ?, gst_pin = ?, updated_by = ? WHERE id = ?').bind(v.gstin, v.company, v.address, v.state, v.pin, user.id, id).run();
  await logActivity(env, o.event_id, user.id, 'Edited tax details', o.number);
  return json({ ok: true });
});

on('POST', '/api/orders/:id/resend', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const o = await loadOrder(env, id);
  if (o.status !== 'completed') throw new HttpError(409, 'Tickets are sent for completed orders only');
  const sent = await sendTickets(env, id);
  await logActivity(env, o.event_id, user.id, 'Emailed the tickets again', o.number);
  return json({ ok: true, mailed: sent });
});

// ---------------------------------------------------------------------------------------------- organisers: attendees

on('PATCH', '/api/registrations/:id/details', async ({ env, req, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'registrations', id);
  const r = await env.DB.prepare('SELECT * FROM registrations WHERE id = ?').bind(id).first<any>();
  if (!r) throw new HttpError(404, 'Ticket not found');
  const b = await body(req), e = await loadEvent(env, r.event_id);
  const email = (str(b.email, 200) || r.email).toLowerCase(), name = str(b.name, 120) || r.name;
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address');
  const form = e.attendee_form_id ? await env.DB.prepare('SELECT questions FROM forms WHERE id = ?').bind(e.attendee_form_id).first<any>() : null;
  const answers = form && b.answers ? cleanAnswers(parse(form.questions), b.answers) : parse(r.answers);
  if (e.unique_attendee && email !== r.email.toLowerCase() && await env.DB.prepare(`SELECT 1 FROM registrations WHERE event_id = ? AND email = ? AND id != ? AND ${LIVE}`).bind(r.event_id, email, id).first())
    throw new HttpError(409, `${email} already has a ticket for this event`);
  await env.DB.prepare('UPDATE registrations SET name = ?, email = ?, phone = ?, organization = ?, seat = ?, bib = ?, answers = ? WHERE id = ?')
    .bind(name, email, 'phone' in b ? str(b.phone, 30) : r.phone, 'organization' in b ? str(b.organization, 200) : r.organization, 'seat' in b ? str(b.seat, 20) : r.seat, 'bib' in b ? str(b.bib, 20) : r.bib, JSON.stringify(answers), id).run();
  await audit(env, req, user.id, 'registration.update', email, { event: r.event_id });
  await logActivity(env, r.event_id, user.id, 'Updated an attendee', email);
  return json({ ok: true });
});

/** Tickets issued by hand or from an uploaded list: equal to tickets bought online, free of charge, de-duplicated. */
on('POST', '/api/events/:id/attendees', async ({ env, req, user, params: [id] }) => {
  await requireEventAdmin(env, user, id);
  const e = await loadEvent(env, id), b = await body(req);
  if (e.status !== 'published') throw new HttpError(409, 'Open registrations (publish the event) before issuing tickets');
  const t = (await ticketsWithAvailability(env, id)).find(x => x.id === b.ticket_type_id && x.active);
  if (!t) throw new HttpError(400, 'Choose the ticket type to issue');
  const list: any[] = Array.isArray(b.people) ? b.people.slice(0, 2000) : [];
  if (!list.length) throw new HttpError(400, 'Empty File / Invalid Format');
  const seen = new Set<string>(), people: { name: string; email: string; phone: string; organization: string }[] = [];
  let invalid = 0;
  for (const p of list) {
    const email = str(p.email, 200).toLowerCase();
    if (!EMAIL_RE.test(email)) { invalid++; continue; }
    if (seen.has(email)) continue;
    seen.add(email); people.push({ email, name: str(p.name, 120) || email.split('@')[0], phone: str(p.phone, 30), organization: str(p.organization, 200) });
  }
  if (!people.length) throw new HttpError(400, 'Empty File / Invalid Format');
  const existing = new Set((await env.DB.prepare(`SELECT lower(email) AS email FROM registrations WHERE event_id = ? AND ${LIVE}`).bind(id).all<any>()).results.map(r => r.email));
  const fresh = e.unique_attendee ? people.filter(p => !existing.has(p.email)) : people;
  if (t.left != null && fresh.length > t.left) throw new HttpError(409, `Only ${t.left} places are left on ${t.name}; the list has ${fresh.length} new people`);
  const at = now(), src = b.source === 'upload' ? 'upload' : 'manual', made: string[] = [];
  for (let i = 0; i < fresh.length; i += 40) {
    const stmts: D1PreparedStatement[] = [];
    for (const p of fresh.slice(i, i + 40)) {
      const oid = uid(); made.push(oid);
      const holder = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(p.email).first<any>();
      stmts.push(env.DB.prepare("INSERT INTO orders (id,number,event_id,user_id,buyer_name,buyer_email,buyer_phone,organization,status,method,payment_ref,created_at,completed_at,updated_by) VALUES (?,?,?,?,?,?,?,?,'completed','free','complimentary',?,?,?)")
        .bind(oid, await nextNumber(env), id, holder?.id ?? null, p.name, p.email, p.phone, p.organization, at, at, user.id));
      stmts.push(env.DB.prepare("INSERT INTO registrations (id,event_id,ticket_type_id,user_id,name,email,phone,organization,status,amount,code,created_at,order_id,source) VALUES (?,?,?,?,?,?,?,?,'confirmed',0,?,?,?,?)")
        .bind(uid(), id, t.id, holder?.id ?? null, p.name, p.email, p.phone, p.organization, code(), at, oid, src));
    }
    await env.DB.batch(stmts);
  }
  await audit(env, req, user.id, 'event.issue', e.title, { count: fresh.length, source: src });
  await fireWebhooks(env, 'registration.created', id, { event: { id, title: e.title }, order: { status: 'completed', method: 'complimentary', total: 0, currency: 'INR' },
    attendees: fresh.slice(0, 500).map(p => ({ name: p.name, email: p.email, organization: p.organization, ticket: t.name })) });
  await logActivity(env, id, user.id, src === 'upload' ? 'Issued tickets from a list' : 'Issued a ticket by hand', `${fresh.length} on ${t.name}`);
  let mailed = 0;
  if (b.notify !== false) for (const oid of made.slice(0, 200)) if (await sendTickets(env, oid)) mailed++;
  return json({ ok: true, added: fresh.length, skipped: people.length - fresh.length, invalid, mailed });
});

/** Adds chosen attendees to a mailing group (created when new) so they can be reached again. */
on('POST', '/api/events/:id/contacts', async ({ env, req, user, params: [id] }) => {
  await requireEventAdmin(env, user, id);
  const b = await body(req), title = str(b.group, 120);
  if (!title) throw new HttpError(400, 'Name the group (tag) to add them to');
  const ids: string[] = Array.isArray(b.registration_ids) ? b.registration_ids.slice(0, 5000).map((x: unknown) => str(x, 40)) : [];
  if (!ids.length) throw new HttpError(400, 'Tick the attendees to add');
  let g = await env.DB.prepare('SELECT id FROM groups WHERE title = ? COLLATE NOCASE').bind(title).first<any>();
  if (!g) { g = { id: uid() }; await env.DB.prepare('INSERT INTO groups (id,title,description,created_by,created_at) VALUES (?,?,?,?,?)').bind(g.id, title, 'Attendees added from events', user.id, now()).run(); }
  const res = await env.DB.prepare(`INSERT OR IGNORE INTO group_members (group_id,email,name,user_id,added_at) SELECT ?, r.email, r.name, r.user_id, ? FROM registrations r
    WHERE r.event_id = ? AND r.id IN (SELECT value FROM json_each(?))`).bind(g.id, now(), id, JSON.stringify(ids)).run();
  await logActivity(env, id, user.id, 'Added attendees to a group', `${res.meta.changes} to ${title}`);
  await audit(env, req, user.id, 'event.contacts', title, { event: id, count: res.meta.changes });
  return json({ ok: true, added: res.meta.changes, group_id: g.id });
});

// ---------------------------------------------------------------------------------------------- discounts

const cleanDiscount = (b: any) => {
  const kind = ['code', 'bulk', 'flat'].includes(b.kind) ? b.kind : 'code';
  const d = {
    kind, code: kind === 'code' ? str(b.code, 40).toUpperCase().replace(/\s+/g, '') : '', percent: Math.max(0, Math.min(100, Math.floor(Number(b.percent) || 0))),
    amount: Math.max(0, Math.round(Number(b.amount_rupees || 0) * 100)), min_qty: Math.max(1, Math.floor(Number(b.min_qty) || 1)),
    max_uses: Number(b.max_uses) > 0 ? Math.floor(Number(b.max_uses)) : null, starts_on: /^\d{4}-\d{2}-\d{2}$/.test(b.starts_on || '') ? b.starts_on : null,
    ends_on: /^\d{4}-\d{2}-\d{2}$/.test(b.ends_on || '') ? b.ends_on : null, active: b.active === false ? 0 : 1,
  };
  if (kind === 'code' && !/^[A-Z0-9_-]{3,40}$/.test(d.code)) throw new HttpError(400, 'A code has 3 to 40 letters, digits, dashes or underscores');
  if (!d.percent && !d.amount) throw new HttpError(400, 'Give a percentage or an amount off');
  if (d.percent && d.amount) throw new HttpError(400, 'Use a percentage or an amount, not both');
  if (kind === 'bulk' && d.min_qty < 2) throw new HttpError(400, 'A bulk discount starts from 2 or more tickets');
  if (d.starts_on && d.ends_on && d.ends_on < d.starts_on) throw new HttpError(400, 'The discount ends before it starts');
  return d;
};
on('GET', '/api/events/:id/discounts', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`SELECT d.*, (SELECT COUNT(*) FROM orders o WHERE o.discount_id = d.id AND o.status NOT IN ('cancelled','incomplete')) AS used,
    (SELECT COALESCE(SUM(o.discount),0) FROM orders o WHERE o.discount_id = d.id AND o.status = 'completed') AS given FROM discounts d WHERE d.event_id = ? ORDER BY d.created_at`).bind(id).all();
  return json({ discounts: results });
});
on('POST', '/api/events/:id/discounts', async ({ env, req, user, params: [id] }) => { await requireEventAdmin(env, user, id); return saveDiscount(env, user, id, null, await body(req)); });
on('PATCH', '/api/discounts/:id', async ({ env, req, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'discounts', id);
  const d = await env.DB.prepare('SELECT event_id FROM discounts WHERE id = ?').bind(id).first<any>();
  if (!d) throw new HttpError(404, 'Discount not found');
  return saveDiscount(env, user, d.event_id, id, await body(req));
});
async function saveDiscount(env: Env, user: User, eventId: string, id: string | null, b: any) {
  const d = cleanDiscount(b);
  try {
    if (id) await env.DB.prepare('UPDATE discounts SET kind=?, code=?, percent=?, amount=?, min_qty=?, max_uses=?, starts_on=?, ends_on=?, active=? WHERE id=?')
      .bind(d.kind, d.code, d.percent, d.amount, d.min_qty, d.max_uses, d.starts_on, d.ends_on, d.active, id).run();
    else await env.DB.prepare('INSERT INTO discounts (id,event_id,kind,code,percent,amount,min_qty,max_uses,starts_on,ends_on,active,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uid(), eventId, d.kind, d.code, d.percent, d.amount, d.min_qty, d.max_uses, d.starts_on, d.ends_on, d.active, now()).run();
  } catch (e: any) { if (String(e?.message).includes('UNIQUE')) throw new HttpError(409, `The code ${d.code} is already used on this event`); throw e; }
  await logActivity(env, eventId, user.id, id ? 'Changed a discount' : 'Added a discount', d.code || d.kind);
  return json({ ok: true });
}
on('DELETE', '/api/discounts/:id', async ({ env, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'discounts', id);
  const d = await env.DB.prepare('SELECT * FROM discounts WHERE id = ?').bind(id).first<any>();
  if (!d) throw new HttpError(404, 'Discount not found');
  if (await env.DB.prepare("SELECT 1 FROM orders WHERE discount_id = ? AND status != 'incomplete'").bind(id).first()) throw new HttpError(409, 'Orders used this discount. Turn it off instead of deleting it.');
  await env.DB.prepare('DELETE FROM discounts WHERE id = ?').bind(id).run();
  await logActivity(env, d.event_id, user.id, 'Deleted a discount', d.code || d.kind);
  return json({ ok: true });
});

/** Mails every completed buyer of past events (or of this one) a discount code for this event. */
on('POST', '/api/discounts/:id/send', async ({ env, req, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'discounts', id);
  const d = await env.DB.prepare('SELECT * FROM discounts WHERE id = ?').bind(id).first<any>();
  if (!d || d.kind !== 'code' || !d.active) throw new HttpError(409, 'Only an active code can be sent');
  if (!outboundMail(env)) throw new HttpError(409, 'Outgoing email is switched off, so the code cannot be emailed yet.');
  const e = await loadEvent(env, d.event_id), from = str((await body(req)).from_event, 40);
  if (!from) throw new HttpError(400, 'Choose the past event whose attendees get the code');
  const { results } = await env.DB.prepare("SELECT DISTINCT lower(email) AS email FROM registrations WHERE event_id = ? AND status IN ('confirmed','checked_in') LIMIT 2000").bind(from).all<any>();
  let sent = 0;
  const off = d.percent ? `${d.percent}% off` : `${rupees(d.amount)} off`;
  for (const r of results) if (await sendTransactional(env, r.email, `${off} ${e.title}`, `As a past attendee, use code ${d.code} for ${off} your order for ${e.title}.\n\n${env.APP_ORIGIN}/e/${e.id}`)) sent++;
  await logActivity(env, e.id, user.id, 'Sent a discount code to past attendees', `${d.code} to ${results.length}`);
  return json({ ok: true, recipients: results.length, sent });
});

// ---------------------------------------------------------------------------------------------- questions and access

/** Ask the organiser or report an issue from the public page; no account needed (rate limited in index.ts). */
export async function publicAsk(env: Env, req: Request, eventId: string, who: User | null) {
  const e = await loadEvent(env, eventId);
  if (e.status === 'draft') throw new HttpError(404, 'Event not found');
  const b = await body(req);
  if (str(b.website, 200)) return json({ ok: true });
  const kind = b.kind === 'issue' ? 'issue' : 'question';
  const name = str(b.name, 120) || who?.name || '', email = (str(b.email, 200) || who?.email || '').toLowerCase(), phone = str(b.phone, 30), text = str(b.body, 4000);
  if (kind === 'question' && (!name || !email || !phone || !text)) throw new HttpError(400, 'Name, email, phone and your question are all needed');
  if (kind === 'issue' && (!EVENT_ISSUES.includes(b.issue_type) || !text)) throw new HttpError(400, 'Choose the type of issue and describe it');
  if (email && !EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address so the organisers can reply');
  await env.DB.prepare('INSERT INTO event_questions (id,event_id,kind,issue_type,user_id,name,email,phone,body,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(uid(), eventId, kind, kind === 'issue' ? b.issue_type : '', who?.id ?? null, name || 'Visitor', email, phone, text, now()).run();
  await notifyUsers(env, await eventTeam(env, e.id), { kind: 'events', title: kind === 'issue' ? `Issue reported on ${e.title}` : `New question about ${e.title}`, body: text.slice(0, 140), link: `/events/${eventId}?tab=questions` });
  return json({ ok: true });
}

on('GET', '/api/events/:id/questions', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`SELECT q.*, o.number AS order_number, o.total AS order_total, o.status AS order_status, u.name AS replied_by_name FROM event_questions q
    LEFT JOIN orders o ON o.id = q.order_id LEFT JOIN users u ON u.id = q.replied_by WHERE q.event_id = ? ORDER BY q.status = 'open' DESC, q.created_at DESC LIMIT 2000`).bind(id).all();
  return json({ questions: results });
});

on('POST', '/api/event-questions/:id/reply', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const q = await env.DB.prepare('SELECT * FROM event_questions WHERE id = ?').bind(id).first<any>();
  if (!q) throw new HttpError(404, 'Question not found');
  const b = await body(req), reply = str(b.reply, 4000);
  if (b.status && !reply) {
    if (!['open', 'closed'].includes(b.status)) throw new HttpError(400, 'Unknown status');
    await env.DB.prepare('UPDATE event_questions SET status = ? WHERE id = ?').bind(b.status, id).run();
    return json({ ok: true });
  }
  if (!reply) throw new HttpError(400, 'Write the reply');
  const e = await loadEvent(env, q.event_id);
  if (q.kind === 'cancellation' && b.accept) {
    if (!isAdminRole(user)) throw new HttpError(403, 'Admins only');
    const o = await loadOrder(env, q.order_id);
    if (o.status !== 'cancelled') await cancelOrder(env, req, user, o, 'Cancelled at your request');
  }
  await env.DB.prepare("UPDATE event_questions SET reply = ?, status = 'answered', replied_by = ?, replied_at = ? WHERE id = ?").bind(reply, user.id, now(), id).run();
  const mailed = q.email ? await sendTransactional(env, q.email, `Re: ${e.title}`, `${reply}\n\nYou wrote:\n${q.body}\n\n${e.organiser_name || 'The organisers'}, ${e.title}`) : false;
  if (q.user_id) await notifyUsers(env, [q.user_id], { kind: 'events', title: `The organisers of ${e.title} replied`, body: reply.slice(0, 140), link: `/e/${e.id}` });
  await logActivity(env, q.event_id, user.id, q.kind === 'cancellation' ? (b.accept ? 'Accepted a cancellation request' : 'Answered a cancellation request') : 'Replied to a question', q.email);
  return json({ ok: true, mailed, refund: q.kind === 'cancellation' && b.accept ? q.order_id : null });
});
const isAdminRole = (u: User) => u.role === 'owner' || u.role === 'admin';

on('POST', '/api/portal/events/:id/access', async ({ env, user, params: [id], req }) => {
  const e = await loadEvent(env, id);
  if (e.visibility !== 'private' || e.status === 'draft') throw new HttpError(409, 'This event is open to everyone');
  const cur = await env.DB.prepare('SELECT status FROM event_invites WHERE event_id = ? AND email = ?').bind(id, user.email).first<any>();
  if (cur) return json({ ok: true, status: cur.status });
  await env.DB.prepare("INSERT INTO event_invites (event_id,email,name,source,status,note,user_id,at) VALUES (?,?,?,'request','requested',?,?,?)")
    .bind(id, user.email.toLowerCase(), user.name, str((await body(req)).note, 500), user.id, now()).run();
  await notifyUsers(env, await eventTeam(env, e.id), { kind: 'events', title: `${user.name} asked to join ${e.title}`, body: 'Approve or decline under Access.', link: `/events/${id}?tab=access` });
  await logActivity(env, id, user.id, 'Access requested', user.email);
  return json({ ok: true, status: 'requested' });
});

on('GET', '/api/events/:id/invites', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`SELECT i.*, (SELECT 1 FROM registrations r WHERE r.event_id = i.event_id AND r.email = i.email AND r.status IN ('confirmed','checked_in')) AS registered
    FROM event_invites i WHERE i.event_id = ? ORDER BY i.status = 'requested' DESC, i.at DESC`).bind(id).all();
  return json({ invites: results });
});

on('POST', '/api/events/:id/invites', async ({ env, req, user, params: [id] }) => {
  await requireEventAdmin(env, user, id);
  const e = await loadEvent(env, id), b = await body(req);
  const people = String(b.text || '').split(/\r?\n/).map(l => l.split(/[,;\t]/).map(x => x.trim())).map(([a, n]) => ({ email: (a || '').toLowerCase(), name: n || '' })).filter(p => EMAIL_RE.test(p.email));
  const unique = [...new Map(people.map(p => [p.email, p])).values()].slice(0, 2000);
  if (!unique.length) throw new HttpError(400, 'Empty File / Invalid Format');
  const at = now();
  for (let i = 0; i < unique.length; i += 50) await env.DB.batch(unique.slice(i, i + 50).map(p => env.DB.prepare(`INSERT INTO event_invites (event_id,email,name,source,status,at,decided_by) VALUES (?,?,?,'invited','invited',?,?)
    ON CONFLICT(event_id,email) DO UPDATE SET status = 'invited', decided_by = excluded.decided_by`).bind(id, p.email, p.name, at, user.id)));
  let mailed = 0;
  if (b.notify !== false && e.status === 'published') for (const p of unique.slice(0, 500))
    if (await sendTransactional(env, p.email, `You are invited: ${e.title}`, `${p.name ? `Dear ${p.name},\n\n` : ''}You are invited to ${e.title}.${e.starts_at ? `\nWhen: ${e.starts_at.replace('T', ' ')} ${e.timezone}` : ''}\n\nRegister here, signing in with this address (${p.email}): ${env.APP_ORIGIN}/e/${e.id}`)) mailed++;
  await logActivity(env, id, user.id, 'Sent invitations', `${unique.length} addresses`);
  return json({ ok: true, invited: unique.length, mailed });
});

on('PATCH', '/api/events/:id/invites', async ({ env, user, params: [id], req }) => {
  await requireEventAdmin(env, user, id);
  const b = await body(req), email = str(b.email, 200).toLowerCase(), status = b.status;
  if (!['invited', 'declined'].includes(status)) throw new HttpError(400, 'Unknown status');
  const res = await env.DB.prepare('UPDATE event_invites SET status = ?, decided_by = ? WHERE event_id = ? AND email = ?').bind(status, user.id, id, email).run();
  if (!res.meta.changes) throw new HttpError(404, 'No such invitation');
  const e = await loadEvent(env, id), inv = await env.DB.prepare('SELECT user_id FROM event_invites WHERE event_id = ? AND email = ?').bind(id, email).first<any>();
  if (status === 'invited') await sendTransactional(env, email, `You can now register for ${e.title}`, `Your request to join ${e.title} was approved.\n\n${env.APP_ORIGIN}/e/${e.id}`);
  if (inv?.user_id) await notifyUsers(env, [inv.user_id], { kind: 'events', title: status === 'invited' ? `You can now register for ${e.title}` : `Your request to join ${e.title} was declined`, link: `/e/${id}` });
  await logActivity(env, id, user.id, status === 'invited' ? 'Approved an access request' : 'Declined an access request', email);
  return json({ ok: true });
});
on('DELETE', '/api/events/:id/invites', async ({ env, user, params: [id], req }) => {
  await requireEventAdmin(env, user, id);
  const email = str(new URL(req.url).searchParams.get('email'), 200).toLowerCase();
  await env.DB.prepare('DELETE FROM event_invites WHERE event_id = ? AND email = ?').bind(id, email).run();
  await logActivity(env, id, user.id, 'Removed an invitation', email);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- overview and activity

on('GET', '/api/events/:id/overview', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const e = await loadEvent(env, id), hold = Date.now() - HOLD_MS;
  const tickets = (await ticketsWithAvailability(env, id)).map(t => ({ id: t.id, name: t.name, price: t.price, kind: t.kind, capacity: t.capacity, taken: t.taken, left: t.left, state: saleState(t, e) }));
  const sums = await env.DB.prepare(`SELECT
      (SELECT COUNT(*) FROM registrations WHERE event_id = ?1 AND status IN ('confirmed','checked_in')) AS registered,
      (SELECT COUNT(*) FROM registrations WHERE event_id = ?1 AND status = 'checked_in') AS checked_in,
      (SELECT COALESCE(SUM(total),0) FROM orders WHERE event_id = ?1 AND status IN ('completed','cancelled') AND (payment_id IS NOT NULL OR offline_ref != '')) AS gross,
      (SELECT COALESCE(SUM(refund_amount),0) FROM orders WHERE event_id = ?1) AS refunds,
      (SELECT COALESCE(SUM(discount),0) FROM orders WHERE event_id = ?1 AND status = 'completed') AS discounts,
      (SELECT COUNT(*) FROM orders WHERE event_id = ?1 AND status = 'completed') AS completed,
      (SELECT COUNT(*) FROM orders WHERE event_id = ?1 AND (status = 'incomplete' OR (status = 'pending' AND created_at < ?2))) AS incomplete,
      (SELECT COUNT(*) FROM orders WHERE event_id = ?1 AND status = 'offline') AS offline,
      (SELECT COUNT(*) FROM registrations WHERE event_id = ?1 AND status = 'cancelled') AS cancelled,
      (SELECT COUNT(*) FROM event_questions WHERE event_id = ?1 AND status = 'open') AS open_questions,
      (SELECT COUNT(*) FROM event_invites WHERE event_id = ?1 AND status = 'requested') AS access_requests`).bind(id, hold).first<any>();
  // Registrations per day in India time, last 60 days with any.
  const { results: daily } = await env.DB.prepare(`SELECT date((created_at + 19800000) / 1000, 'unixepoch') AS day, COUNT(*) AS n FROM registrations
    WHERE event_id = ? AND status IN ('confirmed','checked_in') GROUP BY day ORDER BY day DESC LIMIT 60`).bind(id).all<any>();
  const { results: sources } = await env.DB.prepare(`SELECT CASE WHEN utm_source = '' THEN 'Direct' ELSE utm_source END AS source, COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue FROM orders
    WHERE event_id = ? AND status = 'completed' GROUP BY source ORDER BY orders DESC LIMIT 20`).bind(id).all();
  const sessions = (await env.DB.prepare("SELECT COUNT(*) AS n FROM event_sessions WHERE event_id = ? AND status != 'cancelled'").bind(id).first<any>()).n;
  // The setup checklist: what an organiser does between an empty event and a live one.
  const checklist = [
    { key: 'details', label: 'Add the date, place and description', done: !!(e.starts_at && e.description && (e.venue || e.mode === 'online')), tab: 'details' },
    { key: 'banner', label: 'Upload a banner', done: !!e.banner_file, tab: 'details' },
    { key: 'tickets', label: 'Set up tickets', done: e.registration === 'external' ? !!e.external_url : tickets.some(t => t.state !== 'off'), tab: e.registration === 'external' ? 'details' : 'tickets' },
    { key: 'agenda', label: 'Build the agenda', done: sessions > 0, tab: 'agenda' },
    { key: 'publish', label: 'Open registrations', done: e.status !== 'draft', tab: null },
  ];
  const days = e.starts_at ? Math.ceil((Date.parse(e.starts_at.slice(0, 10)) - Date.parse(nowIn(e.timezone).slice(0, 10))) / 86_400_000) : null;
  return json({ ...sums, net: sums.gross - sums.refunds, visits: e.visits, tickets, daily: daily.reverse(), sources, checklist, days });
});

on('GET', '/api/events/:id/activity', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare('SELECT a.*, u.name AS user_name FROM event_activity a LEFT JOIN users u ON u.id = a.user_id WHERE a.event_id = ? ORDER BY a.at DESC, a.id DESC LIMIT 1000').bind(id).all();
  return json({ activity: results });
});

/** The account-wide events report: attendees, revenue and refunds of each event. */
on('GET', '/api/events-report', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`SELECT e.id, e.title, e.starts_at, e.status, e.category,
    (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status IN ('confirmed','checked_in')) AS attendees,
    (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'checked_in') AS checked_in,
    (SELECT COALESCE(SUM(o.total),0) FROM orders o WHERE o.event_id = e.id AND o.status IN ('completed','cancelled') AND (o.payment_id IS NOT NULL OR o.offline_ref != '')) AS revenue,
    (SELECT COALESCE(SUM(o.refund_amount),0) FROM orders o WHERE o.event_id = e.id) AS refunds, e.visits
    FROM events e ORDER BY e.starts_at IS NULL, e.starts_at DESC`).all();
  return json({ events: results });
});
