import { INLINE_SAFE } from './filecheck';
import { requireRead } from './privacy';
import { requireAdmin, requireStaff, User } from './access';
import { notifyUsers } from './comms';
import { eventTeam, loadEvent, logActivity, nowIn, requireEventAdmin, requireEventAdminOf } from './events';
import { outboundMail, sendTransactional } from './mail';
import { on, str } from './router';
import { body, EMAIL_RE, Env, hmac, HttpError, json, now, randomToken, safeEqual, uid } from './util';

// Event agenda and participants (feature repository: events.agenda, venues, people, capacity, checkin, feedback, cfp, badges,
// messages, public-site, participant). Times are wall-clock YYYY-MM-DDTHH:MM in the event's own zone, as the event's are.

const WHEN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const KINDS = ['speaker', 'moderator', 'sponsor', 'exhibitor', 'partner', 'artist'];
// Eight sponsor levels, each named by the organiser and drawn at one of four logo sizes on the public page (S:9.3.1, S:9.3.4).
const SIZES = ['s', 'm', 'l', 'xl'];
const STANDARD_LEVELS: [string, string][] = [['Platinum', 'xl'], ['Gold', 'l'], ['Silver', 'm'], ['Bronze', 'm'], ['Supporting', 's'], ['Community', 's'], ['Media', 's'], ['In kind', 's']];
export function sponsorLevels(raw: unknown) {
  let list: any[] = [];
  try { list = Array.isArray(raw) ? raw : JSON.parse(String(raw || '[]')); } catch { list = []; }
  return STANDARD_LEVELS.map(([name, size], i) => ({ name: str(list[i]?.name, 40) || name, size: SIZES.includes(list[i]?.size) ? list[i].size : size }));
}
const VIEWS = ['simple', 'expanded', 'grid', 'venue'];
/** The organiser's wording for the three place labels (S:16.6.3); blanks keep the standard words. */
export function placeLabels(raw: unknown) {
  let o: any = {};
  try { o = typeof raw === 'object' && raw ? raw : JSON.parse(String(raw || '{}')); } catch { o = {}; }
  return { limited: str(o.limited, 30) || 'Limited', filling: str(o.filling, 30) || 'Filling', full: str(o.full, 30) || 'Full' };
}
const SPEAKING = ['speaker', 'moderator', 'artist'];
/** Minutes added to a YYYY-MM-DDTHH:MM wall-clock time, kept in the same form. */
const plusMinutes = (t: string, m: number) => new Date(Date.parse(t + ':00Z') + m * 60_000).toISOString().slice(0, 16);
const httpsOrEmpty = (v: string) => { if (v && !/^https:\/\/\S+$/i.test(v)) throw new HttpError(400, 'Links must start with https://'); return v; };

async function loadSession(env: Env, id: string) {
  const s = await env.DB.prepare('SELECT * FROM event_sessions WHERE id = ?').bind(id).first<any>();
  if (!s) throw new HttpError(404, 'Session not found');
  return s;
}

/** Room and speaker clashes among the event's live sessions: two sessions overlap when one starts before the other ends. */
async function clashes(env: Env, eventId: string, s: { id?: string; starts_at: string; ends_at: string; venue_id: string | null }, people: string[]) {
  const { results } = await env.DB.prepare(`SELECT x.id, x.title, x.venue_id, (SELECT group_concat(person_id) FROM session_people p WHERE p.session_id = x.id) AS people
    FROM event_sessions x WHERE x.event_id = ? AND x.status != 'cancelled' AND x.id != ? AND x.starts_at < ? AND x.ends_at > ?`).bind(eventId, s.id ?? '', s.ends_at, s.starts_at).all<any>();
  const out: string[] = [];
  for (const x of results) {
    if (s.venue_id && x.venue_id === s.venue_id) out.push(`the room is booked for ${x.title}`);
    const shared = people.filter(p => String(x.people || '').split(',').includes(p));
    if (shared.length) out.push(`a speaker is in ${x.title}`);
  }
  return out;
}

/** Every clash in the agenda, for the organisers' conflict list. */
async function allConflicts(env: Env, eventId: string) {
  const { results } = await env.DB.prepare(`SELECT a.id AS a, b.id AS b, a.title AS a_title, b.title AS b_title, CASE WHEN a.venue_id IS NOT NULL AND a.venue_id = b.venue_id THEN 'room' ELSE 'speaker' END AS kind
    FROM event_sessions a JOIN event_sessions b ON b.event_id = a.event_id AND a.id < b.id AND a.starts_at < b.ends_at AND b.starts_at < a.ends_at AND b.status != 'cancelled'
    WHERE a.event_id = ? AND a.status != 'cancelled' AND ((a.venue_id IS NOT NULL AND a.venue_id = b.venue_id)
      OR EXISTS (SELECT 1 FROM session_people pa JOIN session_people pb ON pb.person_id = pa.person_id WHERE pa.session_id = a.id AND pb.session_id = b.id)) LIMIT 200`).bind(eventId).all();
  return results;
}

function cleanSession(b: any, old: any = {}) {
  const pick = (k: string, max: number) => k in b ? str(b[k], max) : old[k] ?? '';
  const s = {
    title: pick('title', 200), description: pick('description', 8000), starts_at: pick('starts_at', 16), ends_at: pick('ends_at', 16),
    venue_id: ('venue_id' in b ? str(b.venue_id, 40) : old.venue_id) || null, type: pick('type', 60), track: pick('track', 60),
    capacity: 'capacity' in b ? (Number(b.capacity) > 0 ? Math.floor(Number(b.capacity)) : null) : old.capacity ?? null,
    rsvp: 'rsvp' in b ? (b.rsvp ? 1 : 0) : old.rsvp ?? 0, status: ['draft', 'published', 'cancelled'].includes(b.status) ? b.status : old.status || 'published',
  };
  if (!s.title) throw new HttpError(400, 'Give the session a title');
  if (!WHEN.test(s.starts_at) || !WHEN.test(s.ends_at)) throw new HttpError(400, 'Set the start and end time');
  if (s.ends_at <= s.starts_at) throw new HttpError(400, 'A session must end after it starts');
  return s;
}

async function saveSession(env: Env, req: Request, user: User, eventId: string, id: string | null, b: any) {
  const e = await loadEvent(env, eventId);
  if (e.schedule_frozen) throw new HttpError(409, 'The schedule is frozen. Unfreeze it under Agenda to make changes.');
  const old = id ? await loadSession(env, id) : {};
  const s = cleanSession(b, old);
  if (s.venue_id && !await env.DB.prepare('SELECT 1 FROM event_venues WHERE id = ? AND event_id = ?').bind(s.venue_id, eventId).first()) throw new HttpError(400, 'Choose a room of this event');
  const people: string[] = Array.isArray(b.people) ? [...new Set(b.people.map((x: unknown) => str(x, 40)))].slice(0, 30) as string[]
    : id ? (await env.DB.prepare('SELECT person_id FROM session_people WHERE session_id = ?').bind(id).all<any>()).results.map(r => r.person_id) : [];
  if (people.length) {
    const { results } = await env.DB.prepare(`SELECT id FROM event_people WHERE event_id = ? AND id IN (SELECT value FROM json_each(?))`).bind(eventId, JSON.stringify(people)).all<any>();
    if (results.length !== people.length) throw new HttpError(400, 'A chosen speaker is not part of this event');
  }
  if (!e.allow_overlap && s.status !== 'cancelled') {
    const c = await clashes(env, eventId, { id: id ?? undefined, ...s }, people);
    if (c.length) throw new HttpError(409, `This time clashes: ${[...new Set(c)].join('; ')}. Allow overlaps under Agenda settings to save anyway.`);
  }
  const sid = id ?? uid(), t = now();
  await env.DB.batch([
    id ? env.DB.prepare('UPDATE event_sessions SET title=?, description=?, starts_at=?, ends_at=?, venue_id=?, type=?, track=?, capacity=?, rsvp=?, status=?, updated_at=? WHERE id=?')
      .bind(s.title, s.description, s.starts_at, s.ends_at, s.venue_id, s.type, s.track, s.capacity, s.rsvp, s.status, t, sid)
      : env.DB.prepare('INSERT INTO event_sessions (id,event_id,title,description,starts_at,ends_at,venue_id,type,track,capacity,rsvp,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(sid, eventId, s.title, s.description, s.starts_at, s.ends_at, s.venue_id, s.type, s.track, s.capacity, s.rsvp, s.status, t, t),
    env.DB.prepare('DELETE FROM session_people WHERE session_id = ?').bind(sid),
    ...people.map(p => env.DB.prepare('INSERT INTO session_people (session_id, person_id) VALUES (?, ?)').bind(sid, p)),
  ]);
  if (id && s.status === 'cancelled' && old.status !== 'cancelled') {
    const { results } = await env.DB.prepare("SELECT user_id FROM event_session_attendees WHERE session_id = ? AND user_id NOT LIKE 'reg:%'").bind(sid).all<any>();
    await notifyUsers(env, results.map(r => r.user_id), { kind: 'events', title: `${s.title} is cancelled`, body: e.title, link: `/e/${eventId}#schedule` });
  }
  if (id && s.capacity !== old.capacity) await promote(env, sid);
  await logActivity(env, eventId, user.id, id ? (s.status === 'cancelled' && old.status !== 'cancelled' ? 'Cancelled a session' : 'Changed a session') : 'Added a session', s.title);
  return json({ ok: true, id: sid });
}

/** The session's own limit, else its room's; null when neither is set. */
async function limitOf(env: Env, s: any) {
  if (s.capacity != null) return s.capacity as number;
  if (!s.venue_id) return null;
  const v = await env.DB.prepare('SELECT capacity FROM event_venues WHERE id = ?').bind(s.venue_id).first<any>();
  return v?.capacity ?? null;
}

/** Moves people from the waitlist into free places, first come first served, and tells them. */
export async function promote(env: Env, sessionId: string) {
  const s = await loadSession(env, sessionId), cap = await limitOf(env, s);
  const taken = (await env.DB.prepare("SELECT COUNT(*) AS n FROM event_session_attendees WHERE session_id = ? AND status IN ('going','checked_in')").bind(sessionId).first<any>()).n;
  const free = cap == null ? 1000 : cap - taken;
  if (free <= 0) return;
  const { results } = await env.DB.prepare("SELECT user_id FROM event_session_attendees WHERE session_id = ? AND status = 'waitlist' ORDER BY at LIMIT ?").bind(sessionId, free).all<any>();
  if (!results.length) return;
  await env.DB.batch(results.map(r => env.DB.prepare("UPDATE event_session_attendees SET status = 'going' WHERE session_id = ? AND user_id = ? AND status = 'waitlist'").bind(sessionId, r.user_id)));
  await notifyUsers(env, results.map(r => r.user_id), { kind: 'events', title: `A place opened for you in ${s.title}`, body: `${s.starts_at.replace('T', ' ')}`, link: `/e/${s.event_id}#schedule` });
}

// ---------------------------------------------------------------------------------------------- organisers

on('GET', '/api/events/:id/agenda', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const [sessions, venues, people, conflicts] = await Promise.all([
    env.DB.prepare(`SELECT s.*, (SELECT group_concat(person_id) FROM session_people p WHERE p.session_id = s.id) AS people,
      (SELECT COUNT(*) FROM event_session_attendees a WHERE a.session_id = s.id AND a.status IN ('going','checked_in')) AS going,
      (SELECT COUNT(*) FROM event_session_attendees a WHERE a.session_id = s.id AND a.status = 'waitlist') AS waitlist,
      (SELECT COUNT(*) FROM event_session_attendees a WHERE a.session_id = s.id AND a.status = 'checked_in') AS checked_in,
      (SELECT ROUND(AVG(rating), 1) FROM session_feedback f WHERE f.session_id = s.id) AS rating,
      (SELECT COUNT(*) FROM session_feedback f WHERE f.session_id = s.id) AS ratings
      FROM event_sessions s WHERE s.event_id = ? ORDER BY s.starts_at, s.title`).bind(id).all(),
    env.DB.prepare('SELECT v.*, (SELECT COUNT(*) FROM event_sessions s WHERE s.venue_id = v.id AND s.status != \'cancelled\') AS sessions FROM event_venues v WHERE v.event_id = ? ORDER BY v.position, v.name').bind(id).all(),
    env.DB.prepare('SELECT p.*, (SELECT COUNT(*) FROM session_people sp WHERE sp.person_id = p.id) AS sessions FROM event_people p WHERE p.event_id = ? ORDER BY p.kind, p.position, p.name').bind(id).all(),
    allConflicts(env, id),
  ]);
  return json({ sessions: sessions.results.map((s: any) => ({ ...s, people: s.people ? String(s.people).split(',') : [] })), venues: venues.results, people: people.results, conflicts });
});

on('POST', '/api/events/:id/sessions', async ({ env, req, user, params: [id] }) => { await requireEventAdmin(env, user, id); return saveSession(env, req, user, id, null, await body(req)); });
on('PATCH', '/api/sessions/:id', async ({ env, req, user, params: [id] }) => { await requireEventAdminOf(env, user, 'event_sessions', id); const s = await loadSession(env, id); return saveSession(env, req, user, s.event_id, id, await body(req)); });
on('DELETE', '/api/sessions/:id', async ({ env, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'event_sessions', id);
  const s = await loadSession(env, id), e = await loadEvent(env, s.event_id);
  if (e.schedule_frozen) throw new HttpError(409, 'The schedule is frozen');
  if ((await env.DB.prepare('SELECT COUNT(*) AS n FROM event_session_attendees WHERE session_id = ?').bind(id).first<any>()).n) throw new HttpError(409, 'People have reserved places. Cancel the session instead, so they are told.');
  await env.DB.prepare('DELETE FROM event_sessions WHERE id = ?').bind(id).run();
  await logActivity(env, s.event_id, user.id, 'Deleted a session', s.title);
  return json({ ok: true });
});

on('PATCH', '/api/events/:id/agenda-settings', async ({ env, req, user, params: [id] }) => {
  await requireEventAdmin(env, user, id);
  const b = await body(req), e = await loadEvent(env, id);
  const v = {
    schedule_public: 'schedule_public' in b ? (b.schedule_public ? 1 : 0) : e.schedule_public, allow_overlap: 'allow_overlap' in b ? (b.allow_overlap ? 1 : 0) : e.allow_overlap,
    schedule_frozen: 'schedule_frozen' in b ? (b.schedule_frozen ? 1 : 0) : e.schedule_frozen, cfp_open: 'cfp_open' in b ? (b.cfp_open ? 1 : 0) : e.cfp_open,
    cfp_deadline: 'cfp_deadline' in b ? (/^\d{4}-\d{2}-\d{2}$/.test(b.cfp_deadline || '') ? b.cfp_deadline : null) : e.cfp_deadline,
    cfp_guidelines: 'cfp_guidelines' in b ? str(b.cfp_guidelines, 4000) : e.cfp_guidelines, feedback_open: 'feedback_open' in b ? (b.feedback_open ? 1 : 0) : e.feedback_open,
    badge_layout: 'badge_layout' in b ? JSON.stringify(badgeDesign(b.badge_layout)) : e.badge_layout,
    waitlist_message: 'waitlist_message' in b ? str(b.waitlist_message, 500) : e.waitlist_message,
    schedule_view: 'schedule_view' in b ? (VIEWS.includes(b.schedule_view) ? b.schedule_view : 'simple') : e.schedule_view,
    self_checkin: 'self_checkin' in b ? (b.self_checkin ? 1 : 0) : e.self_checkin,
    sponsor_levels: 'sponsor_levels' in b ? JSON.stringify(sponsorLevels(b.sponsor_levels)) : e.sponsor_levels,
    place_labels: 'place_labels' in b ? JSON.stringify(placeLabels(b.place_labels)) : e.place_labels,
  };
  await env.DB.prepare('UPDATE events SET schedule_public=?, allow_overlap=?, schedule_frozen=?, cfp_open=?, cfp_deadline=?, cfp_guidelines=?, feedback_open=?, badge_layout=?, waitlist_message=?, schedule_view=?, self_checkin=?, sponsor_levels=?, place_labels=?, updated_at=? WHERE id=?')
    .bind(v.schedule_public, v.allow_overlap, v.schedule_frozen, v.cfp_open, v.cfp_deadline, v.cfp_guidelines, v.feedback_open, v.badge_layout, v.waitlist_message, v.schedule_view, v.self_checkin, v.sponsor_levels, v.place_labels, now(), id).run();
  await logActivity(env, id, user.id, 'Changed agenda settings', Object.keys(b).join(', ').replace(/_/g, ' '));
  return json({ ok: true });
});

// Rooms
const cleanVenue = (b: any) => {
  const v = { name: str(b.name, 120), address: str(b.address, 300), capacity: Number(b.capacity) > 0 ? Math.floor(Number(b.capacity)) : null, position: Math.floor(Number(b.position) || 0) };
  if (!v.name) throw new HttpError(400, 'Name the room');
  return v;
};
on('POST', '/api/events/:id/venues', async ({ env, req, user, params: [id] }) => {
  await requireEventAdmin(env, user, id);
  await loadEvent(env, id);
  const v = cleanVenue(await body(req)), vid = uid();
  await env.DB.prepare('INSERT INTO event_venues (id,event_id,name,address,capacity,position) VALUES (?,?,?,?,?,?)').bind(vid, id, v.name, v.address, v.capacity, v.position).run();
  await logActivity(env, id, user.id, 'Added a room', v.name);
  return json({ ok: true, id: vid });
});
on('PATCH', '/api/venues/:id', async ({ env, req, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'event_venues', id);
  const old = await env.DB.prepare('SELECT * FROM event_venues WHERE id = ?').bind(id).first<any>();
  if (!old) throw new HttpError(404, 'Room not found');
  const v = cleanVenue({ ...old, ...(await body(req)) });
  await env.DB.prepare('UPDATE event_venues SET name=?, address=?, capacity=?, position=? WHERE id=?').bind(v.name, v.address, v.capacity, v.position, id).run();
  if (v.capacity !== old.capacity) for (const s of (await env.DB.prepare('SELECT id FROM event_sessions WHERE venue_id = ? AND capacity IS NULL').bind(id).all<any>()).results) await promote(env, s.id);
  await logActivity(env, old.event_id, user.id, 'Changed a room', v.name);
  return json({ ok: true });
});
on('DELETE', '/api/venues/:id', async ({ env, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'event_venues', id);
  const v = await env.DB.prepare('SELECT * FROM event_venues WHERE id = ?').bind(id).first<any>();
  if (!v) throw new HttpError(404, 'Room not found');
  if (await env.DB.prepare("SELECT 1 FROM event_sessions WHERE venue_id = ? AND status != 'cancelled'").bind(id).first()) throw new HttpError(409, 'Sessions use this room. Move them first.');
  await env.DB.prepare('DELETE FROM event_venues WHERE id = ?').bind(id).run();
  await logActivity(env, v.event_id, user.id, 'Deleted a room', v.name);
  return json({ ok: true });
});

// Speakers, sponsors, exhibitors and other people of the event
const cleanPerson = (b: any) => {
  const p = {
    kind: KINDS.includes(b.kind) ? b.kind : 'speaker', name: str(b.name, 120), title: str(b.title, 120), company: str(b.company, 200), bio: str(b.bio, 4000),
    email: str(b.email, 200).toLowerCase(), url: httpsOrEmpty(str(b.url, 500)), photo_file: str(b.photo_file, 60) || null, booth: str(b.booth, 40), public: b.public === false || b.public === 0 ? 0 : 1,
    position: Math.floor(Number(b.position) || 0),
    // Only speaking roles can be featured, and only sponsors have a level.
    featured: SPEAKING.includes(b.kind) && (b.featured === true || b.featured === 1) ? 1 : 0,
    level: b.kind === 'sponsor' && Number(b.level) >= 1 && Number(b.level) <= 8 ? Math.floor(Number(b.level)) : null,
  };
  if (!p.name) throw new HttpError(400, 'Enter the name');
  if (p.email && !EMAIL_RE.test(p.email)) throw new HttpError(400, 'Enter a valid email address');
  return p;
};
on('POST', '/api/events/:id/people', async ({ env, req, user, params: [id] }) => {
  await requireEventAdmin(env, user, id);
  await loadEvent(env, id);
  const p = cleanPerson(await body(req)), pid = uid();
  await env.DB.prepare('INSERT INTO event_people (id,event_id,kind,name,title,company,bio,email,url,photo_file,booth,public,position,featured,level,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(pid, id, p.kind, p.name, p.title, p.company, p.bio, p.email, p.url, p.photo_file, p.booth, p.public, p.position, p.featured, p.level, now()).run();
  await logActivity(env, id, user.id, `Added a ${p.kind}`, p.name);
  return json({ ok: true, id: pid });
});
on('PATCH', '/api/event-people/:id', async ({ env, req, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'event_people', id);
  const old = await env.DB.prepare('SELECT * FROM event_people WHERE id = ?').bind(id).first<any>();
  if (!old) throw new HttpError(404, 'Not found');
  const p = cleanPerson({ ...old, ...(await body(req)) });
  await env.DB.prepare('UPDATE event_people SET kind=?, name=?, title=?, company=?, bio=?, email=?, url=?, photo_file=?, booth=?, public=?, position=?, featured=?, level=? WHERE id=?')
    .bind(p.kind, p.name, p.title, p.company, p.bio, p.email, p.url, p.photo_file, p.booth, p.public, p.position, p.featured, p.level, id).run();
  await logActivity(env, old.event_id, user.id, `Changed a ${p.kind}`, p.name);
  return json({ ok: true });
});
on('DELETE', '/api/event-people/:id', async ({ env, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'event_people', id);
  const p = await env.DB.prepare('SELECT * FROM event_people WHERE id = ?').bind(id).first<any>();
  if (!p) throw new HttpError(404, 'Not found');
  await env.DB.prepare('DELETE FROM event_people WHERE id = ?').bind(id).run();
  await logActivity(env, p.event_id, user.id, `Removed a ${p.kind}`, p.name);
  return json({ ok: true });
});

/** Moves the chosen sponsors to another level in one step (S:9.3.3). */
on('POST', '/api/events/:id/people/level', async ({ env, req, user, params: [id] }) => {
  await requireEventAdmin(env, user, id);
  const b = await body(req), level = Math.floor(Number(b.level));
  const ids: string[] = Array.isArray(b.ids) ? b.ids.slice(0, 500).map((x: unknown) => str(x, 40)).filter(Boolean) : [];
  if (!ids.length) throw new HttpError(400, 'Choose the sponsors to move');
  if (!(level >= 1 && level <= 8)) throw new HttpError(400, 'Choose a level from 1 to 8');
  const res = await env.DB.prepare("UPDATE event_people SET level = ? WHERE event_id = ? AND kind = 'sponsor' AND id IN (SELECT value FROM json_each(?))").bind(level, id, JSON.stringify(ids)).run();
  const name = sponsorLevels((await loadEvent(env, id)).sponsor_levels)[level - 1].name;
  await logActivity(env, id, user.id, 'Moved sponsors to another level', `${res.meta.changes} to ${name}`);
  return json({ ok: true, moved: res.meta.changes });
});

// Session attendance: the list, and check-in at the door of the room by ticket code.
on('GET', '/api/sessions/:id/attendees', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const s = await loadSession(env, id);
  const { results } = await env.DB.prepare(`SELECT a.status, a.at, a.checked_in_at, COALESCE(u.name, r.name) AS name, COALESCE(u.email, r.email) AS email FROM event_session_attendees a
    LEFT JOIN users u ON u.id = a.user_id LEFT JOIN registrations r ON a.user_id = 'reg:' || r.id WHERE a.session_id = ? ORDER BY a.status = 'waitlist', a.at`).bind(id).all();
  return json({ session: s, attendees: results });
});

on('POST', '/api/sessions/:id/checkin', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const s = await loadSession(env, id), c = str((await body(req)).code, 12).toUpperCase();
  const r = await env.DB.prepare("SELECT * FROM registrations WHERE event_id = ? AND code = ? AND status IN ('confirmed','checked_in')").bind(s.event_id, c).first<any>();
  if (!r) throw new HttpError(404, 'No valid ticket for this event has that code');
  const key = r.user_id ?? 'reg:' + r.id, t = now();
  const cur = await env.DB.prepare('SELECT status FROM event_session_attendees WHERE session_id = ? AND user_id = ?').bind(id, key).first<any>();
  if (cur?.status === 'checked_in') return json({ ok: true, already: true, name: r.name, organization: r.organization });
  if (s.rsvp && cur?.status !== 'going') {
    const cap = await limitOf(env, s), taken = (await env.DB.prepare("SELECT COUNT(*) AS n FROM event_session_attendees WHERE session_id = ? AND status IN ('going','checked_in')").bind(id).first<any>()).n;
    if (cap != null && taken >= cap) throw new HttpError(409, `${r.name} has no reserved place and the session is full`);
  }
  await env.DB.batch([
    env.DB.prepare("INSERT INTO event_session_attendees (session_id,user_id,status,at,checked_in_at) VALUES (?,?,'checked_in',?,?) ON CONFLICT(session_id,user_id) DO UPDATE SET status='checked_in', checked_in_at=excluded.checked_in_at").bind(id, key, t, t),
    // Entering a session also counts as arriving at the event.
    env.DB.prepare("UPDATE registrations SET status = 'checked_in', checked_in_at = COALESCE(checked_in_at, ?) WHERE id = ? AND status = 'confirmed'").bind(t, r.id),
  ]);
  return json({ ok: true, name: r.name, organization: r.organization });
});

// Proposals (call for proposals): reviewers score 1 to 5; organisers accept, waitlist or decline.
on('GET', '/api/events/:id/proposals', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`SELECT p.*, (SELECT ROUND(AVG(score), 1) FROM proposal_scores s WHERE s.proposal_id = p.id) AS score,
    (SELECT COUNT(*) FROM proposal_scores s WHERE s.proposal_id = p.id) AS reviews, (SELECT score FROM proposal_scores s WHERE s.proposal_id = p.id AND s.user_id = ?) AS my_score,
    (SELECT note FROM proposal_scores s WHERE s.proposal_id = p.id AND s.user_id = ?) AS my_note FROM event_proposals p WHERE p.event_id = ? AND p.status != 'withdrawn' ORDER BY p.created_at DESC`).bind(user.id, user.id, id).all();
  return json({ proposals: results });
});
on('POST', '/api/proposals/:id/score', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const b = await body(req), score = Math.floor(Number(b.score));
  if (!(score >= 1 && score <= 5)) throw new HttpError(400, 'Score from 1 to 5');
  const p = await env.DB.prepare('SELECT event_id FROM event_proposals WHERE id = ?').bind(id).first<any>();
  if (!p) throw new HttpError(404, 'Proposal not found');
  await env.DB.prepare('INSERT INTO proposal_scores (proposal_id,user_id,score,note,at) VALUES (?,?,?,?,?) ON CONFLICT(proposal_id,user_id) DO UPDATE SET score=excluded.score, note=excluded.note, at=excluded.at')
    .bind(id, user.id, score, str(b.note, 1000), now()).run();
  return json({ ok: true });
});
on('POST', '/api/proposals/:id/decide', async ({ env, req, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'event_proposals', id);
  const p = await env.DB.prepare('SELECT * FROM event_proposals WHERE id = ?').bind(id).first<any>();
  if (!p) throw new HttpError(404, 'Proposal not found');
  const b = await body(req), status = b.status;
  if (!['accepted', 'waitlisted', 'declined'].includes(status)) throw new HttpError(400, 'Unknown decision');
  if (p.status === 'withdrawn') throw new HttpError(409, 'The speaker withdrew this proposal');
  const e = await loadEvent(env, p.event_id);
  let sessionId = p.session_id as string | null;
  if (status === 'accepted' && !sessionId) {
    // The speaker joins the event's people, and a draft session holds the talk until the organisers place it.
    let person = await env.DB.prepare("SELECT id FROM event_people WHERE event_id = ? AND kind = 'speaker' AND email = ?").bind(p.event_id, p.speaker_email).first<any>();
    if (!person) {
      person = { id: uid() };
      await env.DB.prepare("INSERT INTO event_people (id,event_id,kind,name,title,company,bio,email,public,created_at) VALUES (?,?,'speaker',?,?,?,?,?,1,?)")
        .bind(person.id, p.event_id, p.speaker_name, '', p.company, p.speaker_bio, p.speaker_email, now()).run();
    }
    const start = e.starts_at && WHEN.test(e.starts_at) ? e.starts_at : `${nowIn(e.timezone).slice(0, 10)}T09:00`;
    const end = new Date(Date.parse(start + ':00Z') + 30 * 60_000).toISOString().slice(0, 16);
    sessionId = uid();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO event_sessions (id,event_id,title,description,starts_at,ends_at,type,track,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,'draft',?,?)")
        .bind(sessionId, p.event_id, p.title, p.abstract, start, end, p.format, p.track, now(), now()),
      env.DB.prepare('INSERT INTO session_people (session_id, person_id) VALUES (?, ?)').bind(sessionId, person.id),
    ]);
  }
  await env.DB.prepare('UPDATE event_proposals SET status = ?, session_id = ?, decided_at = ?, decided_by = ? WHERE id = ?').bind(status, sessionId, now(), user.id, id).run();
  const word = status === 'accepted' ? 'accepted' : status === 'waitlisted' ? 'on the waitlist' : 'not selected this time';
  await notifyUsers(env, [p.user_id], { kind: 'events', title: `Your proposal for ${e.title} is ${word}`, body: p.title, link: `/e/${e.id}#proposals` });
  if (b.notify !== false) await sendTransactional(env, p.speaker_email, `Your proposal for ${e.title}`, `Your proposal "${p.title}" is ${word}.${str(b.message, 2000) ? `\n\n${str(b.message, 2000)}` : ''}\n\n${env.APP_ORIGIN}/e/${e.id}`);
  await logActivity(env, p.event_id, user.id, `Proposal ${word}`, p.title);
  return json({ ok: true, session_id: sessionId });
});

on('GET', '/api/events/:id/feedback', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`SELECT f.rating, f.comment, f.at, s.id AS session_id, s.title FROM session_feedback f JOIN event_sessions s ON s.id = f.session_id
    WHERE s.event_id = ? ORDER BY f.at DESC LIMIT 2000`).bind(id).all();
  return json({ feedback: results });
});

// Badge design (Sched S:8.1, S:8.2): template, size, print medium, colour, who gets a badge, and what each side carries.
export const BADGE = {
  templates: ['classic', 'banner', 'stripe', 'minimal'], sizes: ['3x4', '4x3', '4x6', 'a6'], media: ['sheet', 'perforated', 'card'], themes: ['black', 'red', 'grey'],
};
const pick = <T extends string>(v: unknown, list: readonly T[], d: T): T => list.includes(v as T) ? v as T : d;
export function badgeDesign(raw: any) {
  const x = raw && typeof raw === 'object' ? raw : {}, f = x.front && typeof x.front === 'object' ? x.front : x, k = x.back && typeof x.back === 'object' ? x.back : {};
  const roles = (Array.isArray(x.roles) ? x.roles : []).filter((r: unknown) => typeof r === 'string' && /^(attendees|speakers|ticket:[0-9a-f-]{36})$/.test(r)).slice(0, 50);
  return {
    template: pick(x.template, BADGE.templates, 'classic'), size: pick(x.size, BADGE.sizes, '3x4'), medium: pick(x.medium, BADGE.media, 'sheet'), theme: pick(x.theme, BADGE.themes, 'black'),
    roles: [...new Set(roles)],
    // Older designs stored org, ticket and barcode at the top level; they read as the front.
    front: { org: f.org !== false, ticket: f.ticket !== false, event: f.event !== false, qr: !!f.qr, barcode: f.barcode !== false && !f.qr, banner: !!f.banner },
    back: { on: !!k.on, heading: str(k.heading, 80), text: str(k.text, 600), qr_event: !!k.qr_event, name: k.name !== false },
  };
}

on('GET', '/api/events/:id/badges', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const e = await loadEvent(env, id);
  const { results } = await env.DB.prepare(`SELECT r.id, r.name, r.organization, r.code, r.status, r.ticket_type_id, t.name AS ticket FROM registrations r JOIN ticket_types t ON t.id = r.ticket_type_id
    WHERE r.event_id = ? AND r.status IN ('confirmed','checked_in') ORDER BY r.name COLLATE NOCASE`).bind(id).all();
  const { results: people } = await env.DB.prepare("SELECT id, name, company AS organization, kind FROM event_people WHERE event_id = ? AND kind IN ('speaker','moderator','artist') ORDER BY name COLLATE NOCASE").bind(id).all();
  let saved: any = {}; try { saved = JSON.parse(e.badge_layout || '{}'); } catch { /* an unreadable design falls back to the defaults */ }
  return json({ attendees: results, people, layout: badgeDesign(saved), has_banner: !!e.banner_file });
});

// ---------------------------------------------------------------------------------------------- messages

const AUDIENCE = /^(confirmed|checked_in|not_checked_in|speakers|ticket:[0-9a-f-]{36}|session:[0-9a-f-]{36})$/;
/** The addresses a message goes to, one per person. */
async function audienceOf(env: Env, eventId: string, audience: string) {
  const [kind, ref] = audience.split(':');
  const q = kind === 'speakers' ? env.DB.prepare("SELECT DISTINCT lower(email) AS email, NULL AS user_id FROM event_people WHERE event_id = ? AND kind IN ('speaker','moderator') AND email != ''").bind(eventId)
    : kind === 'session' ? env.DB.prepare(`SELECT DISTINCT lower(COALESCE(u.email, r.email)) AS email, u.id AS user_id FROM event_session_attendees a LEFT JOIN users u ON u.id = a.user_id
        LEFT JOIN registrations r ON a.user_id = 'reg:' || r.id WHERE a.session_id = ? AND a.status IN ('going','checked_in')`).bind(ref)
    : env.DB.prepare(`SELECT lower(email) AS email, MAX(user_id) AS user_id FROM registrations WHERE event_id = ? AND ${kind === 'checked_in' ? "status = 'checked_in'" : kind === 'not_checked_in' ? "status = 'confirmed'"
        : kind === 'ticket' ? "status IN ('confirmed','checked_in') AND ticket_type_id = ?2" : "status IN ('confirmed','checked_in')"} GROUP BY lower(email)`).bind(...(kind === 'ticket' ? [eventId, ref] : [eventId]));
  return (await q.all<any>()).results.filter(r => r.email);
}

on('GET', '/api/events/:id/messages', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare('SELECT m.*, u.name AS author FROM event_messages m LEFT JOIN users u ON u.id = m.created_by WHERE m.event_id = ? ORDER BY m.send_at DESC').bind(id).all();
  return json({ messages: results });
});
on('POST', '/api/events/:id/messages', async ({ env, req, user, params: [id] }) => {
  await requireEventAdmin(env, user, id);
  if (!outboundMail(env)) throw new HttpError(409, 'Outgoing email is switched off, so messages cannot be sent or scheduled yet.');
  const e = await loadEvent(env, id), b = await body(req);
  const audience = str(b.audience, 60), subject = str(b.subject, 200), text = str(b.body, 8000);
  if (!AUDIENCE.test(audience)) throw new HttpError(400, 'Choose who receives it');
  if (!subject || !text) throw new HttpError(400, 'Write a subject and a message');
  const sendAt = b.send_at ? Date.parse(b.send_at) : Date.now();
  if (!Number.isFinite(sendAt) || sendAt < Date.now() - 60_000) throw new HttpError(400, 'Choose a time in the future, or send now');
  const to = await audienceOf(env, id, audience);
  if (!to.length) throw new HttpError(400, 'Nobody is in that audience yet');
  const mid = uid();
  await env.DB.prepare('INSERT INTO event_messages (id,event_id,audience,subject,body,send_at,recipients,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(mid, id, audience, subject, text, sendAt, to.length, user.id, now()).run();
  await logActivity(env, id, user.id, sendAt > Date.now() + 60_000 ? 'Scheduled a message' : 'Sent a message', `${subject} to ${to.length}`);
  if (sendAt <= Date.now() + 60_000) await deliverMessage(env, mid);
  return json({ ok: true, recipients: to.length, title: e.title });
});
on('DELETE', '/api/event-messages/:id', async ({ env, user, params: [id] }) => {
  await requireEventAdminOf(env, user, 'event_messages', id);
  const res = await env.DB.prepare("UPDATE event_messages SET status = 'cancelled' WHERE id = ? AND status = 'scheduled'").bind(id).run();
  if (!res.meta.changes) throw new HttpError(409, 'Only a scheduled message can be cancelled');
  return json({ ok: true });
});

// shortcut: one message goes out in one run (email plus in-app notice); past about 500 recipients move it to the announcements queue.
async function deliverMessage(env: Env, id: string) {
  const m = await env.DB.prepare("UPDATE event_messages SET status = 'sending' WHERE id = ? AND status = 'scheduled' RETURNING *").bind(id).first<any>();
  if (!m) return;
  const e = await loadEvent(env, m.event_id), to = (await audienceOf(env, m.event_id, m.audience)).slice(0, 500);
  let sent = 0;
  for (const r of to) if (await sendTransactional(env, r.email, m.subject, `${m.body}\n\n${e.title}: ${env.APP_ORIGIN}/e/${e.id}`)) sent++;
  await notifyUsers(env, to.map(r => r.user_id).filter(Boolean), { kind: 'events', title: m.subject, body: e.title, link: `/e/${e.id}` });
  await env.DB.prepare("UPDATE event_messages SET status = 'sent', sent = ?, recipients = ? WHERE id = ?").bind(sent, to.length, id).run();
}

/** The minute job: sends scheduled event messages that are due. One indexed read when nothing is due. */
export async function processEventMessages(env: Env) {
  if (!outboundMail(env)) return;
  const { results } = await env.DB.prepare("SELECT id FROM event_messages WHERE status = 'scheduled' AND send_at <= ? ORDER BY send_at LIMIT 3").bind(Date.now()).all<any>();
  for (const m of results) await deliverMessage(env, m.id).catch(err => console.error('event message failed', m.id, String(err?.message)));
}

// ---------------------------------------------------------------------------------------------- the public schedule

/** Published sessions with their rooms and people, the event's public people, and the signed-in person's places. */
export async function publicSchedule(env: Env, eventId: string, who: User | null) {
  const e = await loadEvent(env, eventId);
  const staff = !!who && who.role !== 'applicant';
  // Staff see a draft's schedule too, so the previews work before registrations open.
  if (e.status === 'draft' && !staff) throw new HttpError(404, 'Event not found');
  const [sessions, people, venues, mine] = await Promise.all([
    e.schedule_public || staff ? env.DB.prepare(`SELECT s.id, s.title, s.description, s.starts_at, s.ends_at, s.venue_id, s.type, s.track, s.rsvp, s.status, s.capacity,
      (SELECT group_concat(person_id) FROM session_people p WHERE p.session_id = s.id) AS people,
      (SELECT COUNT(*) FROM event_session_attendees a WHERE a.session_id = s.id AND a.status IN ('going','checked_in')) AS going,
      COALESCE(s.capacity, (SELECT capacity FROM event_venues v WHERE v.id = s.venue_id)) AS limit_
      FROM event_sessions s WHERE s.event_id = ? AND s.status IN ('published','cancelled') ORDER BY s.starts_at, s.title`).bind(eventId).all<any>() : Promise.resolve({ results: [] as any[] }),
    env.DB.prepare("SELECT id, kind, name, title, company, bio, url, booth, featured, level, CASE WHEN photo_file IS NULL THEN '' ELSE '/api/public/event/' || event_id || '/person/' || id END AS photo FROM event_people WHERE event_id = ? AND public = 1 ORDER BY kind, position, name").bind(eventId).all(),
    env.DB.prepare('SELECT id, name, address FROM event_venues WHERE event_id = ? ORDER BY position, name').bind(eventId).all(),
    who ? env.DB.prepare('SELECT a.session_id, a.status, (SELECT rating FROM session_feedback f WHERE f.session_id = a.session_id AND f.user_id = a.user_id) AS rated FROM event_session_attendees a JOIN event_sessions s ON s.id = a.session_id WHERE s.event_id = ? AND a.user_id = ?').bind(eventId, who.id).all()
      : Promise.resolve({ results: [] }),
  ]);
  const ticket = who ? !!(await env.DB.prepare("SELECT 1 FROM registrations WHERE event_id = ? AND (user_id = ? OR email = ?) AND status IN ('confirmed','checked_in')").bind(eventId, who.id, who.email).first()) : false;
  const proposals = who ? (await env.DB.prepare("SELECT id, title, status, created_at FROM event_proposals WHERE event_id = ? AND user_id = ? AND status != 'withdrawn' ORDER BY created_at DESC").bind(eventId, who.id).all()).results : [];
  const today = nowIn(e.timezone);
  return json({
    sessions: sessions.results.map(s => ({ ...s, people: s.people ? String(s.people).split(',') : [], left: s.limit_ == null ? null : Math.max(0, s.limit_ - s.going), limit: s.limit_, limit_: undefined, capacity: undefined })),
    view: VIEWS.includes(e.schedule_view) ? e.schedule_view : 'simple', waitlist_message: e.waitlist_message || '', sponsor_levels: sponsorLevels(e.sponsor_levels), self_checkin: !!e.self_checkin, place_labels: placeLabels(e.place_labels),
    people: people.results, venues: venues.results, mine: mine.results, has_ticket: ticket || staff, now: today, timezone: e.timezone, feedback_open: !!e.feedback_open,
    cfp: { open: !!e.cfp_open && (!e.cfp_deadline || e.cfp_deadline >= today.slice(0, 10)), deadline: e.cfp_deadline, guidelines: e.cfp_guidelines },
    proposals, ical: `/api/public/event/${eventId}/ical`,
    my_ical: who ? `/cal/${who.id}/${eventId}/${(await hmac(env.SESSION_SECRET || 'dev', `cal:${who.id}:${eventId}`)).slice(0, 32)}.ics` : '',
  });
}

export async function publicPersonPhoto(env: Env, eventId: string, personId: string) {
  const p = await env.DB.prepare("SELECT p.photo_file FROM event_people p JOIN events e ON e.id = p.event_id WHERE p.id = ? AND p.event_id = ? AND p.public = 1 AND e.status != 'draft'").bind(personId, eventId).first<any>();
  const obj = p?.photo_file && env.FILES && await env.FILES.get(p.photo_file);
  if (!obj) throw new HttpError(404, 'Not found');
  return new Response(obj.body, { headers: { 'content-type': INLINE_SAFE.test(obj.httpMetadata?.contentType || '') ? obj.httpMetadata!.contentType! : 'application/octet-stream', 'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff' } });
}

// iCalendar feeds (RFC 5545): the whole published agenda, or one person's own places through a signed link.
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsTime = (s: string) => s.replace(/[-:]/g, '') + '00';
function ics(e: any, sessions: any[], origin: string) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//onenasscom//events//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(e.title)}`, `X-WR-TIMEZONE:${e.timezone}`];
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  for (const s of sessions) lines.push('BEGIN:VEVENT', `UID:${s.id}@onenasscom`, `DTSTAMP:${stamp}`, `DTSTART;TZID=${e.timezone}:${icsTime(s.starts_at)}`, `DTEND;TZID=${e.timezone}:${icsTime(s.ends_at)}`,
    `SUMMARY:${esc(s.title)}`, ...(s.venue ? [`LOCATION:${esc(s.venue)}`] : []), ...(s.description ? [`DESCRIPTION:${esc(s.description.slice(0, 2000))}`] : []),
    `URL:${origin}/e/${e.id}`, ...(s.status === 'cancelled' ? ['STATUS:CANCELLED'] : []), 'END:VEVENT');
  lines.push('END:VCALENDAR');
  // Lines longer than 75 octets are folded (RFC 5545, 3.1).
  return lines.map(l => l.length > 74 ? l.match(/.{1,74}/g)!.join('\r\n ') : l).join('\r\n') + '\r\n';
}
const icsResponse = (text: string, name: string) => new Response(text, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `inline; filename="${name}.ics"`, 'cache-control': 'private, max-age=300' } });

export async function publicIcal(env: Env, eventId: string) {
  const e = await loadEvent(env, eventId);
  if (e.status === 'draft' || !e.schedule_public) throw new HttpError(404, 'Not found');
  const { results } = await env.DB.prepare("SELECT s.*, v.name AS venue FROM event_sessions s LEFT JOIN event_venues v ON v.id = s.venue_id WHERE s.event_id = ? AND s.status IN ('published','cancelled') ORDER BY s.starts_at").bind(eventId).all();
  return icsResponse(ics(e, results, env.APP_ORIGIN), 'agenda');
}

export async function personalIcal(env: Env, path: string) {
  const m = path.match(/^\/cal\/([\w-]{1,64})\/([0-9a-f-]{36})\/([0-9a-f]{32})\.ics$/);
  if (!m) throw new HttpError(404, 'Not found');
  const expect = (await hmac(env.SESSION_SECRET || 'dev', `cal:${m[1]}:${m[2]}`)).slice(0, 32);
  if (!safeEqual(expect, m[3])) throw new HttpError(404, 'Not found');
  const e = await loadEvent(env, m[2]);
  const { results } = await env.DB.prepare(`SELECT s.*, v.name AS venue FROM event_session_attendees a JOIN event_sessions s ON s.id = a.session_id LEFT JOIN event_venues v ON v.id = s.venue_id
    WHERE s.event_id = ? AND a.user_id = ? AND a.status IN ('going','checked_in') AND s.status IN ('published','cancelled') ORDER BY s.starts_at`).bind(m[2], m[1]).all();
  return icsResponse(ics(e, results, env.APP_ORIGIN), 'my-schedule');
}

// ---------------------------------------------------------------------------------------------- participants

/** Reserve a place in a session (or join its waitlist when full). Needs a confirmed ticket for the event. */
// Self check-in (S:12.1.3, S:11.12.1): each room has a code to scan at its door; an attendee with a ticket who scans it while a
// session is running there, or in the 15 minutes before it starts, is checked in to that session.
on('GET', '/api/events/:id/checkin-codes', async ({ env, req, user, params: [id] }) => {
  await requireEventAdmin(env, user, id);
  const e = await loadEvent(env, id), origin = env.APP_ORIGIN || new URL(req.url).origin;
  const venues = (await env.DB.prepare('SELECT id, name, address, checkin_key FROM event_venues WHERE event_id = ? ORDER BY position, name').bind(id).all<any>()).results;
  const missing = venues.filter(v => !v.checkin_key).map(v => ({ ...v, checkin_key: randomToken(12) }));
  if (missing.length) await env.DB.batch(missing.map(v => env.DB.prepare('UPDATE event_venues SET checkin_key = ? WHERE id = ? AND checkin_key IS NULL').bind(v.checkin_key, v.id)));
  const keys = new Map(missing.map(v => [v.id, v.checkin_key]));
  return json({ enabled: !!e.self_checkin, codes: venues.map(v => ({ venue_id: v.id, name: v.name, address: v.address, url: `${origin}/e/${id}/checkin?v=${v.id}&k=${keys.get(v.id) ?? v.checkin_key}` })) });
});

on('POST', '/api/portal/venues/:id/checkin', async ({ env, req, user, params: [id] }) => {
  const k = str((await body(req)).k, 64);
  const v = await env.DB.prepare('SELECT * FROM event_venues WHERE id = ?').bind(id).first<any>();
  if (!v || !v.checkin_key || !k || !safeEqual(v.checkin_key, k)) throw new HttpError(404, 'This check-in code is not valid. Ask a member of the event team.');
  const e = await loadEvent(env, v.event_id);
  if (!e.self_checkin) throw new HttpError(409, 'Self check-in is off for this event. Show your ticket at the door.');
  const r = await env.DB.prepare("SELECT * FROM registrations WHERE event_id = ? AND (user_id = ? OR email = ?) AND status IN ('confirmed','checked_in') ORDER BY created_at LIMIT 1").bind(e.id, user.id, user.email).first<any>();
  if (!r) throw new HttpError(403, 'You need a ticket for this event to check in');
  const t = nowIn(e.timezone);
  const s = await env.DB.prepare("SELECT * FROM event_sessions WHERE venue_id = ? AND status = 'published' AND starts_at <= ? AND ends_at > ? ORDER BY starts_at LIMIT 1").bind(id, plusMinutes(t, 15), t).first<any>();
  if (!s) throw new HttpError(409, `No session is running in ${v.name} right now`);
  const key = r.user_id ?? 'reg:' + r.id, at = now();
  const cur = await env.DB.prepare('SELECT status FROM event_session_attendees WHERE session_id = ? AND user_id = ?').bind(s.id, key).first<any>();
  if (cur?.status === 'checked_in') return json({ ok: true, already: true, session: s.title, starts_at: s.starts_at, room: v.name, event: e.title });
  if (s.rsvp && cur?.status !== 'going') {
    const cap = await limitOf(env, s), taken = (await env.DB.prepare("SELECT COUNT(*) AS n FROM event_session_attendees WHERE session_id = ? AND status IN ('going','checked_in')").bind(s.id).first<any>()).n;
    if (cap != null && taken >= cap) throw new HttpError(409, `${s.title} is full and you have no reserved place`);
  }
  await env.DB.batch([
    env.DB.prepare("INSERT INTO event_session_attendees (session_id,user_id,status,at,checked_in_at) VALUES (?,?,'checked_in',?,?) ON CONFLICT(session_id,user_id) DO UPDATE SET status='checked_in', checked_in_at=excluded.checked_in_at").bind(s.id, key, at, at),
    env.DB.prepare("UPDATE registrations SET status = 'checked_in', checked_in_at = COALESCE(checked_in_at, ?) WHERE id = ? AND status = 'confirmed'").bind(at, r.id),
  ]);
  return json({ ok: true, session: s.title, starts_at: s.starts_at, room: v.name, event: e.title });
});

on('POST', '/api/portal/sessions/:id/rsvp', async ({ env, user, params: [id] }) => {
  const s = await loadSession(env, id);
  if (s.status !== 'published') throw new HttpError(409, 'This session is not taking places');
  const e = await loadEvent(env, s.event_id);
  if (s.starts_at < nowIn(e.timezone)) throw new HttpError(409, 'This session has already started');
  if (user.role === 'applicant' && !await env.DB.prepare("SELECT 1 FROM registrations WHERE event_id = ? AND (user_id = ? OR email = ?) AND status IN ('confirmed','checked_in')").bind(s.event_id, user.id, user.email).first())
    throw new HttpError(403, 'Register for the event first, then reserve sessions');
  const cur = await env.DB.prepare('SELECT status FROM event_session_attendees WHERE session_id = ? AND user_id = ?').bind(id, user.id).first<any>();
  if (cur) return json({ ok: true, status: cur.status });
  const cap = await limitOf(env, s);
  const taken = (await env.DB.prepare("SELECT COUNT(*) AS n FROM event_session_attendees WHERE session_id = ? AND status IN ('going','checked_in')").bind(id).first<any>()).n;
  const status = cap != null && taken >= cap ? 'waitlist' : 'going';
  await env.DB.prepare('INSERT INTO event_session_attendees (session_id,user_id,status,at) VALUES (?,?,?,?)').bind(id, user.id, status, now()).run();
  // Re-count after writing: a place taken at the same moment sends this one to the waitlist instead of overfilling.
  if (status === 'going' && cap != null) {
    const after = (await env.DB.prepare("SELECT COUNT(*) AS n FROM event_session_attendees WHERE session_id = ? AND status IN ('going','checked_in')").bind(id).first<any>()).n;
    if (after > cap) { await env.DB.prepare("UPDATE event_session_attendees SET status = 'waitlist' WHERE session_id = ? AND user_id = ?").bind(id, user.id).run(); return json({ ok: true, status: 'waitlist' }); }
  }
  return json({ ok: true, status });
});

on('DELETE', '/api/portal/sessions/:id/rsvp', async ({ env, user, params: [id] }) => {
  const res = await env.DB.prepare("DELETE FROM event_session_attendees WHERE session_id = ? AND user_id = ? AND status != 'checked_in'").bind(id, user.id).run();
  if (res.meta.changes) await promote(env, id);
  return json({ ok: true });
});

on('POST', '/api/portal/sessions/:id/feedback', async ({ env, req, user, params: [id] }) => {
  const s = await loadSession(env, id), e = await loadEvent(env, s.event_id), b = await body(req);
  if (!e.feedback_open) throw new HttpError(409, 'Feedback is closed for this event');
  if (s.starts_at > nowIn(e.timezone)) throw new HttpError(409, 'Feedback opens once the session starts');
  const rating = Math.floor(Number(b.rating));
  if (!(rating >= 1 && rating <= 5)) throw new HttpError(400, 'Choose 1 to 5 stars');
  const went = await env.DB.prepare('SELECT 1 FROM event_session_attendees WHERE session_id = ? AND user_id = ?').bind(id, user.id).first()
    || await env.DB.prepare("SELECT 1 FROM registrations WHERE event_id = ? AND (user_id = ? OR email = ?) AND status IN ('confirmed','checked_in')").bind(s.event_id, user.id, user.email).first();
  if (!went) throw new HttpError(403, 'Only attendees can rate sessions');
  await env.DB.prepare('INSERT INTO session_feedback (session_id,user_id,rating,comment,at) VALUES (?,?,?,?,?) ON CONFLICT(session_id,user_id) DO UPDATE SET rating=excluded.rating, comment=excluded.comment, at=excluded.at')
    .bind(id, user.id, rating, str(b.comment, 2000), now()).run();
  return json({ ok: true });
});

on('POST', '/api/portal/events/:id/proposals', async ({ env, req, user, params: [id] }) => {
  const e = await loadEvent(env, id), b = await body(req);
  await requireRead(env, e, user, req);
  if (!e.cfp_open || (e.cfp_deadline && e.cfp_deadline < nowIn(e.timezone).slice(0, 10))) throw new HttpError(409, 'The call for proposals is closed');
  const p = { title: str(b.title, 200), abstract: str(b.abstract, 6000), format: str(b.format, 60), track: str(b.track, 60), name: str(b.speaker_name, 120) || user.name,
    email: (str(b.speaker_email, 200) || user.email).toLowerCase(), bio: str(b.speaker_bio, 3000), company: str(b.company, 200) };
  if (!p.title || !p.abstract) throw new HttpError(400, 'Give the proposal a title and an abstract');
  if (!EMAIL_RE.test(p.email)) throw new HttpError(400, 'Enter a valid speaker email');
  if ((await env.DB.prepare("SELECT COUNT(*) AS n FROM event_proposals WHERE event_id = ? AND user_id = ? AND status != 'withdrawn'").bind(id, user.id).first<any>()).n >= 10) throw new HttpError(429, 'Up to 10 proposals per person');
  await env.DB.prepare('INSERT INTO event_proposals (id,event_id,user_id,title,abstract,format,track,speaker_name,speaker_email,speaker_bio,company,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(uid(), id, user.id, p.title, p.abstract, p.format, p.track, p.name, p.email, p.bio, p.company, now()).run();
  await notifyUsers(env, await eventTeam(env, e.id), { kind: 'events', title: `New proposal for ${e.title}`, body: p.title, link: `/events/${id}?tab=proposals` });
  await logActivity(env, id, user.id, 'Proposal submitted', p.title);
  return json({ ok: true });
});
on('DELETE', '/api/portal/proposals/:id', async ({ env, user, params: [id] }) => {
  const res = await env.DB.prepare("UPDATE event_proposals SET status = 'withdrawn' WHERE id = ? AND user_id = ? AND status IN ('submitted','waitlisted')").bind(id, user.id).run();
  if (!res.meta.changes) throw new HttpError(409, 'Only a proposal still under review can be withdrawn');
  return json({ ok: true });
});
