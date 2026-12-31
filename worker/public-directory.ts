import { isStaff, requireStaff } from './access';
import { on, parse, str } from './router';
import { readSettings } from './setup';
import { audit, body, Env, HttpError, json, now } from './util';

// Public mentor and startup directories (feature wave 5). Off until the superadmin switches each on under Setup, and
// even then a mentor appears only after they list themselves, and a startup only after its founder lists it or staff
// record that the startup agreed. Contact details are never published; visitors sign in to request a mentor.

const PAGE = 24;
const cursorOf = (req: Request) => Math.max(0, Math.min(5000, Number(new URL(req.url).searchParams.get('cursor')) || 0));
const likeOf = (s: string) => `%${s.toLowerCase().replace(/[%_\\]/g, '\\$&')}%`;

async function isMentor(env: Env, userId: string) {
  const m = await env.DB.prepare('SELECT 1 FROM mentors WHERE user_id = ? AND archived = 0 LIMIT 1').bind(userId).first();
  if (m) return true;
  const r = await env.DB.prepare('SELECT roles FROM users WHERE id = ?').bind(userId).first<any>();
  const roles = parse(r?.roles);
  return Array.isArray(roles) && roles.includes('Mentor');
}
async function foundersOrgs(env: Env, userId: string) {
  const { results } = await env.DB.prepare(`SELECT DISTINCT o.id, o.name, COALESCE(st.listed, 0) AS listed, st.listed_at FROM items i JOIN spaces s ON s.id = i.space_id
    JOIN organizations o ON o.id = json_extract(i.data, '$.startup[0]') JOIN startup_profiles st ON st.org_id = o.id
    WHERE i.applicant_id = ? AND s.role = 'cohort' AND i.archived = 0 AND o.archived = 0 ORDER BY o.name`).bind(userId).all<any>();
  return results;
}

// ================================================================================================ public reads (index.ts calls these)

export async function publicMentors(env: Env, req: Request) {
  if (!(await readSettings(env, true)).directory_mentors) throw new HttpError(404, 'The mentor directory is not published');
  const p = new URL(req.url).searchParams, q = str(p.get('q'), 80), skill = str(p.get('expertise'), 80), offset = cursorOf(req);
  const where = ['mp.listed = 1', 'u.disabled = 0'], args: unknown[] = [];
  if (q) { where.push("(LOWER(u.name) LIKE ? ESCAPE '\\' OR LOWER(mp.headline) LIKE ? ESCAPE '\\' OR LOWER(mp.bio) LIKE ? ESCAPE '\\')"); args.push(likeOf(q), likeOf(q), likeOf(q)); }
  if (skill) { where.push("EXISTS (SELECT 1 FROM mentors m WHERE m.user_id = u.id AND m.archived = 0 AND LOWER(m.expertise) LIKE ? ESCAPE '\\')"); args.push(likeOf(skill)); }
  const { results } = await env.DB.prepare(`SELECT u.id, u.name, mp.headline, mp.bio, mp.linkedin,
      (SELECT group_concat(m.expertise, ', ') FROM mentors m WHERE m.user_id = u.id AND m.archived = 0 AND m.expertise != '') AS expertise,
      (SELECT group_concat(DISTINCT s.name) FROM mentors m JOIN spaces s ON s.id = m.space_id WHERE m.user_id = u.id AND m.archived = 0 AND s.archived = 0) AS programmes
    FROM mentor_profiles mp JOIN users u ON u.id = mp.user_id WHERE ${where.join(' AND ')} ORDER BY u.name COLLATE NOCASE, u.id LIMIT ? OFFSET ?`).bind(...args, PAGE + 1, offset).all<any>();
  const total = offset ? null : (await env.DB.prepare(`SELECT COUNT(*) AS n FROM mentor_profiles mp JOIN users u ON u.id = mp.user_id WHERE ${where.join(' AND ')}`).bind(...args).first<any>())!.n;
  const rows = results.slice(0, PAGE).map(r => ({
    id: r.id, name: r.name, headline: r.headline, bio: r.bio, linkedin: r.linkedin,
    expertise: [...new Set(String(r.expertise ?? '').split(/\s*[,;]\s*/).filter(Boolean))].slice(0, 12),
    programmes: String(r.programmes ?? '').split(',').filter(Boolean),
  }));
  return json({ rows, total, next: results.length > PAGE ? String(offset + PAGE) : null }, 200, { 'cache-control': 'public, max-age=300' });
}

export async function publicStartups(env: Env, req: Request) {
  if (!(await readSettings(env, true)).directory_startups) throw new HttpError(404, 'The startup directory is not published');
  const p = new URL(req.url).searchParams, q = str(p.get('q'), 80), sector = str(p.get('sector'), 80), stage = str(p.get('stage'), 60), offset = cursorOf(req);
  const where = ['st.listed = 1', 'o.archived = 0'], args: unknown[] = [];
  if (q) { where.push("(o.name_key LIKE ? ESCAPE '\\' OR LOWER(o.description) LIKE ? ESCAPE '\\' OR LOWER(o.sector) LIKE ? ESCAPE '\\')"); args.push(likeOf(q), likeOf(q), likeOf(q)); }
  if (sector) { where.push('LOWER(o.sector) = LOWER(?)'); args.push(sector); }
  if (stage) { where.push('LOWER(st.funding_stage) = LOWER(?)'); args.push(stage); }
  const { results } = await env.DB.prepare(`SELECT o.id, o.name, o.sector, o.sub_sector, o.city, o.state, o.website, o.linkedin, o.description, st.founded_year, st.funding_stage, st.business_model
    FROM organizations o JOIN startup_profiles st ON st.org_id = o.id WHERE ${where.join(' AND ')} ORDER BY o.name_key, o.id LIMIT ? OFFSET ?`).bind(...args, PAGE + 1, offset).all<any>();
  const page = results.slice(0, PAGE), ids = page.map(r => r.id);
  // Programme history: cohort records, and campaign records that reached a closing "done" stage (selected or completed).
  const hist = ids.length ? (await env.DB.prepare(`SELECT DISTINCT l.to_item AS org_id, s.name, strftime('%Y', i.created_at / 1000, 'unixepoch', '+330 minutes') AS year
    FROM links l JOIN items i ON i.id = l.from_item JOIN spaces s ON s.id = i.space_id LEFT JOIN stages g ON g.id = i.stage_id
    WHERE l.to_item IN (SELECT value FROM json_each(?)) AND i.archived = 0 AND s.archived = 0 AND (s.role = 'cohort' OR (s.role = 'campaign' AND g.kind = 'done'))`).bind(JSON.stringify(ids)).all<any>()).results : [];
  const total = offset ? null : (await env.DB.prepare(`SELECT COUNT(*) AS n FROM organizations o JOIN startup_profiles st ON st.org_id = o.id WHERE ${where.join(' AND ')}`).bind(...args).first<any>())!.n;
  const facets = offset ? null : {
    sectors: (await env.DB.prepare("SELECT o.sector AS v, COUNT(*) AS n FROM organizations o JOIN startup_profiles st ON st.org_id = o.id WHERE st.listed = 1 AND o.archived = 0 AND o.sector != '' GROUP BY o.sector ORDER BY n DESC LIMIT 40").all<any>()).results,
    stages: (await env.DB.prepare("SELECT st.funding_stage AS v, COUNT(*) AS n FROM organizations o JOIN startup_profiles st ON st.org_id = o.id WHERE st.listed = 1 AND o.archived = 0 AND COALESCE(st.funding_stage, '') != '' GROUP BY st.funding_stage ORDER BY n DESC LIMIT 20").all<any>()).results,
  };
  const rows = page.map(r => ({ ...r, programmes: hist.filter(h => h.org_id === r.id).map(h => ({ name: h.name, year: h.year })) }));
  return json({ rows, total, facets, next: results.length > PAGE ? String(offset + PAGE) : null }, 200, { 'cache-control': 'public, max-age=300' });
}

// ================================================================================================ consent: mentors and founders in the portal

on('GET', '/api/portal/directory-profile', async ({ env, user }) => {
  const [settings, mentor, mp, orgs] = await Promise.all([
    readSettings(env, true), isMentor(env, user.id),
    env.DB.prepare('SELECT listed, headline, bio, linkedin, consented_at FROM mentor_profiles WHERE user_id = ?').bind(user.id).first<any>(), foundersOrgs(env, user.id),
  ]);
  return json({
    mentors_on: !!settings.directory_mentors, startups_on: !!settings.directory_startups, mentor,
    profile: mp ? { ...mp, listed: !!mp.listed } : { listed: false, headline: '', bio: '', linkedin: '', consented_at: null },
    startups: orgs.map(o => ({ id: o.id, name: o.name, listed: !!o.listed, listed_at: o.listed_at })),
  });
});

on('PUT', '/api/portal/directory-profile', async ({ env, req, user }) => {
  if (!(await isMentor(env, user.id))) throw new HttpError(403, 'Only mentors have a directory profile');
  const b = await body(req), listed = !!b.listed;
  const headline = str(b.headline, 120), bio = str(b.bio, 1200), linkedin = str(b.linkedin, 300);
  if (linkedin && !/^https:\/\/(www\.)?linkedin\.com\/\S+$/i.test(linkedin)) throw new HttpError(400, 'Use a LinkedIn profile link starting with https://www.linkedin.com/');
  if (listed && !headline) throw new HttpError(400, 'Write a headline before listing yourself');
  const t = now();
  await env.DB.prepare(`INSERT INTO mentor_profiles (user_id, listed, headline, bio, linkedin, consented_at, updated_at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET listed = excluded.listed, headline = excluded.headline, bio = excluded.bio, linkedin = excluded.linkedin,
      consented_at = CASE WHEN excluded.listed = 1 AND mentor_profiles.listed = 0 THEN excluded.consented_at WHEN excluded.listed = 0 THEN NULL ELSE mentor_profiles.consented_at END, updated_at = excluded.updated_at`)
    .bind(user.id, listed ? 1 : 0, headline, bio, linkedin, listed ? t : null, t).run();
  await audit(env, req, user.id, listed ? 'directory.mentor.list' : 'directory.mentor.unlist', user.id, null);
  return json({ ok: true });
});

on('PUT', '/api/portal/directory-profile/startups/:id', async ({ env, req, user, params: [id] }) => {
  if (!(await foundersOrgs(env, user.id)).some(o => o.id === id)) throw new HttpError(403, 'List only your own startup');
  const listed = !!(await body(req)).listed;
  await env.DB.prepare('UPDATE startup_profiles SET listed = ?, listed_by = ?, listed_at = ? WHERE org_id = ?').bind(listed ? 1 : 0, listed ? user.id : null, listed ? now() : null, id).run();
  await audit(env, req, user.id, listed ? 'directory.startup.list' : 'directory.startup.unlist', id, { by: 'founder' });
  return json({ ok: true });
});

// ================================================================================================ consent recorded by staff

on('GET', '/api/organizations/:id/public-listing', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const r = await env.DB.prepare('SELECT st.listed, st.listed_at, u.name AS listed_by_name, u.role AS listed_by_role FROM startup_profiles st LEFT JOIN users u ON u.id = st.listed_by WHERE st.org_id = ?').bind(id).first<any>();
  if (!r) return json({ startup: false });
  return json({ startup: true, listed: !!r.listed, listed_at: r.listed_at, listed_by_name: r.listed_by_name, by_founder: r.listed_by_role === 'applicant', on: !!(await readSettings(env, true)).directory_startups });
});

on('PUT', '/api/organizations/:id/public-listing', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const b = await body(req), listed = !!b.listed;
  if (listed && b.consent !== true) throw new HttpError(400, 'Confirm that the startup agreed to be listed publicly');
  const r = await env.DB.prepare('SELECT 1 FROM startup_profiles WHERE org_id = ?').bind(id).first();
  if (!r) throw new HttpError(400, 'Only startups can be listed in the public directory');
  await env.DB.prepare('UPDATE startup_profiles SET listed = ?, listed_by = ?, listed_at = ? WHERE org_id = ?').bind(listed ? 1 : 0, listed ? user.id : null, listed ? now() : null, id).run();
  await audit(env, req, user.id, listed ? 'directory.startup.list' : 'directory.startup.unlist', id, { by: isStaff(user) ? 'staff' : 'founder', consent: listed });
  return json({ ok: true });
});
