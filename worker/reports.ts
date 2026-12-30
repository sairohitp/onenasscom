// Event reports page (Sched S:15.1, S:15.2): report cards in four groups, Print-Ready, Attendees, Schedule and Directory.
// The page asks for row counts only, so a card with nothing in it reads "No data yet"; a card's file is built on demand.
import { requireEventAdmin, logActivity, loadEvent } from './events';
import { on } from './router';
import { Env, HttpError, json } from './util';

const ATTENDING = "r.status IN ('confirmed','checked_in')";
const day = (ms: number | null) => ms ? new Date(ms + 330 * 60_000).toISOString().slice(0, 16).replace('T', ' ') : '';
type Table = { columns: string[]; rows: unknown[][] };

/** One COUNT per report, all in a single round trip. */
const COUNTS: Record<string, string> = {
  schedule: "SELECT COUNT(*) AS n FROM event_sessions WHERE event_id = ?1 AND status != 'draft'",
  badges: `SELECT (SELECT COUNT(*) FROM registrations r WHERE r.event_id = ?1 AND ${ATTENDING}) + (SELECT COUNT(*) FROM event_people WHERE event_id = ?1 AND kind IN ('speaker','moderator','artist')) AS n`,
  attendance: "SELECT COUNT(*) AS n FROM event_session_attendees a JOIN event_sessions s ON s.id = a.session_id WHERE s.event_id = ?1 AND a.status IN ('going','checked_in')",
  artist_schedules: "SELECT COUNT(*) AS n FROM session_people sp JOIN event_sessions s ON s.id = sp.session_id WHERE s.event_id = ?1 AND s.status != 'draft'",
  venue_signs: "SELECT COUNT(*) AS n FROM event_venues WHERE event_id = ?1",
  attendees: `SELECT COUNT(*) AS n FROM registrations r WHERE r.event_id = ?1 AND ${ATTENDING}`,
  session_feedback: "SELECT COUNT(*) AS n FROM session_feedback f JOIN event_sessions s ON s.id = f.session_id WHERE s.event_id = ?1",
  checkin: `SELECT COUNT(*) AS n FROM registrations r WHERE r.event_id = ?1 AND ${ATTENDING}`,
  empty_schedules: `SELECT COUNT(*) AS n FROM registrations r WHERE r.event_id = ?1 AND ${ATTENDING} AND NOT EXISTS (SELECT 1 FROM event_session_attendees a JOIN event_sessions s ON s.id = a.session_id
    WHERE s.event_id = ?1 AND (a.user_id = r.user_id OR a.user_id = 'reg:' || r.id))`,
  inactive: `SELECT COUNT(*) AS n FROM registrations r WHERE r.event_id = ?1 AND ${ATTENDING} AND NOT EXISTS (SELECT 1 FROM users u WHERE (u.id = r.user_id OR u.email = lower(r.email)) AND u.last_login IS NOT NULL)`,
  registrations: 'SELECT COUNT(*) AS n FROM registrations r WHERE r.event_id = ?1',
  event_checkin: `SELECT COUNT(*) AS n FROM registrations r WHERE r.event_id = ?1 AND r.checked_in_at IS NOT NULL`,
  sessions: 'SELECT COUNT(*) AS n FROM event_sessions WHERE event_id = ?1',
  session_links: "SELECT COUNT(*) AS n FROM event_sessions WHERE event_id = ?1 AND status != 'draft'",
  speakers: "SELECT COUNT(*) AS n FROM event_people WHERE event_id = ?1 AND kind IN ('speaker','moderator')",
  artists: "SELECT COUNT(*) AS n FROM event_people WHERE event_id = ?1 AND kind = 'artist'",
  sponsors: "SELECT COUNT(*) AS n FROM event_people WHERE event_id = ?1 AND kind IN ('sponsor','partner')",
  exhibitors: "SELECT COUNT(*) AS n FROM event_people WHERE event_id = ?1 AND kind = 'exhibitor'",
};

on('GET', '/api/events/:id/reports', async ({ env, user, params: [id] }) => {
  await requireEventAdmin(env, user, id);
  const keys = Object.keys(COUNTS);
  const res = await env.DB.batch(keys.map(k => env.DB.prepare(COUNTS[k]!).bind(id)));
  return json({ counts: Object.fromEntries(keys.map((k, i) => [k, (res[i]!.results[0] as any)?.n ?? 0])) });
});

const people = (env: Env, id: string, kinds: string[]): Promise<Table> => env.DB.prepare(`SELECT p.name, p.kind, p.title, p.company, p.email, p.url, p.booth, p.level, p.featured, p.public,
    (SELECT COUNT(*) FROM session_people sp WHERE sp.person_id = p.id) AS sessions FROM event_people p WHERE p.event_id = ? AND p.kind IN (${kinds.map(() => '?').join()}) ORDER BY p.position, p.name COLLATE NOCASE`)
  .bind(id, ...kinds).all<any>().then(r => ({ columns: ['Name', 'Role', 'Title', 'Company', 'Email', 'Website', 'Booth', 'Level', 'Featured', 'On the public site', 'Sessions'],
    rows: r.results.map(p => [p.name, p.kind, p.title, p.company, p.email, p.url, p.booth, p.level, p.featured ? 'Yes' : 'No', p.public ? 'Yes' : 'No', p.sessions]) }));

/** Attendees with their ticket name and latest sign-in, shared by several reports. */
const attending = (env: Env, id: string, extra = '') => env.DB.prepare(`SELECT r.*, t.name AS ticket,
    (SELECT MAX(u.last_login) FROM users u WHERE u.id = r.user_id OR u.email = lower(r.email)) AS last_login
    FROM registrations r LEFT JOIN ticket_types t ON t.id = r.ticket_type_id WHERE r.event_id = ? AND ${ATTENDING} ${extra} ORDER BY r.name COLLATE NOCASE`).bind(id).all<any>().then(r => r.results);

const BUILD: Record<string, (env: Env, id: string, origin: string) => Promise<Table>> = {
  async attendance(env, id) {
    const { results } = await env.DB.prepare(`SELECT s.title, s.starts_at, v.name AS venue, COALESCE(r.name, u.name, u.email) AS name, COALESCE(r.organization, '') AS organization, a.status
      FROM event_session_attendees a JOIN event_sessions s ON s.id = a.session_id LEFT JOIN event_venues v ON v.id = s.venue_id
      LEFT JOIN users u ON u.id = a.user_id LEFT JOIN registrations r ON r.id = substr(a.user_id, 5) AND a.user_id LIKE 'reg:%'
      WHERE s.event_id = ? AND a.status IN ('going','checked_in') ORDER BY s.starts_at, s.title, name COLLATE NOCASE`).bind(id).all<any>();
    return { columns: ['Session', 'Starts', 'Room', 'Name', 'Organisation', 'Checked in', 'Signature'], rows: results.map(r => [r.title, r.starts_at.replace('T', ' '), r.venue ?? '', r.name ?? '', r.organization, r.status === 'checked_in' ? 'Yes' : '', '']) };
  },
  async artist_schedules(env, id) {
    const { results } = await env.DB.prepare(`SELECT p.name, p.kind, s.title, s.starts_at, s.ends_at, v.name AS venue FROM session_people sp JOIN event_people p ON p.id = sp.person_id
      JOIN event_sessions s ON s.id = sp.session_id LEFT JOIN event_venues v ON v.id = s.venue_id WHERE s.event_id = ? AND s.status != 'draft' ORDER BY p.name COLLATE NOCASE, s.starts_at`).bind(id).all<any>();
    return { columns: ['Person', 'Role', 'Session', 'Starts', 'Ends', 'Room'], rows: results.map(r => [r.name, r.kind, r.title, r.starts_at.replace('T', ' '), r.ends_at.replace('T', ' '), r.venue ?? '']) };
  },
  async attendees(env, id) {
    const rows = await attending(env, id);
    return { columns: ['Name', 'Email', 'Phone', 'Organisation', 'Ticket', 'Status', 'Registered', 'Last sign-in', 'Seat', 'Bib'],
      rows: rows.map(r => [r.name, r.email, r.phone, r.organization, r.ticket ?? '', r.status === 'checked_in' ? 'Checked in' : 'Confirmed', day(r.created_at), r.last_login ? day(r.last_login) : 'Inactive', r.seat, r.bib]) };
  },
  async session_feedback(env, id) {
    // Ratings stay anonymous, as they are on the Feedback page.
    const { results } = await env.DB.prepare(`SELECT s.title, s.starts_at, f.rating, f.comment, f.at FROM session_feedback f JOIN event_sessions s ON s.id = f.session_id WHERE s.event_id = ? ORDER BY s.starts_at, f.at`).bind(id).all<any>();
    return { columns: ['Session', 'Starts', 'Rating (1 to 5)', 'Comment', 'Given'], rows: results.map(r => [r.title, r.starts_at.replace('T', ' '), r.rating, r.comment, day(r.at)]) };
  },
  async checkin(env, id) {
    const rows = await attending(env, id);
    const { results: per } = await env.DB.prepare(`SELECT a.user_id, COUNT(*) AS n FROM event_session_attendees a JOIN event_sessions s ON s.id = a.session_id WHERE s.event_id = ? AND a.status = 'checked_in' GROUP BY a.user_id`).bind(id).all<any>();
    const n = new Map(per.map(p => [p.user_id, p.n]));
    return { columns: ['Name', 'Email', 'Ticket', 'Checked in at the event', 'Checked in at', 'Sessions checked in'],
      rows: rows.map(r => [r.name, r.email, r.ticket ?? '', r.checked_in_at ? 'Yes' : 'No', day(r.checked_in_at), (n.get(r.user_id) ?? 0) + (n.get(`reg:${r.id}`) ?? 0)]) };
  },
  async empty_schedules(env, id) {
    const rows = await attending(env, id, `AND NOT EXISTS (SELECT 1 FROM event_session_attendees a JOIN event_sessions s ON s.id = a.session_id WHERE s.event_id = r.event_id AND (a.user_id = r.user_id OR a.user_id = 'reg:' || r.id))`);
    return { columns: ['Name', 'Email', 'Organisation', 'Ticket', 'Registered'], rows: rows.map(r => [r.name, r.email, r.organization, r.ticket ?? '', day(r.created_at)]) };
  },
  async inactive(env, id) {
    const rows = (await attending(env, id)).filter(r => !r.last_login);
    return { columns: ['Name', 'Email', 'Organisation', 'Ticket', 'Registered'], rows: rows.map(r => [r.name, r.email, r.organization, r.ticket ?? '', day(r.created_at)]) };
  },
  async registrations(env, id) {
    const { results } = await env.DB.prepare(`SELECT r.*, t.name AS ticket FROM registrations r LEFT JOIN ticket_types t ON t.id = r.ticket_type_id WHERE r.event_id = ? ORDER BY r.created_at`).bind(id).all<any>();
    // Each answer to the attendee questions becomes its own column, in the order first seen.
    const parsed = results.map(r => { try { const a = JSON.parse(r.answers || '{}'); return a && typeof a === 'object' && !Array.isArray(a) ? a : {}; } catch { return {}; } });
    const qs = [...new Set(parsed.flatMap(a => Object.keys(a)))].slice(0, 100);
    return { columns: ['Name', 'Email', 'Phone', 'Organisation', 'Ticket', 'Status', 'Paid (rupees)', 'Registered', 'Source', ...qs],
      rows: results.map((r, i) => [r.name, r.email, r.phone, r.organization, r.ticket ?? '', r.status, (r.amount ?? 0) / 100, day(r.created_at), r.source ?? '',
        ...qs.map(q => { const v = parsed[i]![q]; return Array.isArray(v) ? v.join('; ') : v ?? ''; })]) };
  },
  async event_checkin(env, id) {
    const { results } = await env.DB.prepare(`SELECT substr(datetime(r.checked_in_at / 1000 + 19800, 'unixepoch'), 1, 10) AS d, COUNT(*) AS n FROM registrations r WHERE r.event_id = ? AND r.checked_in_at IS NOT NULL GROUP BY d ORDER BY d`).bind(id).all<any>();
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM registrations r WHERE r.event_id = ? AND ${ATTENDING}`).bind(id).first<any>()).n;
    return { columns: ['Day (India time)', 'Checked in', 'Attendees', 'Share checked in'], rows: results.map(r => [r.d, r.n, total, total ? `${Math.round(r.n / total * 100)}%` : '']) };
  },
  async sessions(env, id) {
    const { results } = await env.DB.prepare(`SELECT s.*, v.name AS venue, (SELECT group_concat(p.name, '; ') FROM session_people sp JOIN event_people p ON p.id = sp.person_id WHERE sp.session_id = s.id) AS people,
      (SELECT COUNT(*) FROM event_session_attendees a WHERE a.session_id = s.id AND a.status IN ('going','checked_in')) AS going,
      (SELECT COUNT(*) FROM event_session_attendees a WHERE a.session_id = s.id AND a.status = 'waitlist') AS waitlist,
      (SELECT ROUND(AVG(f.rating), 1) FROM session_feedback f WHERE f.session_id = s.id) AS rating
      FROM event_sessions s LEFT JOIN event_venues v ON v.id = s.venue_id WHERE s.event_id = ? ORDER BY s.starts_at, s.title`).bind(id).all<any>();
    return { columns: ['Title', 'Status', 'Starts', 'Ends', 'Room', 'Type', 'Track', 'People', 'Places', 'Reserved', 'Waitlist', 'Average rating', 'Description'],
      rows: results.map(s => [s.title, s.status, s.starts_at.replace('T', ' '), s.ends_at.replace('T', ' '), s.venue ?? '', s.type, s.track, s.people ?? '', s.capacity ?? '', s.going, s.waitlist, s.rating ?? '', s.description]) };
  },
  async session_links(env, id, origin) {
    const { results } = await env.DB.prepare("SELECT id, title, starts_at FROM event_sessions WHERE event_id = ? AND status != 'draft' ORDER BY starts_at, title").bind(id).all<any>();
    return { columns: ['Session', 'Starts', 'Link'], rows: results.map(s => [s.title, s.starts_at.replace('T', ' '), `${origin}/e/${id}#session-${s.id}`]) };
  },
  speakers: (env, id) => people(env, id, ['speaker', 'moderator']),
  artists: (env, id) => people(env, id, ['artist']),
  sponsors: (env, id) => people(env, id, ['sponsor', 'partner']),
  exhibitors: (env, id) => people(env, id, ['exhibitor']),
};

on('GET', '/api/events/:id/reports/:key', async ({ env, user, params: [id, key] }) => {
  await requireEventAdmin(env, user, id);
  const build = Object.hasOwn(BUILD, key!) ? BUILD[key!] : undefined;
  if (!build) throw new HttpError(404, 'No such report');
  const e = await loadEvent(env, id!);
  const table = await build(env, id!, env.APP_ORIGIN);
  await logActivity(env, id!, user.id, 'Report downloaded', key!.replace(/_/g, ' '));
  return json({ title: e.title, ...table });
});
