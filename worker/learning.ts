// Learning (SRS 8.2): scheduled sessions (registration, capacity, attendance), self-paced courses (lessons, progress),
// a reference library (folders of files and links) and per-person pins on the Learning hub. Portal users see what is
// meant for them (audience 'all' or 'users'); staff see everything. Counts are always derived from the rows.
import { isStaff, requireAdmin, requireStaff } from './access';
import { notifyUsers } from './comms';
import { nameKey } from './dirmove';
import { on, str } from './router';
import { audit, body, EMAIL_RE, Env, HttpError, isConflict, json, now, uid } from './util';

const AUDIENCES = ['all', 'staff', 'users'];
const MODES = ['in_person', 'online', 'hybrid'];
const FOR_USERS = "('all','users')";
const WHEN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Session times are IST wall-clock strings, so "now" is one too and they compare as text. */
const nowIst = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 16);
const endOf = (s: { starts_at: string; duration_min: number }) => new Date(Date.parse(s.starts_at + ':00Z') + s.duration_min * 60_000).toISOString().slice(0, 16);
export const phase = (s: { starts_at: string; duration_min: number; cancelled: number }, at = nowIst()) =>
  s.cancelled ? 'cancelled' : at < s.starts_at ? 'upcoming' : at < endOf(s) ? 'ongoing' : 'completed';

const link = (v: unknown, label: string) => {
  const s = str(v, 500);
  if (s && !/^(https:\/\/\S+|\/\S*)$/i.test(s)) throw new HttpError(400, `The ${label} must start with https:// or /`);
  return s;
};
const audience = (v: unknown, d = 'users') => AUDIENCES.includes(v as string) ? v as string : d;
const seen = (req: Request) => Number((req.headers.get('if-match') || '').replace(/"/g, '')) || null;
const guard = (env: Env, holds: string, ...args: unknown[]) => env.DB.prepare(`SELECT json_extract('{}', '$conflict') WHERE NOT (${holds})`).bind(...args);

async function libraryFile(env: Env, fileId: unknown) {
  const id = str(fileId, 40);
  if (!id) return null;
  if (!await env.DB.prepare("SELECT 1 FROM files WHERE id = ? AND owner_kind = 'library'").bind(id).first()) throw new HttpError(400, 'Upload the file again');
  return id;
}
async function dropFile(env: Env, fileId: string | null) {
  if (!fileId) return;
  const used = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM library_items WHERE file_id = ?) + (SELECT COUNT(*) FROM course_lessons WHERE file_id = ?) AS n').bind(fileId, fileId).first<any>();
  if (used.n) return;
  await env.DB.prepare('DELETE FROM files WHERE id = ?').bind(fileId).run();
  await env.FILES?.delete(fileId);
}

/** Library and lesson files a portal user may open: shown in the library to users, or in a published course for users. */
export async function libraryFileVisible(env: Env, fileId: string) {
  return !!await env.DB.prepare(`SELECT 1 WHERE EXISTS (SELECT 1 FROM library_items WHERE file_id = ?1 AND audience IN ${FOR_USERS})
    OR EXISTS (SELECT 1 FROM course_lessons l JOIN courses c ON c.id = l.course_id WHERE l.file_id = ?1 AND c.status = 'published' AND c.audience IN ${FOR_USERS})`).bind(fileId).first();
}

// ---------------------------------------------------------------------------------------------- hub and pins

on('GET', '/api/learning', async ({ env, user }) => {
  requireStaff(user);
  const at = nowIst();
  const [sessions, courses, items, pins] = await Promise.all([
    env.DB.prepare('SELECT starts_at, duration_min, cancelled FROM learning_sessions WHERE starts_at >= ?').bind(at.slice(0, 10)).all<any>(),
    env.DB.prepare("SELECT status, COUNT(*) AS n FROM courses GROUP BY status").all<any>(),
    env.DB.prepare('SELECT (SELECT COUNT(*) FROM library_items) AS items, (SELECT COUNT(*) FROM library_folders) AS folders').first<any>(),
    env.DB.prepare(`SELECT p.kind, p.ref_id, p.at, COALESCE(s.title, c.title, i.title) AS title, s.starts_at, s.duration_min, s.cancelled, c.status, i.kind AS item_kind, i.url, i.file_id
      FROM learning_pins p LEFT JOIN learning_sessions s ON p.kind = 'session' AND s.id = p.ref_id LEFT JOIN courses c ON p.kind = 'course' AND c.id = p.ref_id
      LEFT JOIN library_items i ON p.kind = 'library' AND i.id = p.ref_id WHERE p.user_id = ? ORDER BY p.at DESC`).bind(user.id).all<any>(),
  ]);
  const byStatus = Object.fromEntries(courses.results.map(r => [r.status, r.n]));
  return json({
    upcoming: sessions.results.filter(s => phase(s, at) === 'upcoming').length, ongoing: sessions.results.filter(s => phase(s, at) === 'ongoing').length,
    courses: (byStatus.draft ?? 0) + (byStatus.published ?? 0), published: byStatus.published ?? 0, items: items.items, folders: items.folders,
    pins: pins.results.filter(p => p.title).map(p => ({ ...p, phase: p.kind === 'session' ? phase(p) : undefined })),
  });
});

on('PUT', '/api/learning/pins', async ({ env, req, user }) => {
  requireStaff(user);
  const b = await body(req), kind = str(b.kind, 10), ref = str(b.ref_id, 40);
  const table = ({ session: 'learning_sessions', course: 'courses', library: 'library_items' } as Record<string, string>)[kind];
  if (!table || !ref) throw new HttpError(400, 'Choose what to pin');
  if (b.pinned) {
    if (!await env.DB.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).bind(ref).first()) throw new HttpError(404, 'Not found');
    await env.DB.prepare('INSERT OR IGNORE INTO learning_pins (user_id,kind,ref_id,at) VALUES (?,?,?,?)').bind(user.id, kind, ref, now()).run();
  } else await env.DB.prepare('DELETE FROM learning_pins WHERE user_id = ? AND kind = ? AND ref_id = ?').bind(user.id, kind, ref).run();
  return json({ ok: true });
});
const unpinAll = (env: Env, kind: string, ref: string) => env.DB.prepare('DELETE FROM learning_pins WHERE kind = ? AND ref_id = ?').bind(kind, ref);
const pinned = async (env: Env, userId: string, kind: string) =>
  new Set((await env.DB.prepare('SELECT ref_id FROM learning_pins WHERE user_id = ? AND kind = ?').bind(userId, kind).all<any>()).results.map(r => r.ref_id));

// ---------------------------------------------------------------------------------------------- sessions

function sessionValues(b: any, cur: any = {}) {
  const v = { ...cur, ...b };
  const title = str(v.title, 200);
  if (!title) throw new HttpError(400, 'Name the session');
  const starts_at = str(v.starts_at, 16);
  if (!WHEN.test(starts_at) || isNaN(Date.parse(starts_at + ':00Z'))) throw new HttpError(400, 'Choose when the session starts');
  const duration_min = Math.round(Number(v.duration_min));
  if (!(duration_min >= 5 && duration_min <= 1440)) throw new HttpError(400, 'A session lasts between 5 minutes and 24 hours');
  const capacity = v.capacity === '' || v.capacity == null ? null : Math.floor(Number(v.capacity));
  if (capacity !== null && !(capacity >= 1)) throw new HttpError(400, 'Seats must be at least 1, or empty for no limit');
  const mode = MODES.includes(v.mode) ? v.mode : 'online';
  return {
    title, description: str(v.description, 8000), mode, starts_at, duration_min, host: str(v.host, 200), capacity, audience: audience(v.audience),
    venue: mode === 'online' ? link(v.venue, 'meeting link') : str(v.venue, 300), program_id: v.program_id ? str(v.program_id, 40) : null,
  };
}
async function loadSession(env: Env, id: string) {
  const s = await env.DB.prepare('SELECT * FROM learning_sessions WHERE id = ?').bind(id).first<any>();
  if (!s) throw new HttpError(404, 'Session not found');
  return s;
}
const SESSION_COUNTS = `(SELECT COUNT(*) FROM session_attendees a WHERE a.session_id = s.id) AS registered,
  (SELECT COUNT(*) FROM session_attendees a WHERE a.session_id = s.id AND a.attended = 1) AS attended`;

on('GET', '/api/learning/sessions', async ({ env, user }) => {
  requireStaff(user);
  // shortcut: the newest 2,000 sessions in one read; page on the server if the list outgrows that.
  const { results } = await env.DB.prepare(`SELECT s.*, u.name AS created_by_name, ${SESSION_COUNTS} FROM learning_sessions s LEFT JOIN users u ON u.id = s.created_by
    ORDER BY s.starts_at DESC LIMIT 2000`).all<any>();
  const at = nowIst(), pins = await pinned(env, user.id, 'session');
  return json({ sessions: results.map(s => ({ ...s, phase: phase(s, at), pinned: pins.has(s.id) })) });
});

on('POST', '/api/learning/sessions', async ({ env, req, user }) => {
  requireAdmin(user);
  const v = sessionValues(await body(req)), id = uid(), t = now();
  if (v.starts_at < nowIst().slice(0, 10)) throw new HttpError(400, 'The session starts in the past');
  await env.DB.prepare(`INSERT INTO learning_sessions (id,title,description,mode,starts_at,duration_min,venue,host,capacity,audience,program_id,created_by,at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, v.title, v.description, v.mode, v.starts_at, v.duration_min, v.venue, v.host, v.capacity, v.audience, v.program_id, user.id, t, t).run();
  await audit(env, req, user.id, 'session.create', v.title);
  return json({ id, updated_at: t });
});

on('GET', '/api/learning/sessions/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const s = await env.DB.prepare(`SELECT s.*, ${SESSION_COUNTS} FROM learning_sessions s WHERE s.id = ?`).bind(id).first<any>();
  if (!s) throw new HttpError(404, 'Session not found');
  const { results } = await env.DB.prepare(`SELECT a.user_id, a.registered_at, a.attended, a.marked_at, u.name, u.email, m.name AS marked_by_name FROM session_attendees a
    JOIN users u ON u.id = a.user_id LEFT JOIN users m ON m.id = a.marked_by WHERE a.session_id = ? ORDER BY u.name`).bind(id).all();
  const pins = await pinned(env, user.id, 'session');
  return json({ session: { ...s, phase: phase(s), pinned: pins.has(id) }, attendees: results });
});

on('PATCH', '/api/learning/sessions/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const cur = await loadSession(env, id), b = await body(req);
  if (cur.cancelled) throw new HttpError(409, 'Restore the session before editing it');
  const v = sessionValues(b, cur), t = now();
  if (v.capacity !== null) {
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM session_attendees WHERE session_id = ?').bind(id).first<any>();
    if (n.n > v.capacity) throw new HttpError(409, `${n.n} people are registered, more than ${v.capacity} seats`);
  }
  const r = await env.DB.prepare(`UPDATE learning_sessions SET title=?, description=?, mode=?, starts_at=?, duration_min=?, venue=?, host=?, capacity=?, audience=?, program_id=?, updated_at=?
    WHERE id = ? AND updated_at = ?`).bind(v.title, v.description, v.mode, v.starts_at, v.duration_min, v.venue, v.host, v.capacity, v.audience, v.program_id, t, id, seen(req) ?? cur.updated_at).run();
  if (!r.meta.changes) throw new HttpError(412, 'Someone else changed this session. Reload to see their changes.');
  if (v.starts_at !== cur.starts_at) {
    const who = (await env.DB.prepare('SELECT user_id FROM session_attendees WHERE session_id = ?').bind(id).all<any>()).results.map(r => r.user_id);
    await notifyUsers(env, who, { kind: 'learning', title: `${v.title} moved to ${v.starts_at.replace('T', ', ')} IST`, link: '/portal#learning' });
  }
  await audit(env, req, user.id, 'session.update', v.title);
  return json({ ok: true, updated_at: t });
});

on('POST', '/api/learning/sessions/:id/cancel', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const s = await loadSession(env, id), cancel = !!(await body(req)).cancelled;
  if (!cancel && phase({ ...s, cancelled: 0 }) === 'completed') throw new HttpError(409, 'This session is over, so it cannot be restored');
  if (cancel && phase(s) === 'completed') throw new HttpError(409, 'This session is over');
  await env.DB.prepare('UPDATE learning_sessions SET cancelled = ?, updated_at = ? WHERE id = ?').bind(cancel ? 1 : 0, now(), id).run();
  const who = (await env.DB.prepare('SELECT user_id FROM session_attendees WHERE session_id = ?').bind(id).all<any>()).results.map(r => r.user_id);
  await notifyUsers(env, who, { kind: 'learning', title: cancel ? `${s.title} is cancelled` : `${s.title} is back on`, link: '/portal#learning' });
  await audit(env, req, user.id, cancel ? 'session.cancel' : 'session.restore', s.title);
  return json({ ok: true });
});

on('DELETE', '/api/learning/sessions/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const s = await loadSession(env, id);
  if (await env.DB.prepare('SELECT 1 FROM session_attendees WHERE session_id = ?').bind(id).first())
    throw new HttpError(409, 'People are registered for this session. Cancel it instead, so their records stay.');
  await env.DB.batch([unpinAll(env, 'session', id), env.DB.prepare('DELETE FROM learning_sessions WHERE id = ?').bind(id)]);
  await audit(env, req, user.id, 'session.delete', s.title);
  return json({ ok: true });
});

/** Seat-safe registration: the insert happens only while a seat is free, in one statement. */
const register = (env: Env, sessionId: string, userId: string) => env.DB.prepare(`INSERT OR IGNORE INTO session_attendees (session_id,user_id,registered_at)
  SELECT s.id, ?, ? FROM learning_sessions s WHERE s.id = ? AND s.cancelled = 0
    AND (s.capacity IS NULL OR (SELECT COUNT(*) FROM session_attendees a WHERE a.session_id = s.id) < s.capacity)`).bind(userId, now(), sessionId).run();

on('POST', '/api/learning/sessions/:id/attendees', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const s = await loadSession(env, id), email = str((await body(req)).email, 254).toLowerCase();
  if (s.cancelled) throw new HttpError(409, 'This session is cancelled');
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address');
  const u = await env.DB.prepare('SELECT id, name, disabled FROM users WHERE email = ?').bind(email).first<any>();
  if (!u || u.disabled) throw new HttpError(404, 'No active account uses that email. They need to sign in once first.');
  if (await env.DB.prepare('SELECT 1 FROM session_attendees WHERE session_id = ? AND user_id = ?').bind(id, u.id).first()) throw new HttpError(409, `${u.name} is already on the list`);
  const r = await register(env, id, u.id);
  if (!r.meta.changes) throw new HttpError(409, 'The session is full. Raise the seats first.');
  await notifyUsers(env, [u.id], { kind: 'learning', title: `You are registered for ${s.title}`, link: '/portal#learning' });
  await audit(env, req, user.id, 'session.attendee.add', s.title, { email });
  return json({ ok: true });
});

on('DELETE', '/api/learning/sessions/:id/attendees/:uid', async ({ env, req, user, params: [id, who] }) => {
  requireStaff(user);
  const s = await loadSession(env, id);
  const r = await env.DB.prepare('DELETE FROM session_attendees WHERE session_id = ? AND user_id = ? AND attended IS NULL').bind(id, who).run();
  if (!r.meta.changes) throw new HttpError(409, 'Attendance is already marked for this person, so they stay on the record');
  await audit(env, req, user.id, 'session.attendee.remove', s.title);
  return json({ ok: true });
});

on('PATCH', '/api/learning/sessions/:id/attendance', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const s = await loadSession(env, id), b = await body(req);
  if (s.cancelled) throw new HttpError(409, 'This session is cancelled');
  if (phase(s) === 'upcoming') throw new HttpError(409, 'Attendance opens when the session starts');
  const ids: string[] = Array.isArray(b.user_ids) ? b.user_ids.slice(0, 2000).map((x: unknown) => str(x, 40)) : [];
  const attended = b.attended === 1 || b.attended === true ? 1 : b.attended === 0 || b.attended === false ? 0 : null;
  if (!ids.length) throw new HttpError(400, 'Choose people');
  const t = now();
  await env.DB.prepare(`UPDATE session_attendees SET attended = ?, marked_by = ?, marked_at = ? WHERE session_id = ? AND user_id IN (SELECT value FROM json_each(?))`)
    .bind(attended, attended === null ? null : user.id, attended === null ? null : t, id, JSON.stringify(ids)).run();
  await audit(env, req, user.id, 'session.attendance', s.title, { count: ids.length, attended });
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- courses

async function loadCourse(env: Env, id: string) {
  const c = await env.DB.prepare('SELECT * FROM courses WHERE id = ?').bind(id).first<any>();
  if (!c) throw new HttpError(404, 'Course not found');
  return c;
}
async function sameTitle(env: Env, key: string, id = '') {
  const hit = await env.DB.prepare('SELECT title FROM courses WHERE title_key = ? AND id != ?').bind(key, id).first<any>();
  if (hit) throw new HttpError(409, `A course named "${hit.title}" already exists`);
}
const COURSE_COUNTS = `(SELECT COUNT(*) FROM course_lessons l WHERE l.course_id = c.id) AS lessons,
  (SELECT COUNT(DISTINCT p.user_id) FROM lesson_progress p WHERE p.course_id = c.id) AS learners,
  (SELECT COUNT(*) FROM (SELECT p.user_id FROM lesson_progress p WHERE p.course_id = c.id GROUP BY p.user_id
     HAVING COUNT(*) >= (SELECT COUNT(*) FROM course_lessons l WHERE l.course_id = c.id))) AS completed`;

on('GET', '/api/learning/courses', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`SELECT c.*, ${COURSE_COUNTS} FROM courses c ORDER BY c.status = 'archived', c.updated_at DESC`).all<any>();
  const pins = await pinned(env, user.id, 'course');
  return json({ courses: results.map(c => ({ ...c, completed: c.lessons ? c.completed : 0, pinned: pins.has(c.id) })) });
});

on('POST', '/api/learning/courses', async ({ env, req, user }) => {
  requireAdmin(user);
  const b = await body(req), title = str(b.title, 200), id = uid(), t = now();
  if (!title) throw new HttpError(400, 'Name the course');
  await sameTitle(env, nameKey(title));
  try {
    await env.DB.prepare('INSERT INTO courses (id,title,title_key,description,status,audience,program_id,created_by,at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(id, title, nameKey(title), str(b.description, 8000), 'draft', audience(b.audience), b.program_id ? str(b.program_id, 40) : null, user.id, t, t).run();
  } catch (e) { if (String(e).includes('UNIQUE')) throw new HttpError(409, 'A course with that name already exists'); throw e; }
  await audit(env, req, user.id, 'course.create', title);
  return json({ id, updated_at: t });
});

on('GET', '/api/learning/courses/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const c = await env.DB.prepare(`SELECT c.*, ${COURSE_COUNTS} FROM courses c WHERE c.id = ?`).bind(id).first<any>();
  if (!c) throw new HttpError(404, 'Course not found');
  const [lessons, learners] = await Promise.all([
    env.DB.prepare('SELECT l.*, f.name AS file_name, f.size AS file_size FROM course_lessons l LEFT JOIN files f ON f.id = l.file_id WHERE l.course_id = ? ORDER BY l.position').bind(id).all(),
    env.DB.prepare(`SELECT p.user_id, u.name, u.email, COUNT(*) AS done, MIN(p.done_at) AS started_at, MAX(p.done_at) AS last_at FROM lesson_progress p JOIN users u ON u.id = p.user_id
      WHERE p.course_id = ? GROUP BY p.user_id ORDER BY last_at DESC LIMIT 5000`).bind(id).all(),
  ]);
  const pins = await pinned(env, user.id, 'course');
  return json({ course: { ...c, pinned: pins.has(id) }, lessons: lessons.results, learners: learners.results });
});

on('PATCH', '/api/learning/courses/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const cur = await loadCourse(env, id), b = await body(req), t = now();
  const title = 'title' in b ? str(b.title, 200) : cur.title;
  if (!title) throw new HttpError(400, 'Name the course');
  if (nameKey(title) !== cur.title_key) await sameTitle(env, nameKey(title), id);
  const status = ['draft', 'published', 'archived'].includes(b.status) ? b.status : cur.status;
  if (status === 'published' && !await env.DB.prepare('SELECT 1 FROM course_lessons WHERE course_id = ?').bind(id).first()) throw new HttpError(400, 'Add at least one lesson before publishing');
  if (status === 'draft' && cur.status !== 'draft' && await env.DB.prepare('SELECT 1 FROM lesson_progress WHERE course_id = ?').bind(id).first())
    throw new HttpError(409, 'Learners have started this course. Archive it instead of moving it back to draft.');
  const r = await env.DB.prepare('UPDATE courses SET title=?, title_key=?, description=?, status=?, audience=?, program_id=?, updated_at=? WHERE id = ? AND updated_at = ?')
    .bind(title, nameKey(title), 'description' in b ? str(b.description, 8000) : cur.description, status, 'audience' in b ? audience(b.audience) : cur.audience,
      'program_id' in b ? (b.program_id ? str(b.program_id, 40) : null) : cur.program_id, t, id, seen(req) ?? cur.updated_at).run();
  if (!r.meta.changes) throw new HttpError(412, 'Someone else changed this course. Reload to see their changes.');
  await audit(env, req, user.id, status !== cur.status ? `course.${status}` : 'course.update', title);
  return json({ ok: true, updated_at: t });
});

on('PUT', '/api/learning/courses/:id/lessons', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const c = await loadCourse(env, id), b = await body(req);
  const list: any[] = Array.isArray(b.lessons) ? b.lessons : [];
  if (list.length > 200) throw new HttpError(400, 'A course can have up to 200 lessons');
  if (!list.length && c.status === 'published') throw new HttpError(400, 'A published course needs at least one lesson');
  const old = (await env.DB.prepare('SELECT id, file_id FROM course_lessons WHERE course_id = ?').bind(id).all<any>()).results;
  const rows: { id: string; title: string; body: string; url: string; file_id: string | null; minutes: number | null; position: number }[] = [];
  for (const [i, l] of list.entries()) {
    const title = str(l.title, 200);
    if (!title) throw new HttpError(400, `Name lesson ${i + 1}`);
    const minutes = l.minutes === '' || l.minutes == null ? null : Math.round(Number(l.minutes));
    if (minutes !== null && !(minutes >= 1 && minutes <= 1440)) throw new HttpError(400, `Lesson ${i + 1}: minutes must be between 1 and 1440`);
    rows.push({ id: old.some(o => o.id === l.id) ? l.id : uid(), title, body: str(l.body, 20000), url: link(l.url, `link in lesson ${i + 1}`), file_id: await libraryFile(env, l.file_id), minutes, position: i });
  }
  const removed = old.filter(o => !rows.some(r => r.id === o.id));
  try {
    await env.DB.batch([
      guard(env, 'EXISTS (SELECT 1 FROM courses WHERE id = ? AND updated_at = ?)', id, seen(req) ?? c.updated_at),
      ...rows.map(r => env.DB.prepare(`INSERT INTO course_lessons (id,course_id,position,title,body,url,file_id,minutes) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET position=excluded.position, title=excluded.title, body=excluded.body, url=excluded.url, file_id=excluded.file_id, minutes=excluded.minutes`)
        .bind(r.id, id, r.position, r.title, r.body, r.url, r.file_id, r.minutes)),
      env.DB.prepare('DELETE FROM course_lessons WHERE course_id = ? AND id IN (SELECT value FROM json_each(?))').bind(id, JSON.stringify(removed.map(r => r.id))),
      env.DB.prepare('UPDATE courses SET updated_at = ? WHERE id = ?').bind(now(), id),
    ]);
  } catch (e) { if (isConflict(e)) throw new HttpError(412, 'Someone else changed this course. Reload to see their changes.'); throw e; }
  for (const f of new Set([...old.map(o => o.file_id)].filter(Boolean))) if (!rows.some(r => r.file_id === f)) await dropFile(env, f);
  await audit(env, req, user.id, 'course.lessons', c.title, { count: rows.length, removed: removed.length });
  const u = await env.DB.prepare('SELECT updated_at FROM courses WHERE id = ?').bind(id).first<any>();
  return json({ ok: true, updated_at: u.updated_at });
});

on('DELETE', '/api/learning/courses/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const c = await loadCourse(env, id);
  if (c.status !== 'draft' || await env.DB.prepare('SELECT 1 FROM lesson_progress WHERE course_id = ?').bind(id).first())
    throw new HttpError(409, 'Only draft courses nobody has started can be deleted. Archive this one instead.');
  const files = (await env.DB.prepare('SELECT file_id FROM course_lessons WHERE course_id = ? AND file_id IS NOT NULL').bind(id).all<any>()).results.map(r => r.file_id);
  await env.DB.batch([unpinAll(env, 'course', id), env.DB.prepare('DELETE FROM courses WHERE id = ?').bind(id)]);
  for (const f of files) await dropFile(env, f);
  await audit(env, req, user.id, 'course.delete', c.title);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- library

on('GET', '/api/learning/library', async ({ env, user }) => {
  requireStaff(user);
  const [folders, items] = await Promise.all([
    env.DB.prepare('SELECT f.*, (SELECT COUNT(*) FROM library_items i WHERE i.folder_id = f.id) AS items FROM library_folders f ORDER BY f.name').all(),
    env.DB.prepare(`SELECT i.*, f.name AS file_name, f.size AS file_size, u.name AS created_by_name FROM library_items i LEFT JOIN files f ON f.id = i.file_id
      LEFT JOIN users u ON u.id = i.created_by ORDER BY i.title LIMIT 5000`).all<any>(),
  ]);
  const pins = await pinned(env, user.id, 'library');
  return json({ folders: folders.results, items: items.results.map(i => ({ ...i, pinned: pins.has(i.id) })) });
});

on('POST', '/api/learning/library/folders', async ({ env, req, user }) => {
  requireAdmin(user);
  const name = str((await body(req)).name, 120), id = uid();
  if (!name) throw new HttpError(400, 'Name the folder');
  const r = await env.DB.prepare('INSERT OR IGNORE INTO library_folders (id,name,name_key,created_by,at) VALUES (?,?,?,?,?)').bind(id, name, nameKey(name), user.id, now()).run();
  if (!r.meta.changes) {
    const hit = await env.DB.prepare('SELECT name FROM library_folders WHERE name_key = ?').bind(nameKey(name)).first<any>();
    throw new HttpError(409, `A folder named "${hit?.name ?? name}" already exists`);
  }
  await audit(env, req, user.id, 'library.folder.create', name);
  return json({ id });
});

on('PATCH', '/api/learning/library/folders/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const name = str((await body(req)).name, 120);
  if (!name) throw new HttpError(400, 'Name the folder');
  const old = await env.DB.prepare('SELECT name FROM library_folders WHERE id = ?').bind(id).first<any>();
  if (!old) throw new HttpError(404, 'Folder not found');
  if (await env.DB.prepare('SELECT 1 FROM library_folders WHERE name_key = ? AND id != ?').bind(nameKey(name), id).first()) throw new HttpError(409, `A folder named "${name}" already exists`);
  await env.DB.prepare('UPDATE library_folders SET name = ?, name_key = ? WHERE id = ?').bind(name, nameKey(name), id).run();
  await audit(env, req, user.id, 'library.folder.rename', name, { from: old.name });
  return json({ ok: true });
});

on('DELETE', '/api/learning/library/folders/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const f = await env.DB.prepare('SELECT name FROM library_folders WHERE id = ?').bind(id).first<any>();
  if (!f) throw new HttpError(404, 'Folder not found');
  if (await env.DB.prepare('SELECT 1 FROM library_items WHERE folder_id = ?').bind(id).first()) throw new HttpError(409, 'Move or delete the items in this folder first');
  await env.DB.prepare('DELETE FROM library_folders WHERE id = ?').bind(id).run();
  await audit(env, req, user.id, 'library.folder.delete', f.name);
  return json({ ok: true });
});

async function itemValues(env: Env, b: any, cur: any = {}) {
  const v = { ...cur, ...b };
  const kind = v.kind === 'file' ? 'file' : v.kind === 'link' ? 'link' : null;
  if (!kind) throw new HttpError(400, 'Choose a file or a link');
  const title = str(v.title, 200);
  if (!title) throw new HttpError(400, 'Give the item a title');
  const url = kind === 'link' ? link(v.url, 'link') : '';
  if (kind === 'link' && !url) throw new HttpError(400, 'Add the link');
  const file_id = kind === 'file' ? await libraryFile(env, v.file_id) : null;
  if (kind === 'file' && !file_id) throw new HttpError(400, 'Upload the file');
  const folder_id = v.folder_id ? str(v.folder_id, 40) : null;
  if (folder_id && !await env.DB.prepare('SELECT 1 FROM library_folders WHERE id = ?').bind(folder_id).first()) throw new HttpError(400, 'That folder no longer exists');
  return { kind, title, url, file_id, folder_id, description: str(v.description, 2000), audience: audience(v.audience) };
}

on('POST', '/api/learning/library/items', async ({ env, req, user }) => {
  requireAdmin(user);
  const v = await itemValues(env, await body(req)), id = uid(), t = now();
  if (v.file_id && await env.DB.prepare('SELECT 1 FROM library_items WHERE file_id = ?').bind(v.file_id).first()) throw new HttpError(409, 'That file is already in the library');
  await env.DB.batch([
    env.DB.prepare('INSERT INTO library_items (id,folder_id,kind,title,description,url,file_id,audience,created_by,at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, v.folder_id, v.kind, v.title, v.description, v.url, v.file_id, v.audience, user.id, t, t),
    env.DB.prepare('UPDATE files SET owner_id = ? WHERE id = ?').bind(id, v.file_id),
  ]);
  await audit(env, req, user.id, 'library.item.create', v.title);
  return json({ id });
});

on('PATCH', '/api/learning/library/items/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const cur = await env.DB.prepare('SELECT * FROM library_items WHERE id = ?').bind(id).first<any>();
  if (!cur) throw new HttpError(404, 'Item not found');
  const v = await itemValues(env, await body(req), cur);
  const r = await env.DB.prepare('UPDATE library_items SET folder_id=?, kind=?, title=?, description=?, url=?, file_id=?, audience=?, updated_at=? WHERE id = ? AND updated_at = ?')
    .bind(v.folder_id, v.kind, v.title, v.description, v.url, v.file_id, v.audience, now(), id, seen(req) ?? cur.updated_at).run();
  if (!r.meta.changes) throw new HttpError(412, 'Someone else changed this item. Reload to see their changes.');
  if (cur.file_id && cur.file_id !== v.file_id) await dropFile(env, cur.file_id);
  await audit(env, req, user.id, 'library.item.update', v.title);
  return json({ ok: true });
});

on('DELETE', '/api/learning/library/items/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const cur = await env.DB.prepare('SELECT * FROM library_items WHERE id = ?').bind(id).first<any>();
  if (!cur) throw new HttpError(404, 'Item not found');
  await env.DB.batch([unpinAll(env, 'library', id), env.DB.prepare('DELETE FROM library_items WHERE id = ?').bind(id)]);
  await dropFile(env, cur.file_id);
  await audit(env, req, user.id, 'library.item.delete', cur.title);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- portal

on('GET', '/api/portal/learning', async ({ env, user }) => {
  const at = nowIst(), staff = isStaff(user);
  const aud = staff ? "('all','staff','users')" : FOR_USERS;
  const [sessions, courses, folders, items] = await Promise.all([
    env.DB.prepare(`SELECT s.id, s.title, s.description, s.mode, s.starts_at, s.duration_min, s.host, s.capacity, s.cancelled,
        CASE WHEN me.user_id IS NOT NULL THEN s.venue ELSE CASE WHEN s.mode = 'online' THEN '' ELSE s.venue END END AS venue,
        (SELECT COUNT(*) FROM session_attendees a WHERE a.session_id = s.id) AS registered, me.user_id IS NOT NULL AS mine, me.attended
      FROM learning_sessions s LEFT JOIN session_attendees me ON me.session_id = s.id AND me.user_id = ?
      WHERE (s.audience IN ${aud} AND s.starts_at >= ?) OR me.user_id IS NOT NULL ORDER BY s.starts_at LIMIT 500`).bind(user.id, at.slice(0, 10)).all<any>(),
    env.DB.prepare(`SELECT c.id, c.title, c.description, (SELECT COUNT(*) FROM course_lessons l WHERE l.course_id = c.id) AS lessons,
        (SELECT COUNT(*) FROM lesson_progress p WHERE p.course_id = c.id AND p.user_id = ?) AS done
      FROM courses c WHERE c.status = 'published' AND c.audience IN ${aud} ORDER BY c.title`).bind(user.id).all(),
    env.DB.prepare('SELECT id, name FROM library_folders ORDER BY name').all<any>(),
    env.DB.prepare(`SELECT i.id, i.folder_id, i.kind, i.title, i.description, i.url, i.file_id, f.size AS file_size FROM library_items i LEFT JOIN files f ON f.id = i.file_id
      WHERE i.audience IN ${aud} ORDER BY i.title LIMIT 5000`).all<any>(),
  ]);
  const used = new Set(items.results.map(i => i.folder_id));
  return json({
    sessions: sessions.results.map(s => ({ ...s, mine: !!s.mine, phase: phase(s, at) })).filter(s => s.mine || s.phase === 'upcoming' || s.phase === 'ongoing'),
    courses: courses.results, folders: folders.results.filter(f => used.has(f.id)), items: items.results,
  });
});

on('POST', '/api/portal/learning/sessions/:id/register', async ({ env, req, user, params: [id] }) => {
  const s = await loadSession(env, id);
  if (!isStaff(user) && !['all', 'users'].includes(s.audience)) throw new HttpError(404, 'Session not found');
  if (s.cancelled) throw new HttpError(409, 'This session is cancelled');
  if (phase(s) === 'completed') throw new HttpError(409, 'This session is over');
  if (await env.DB.prepare('SELECT 1 FROM session_attendees WHERE session_id = ? AND user_id = ?').bind(id, user.id).first()) return json({ ok: true, already: true });
  const r = await register(env, id, user.id);
  if (!r.meta.changes) throw new HttpError(409, 'This session is full');
  await audit(env, req, user.id, 'session.register', s.title);
  return json({ ok: true });
});

on('DELETE', '/api/portal/learning/sessions/:id/register', async ({ env, req, user, params: [id] }) => {
  const s = await loadSession(env, id);
  if (phase(s) !== 'upcoming' && !s.cancelled) throw new HttpError(409, 'The session has started, so your registration stays on the record');
  await env.DB.prepare('DELETE FROM session_attendees WHERE session_id = ? AND user_id = ? AND attended IS NULL').bind(id, user.id).run();
  await audit(env, req, user.id, 'session.unregister', s.title);
  return json({ ok: true });
});

async function visibleCourse(env: Env, user: { id: string; role: string } & any, id: string) {
  const c = await env.DB.prepare('SELECT * FROM courses WHERE id = ?').bind(id).first<any>();
  if (!c || c.status !== 'published' || (!isStaff(user) && !['all', 'users'].includes(c.audience))) throw new HttpError(404, 'Course not found');
  return c;
}

on('GET', '/api/portal/learning/courses/:id', async ({ env, user, params: [id] }) => {
  const c = await visibleCourse(env, user, id);
  const [lessons, done] = await Promise.all([
    env.DB.prepare('SELECT l.id, l.title, l.body, l.url, l.file_id, l.minutes, f.name AS file_name, f.size AS file_size FROM course_lessons l LEFT JOIN files f ON f.id = l.file_id WHERE l.course_id = ? ORDER BY l.position').bind(id).all(),
    env.DB.prepare('SELECT lesson_id FROM lesson_progress WHERE course_id = ? AND user_id = ?').bind(id, user.id).all<any>(),
  ]);
  return json({ course: { id: c.id, title: c.title, description: c.description }, lessons: lessons.results, done: done.results.map(d => d.lesson_id) });
});

on('POST', '/api/portal/learning/lessons/:id/done', async ({ env, req, user, params: [id] }) => {
  const l = await env.DB.prepare('SELECT id, course_id FROM course_lessons WHERE id = ?').bind(id).first<any>();
  if (!l) throw new HttpError(404, 'Lesson not found');
  await visibleCourse(env, user, l.course_id);
  if ((await body(req)).done === false) await env.DB.prepare('DELETE FROM lesson_progress WHERE lesson_id = ? AND user_id = ?').bind(id, user.id).run();
  else await env.DB.prepare('INSERT OR IGNORE INTO lesson_progress (lesson_id,course_id,user_id,done_at) VALUES (?,?,?,?)').bind(id, l.course_id, user.id, now()).run();
  return json({ ok: true });
});
