import { INLINE_SAFE } from './filecheck';
import { eventGate, levelOf, passwordHash, VISIBILITY } from './privacy';
import { isAdmin, requireAdmin, requireStaff, User } from './access';
import { notifyUsers } from './comms';
import { sendTickets, syncOrder } from './commerce';
import { outboundMail } from './mail';
import { on, str } from './router';
import { audit, body, EMAIL_RE, Env, HttpError, json, now, uid } from './util';

// Events, ticket types and registrations. Paid tickets use Razorpay Payment Links: the buyer pays on Razorpay's
// hosted page, and we confirm by reading the link's status from Razorpay with our secret key (never trusting the redirect alone).

export const paymentsReady = (env: Env) => !!(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
export const code = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
export const HOLD_MS = 30 * 60_000;   // an unpaid registration holds its seat for 30 minutes

export async function loadEvent(env: Env, id: string) {
  const e = await env.DB.prepare('SELECT * FROM events WHERE id = ?').bind(id).first<any>();
  if (!e) throw new HttpError(404, 'Event not found');
  return e;
}
/** Admins manage every event; other staff manage the events whose team names them. */
export async function canManageEvent(env: Env, user: User, eventId: string) {
  if (isAdmin(user)) return true;
  if (user.role === 'applicant') return false;
  return !!await env.DB.prepare('SELECT 1 FROM event_admins WHERE event_id = ? AND user_id = ?').bind(eventId, user.id).first();
}
export async function requireEventAdmin(env: Env, user: User, eventId: string) {
  if (!await canManageEvent(env, user, eventId)) throw new HttpError(403, "Only this event's admins can do this");
}
const OWNED = new Set(['orders', 'registrations', 'event_sessions', 'event_venues', 'event_people', 'event_proposals', 'event_messages', 'discounts', 'event_pages', 'event_affiliates']);
/** The same check for a record that belongs to an event (an order, a session and so on). */
export async function requireEventAdminOf(env: Env, user: User, table: string, id: string) {
  if (!OWNED.has(table)) throw new HttpError(500, 'Unknown record');
  const r = await env.DB.prepare(`SELECT event_id FROM ${table} WHERE id = ?`).bind(id).first<any>();
  if (!r) throw new HttpError(404, 'Not found');
  await requireEventAdmin(env, user, r.event_id);
  return r.event_id as string;
}
/** The event's team: its admins, or its creator for an event with none listed. */
export async function eventTeam(env: Env, eventId: string) {
  const { results } = await env.DB.prepare('SELECT a.user_id FROM event_admins a JOIN users u ON u.id = a.user_id WHERE a.event_id = ? AND u.disabled = 0').bind(eventId).all<any>();
  if (results.length) return results.map(r => r.user_id as string);
  const e = await env.DB.prepare('SELECT created_by FROM events WHERE id = ?').bind(eventId).first<any>();
  return e?.created_by ? [e.created_by as string] : [];
}
/** The wall-clock time now in a zone, as YYYY-MM-DDTHH:MM, to compare with sale windows typed in the event's zone. */
export function nowIn(zone: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
/** live, paused, upcoming, closed, sold_out or off (switched off). */
export function saleState(t: any, e: any) {
  if (!t.active) return 'off';
  if (t.paused) return 'paused';
  const at = nowIn(e.timezone || 'Asia/Kolkata');
  if (t.sale_starts && at < t.sale_starts) return 'upcoming';
  if ((t.sale_ends && at > t.sale_ends) || e.status === 'closed') return 'closed';
  return t.left === 0 ? 'sold_out' : 'live';
}
/** Writes one line to the event's activity log. */
export const logActivity = (env: Env, eventId: string, userId: string | null, action: string, detail = '') =>
  env.DB.prepare('INSERT INTO event_activity (event_id,user_id,action,detail,at) VALUES (?,?,?,?,?)').bind(eventId, userId, action, detail.slice(0, 500), now()).run();

// A seat is held by a confirmed, checked-in or awaiting-approval ticket, by an online checkout for 30 minutes, and by an
// offline order until the organisers confirm or cancel it.
export const TAKEN = `(r.status IN ('confirmed','checked_in','awaiting_approval') OR (r.status = 'pending' AND (r.created_at > ?1 OR EXISTS (SELECT 1 FROM orders o WHERE o.id = r.order_id AND o.status = 'offline'))))`;
export async function ticketsWithAvailability(env: Env, eventId: string) {
  const { results } = await env.DB.prepare(`SELECT t.*, (SELECT COUNT(*) FROM registrations r WHERE r.ticket_type_id = t.id AND ${TAKEN}) AS taken
      FROM ticket_types t WHERE t.event_id = ?2 ORDER BY t.position`).bind(Date.now() - HOLD_MS, eventId).all<any>();
  const e = await env.DB.prepare('SELECT attendee_limit FROM events WHERE id = ?').bind(eventId).first<any>();
  const overall = e?.attendee_limit == null ? null : Math.max(0, e.attendee_limit - results.reduce((a, t) => a + t.taken, 0));
  return results.map(t => {
    const own = t.capacity == null ? null : Math.max(0, t.capacity - t.taken);
    return { ...t, left: own == null ? overall : overall == null ? own : Math.min(own, overall) };
  });
}
export const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const validZone = (z: string) => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true; } catch { return false; } };
const httpsUrl = (v: string, label: string) => { if (v && !/^https:\/\/[^\s]+$/i.test(v)) throw new HttpError(400, `The ${label} must start with https://`); return v; };
function cleanEvent(b: any, old: any = {}) {
  const pick = (k: string, max: number) => k in b ? str(b[k], max) : old[k] ?? '';
  const when = (k: string) => { const v = pick(k, 16); return v && !isNaN(Date.parse(v)) ? v : null; };
  return {
    title: pick('title', 200) || old.title || 'Untitled event', program_id: ('program_id' in b ? str(b.program_id, 40) : old.program_id) || null,
    starts_at: 'starts_at' in b ? when('starts_at') : old.starts_at ?? null, ends_at: 'ends_at' in b ? when('ends_at') : old.ends_at ?? null,
    venue: pick('venue', 300), description: pick('description', 8000),
    mode: ['in_person', 'online', 'hybrid'].includes(b.mode) ? b.mode : old.mode || 'in_person',
    status: ['draft', 'published', 'closed'].includes(b.status) ? b.status : old.status || 'draft',
    category: pick('category', 80), subcategory: pick('subcategory', 80), banner_file: ('banner_file' in b ? str(b.banner_file, 40) : old.banner_file) || null,
    listed: flag('listed', 1), show_address: flag('show_address', 1), requires_approval: flag('requires_approval', 0),
    attendee_limit: 'attendee_limit' in b ? (Number(b.attendee_limit) >= 1 ? Math.floor(Number(b.attendee_limit)) : null) : old.attendee_limit ?? null,
    agenda: pick('agenda', 8000), speakers: pick('speakers', 4000), details: pick('details', 8000),
    organiser_name: pick('organiser_name', 120), organiser_email: email(pick('organiser_email', 200)), organiser_phone: pick('organiser_phone', 30),
    timezone: (() => { const z = pick('timezone', 60) || 'Asia/Kolkata'; if (!validZone(z)) throw new HttpError(400, 'Choose a valid time zone'); return z; })(),
    registration: b.registration === 'external' || b.registration === 'platform' ? b.registration : old.registration || 'platform',
    external_url: httpsUrl(pick('external_url', 500), 'registration link'),
    event_type: ['registration', 'ticketing', 'rsvp'].includes(b.event_type) ? b.event_type : old.event_type || 'registration',
    ...(() => { const privacy = (VISIBILITY as readonly string[]).includes(b.visibility) ? b.visibility : levelOf(old); return { privacy, visibility: privacy === 'public' ? 'public' : 'private' }; })(),
    unique_attendee: flag('unique_attendee', 1), unique_buyer: flag('unique_buyer', 0), offline_payment: flag('offline_payment', 0),
    allowed_emails: pick('allowed_emails', 8000).split(/[\s,;]+/).map((x: string) => x.trim().toLowerCase()).filter(Boolean).filter((x: string) => /^@?[^\s@]+(@[^\s@]+)?\.[a-z]{2,}$/i.test(x)).slice(0, 2000).join('\n'),
    offline_instructions: pick('offline_instructions', 2000), attendee_form_id: ('attendee_form_id' in b ? str(b.attendee_form_id, 40) : old.attendee_form_id) || null,
    seo_title: pick('seo_title', 120), seo_description: pick('seo_description', 300), seo_keywords: pick('seo_keywords', 300),
    videos: pick('videos', 2000).split(/\s+/).filter((v: string) => /^https:\/\/(www\.)?(youtube\.com\/watch\?v=|youtu\.be\/)[\w-]{6,}/.test(v)).slice(0, 12).join('\n'),
    max_per_order: 'max_per_order' in b ? Math.max(1, Math.min(50, Math.floor(Number(b.max_per_order) || 10))) : old.max_per_order ?? 10,
    gst_number: (() => { const g = pick('gst_number', 15).toUpperCase(); if (g && !GSTIN.test(g)) throw new HttpError(400, 'The GST number must be the 15-character GSTIN'); return g; })(),
    pan: (() => { const v = pick('pan', 10).toUpperCase(); if (v && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v)) throw new HttpError(400, 'The PAN must look like ABCDE1234F'); return v; })(),
    theme: ['default', 'minimal', 'split'].includes(b.theme) ? b.theme : old.theme || 'default',
    header_file: ('header_file' in b ? str(b.header_file, 40) : old.header_file) || null, footer_file: ('footer_file' in b ? str(b.footer_file, 40) : old.footer_file) || null,
    custom_css: 'custom_css' in b ? cleanCss(str(b.custom_css, 20000)) : old.custom_css ?? '', show_speakers: flag('show_speakers', 1),
    page_tabs: 'page_tabs' in b ? JSON.stringify(cleanTabs(b.page_tabs)) : old.page_tabs ?? '[]',
    landing_tab: 'landing_tab' in b ? (TAB_KEY.test(str(b.landing_tab, 50)) ? str(b.landing_tab, 50) : 'about') : old.landing_tab || 'about',
    tags: 'tags' in b ? String(b.tags ?? '').split(',').map(t => t.trim().slice(0, 40)).filter(Boolean).slice(0, 20).join(', ') : old.tags ?? '',
    chat_on: flag('chat_on', 0), directory_on: flag('directory_on', 0), certificate_on: flag('certificate_on', 0),
    credit_label: pick('credit_label', 40), credit_rule: b.credit_rule === 'event' || b.credit_rule === 'sessions' ? b.credit_rule : old.credit_rule || 'sessions',
    credit_rate: 'credit_rate' in b ? Math.max(0, Math.min(100, Math.round(Number(b.credit_rate) * 100) / 100 || 0)) : old.credit_rate ?? 1,
    signatory: pick('signatory', 160),
  };
  function flag(k: string, d: number) { return k in b ? (b[k] ? 1 : 0) : old[k] ?? d; }
  function email(v: string) { if (v && !EMAIL_RE.test(v)) throw new HttpError(400, 'Enter a valid organiser email'); return v.toLowerCase(); }
}
const COLS = ['title', 'program_id', 'starts_at', 'ends_at', 'venue', 'mode', 'description', 'status', 'category', 'subcategory', 'banner_file', 'listed', 'show_address',
  'requires_approval', 'attendee_limit', 'agenda', 'speakers', 'details', 'organiser_name', 'organiser_email', 'organiser_phone', 'timezone', 'registration', 'external_url',
  'event_type', 'visibility', 'privacy', 'unique_attendee', 'unique_buyer', 'allowed_emails', 'offline_payment', 'offline_instructions', 'attendee_form_id', 'seo_title', 'seo_description',
  'seo_keywords', 'videos', 'max_per_order', 'gst_number', 'pan', 'theme', 'header_file', 'footer_file', 'custom_css', 'show_speakers', 'page_tabs', 'landing_tab', 'tags',
  'chat_on', 'directory_on', 'certificate_on', 'credit_label', 'credit_rule', 'credit_rate', 'signatory'] as const;

// Page tabs of the public event page, in display order. page:<id> names one of the event's custom pages.
const TAB_KEY = /^(about|schedule|speakers|sponsors|people|chat|page:[0-9a-f-]{36})$/;
function cleanTabs(v: unknown) {
  const seen = new Set<string>();
  return (Array.isArray(v) ? v : []).filter((t: any) => t && TAB_KEY.test(String(t.key)) && !seen.has(t.key) && seen.add(t.key)).slice(0, 12).map((t: any) => ({ key: String(t.key), hidden: !!t.hidden }));
}
/** Custom CSS is applied inside the event page only (the page nests it under its own selector); anything that could load
 * outside content or break out of the style element is removed. */
export function cleanCss(css: string) {
  const out = css.replace(/<\/?[a-z!][^>]*>?/gi, '').replace(/@import[^;]*;?/gi, '').replace(/@charset[^;]*;?/gi, '').replace(/url\s*\([^)]*\)/gi, 'none')
    .replace(/expression\s*\(/gi, '(').replace(/javascript:/gi, '').replace(/[<>]/g, '');
  // The page nests these rules inside the event's own container, so braces must balance or a rule could reach the rest of the page.
  let depth = 0;
  for (const ch of out.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '')) {
    if (ch === '{') depth++;
    else if (ch === '}' && --depth < 0) break;
  }
  if (depth !== 0) throw new HttpError(400, 'The custom CSS has an unmatched { or }. Check each rule closes once.');
  return out;
}

/** What must hold before registrations open, and whenever an open event changes. */
async function checkReady(env: Env, id: string, e: ReturnType<typeof cleanEvent>) {
  for (const [k, label] of [['banner_file', 'banner'], ['header_file', 'header'], ['footer_file', 'footer']] as const)
    if (e[k] && !await env.DB.prepare("SELECT 1 FROM files WHERE id = ? AND owner_kind = 'event' AND type LIKE 'image/%'").bind(e[k]).first())
      throw new HttpError(400, `Upload the ${label} image again`);
  for (const t of JSON.parse(e.page_tabs) as { key: string }[])
    if (t.key.startsWith('page:') && !await env.DB.prepare('SELECT 1 FROM event_pages WHERE id = ? AND event_id = ?').bind(t.key.slice(5), id).first()) throw new HttpError(400, 'A page in the tab order no longer exists. Reload and try again.');
  if (e.status !== 'published') return;
  if (!e.category) throw new HttpError(400, 'Choose a category before opening registrations');
  if (e.registration === 'external' && !e.external_url) throw new HttpError(400, 'Add the external registration link before opening registrations');
  if (e.ends_at && e.starts_at && e.ends_at < e.starts_at) throw new HttpError(400, 'The event ends before it starts');
  if (e.event_type !== 'ticketing' && e.registration === 'platform' && await env.DB.prepare("SELECT 1 FROM ticket_types WHERE event_id = ? AND active = 1 AND price > 0 AND kind = 'standard'").bind(id).first())
    throw new HttpError(400, 'Paid tickets need the Ticketing event type. Change the type or make the tickets free.');
  if (e.requires_approval && e.registration === 'platform' && await env.DB.prepare('SELECT 1 FROM ticket_types WHERE event_id = ? AND active = 1 AND price > 0').bind(id).first())
    throw new HttpError(400, 'Registration approval works with free tickets only. Make the paid tickets free or turn approval off.');
}

// ---------------------------------------------------------------------------------------------- team

on('GET', '/api/events', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`SELECT e.*, (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status IN ('confirmed','checked_in')) AS registered,
    (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'checked_in') AS checked_in,
    (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'awaiting_approval') AS awaiting,
    EXISTS (SELECT 1 FROM event_admins a WHERE a.event_id = e.id AND a.user_id = ?) AS mine FROM events e ORDER BY e.starts_at IS NULL, e.starts_at DESC`).bind(user.id).all<any>();
  // Tags are the event team's own labels: only admins and the event's own admins see them.
  const all = isAdmin(user);
  return json({ events: results.map(r => ({ ...r, tags: all || r.mine ? r.tags : '', custom_css: undefined, visibility: levelOf(r), view_password: undefined })), payments: paymentsReady(env) });
});

on('POST', '/api/events', async ({ env, req, user }) => {
  requireAdmin(user);
  const b = await body(req), e = { ...cleanEvent(b), status: 'draft' }, id = uid(), t = now();
  await checkReady(env, id, e);
  const given = typeof b.view_password === 'string' ? b.view_password.trim() : '';
  if (e.privacy === 'password' && (given.length < 6 || given.length > 100)) throw new HttpError(400, 'Set an event password of 6 to 100 characters for the password wall');
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO events (id,${COLS.join(',')},created_by,created_at,updated_at) VALUES (?,${COLS.map(() => '?').join(',')},?,?,?)`)
      .bind(id, ...COLS.map(k => e[k]), user.id, t, t),
    env.DB.prepare('INSERT INTO ticket_types (id,event_id,name,price,capacity,position) VALUES (?,?,?,0,NULL,0)').bind(uid(), id, 'General admission'),
    env.DB.prepare('INSERT INTO event_admins (event_id,user_id,added_by,added_at) VALUES (?,?,?,?)').bind(id, user.id, user.id, t),
  ]);
  if (e.privacy === 'password') await env.DB.prepare('UPDATE events SET view_password = ? WHERE id = ?').bind(await passwordHash(env, id, given), id).run();
  await audit(env, req, user.id, 'event.create', e.title);
  await logActivity(env, id, user.id, 'Created the event', e.title);
  return json({ id });
});

on('GET', '/api/events/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const event = await loadEvent(env, id);
  // Attendees newest activity first (S:10.1.1): the later of signing in, registering and checking in. Never signed in reads Inactive (S:10.1.2).
  const { results: rows } = await env.DB.prepare(`SELECT r.*, (SELECT u.last_login FROM users u WHERE u.id = r.user_id OR u.email = lower(r.email) ORDER BY u.last_login DESC LIMIT 1) AS last_login
    FROM registrations r WHERE r.event_id = ? ORDER BY r.created_at DESC LIMIT 5000`).bind(id).all<any>();
  const regs = rows.map(r => ({ ...r, inactive: !r.last_login, last_activity: Math.max(r.last_login || 0, r.created_at || 0, r.checked_in_at || 0) }))
    .sort((a, b) => b.last_activity - a.last_activity);
  const manage = await canManageEvent(env, user, id);
  return json({ event: { ...event, visibility: levelOf(event), view_password: undefined, has_password: !!event.view_password, tags: manage ? event.tags : '', mail: outboundMail(env) }, tickets: await ticketsWithAvailability(env, id), registrations: regs, payments: paymentsReady(env), can_manage: manage });
});

on('PATCH', '/api/events/:id', async ({ env, req, user, params: [id] }) => {
  await requireEventAdmin(env, user, id);
  const b = await body(req), old = await loadEvent(env, id), e = cleanEvent(b, old);
  await checkReady(env, id, e);
  // The shared password of a password-walled event (S:16.4, element 5): stored as a keyed hash, never sent back.
  let pw = old.view_password as string;
  if (typeof b.view_password === 'string' && b.view_password !== '') {
    const given = b.view_password.trim();
    if (given.length < 6 || given.length > 100) throw new HttpError(400, 'The event password must be 6 to 100 characters');
    pw = await passwordHash(env, id, given);
  }
  if (e.privacy === 'password' && !pw) throw new HttpError(400, 'Set the event password before choosing the password wall');
  await env.DB.prepare(`UPDATE events SET ${COLS.map(k => `${k}=?`).join(', ')}, view_password=?, updated_at=? WHERE id=?`).bind(...COLS.map(k => e[k]), pw, now(), id).run();
  if (pw !== old.view_password) await logActivity(env, id, user.id, 'Changed the event password', 'Visitors who gave the old password must give the new one');
  if (e.status !== old.status) await audit(env, req, user.id, `event.${e.status}`, e.title);
  const changed = COLS.filter(k => String(e[k] ?? '') !== String(old[k] ?? ''));
  if (changed.length) await logActivity(env, id, user.id, e.status !== old.status ? `Status set to ${e.status}` : 'Changed the details', changed.join(', ').replace(/_/g, ' '));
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
  await requireEventAdmin(env, user, id);
  const ev = await loadEvent(env, id);
  const list: any[] = (await body(req)).tickets;
  if (!Array.isArray(list) || !list.length || list.length > 200) throw new HttpError(400, 'An event needs at least one ticket type');
  const old = (await env.DB.prepare('SELECT id FROM ticket_types WHERE event_id = ?').bind(id).all<any>()).results.map(t => t.id);
  const rows = list.map((t, i) => ({
    id: old.includes(t.id) ? t.id : uid(), name: str(t.name, 80) || `Ticket ${i + 1}`, price: Math.max(0, Math.round(Number(t.price_rupees || 0) * 100)),
    capacity: Number(t.capacity) > 0 ? Math.floor(Number(t.capacity)) : null, active: t.active === false ? 0 : 1, position: i,
    kind: t.kind === 'donation' ? 'donation' : 'standard', category: str(t.category, 60), description: str(t.description, 300), paused: t.paused ? 1 : 0,
    sale_starts: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(t.sale_starts || '') ? t.sale_starts : null, sale_ends: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(t.sale_ends || '') ? t.sale_ends : null,
  }));
  if (rows.some(r => r.sale_starts && r.sale_ends && r.sale_ends <= r.sale_starts)) throw new HttpError(400, 'A ticket sale must end after it starts');
  if (ev.event_type !== 'ticketing' && rows.some(r => r.active && r.price > 0 && r.kind === 'standard')) throw new HttpError(400, 'Paid tickets need the Ticketing event type (Details tab)');
  if (rows.some(r => r.price > 0 && r.price < 100)) throw new HttpError(400, 'Paid tickets cost at least ₹1');
  if (ev.requires_approval && rows.some(r => r.active && r.price > 0)) throw new HttpError(400, 'This event approves registrations, which works with free tickets only');
  const removed = old.filter(o => !rows.some(r => r.id === o));
  if (removed.length && await env.DB.prepare("SELECT 1 FROM registrations WHERE ticket_type_id IN (SELECT value FROM json_each(?)) AND status != 'cancelled'").bind(JSON.stringify(removed)).first())
    throw new HttpError(409, 'A ticket type with registrations cannot be removed. Turn it off instead.');
  await env.DB.batch([
    ...rows.map(r => env.DB.prepare(`INSERT INTO ticket_types (id,event_id,name,price,capacity,active,position,kind,category,description,paused,sale_starts,sale_ends) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, price=excluded.price, capacity=excluded.capacity, active=excluded.active, position=excluded.position, kind=excluded.kind,
      category=excluded.category, description=excluded.description, paused=excluded.paused, sale_starts=excluded.sale_starts, sale_ends=excluded.sale_ends`)
      .bind(r.id, id, r.name, r.price, r.capacity, r.active, r.position, r.kind, r.category, r.description, r.paused, r.sale_starts, r.sale_ends)),
    env.DB.prepare('DELETE FROM ticket_types WHERE event_id = ? AND id IN (SELECT value FROM json_each(?))').bind(id, JSON.stringify(removed)),
  ]);
  await audit(env, req, user.id, 'event.tickets', id, { count: rows.length });
  await logActivity(env, id, user.id, 'Changed the ticket types', rows.map(r => r.name).join(', '));
  return json({ ok: true });
});

// Check in by ticket code (typed or scanned) or straight from the list.
on('POST', '/api/events/:id/checkin', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const b = await body(req);
  const r = await env.DB.prepare('SELECT * FROM registrations WHERE event_id = ? AND (code = ? OR id = ?)').bind(id, str(b.code, 20).toUpperCase(), str(b.id, 40)).first<any>();
  if (!r) throw new HttpError(404, 'No ticket with that code for this event');
  if (r.status === 'checked_in') return json({ ok: true, already: true, registration: r });
  if (r.status !== 'confirmed') throw new HttpError(409, r.status === 'pending' ? 'This ticket is not paid yet' : r.status === 'awaiting_approval' ? 'This registration is awaiting approval' : 'This ticket was cancelled');
  const at = now();
  await env.DB.prepare("UPDATE registrations SET status = 'checked_in', checked_in_at = ? WHERE id = ?").bind(at, r.id).run();
  return json({ ok: true, registration: { ...r, status: 'checked_in', checked_in_at: at } });
});

on('PATCH', '/api/registrations/:id', async ({ env, req, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'registrations', id);
  const r = await env.DB.prepare('SELECT * FROM registrations WHERE id = ?').bind(id).first<any>();
  if (!r) throw new HttpError(404, 'Registration not found');
  const status = (await body(req)).status;
  if (!['confirmed', 'cancelled', 'checked_in'].includes(status)) throw new HttpError(400, 'Unknown status');
  if (status === 'confirmed' && r.amount > 0 && !r.payment_id) throw new HttpError(409, 'Unpaid tickets are confirmed by payment, not by hand');
  const deciding = r.status === 'awaiting_approval';
  if (deciding && status === 'checked_in') throw new HttpError(409, 'Approve the registration before checking it in');
  if (deciding && status === 'confirmed') {
    const t = (await ticketsWithAvailability(env, r.event_id)).find(x => x.id === r.ticket_type_id);
    if (t && t.left === 0) throw new HttpError(409, 'The event is full. Raise the limit or free a seat before approving.');
  }
  const res = await env.DB.prepare(`UPDATE registrations SET status = ?, checked_in_at = CASE WHEN ? = 'checked_in' THEN ? ELSE checked_in_at END,
    decided_by = CASE WHEN status = 'awaiting_approval' THEN ? ELSE decided_by END, decided_at = CASE WHEN status = 'awaiting_approval' THEN ? ELSE decided_at END
    WHERE id = ? AND status = ?`).bind(status, status, now(), user.id, now(), id, r.status).run();
  if (!res.meta.changes) throw new HttpError(409, 'This registration changed meanwhile. Reload and try again.');
  if (deciding && r.user_id) {
    const e = await loadEvent(env, r.event_id);
    await notifyUsers(env, [r.user_id], { kind: 'events', title: status === 'confirmed' ? `You are registered for ${e.title}` : `Your registration for ${e.title} was not approved`, link: `/e/${r.event_id}` });
  }
  await audit(env, req, user.id, `registration.${deciding ? (status === 'confirmed' ? 'approved' : 'rejected') : status}`, r.email, { event: r.event_id });
  if (r.order_id) await syncOrder(env, r.order_id);
  await logActivity(env, r.event_id, user.id, deciding ? (status === 'confirmed' ? 'Approved a registration' : 'Declined a registration') : status === 'cancelled' ? 'Cancelled a ticket' : status === 'checked_in' ? 'Checked in a ticket' : 'Changed a ticket', r.email);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- public and attendees

export async function publicEvent(env: Env, id: string, who: { id: string; email: string; role: string } | null = null, ref = '', req: Request | null = null) {
  const e = await loadEvent(env, id);
  if (e.status === 'draft') throw new HttpError(404, 'Event not found');
  const external = e.registration === 'external';
  const staff = !!who && who.role !== 'applicant';
  const gate = await eventGate(env, e, who, req);
  // A private or password-walled event shows only its name and the way in until the visitor is admitted (S:16.4.2).
  if (!gate.read) return json({ id: e.id, title: e.title, locked: true, need: gate.need, visibility: levelOf(e), signed_in: !!who,
    access: who ? ((await env.DB.prepare('SELECT status FROM event_invites WHERE event_id = ? AND email = ?').bind(id, who.email.toLowerCase()).first<any>())?.status === 'requested' ? 'requested' : 'request') : 'request' });
  const invite = who && levelOf(e) !== 'public' ? await env.DB.prepare('SELECT status FROM event_invites WHERE event_id = ? AND email = ?').bind(id, who.email.toLowerCase()).first<any>() : null;
  // Invite-only levels: registration only for invited addresses (and staff); everyone else may ask for access.
  const access = gate.build ? (invite?.status === 'invited' ? 'invited' : 'open') : gate.need === 'signin' && levelOf(e) === 'password' ? 'signin'
    : invite?.status === 'requested' ? 'requested' : invite?.status === 'declined' ? 'declined' : 'request';
  const all = external ? [] : await ticketsWithAvailability(env, id);
  const tickets = all.filter(t => t.active).map(t => ({ id: t.id, name: t.name, price: t.price, left: t.left, kind: t.kind, category: t.category, description: t.description, state: saleState(t, e), sale_starts: t.sale_starts, sale_ends: t.sale_ends }));
  const form = e.attendee_form_id ? await env.DB.prepare('SELECT questions FROM forms WHERE id = ?').bind(e.attendee_form_id).first<any>() : null;
  const codes = !!(await env.DB.prepare("SELECT 1 FROM discounts WHERE event_id = ? AND active = 1 AND kind = 'code' LIMIT 1").bind(id).first());
  if (!staff) await env.DB.prepare('UPDATE events SET visits = visits + 1 WHERE id = ?').bind(id).run();
  if (!staff && ref) await env.DB.prepare('UPDATE event_affiliates SET visits = visits + 1 WHERE event_id = ? AND code = ?').bind(id, str(ref, 40).toLowerCase()).run();
  // Page tabs: the stored order first, then any tab the organisers have not placed yet; hidden tabs are left out.
  const { results: pages } = await env.DB.prepare('SELECT id, title, body FROM event_pages WHERE event_id = ? ORDER BY position, created_at').bind(id).all<any>();
  // A tab shows only when it has something in it.
  const filled = await env.DB.prepare(`SELECT EXISTS (SELECT 1 FROM event_sessions WHERE event_id = ?1 AND status = 'published') AS sessions,
    EXISTS (SELECT 1 FROM event_people WHERE event_id = ?1 AND public = 1 AND kind IN ('speaker','moderator','artist')) AS speakers,
    EXISTS (SELECT 1 FROM event_people WHERE event_id = ?1 AND public = 1 AND kind IN ('sponsor','partner','exhibitor')) AS sponsors`).bind(id).first<any>();
  const known = ['about', ...(filled.sessions || e.cfp_open ? ['schedule'] : []), ...(filled.speakers ? ['speakers'] : []), ...(filled.sponsors ? ['sponsors'] : []),
    ...(e.directory_on ? ['people'] : []), ...(e.chat_on ? ['chat'] : []), ...pages.map(p => `page:${p.id}`)];
  const stored = (JSON.parse(e.page_tabs || '[]') as { key: string; hidden: boolean }[]).filter(t => known.includes(t.key));
  const tabs = [...stored, ...known.filter(k => !stored.some(t => t.key === k)).map(key => ({ key, hidden: false }))].filter(t => !t.hidden).map(t => t.key)
    .filter(k => k !== 'speakers' || e.show_speakers);
  const team = !!who && who.role !== 'applicant' && (isAdmin(who as User) || !!await env.DB.prepare('SELECT 1 FROM event_admins WHERE event_id = ? AND user_id = ?').bind(id, who.id).first());
  return json({
    id: e.id, title: e.title, starts_at: e.starts_at, ends_at: e.ends_at, timezone: e.timezone, venue: e.show_address ? e.venue : '', address_hidden: !e.show_address && !!e.venue,
    mode: e.mode, description: e.description, category: e.category, subcategory: e.subcategory, banner_url: e.banner_file ? `/api/public/event/${e.id}/banner` : '', agenda: e.agenda, speakers: e.speakers, details: e.details,
    organiser: e.organiser_name || e.organiser_email || e.organiser_phone ? { name: e.organiser_name, email: e.organiser_email, phone: e.organiser_phone } : null,
    open: e.status === 'published', registration: e.registration, external_url: external ? e.external_url : '', approval: !!e.requires_approval, tickets, payments: paymentsReady(env),
    event_type: e.event_type, visibility: levelOf(e), access, offline_payment: !!e.offline_payment, offline_instructions: e.offline_payment ? e.offline_instructions : '',
    questions: form ? JSON.parse(form.questions || '[]') : [], max_per_order: e.event_type === 'rsvp' ? 1 : e.max_per_order, has_codes: codes,
    videos: e.videos ? e.videos.split('\n') : [], seo: { title: e.seo_title, description: e.seo_description, keywords: e.seo_keywords },
    sold_out: !external && e.status === 'published' && tickets.length > 0 && tickets.every(t => t.state === 'sold_out' || t.state === 'closed'),
    ended: !!(e.ends_at || e.starts_at) && String(e.ends_at || e.starts_at).slice(0, 10) < nowIn(e.timezone).slice(0, 10),
    theme: e.theme, header_url: e.header_file ? `/api/public/event/${e.id}/header` : '', footer_url: e.footer_file ? `/api/public/event/${e.id}/footer` : '',
    custom_css: e.custom_css, speakers_on: !!e.show_speakers, tabs, landing_tab: tabs.includes(e.landing_tab) ? e.landing_tab : tabs[0] ?? 'about',
    pages: pages.map(p => ({ key: `page:${p.id}`, title: p.title, body: p.body })), chat_on: !!e.chat_on, directory_on: !!e.directory_on, credit_label: e.credit_label, team,
  });
}

/** The banner of an event that is not a draft: public, cached for a day (a new upload gets a new file id and so a new ETag). */
export async function publicBanner(env: Env, id: string, kind: 'banner' | 'header' | 'footer' = 'banner') {
  const col = `${kind}_file`;
  const e = await env.DB.prepare(`SELECT ${col} AS f FROM events WHERE id = ? AND status != 'draft'`).bind(id).first<any>();
  const obj = e?.f && env.FILES && await env.FILES.get(e.f);
  if (!obj) throw new HttpError(404, 'Not found');
  return new Response(obj.body, { headers: { 'content-type': INLINE_SAFE.test(obj.httpMetadata?.contentType || '') ? obj.httpMetadata!.contentType! : 'application/octet-stream', 'content-security-policy': "default-src 'none'; sandbox", etag: `"${e.f}"`, 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff' } });
}

/** Listed, open events for the public site's events section (cached with the public front page). */
export async function publicEvents(env: Env) {
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(`SELECT id, title, starts_at, timezone, mode, category, CASE WHEN banner_file IS NULL THEN '' ELSE '/api/public/event/' || id || '/banner' END AS banner_url, CASE WHEN show_address = 1 THEN venue ELSE '' END AS venue FROM events
    WHERE status = 'published' AND listed = 1 AND privacy IN ('public','public_invite') AND (starts_at IS NULL OR substr(starts_at, 1, 10) >= ?) ORDER BY starts_at IS NULL, starts_at LIMIT 24`).bind(today).all();
  return results;
}

on('GET', '/api/portal/registrations', async ({ env, user }) => {
  const { results } = await env.DB.prepare(`SELECT r.id, r.status, CASE WHEN r.status IN ('confirmed','checked_in') THEN r.code ELSE '' END AS code, r.amount, r.created_at, r.event_id, e.title, e.starts_at,
    CASE WHEN e.show_address = 1 OR r.status IN ('confirmed','checked_in') THEN e.venue ELSE '' END AS venue, t.name AS ticket
    FROM registrations r JOIN events e ON e.id = r.event_id JOIN ticket_types t ON t.id = r.ticket_type_id WHERE r.user_id = ? AND r.status != 'cancelled' ORDER BY e.starts_at DESC`).bind(user.id).all();
  return json({ registrations: results });
});

export async function razorpay(env: Env, method: string, path: string, payload?: unknown) {
  const res = await fetch(`https://api.razorpay.com${path}`, {
    method, headers: { authorization: `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`, ...(payload ? { 'content-type': 'application/json' } : {}) },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) { console.error('razorpay', res.status, data?.error?.code); throw new HttpError(502, 'The payment service did not respond. Please try again.'); }
  return data;
}

/** Razorpay sends the buyer back here. The order is completed only if Razorpay itself says the link is paid in full. */
export async function paymentReturn(env: Env, req: Request) {
  const u = new URL(req.url);
  const linkId = str(u.searchParams.get('razorpay_payment_link_id'), 60);
  const o = linkId && await env.DB.prepare('SELECT * FROM orders WHERE payment_ref = ?').bind(linkId).first<any>();
  if (!o || !paymentsReady(env)) return Response.redirect(`${env.APP_ORIGIN}/portal?payment=unknown`, 302);
  const link = await razorpay(env, 'GET', `/v1/payment_links/${encodeURIComponent(linkId)}`);
  const paid = link.status === 'paid' && link.reference_id === o.id && Number(link.amount_paid) >= o.total;
  if (paid && (o.status === 'pending' || o.status === 'incomplete')) {
    const paymentId = str(link.payments?.[0]?.payment_id || u.searchParams.get('razorpay_payment_id'), 60);
    const res = await env.DB.prepare("UPDATE orders SET status = 'completed', payment_id = ?, completed_at = ? WHERE id = ? AND status IN ('pending','incomplete')").bind(paymentId, now(), o.id).run();
    if (res.meta.changes) {
      await env.DB.prepare("UPDATE registrations SET status = 'confirmed', payment_id = ? WHERE order_id = ? AND status = 'pending'").bind(paymentId, o.id).run();
      await audit(env, req, o.user_id, 'event.paid', o.event_id, { amount: o.total, order: o.number });
      await logActivity(env, o.event_id, o.user_id, 'Order paid online', `${o.number}, ${o.total / 100} rupees`);
      await sendTickets(env, o.id);
    }
  }
  return Response.redirect(`${env.APP_ORIGIN}/e/${o.event_id}?payment=${paid ? 'ok' : 'pending'}`, 302);
}
