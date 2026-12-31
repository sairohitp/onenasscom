import { requireAdmin, requireOwner, requireStaff } from './access';
import { notify } from './api';
import { on, str } from './router';
import { campaignTemplate, cohortTemplate, createFromTemplate, TASKS_TEMPLATE, trackerTemplate } from './templates';
import { audit, body, HttpError, json, now, uid } from './util';

// A program is a team (members) that owns pipelines (campaigns) and trackers (engagements, deliverables, partnerships, tasks).

on('GET', '/api/programs/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const program = await env.DB.prepare('SELECT * FROM programs WHERE id = ?').bind(id).first<any>();
  if (!program) throw new HttpError(404, 'Program not found');
  const [members, forms, events] = await Promise.all([
    env.DB.prepare('SELECT m.user_id, m.role, u.name, u.email FROM program_members m JOIN users u ON u.id = m.user_id WHERE m.program_id = ? ORDER BY u.name').bind(id).all(),
    env.DB.prepare("SELECT f.id, f.title, f.type, f.status, f.space_id, (SELECT COUNT(*) FROM form_responses r WHERE r.form_id = f.id) AS responses FROM forms f WHERE f.program_id = ? ORDER BY f.updated_at DESC").bind(id).all(),
    env.DB.prepare('SELECT id, title, starts_at, status FROM events WHERE program_id = ? ORDER BY starts_at DESC LIMIT 20').bind(id).all(),
  ]);
  return json({ program, members: members.results, forms: forms.results, events: events.results });
});

/** Program picker: search, active or archived, favourites first, with the pipelines each holds. */
on('GET', '/api/programs', async ({ env, req, user }) => {
  requireStaff(user);
  const p = new URL(req.url).searchParams, q = str(p.get('q'), 80), status = p.get('status');
  const where: string[] = [], args: unknown[] = [user.id];
  if (q) { const t = `%${q.replace(/[\\%_]/g, m => '\\' + m)}%`; where.push("(pr.name LIKE ? ESCAPE '\\' OR pr.short LIKE ? ESCAPE '\\')"); args.push(t, t); }
  if (status === 'active') where.push('pr.archived = 0');
  if (status === 'inactive') where.push('pr.archived = 1');
  if (p.get('fav') === '1') where.push('f.user_id IS NOT NULL');
  const { results } = await env.DB.prepare(`SELECT pr.id, pr.name, pr.short, pr.archived, pr.created_at, f.user_id IS NOT NULL AS favourite,
    COALESCE((SELECT u.name FROM program_members m JOIN users u ON u.id = m.user_id WHERE m.program_id = pr.id AND m.role = 'lead' ORDER BY u.name LIMIT 1), (SELECT name FROM users WHERE id = pr.lead_id)) AS lead,
    (SELECT COUNT(*) FROM program_members m WHERE m.program_id = pr.id) AS members,
    (SELECT COUNT(*) FROM spaces s WHERE s.program_id = pr.id AND s.archived = 0 AND s.role = 'campaign') AS campaigns,
    (SELECT COUNT(*) FROM spaces s WHERE s.program_id = pr.id AND s.archived = 0 AND s.role = 'cohort') AS cohorts,
    (SELECT COUNT(*) FROM spaces s WHERE s.program_id = pr.id AND s.archived = 0 AND s.role NOT IN ('campaign','cohort')) AS trackers
    FROM programs pr LEFT JOIN program_favourites f ON f.program_id = pr.id AND f.user_id = ?
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY favourite DESC, pr.archived, pr.position, pr.name LIMIT 500`).bind(...args).all();
  return json({ rows: results });
});

on('PUT', '/api/programs/:id/favourite', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  if (!(await env.DB.prepare('SELECT 1 FROM programs WHERE id = ?').bind(id).first())) throw new HttpError(404, 'Program not found');
  if ((await body(req)).on) await env.DB.prepare('INSERT OR IGNORE INTO program_favourites (user_id,program_id,at) VALUES (?,?,?)').bind(user.id, id, now()).run();
  else await env.DB.prepare('DELETE FROM program_favourites WHERE user_id = ? AND program_id = ?').bind(user.id, id).run();
  return json({ ok: true });
});

on('POST', '/api/programs', async ({ env, req, user }) => {
  requireAdmin(user);
  const b = await body(req);
  const name = str(b.name, 80);
  if (!name) throw new HttpError(400, 'Give the program a name');
  const id = uid();
  const pos = (await env.DB.prepare('SELECT COALESCE(MAX(position),0)+1 AS p FROM programs').first<any>())!.p;
  await env.DB.prepare('INSERT INTO programs (id,name,short,description,lead_id,position,created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(id, name, str(b.short, 30) || name, str(b.description, 500), null, pos, now()).run();
  await createFromTemplate(env, TASKS_TEMPLATE, { name: 'Team tasks', key: 'TSK', programId: id, role: 'tasks' });
  await env.DB.prepare('INSERT OR IGNORE INTO program_members (program_id, user_id, role) VALUES (?,?,?)').bind(id, user.id, 'lead').run();
  await audit(env, req, user.id, 'program.create', name);
  return json({ id });
});

on('PATCH', '/api/programs/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const p = await env.DB.prepare('SELECT * FROM programs WHERE id = ?').bind(id).first<any>();
  if (!p) throw new HttpError(404, 'Program not found');
  const b = await body(req);
  if ('archived' in b) requireOwner(user);
  await env.DB.prepare('UPDATE programs SET name = ?, short = ?, description = ?, lead_id = ?, archived = ? WHERE id = ?').bind(
    str(b.name ?? p.name, 80) || p.name, str(b.short ?? p.short, 30) || p.short, str(b.description ?? p.description, 500),
    'lead_id' in b ? (str(b.lead_id, 40) || null) : p.lead_id, 'archived' in b ? +!!b.archived : p.archived, id).run();
  await audit(env, req, user.id, 'archived' in b ? 'program.archive' : 'program.update', p.name);
  return json({ ok: true });
});

on('PUT', '/api/programs/:id/members', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const b = await body(req);
  const list: any[] = Array.isArray(b.members) ? b.members : [];
  if (list.length > 200) throw new HttpError(400, 'Up to 200 members');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM program_members WHERE program_id = ?').bind(id),
    ...list.map(m => env.DB.prepare("INSERT OR IGNORE INTO program_members (program_id, user_id, role) SELECT ?, id, ? FROM users WHERE id = ? AND role != 'applicant'")
      .bind(id, m.role === 'lead' ? 'lead' : 'member', str(m.user_id, 40))),
  ]);
  await audit(env, req, user.id, 'program.members', id, { count: list.length });
  return json({ ok: true });
});

// New campaign (pipeline) or tracker inside a program.
on('POST', '/api/programs/:id/spaces', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  if (!(await env.DB.prepare('SELECT 1 FROM programs WHERE id = ?').bind(id).first())) throw new HttpError(404, 'Program not found');
  const b = await body(req);
  const name = str(b.name, 80);
  if (!name) throw new HttpError(400, 'Give it a name');
  const role = ['campaign', 'cohort', 'tasks', 'engagements', 'deliverables', 'partnerships', 'tracker'].includes(b.role) ? b.role : 'tracker';
  const t = role === 'campaign' ? campaignTemplate(name) : role === 'cohort' ? cohortTemplate(name) : role === 'tasks' ? TASKS_TEMPLATE : trackerTemplate(name);
  const sid = await createFromTemplate(env, t, { name, key: role === 'campaign' ? 'CMP' : role === 'cohort' ? 'STP' : 'TRK', programId: id, role });
  await audit(env, req, user.id, 'space.create', name, { program: id, role });
  return json({ id: sid });
});

// Move a space to another program, or out of all programs.
on('PATCH', '/api/spaces/:id/program', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const b = await body(req);
  const pid = str(b.program_id, 40) || null;
  if (pid && !(await env.DB.prepare('SELECT 1 FROM programs WHERE id = ?').bind(pid).first())) throw new HttpError(404, 'Program not found');
  await env.DB.prepare('UPDATE spaces SET program_id = ? WHERE id = ?').bind(pid, id).run();
  await audit(env, req, user.id, 'space.program', id, { program: pid });
  await notify(env, id, { t: 'space' });
  return json({ ok: true });
});
