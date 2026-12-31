// Mentoring (SRS 7): mentors added to a startup pipeline, relationships (anchor or one-time) between a mentor and
// startups, their meetings, wall, feedback and analytics. Mentors and founders act through the portal.
import { isStaff, Level, requireSpace, User } from './access';
import { notifyUsers } from './comms';
import { on, parse, str } from './router';
import { audit, body, EMAIL_RE, Env, HttpError, istDay, json, now, uid } from './util';

const REL_STATUS = ['ongoing', 'completed', 'cancelled'];
const MEET_STATUS = ['requested', 'upcoming', 'completed', 'cancelled', 'not_happened'];

/** Staff with `need` on the pipeline, or the relationship's mentor, or a founder of one of its startups. */
async function relAccess(env: Env, user: User, id: string, need: Level = 'view') {
  const rel = await env.DB.prepare('SELECT * FROM relationships WHERE id = ?').bind(id).first<any>();
  if (!rel) throw new HttpError(404, 'Relationship not found');
  if (isStaff(user)) { await requireSpace(env, user, rel.space_id, need); return { rel, as: 'staff' as const }; }
  if (rel.mentor_id === user.id) return { rel, as: 'mentor' as const };
  const founder = await env.DB.prepare('SELECT 1 FROM relationship_mentees m JOIN items i ON i.id = m.item_id WHERE m.relationship_id = ? AND i.applicant_id = ?').bind(id, user.id).first();
  if (founder) return { rel, as: 'mentee' as const };
  throw new HttpError(404, 'Relationship not found');
}
/** Everyone on a relationship: its mentor and the founders of its startups. */
async function participants(env: Env, relId: string) {
  const r = await env.DB.prepare(`SELECT r.mentor_id, (SELECT json_group_array(i.applicant_id) FROM relationship_mentees m JOIN items i ON i.id = m.item_id WHERE m.relationship_id = r.id AND i.applicant_id IS NOT NULL) AS founders
    FROM relationships r WHERE r.id = ?`).bind(relId).first<any>();
  return r ? [r.mentor_id, ...(parse(r.founders) as string[] || [])] : [];
}
async function itemsIn(env: Env, spaceId: string, v: unknown) {
  const ids = (Array.isArray(v) ? v : []).map(x => str(x, 40)).slice(0, 50);
  if (!ids.length) return [];
  return (await env.DB.prepare('SELECT id, title FROM items WHERE space_id = ? AND archived = 0 AND id IN (SELECT value FROM json_each(?))').bind(spaceId, JSON.stringify(ids)).all<any>()).results;
}
function meetingValues(b: any, cur: any = {}) {
  const v = { ...cur, ...b };
  const title = str(v.title, 200) || 'Mentoring session';
  const starts = v.starts_at == null || v.starts_at === '' ? null : Number(v.starts_at);
  if (starts !== null && !Number.isFinite(starts)) throw new HttpError(400, 'Choose a date and time');
  const link = str(v.link, 500);
  if (link && !/^https:\/\//i.test(link)) throw new HttpError(400, 'Meeting links must start with https://');
  const minutes = Math.min(Math.max(Math.round(Number(v.minutes) || 30), 5), 600);
  return { title, starts_at: starts, minutes, link, agenda: str(v.agenda, 2000) };
}
const REL_SELECT = `SELECT r.*, u.name AS mentor_name, u.email AS mentor_email,
  (SELECT json_group_array(json_object('id', i.id, 'title', i.title)) FROM relationship_mentees m JOIN items i ON i.id = m.item_id WHERE m.relationship_id = r.id) AS mentees,
  (SELECT COUNT(*) FROM mentoring_meetings x WHERE x.relationship_id = r.id) AS meetings
  FROM relationships r JOIN users u ON u.id = r.mentor_id`;
/** Each relationship and meeting counted once, however many startups are on it, and startups still in the pipeline. */
const TOTALS = `SELECT (SELECT COUNT(DISTINCT m.item_id) FROM relationship_mentees m JOIN relationships r ON r.id = m.relationship_id JOIN items i ON i.id = m.item_id AND i.archived = 0 WHERE r.space_id = ?1) AS benefited,
  (SELECT COUNT(DISTINCT mentor_id) FROM relationships WHERE space_id = ?1) AS used, (SELECT COUNT(*) FROM relationships WHERE space_id = ?1) AS relations,
  (SELECT COUNT(*) FROM mentoring_meetings x JOIN relationships r ON r.id = x.relationship_id WHERE r.space_id = ?1) AS meetings`;
const relRow = (r: any) => ({ ...r, mentees: parse(r.mentees) || [] });

// ---------------------------------------------------------------------------------------------- relationships

on('GET', '/api/spaces/:id/relationships', async ({ env, req, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  const status = new URL(req.url).searchParams.get('status') || '';
  const [rows, counts] = await Promise.all([
    env.DB.prepare(`${REL_SELECT} WHERE r.space_id = ? ${REL_STATUS.includes(status) ? 'AND r.status = ?' : ''} ORDER BY r.status = 'ongoing' DESC, r.at DESC LIMIT 1000`)
      .bind(id, ...(REL_STATUS.includes(status) ? [status] : [])).all<any>(),
    env.DB.prepare('SELECT status, COUNT(*) AS n FROM relationships WHERE space_id = ? GROUP BY status').bind(id).all<any>(),
  ]);
  return json({ rows: rows.results.map(relRow), counts: Object.fromEntries(counts.results.map(c => [c.status, c.n])) });
});

on('POST', '/api/spaces/:id/relationships', async ({ env, req, user, params: [id] }) => {
  const { space } = await requireSpace(env, user, id, 'edit');
  const b = await body(req), kind = b.kind === 'one_time' ? 'one_time' : 'anchor';
  const mentor = await env.DB.prepare('SELECT m.user_id, u.name FROM mentors m JOIN users u ON u.id = m.user_id WHERE m.space_id = ? AND m.user_id = ? AND m.archived = 0').bind(id, str(b.mentor_id, 40)).first<any>();
  if (!mentor) throw new HttpError(400, 'Choose a mentor from this pipeline (add them on the Mentors tab first)');
  const items = await itemsIn(env, id, b.item_ids);
  if (!items.length) throw new HttpError(400, 'Choose at least one startup');
  const rid = uid(), t = now();
  const stmts = [
    env.DB.prepare('INSERT INTO relationships (id,space_id,kind,mentor_id,status,notes,created_by,at) VALUES (?,?,?,?,?,?,?,?)').bind(rid, id, kind, mentor.user_id, 'ongoing', str(b.notes, 2000), user.id, t),
    ...items.map(i => env.DB.prepare('INSERT INTO relationship_mentees (relationship_id,item_id) VALUES (?,?)').bind(rid, i.id)),
  ];
  if (kind === 'one_time') {
    const m = meetingValues(b.meeting || {});
    if (!m.starts_at) throw new HttpError(400, 'A one-time meeting needs a date and time');
    stmts.push(env.DB.prepare('INSERT INTO mentoring_meetings (id,relationship_id,title,starts_at,minutes,link,agenda,status,created_by,at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(uid(), rid, m.title, m.starts_at, m.minutes, m.link, m.agenda, 'upcoming', user.id, t));
  }
  await env.DB.batch(stmts);
  await audit(env, req, user.id, 'mentoring.create', space.name, { kind, mentor: mentor.name, startups: items.length });
  await notifyUsers(env, await participants(env, rid), { kind: 'mentoring', title: kind === 'anchor' ? `Mentoring with ${mentor.name}` : `Mentoring session with ${mentor.name}`, body: items.map(i => i.title).join(', '), link: '/portal' });
  return json({ id: rid });
});

on('PATCH', '/api/relationships/:id', async ({ env, req, user, params: [id] }) => {
  const { rel, as } = await relAccess(env, user, id, 'edit');
  if (as !== 'staff') throw new HttpError(403, 'Only the program team edits relationships');
  const b = await body(req), stmts: D1PreparedStatement[] = [];
  if (b.status !== undefined) { if (!REL_STATUS.includes(b.status)) throw new HttpError(400, 'Unknown status'); stmts.push(env.DB.prepare('UPDATE relationships SET status = ? WHERE id = ?').bind(b.status, id)); }
  if (b.notes !== undefined) stmts.push(env.DB.prepare('UPDATE relationships SET notes = ? WHERE id = ?').bind(str(b.notes, 2000), id));
  if (b.mentor_id !== undefined) {
    const m = await env.DB.prepare('SELECT user_id FROM mentors WHERE space_id = ? AND user_id = ? AND archived = 0').bind(rel.space_id, str(b.mentor_id, 40)).first<any>();
    if (!m) throw new HttpError(400, 'Choose a mentor from this pipeline');
    stmts.push(env.DB.prepare('UPDATE relationships SET mentor_id = ? WHERE id = ?').bind(m.user_id, id));
  }
  if (b.item_ids !== undefined) {
    const items = await itemsIn(env, rel.space_id, b.item_ids);
    if (!items.length) throw new HttpError(400, 'Keep at least one startup');
    stmts.push(env.DB.prepare('DELETE FROM relationship_mentees WHERE relationship_id = ?').bind(id), ...items.map(i => env.DB.prepare('INSERT INTO relationship_mentees (relationship_id,item_id) VALUES (?,?)').bind(id, i.id)));
  }
  if (stmts.length) await env.DB.batch(stmts);
  return json({ ok: true });
});

on('DELETE', '/api/relationships/:id', async ({ env, req, user, params: [id] }) => {
  const { rel, as } = await relAccess(env, user, id, 'edit');
  if (as !== 'staff') throw new HttpError(403, 'Only the program team deletes relationships');
  await env.DB.prepare('DELETE FROM relationships WHERE id = ?').bind(id).run();
  await audit(env, req, user.id, 'mentoring.delete', rel.space_id, rel.kind);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- wall

on('GET', '/api/relationships/:id/wall', async ({ env, user, params: [id] }) => {
  await relAccess(env, user, id);
  const { results } = await env.DB.prepare('SELECT p.*, u.name AS user_name FROM relationship_posts p LEFT JOIN users u ON u.id = p.user_id WHERE p.relationship_id = ? ORDER BY p.at DESC LIMIT 200').bind(id).all();
  return json({ rows: results });
});
on('POST', '/api/relationships/:id/wall', async ({ env, req, user, params: [id] }) => {
  await relAccess(env, user, id);
  const text = str((await body(req)).body, 4000);
  if (!text) throw new HttpError(400, 'Write something first');
  await env.DB.prepare('INSERT INTO relationship_posts (id,relationship_id,user_id,body,at) VALUES (?,?,?,?,?)').bind(uid(), id, user.id, text, now()).run();
  await notifyUsers(env, (await participants(env, id)).filter(u => u !== user.id), { kind: 'mentoring', title: `${user.name} posted on the mentoring wall`, body: text.slice(0, 300), link: '/portal' });
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- meetings

on('GET', '/api/spaces/:id/mentoring-meetings', async ({ env, req, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  const status = new URL(req.url).searchParams.get('status') || '';
  const { results } = await env.DB.prepare(`SELECT x.*, r.kind, r.status AS relationship_status, u.name AS mentor_name, ru.name AS requested_by_name,
      (SELECT json_group_array(i.title) FROM relationship_mentees m JOIN items i ON i.id = m.item_id WHERE m.relationship_id = r.id) AS mentees
    FROM mentoring_meetings x JOIN relationships r ON r.id = x.relationship_id JOIN users u ON u.id = r.mentor_id LEFT JOIN users ru ON ru.id = x.requested_by
    WHERE r.space_id = ? ${MEET_STATUS.includes(status) ? 'AND x.status = ?' : ''} ORDER BY COALESCE(x.starts_at, x.at) DESC LIMIT 2000`)
    .bind(id, ...(MEET_STATUS.includes(status) ? [status] : [])).all<any>();
  const counts = await env.DB.prepare('SELECT x.status, COUNT(*) AS n FROM mentoring_meetings x JOIN relationships r ON r.id = x.relationship_id WHERE r.space_id = ? GROUP BY x.status').bind(id).all<any>();
  return json({ rows: results.map(r => ({ ...r, mentees: parse(r.mentees) || [] })), counts: Object.fromEntries(counts.results.map(c => [c.status, c.n])) });
});

/** Staff and the mentor schedule; a founder's request waits for the mentor or team to confirm it. */
on('POST', '/api/relationships/:id/meetings', async ({ env, req, user, params: [id] }) => {
  const { rel, as } = await relAccess(env, user, id, 'edit');
  if (rel.status !== 'ongoing') throw new HttpError(409, 'Meetings are scheduled on ongoing relationships only');
  const m = meetingValues(await body(req)), mid = uid();
  if (as !== 'mentee' && !m.starts_at) throw new HttpError(400, 'Choose a date and time');
  const status = as === 'mentee' ? 'requested' : 'upcoming';
  await env.DB.prepare('INSERT INTO mentoring_meetings (id,relationship_id,title,starts_at,minutes,link,agenda,status,requested_by,created_by,at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(mid, id, m.title, m.starts_at, m.minutes, m.link, m.agenda, status, as === 'mentee' ? user.id : null, user.id, now()).run();
  await notifyUsers(env, (await participants(env, id)).filter(u => u !== user.id), { kind: 'mentoring', title: status === 'requested' ? `Meeting requested: ${m.title}` : `Meeting scheduled: ${m.title}`, body: m.agenda.slice(0, 300), link: '/portal' });
  return json({ id: mid, status });
});

on('PATCH', '/api/mentoring-meetings/:id', async ({ env, req, user, params: [id] }) => {
  const cur = await env.DB.prepare('SELECT * FROM mentoring_meetings WHERE id = ?').bind(id).first<any>();
  if (!cur) throw new HttpError(404, 'Meeting not found');
  const { as } = await relAccess(env, user, cur.relationship_id, 'edit');
  const b = await body(req);
  // A founder may only withdraw their own request.
  if (as === 'mentee' && !(cur.status === 'requested' && cur.requested_by === user.id && b.status === 'cancelled' && Object.keys(b).length === 1)) throw new HttpError(403, 'Ask your mentor or the program team to change this meeting');
  const status = b.status === undefined ? cur.status : b.status;
  if (!MEET_STATUS.includes(status)) throw new HttpError(400, 'Unknown status');
  const m = meetingValues(b, cur);
  if (status === 'upcoming' && !m.starts_at) throw new HttpError(400, 'Choose a date and time to confirm the meeting');
  await env.DB.prepare('UPDATE mentoring_meetings SET title = ?, starts_at = ?, minutes = ?, link = ?, agenda = ?, status = ? WHERE id = ?').bind(m.title, m.starts_at, m.minutes, m.link, m.agenda, status, id).run();
  if (status !== cur.status) await notifyUsers(env, (await participants(env, cur.relationship_id)).filter(u => u !== user.id), { kind: 'mentoring', title: `Meeting ${status.replace('_', ' ')}: ${m.title}`, link: '/portal' });
  return json({ ok: true });
});

on('POST', '/api/mentoring-meetings/:id/feedback', async ({ env, req, user, params: [id] }) => {
  const cur = await env.DB.prepare('SELECT * FROM mentoring_meetings WHERE id = ?').bind(id).first<any>();
  if (!cur) throw new HttpError(404, 'Meeting not found');
  const { as } = await relAccess(env, user, cur.relationship_id);
  if (as === 'staff') throw new HttpError(403, 'Feedback comes from the mentor and the startup');
  if (cur.status !== 'completed') throw new HttpError(409, 'Feedback opens once the meeting is marked completed');
  const b = await body(req), rating = Math.round(Number(b.rating));
  if (!(rating >= 1 && rating <= 5)) throw new HttpError(400, 'Rate the meeting from 1 to 5');
  await env.DB.prepare('INSERT INTO mentoring_feedback (id,meeting_id,user_id,role,rating,comment,at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(meeting_id,user_id) DO UPDATE SET rating = excluded.rating, comment = excluded.comment, at = excluded.at')
    .bind(uid(), id, user.id, as, rating, str(b.comment, 2000), now()).run();
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- mentors and mentees

on('GET', '/api/spaces/:id/mentors', async ({ env, req, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  const showArchived = new URL(req.url).searchParams.get('archived') === '1';
  const { results } = await env.DB.prepare(`SELECT m.user_id AS id, u.name, u.email, m.expertise, m.archived, m.at,
      (SELECT COUNT(*) FROM relationships r WHERE r.space_id = m.space_id AND r.mentor_id = m.user_id) AS relations,
      (SELECT COUNT(*) FROM mentoring_meetings x JOIN relationships r ON r.id = x.relationship_id WHERE r.space_id = m.space_id AND r.mentor_id = m.user_id AND x.status = 'requested') AS requests,
      (SELECT COUNT(*) FROM mentoring_meetings x JOIN relationships r ON r.id = x.relationship_id WHERE r.space_id = m.space_id AND r.mentor_id = m.user_id AND x.status = 'completed') AS meetings
    FROM mentors m JOIN users u ON u.id = m.user_id WHERE m.space_id = ? ${showArchived ? '' : 'AND m.archived = 0'} ORDER BY m.archived, u.name`).bind(id).all<any>();
  const s = await env.DB.prepare(TOTALS).bind(id).first<any>();
  return json({ rows: results, summary: s });
});

on('POST', '/api/spaces/:id/mentors', async ({ env, req, user, params: [id] }) => {
  const { space } = await requireSpace(env, user, id, 'edit');
  const b = await body(req), email = str(b.email, 254).toLowerCase(), name = str(b.name, 120);
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter the mentor\'s email address');
  let u = await env.DB.prepare('SELECT id, name, roles, disabled FROM users WHERE email = ?').bind(email).first<any>();
  if (u?.disabled) throw new HttpError(409, 'This account is turned off. Turn it on from Access first.');
  if (!u) {
    // A new mentor gets a front-facing account; they sign in with this email to see their mentoring.
    u = { id: uid(), name: name || email.split('@')[0], roles: '[]' };
    await env.DB.prepare("INSERT INTO users (id,email,name,role,created_at) VALUES (?,?,?,'applicant',?)").bind(u.id, email, u.name, now()).run();
  }
  const roles: string[] = parse(u.roles) || [];
  await env.DB.batch([
    ...(roles.includes('Mentor') ? [] : [env.DB.prepare('UPDATE users SET roles = ? WHERE id = ?').bind(JSON.stringify([...roles, 'Mentor']), u.id)]),
    env.DB.prepare('INSERT INTO mentors (space_id,user_id,expertise,archived,added_by,at) VALUES (?,?,?,0,?,?) ON CONFLICT(space_id,user_id) DO UPDATE SET archived = 0, expertise = CASE WHEN excluded.expertise != \'\' THEN excluded.expertise ELSE mentors.expertise END')
      .bind(id, u.id, str(b.expertise, 200), user.id, now()),
  ]);
  await audit(env, req, user.id, 'mentoring.mentor_add', space.name, email);
  await notifyUsers(env, [u.id], { kind: 'mentoring', title: `You are a mentor for ${space.name}`, link: '/portal' });
  return json({ id: u.id });
});

on('PATCH', '/api/spaces/:id/mentors/:uid', async ({ env, req, user, params: [id, uidParam] }) => {
  await requireSpace(env, user, id, 'edit');
  const b = await body(req);
  const r = await env.DB.prepare('UPDATE mentors SET archived = COALESCE(?, archived), expertise = COALESCE(?, expertise) WHERE space_id = ? AND user_id = ?')
    .bind(b.archived === undefined ? null : b.archived ? 1 : 0, b.expertise === undefined ? null : str(b.expertise, 200), id, uidParam).run();
  if (!r.meta.changes) throw new HttpError(404, 'Mentor not found');
  return json({ ok: true });
});

on('GET', '/api/spaces/:id/mentees', async ({ env, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  const { results } = await env.DB.prepare(`SELECT i.id, i.title, i.status, json_extract(i.data, '$.email') AS email,
      (SELECT COUNT(*) FROM relationship_mentees m WHERE m.item_id = i.id) AS relations,
      (SELECT COUNT(*) FROM mentoring_meetings x JOIN relationship_mentees m ON m.relationship_id = x.relationship_id WHERE m.item_id = i.id AND x.status = 'requested') AS requests,
      (SELECT COUNT(*) FROM mentoring_meetings x JOIN relationship_mentees m ON m.relationship_id = x.relationship_id WHERE m.item_id = i.id AND x.status = 'completed') AS meetings
    FROM items i WHERE i.space_id = ? AND i.archived = 0 ORDER BY relations DESC, i.title LIMIT 2000`).bind(id).all<any>();
  const s = await env.DB.prepare(TOTALS).bind(id).first<any>();
  return json({ rows: results, summary: { ...s, benefited: results.filter(r => r.relations > 0).length } });
});

// ---------------------------------------------------------------------------------------------- feedback and analytics

on('GET', '/api/spaces/:id/mentoring-feedback', async ({ env, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  const { results } = await env.DB.prepare(`SELECT f.*, u.name AS user_name, x.title AS meeting, x.starts_at, mu.name AS mentor_name FROM mentoring_feedback f
    JOIN mentoring_meetings x ON x.id = f.meeting_id JOIN relationships r ON r.id = x.relationship_id JOIN users mu ON mu.id = r.mentor_id LEFT JOIN users u ON u.id = f.user_id
    WHERE r.space_id = ? ORDER BY f.at DESC LIMIT 2000`).bind(id).all();
  const pending = await env.DB.prepare(`SELECT COUNT(*) AS n FROM mentoring_meetings x JOIN relationships r ON r.id = x.relationship_id
    WHERE r.space_id = ? AND x.status = 'completed' AND NOT EXISTS (SELECT 1 FROM mentoring_feedback f WHERE f.meeting_id = x.id)`).bind(id).first<any>();
  return json({ rows: results, pending: pending!.n });
});

/** In-app reminder to everyone on a completed meeting who has not left feedback yet. */
on('POST', '/api/spaces/:id/feedback-reminder', async ({ env, req, user, params: [id] }) => {
  const { space } = await requireSpace(env, user, id, 'edit');
  const { results } = await env.DB.prepare(`WITH held AS (SELECT x.id, x.relationship_id, r.mentor_id FROM mentoring_meetings x JOIN relationships r ON r.id = x.relationship_id WHERE r.space_id = ? AND x.status = 'completed')
    SELECT DISTINCT p.user_id FROM (SELECT id, mentor_id AS user_id FROM held
      UNION SELECT h.id, i.applicant_id FROM held h JOIN relationship_mentees m ON m.relationship_id = h.relationship_id JOIN items i ON i.id = m.item_id WHERE i.applicant_id IS NOT NULL) p
    WHERE NOT EXISTS (SELECT 1 FROM mentoring_feedback f WHERE f.meeting_id = p.id AND f.user_id = p.user_id)`).bind(id).all<any>();
  const remind = results.map(r => r.user_id as string);
  await notifyUsers(env, remind, { kind: 'mentoring', title: 'Please share feedback on your mentoring sessions', body: space.name, link: '/portal' });
  await audit(env, req, user.id, 'mentoring.feedback_reminder', space.name, { people: remind.length });
  return json({ reminded: remind.length });
});

on('GET', '/api/spaces/:id/mentoring-analytics', async ({ env, req, user, params: [id] }) => {
  await requireSpace(env, user, id, 'view');
  const year = Number(new URL(req.url).searchParams.get('year')) || Number(istDay().slice(0, 4));
  const from = Date.parse(`${year}-01-01T00:00:00+05:30`), to = Date.parse(`${year + 1}-01-01T00:00:00+05:30`);
  const { results } = await env.DB.prepare(`SELECT CAST(strftime('%m', x.starts_at / 1000, 'unixepoch', '+330 minutes') AS INTEGER) AS month, x.status, r.kind, COUNT(*) AS n
    FROM mentoring_meetings x JOIN relationships r ON r.id = x.relationship_id WHERE r.space_id = ? AND x.starts_at >= ? AND x.starts_at < ? GROUP BY month, x.status, r.kind`).bind(id, from, to).all<any>();
  const months = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, upcoming: 0, completed: 0, cancelled: 0 }));
  const totals: Record<string, { anchor: number; one_time: number }> = { upcoming: { anchor: 0, one_time: 0 }, completed: { anchor: 0, one_time: 0 }, cancelled: { anchor: 0, one_time: 0 } };
  for (const r of results) {
    const k = r.status === 'not_happened' ? 'cancelled' : r.status;
    if (!(k in totals)) continue;
    (months[r.month - 1] as any)[k] += r.n;
    totals[k][r.kind as 'anchor' | 'one_time'] += r.n;
  }
  const s = await env.DB.prepare(TOTALS).bind(id).first<any>();
  return json({ year, months, totals, summary: s });
});

// ---------------------------------------------------------------------------------------------- portal

/** Relationships the signed-in person is part of, as a mentor or as a founder, with their meetings and own feedback. */
on('GET', '/api/portal/mentoring', async ({ env, user }) => {
  const { results } = await env.DB.prepare(`${REL_SELECT} JOIN spaces s ON s.id = r.space_id WHERE s.archived = 0 AND (r.mentor_id = ?1
    OR EXISTS (SELECT 1 FROM relationship_mentees m JOIN items i ON i.id = m.item_id WHERE m.relationship_id = r.id AND i.applicant_id = ?1)) ORDER BY r.status = 'ongoing' DESC, r.at DESC LIMIT 200`).bind(user.id).all<any>();
  const ids = results.map(r => r.id);
  const meetings = ids.length ? (await env.DB.prepare(`SELECT x.*, (SELECT rating FROM mentoring_feedback f WHERE f.meeting_id = x.id AND f.user_id = ?) AS my_rating
    FROM mentoring_meetings x WHERE x.relationship_id IN (SELECT value FROM json_each(?)) ORDER BY COALESCE(x.starts_at, x.at) DESC`).bind(user.id, JSON.stringify(ids)).all<any>()).results : [];
  return json({ rows: results.map(r => ({ ...relRow(r), as: r.mentor_id === user.id ? 'mentor' : 'mentee', schedule: meetings.filter(m => m.relationship_id === r.id) })) });
});
