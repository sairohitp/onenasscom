// Setup (SRS 9, 9.6): the setup hub's live counts and pins, site settings, the holiday calendar (with an optional public
// link), site usage (records, storage, mail delivery) and login history. Settings are validated per key on the way in.
import { requireAdmin, requireOwner, requireStaff } from './access';
import { on, str } from './router';
import { audit, body, EMAIL_RE, Env, HttpError, json, now, uid } from './util';

// ---------------------------------------------------------------------------------------------- settings

const list = (max: number, each = 60) => (v: unknown) => {
  if (!Array.isArray(v)) throw new HttpError(400, 'Expected a list');
  const out = [...new Set(v.map(x => str(x, each)).filter(Boolean))];
  if (out.length > max) throw new HttpError(400, `Up to ${max} options`);
  return out;
};
const url = (label: string) => (v: unknown) => { const s = str(v, 300); if (s && !/^https:\/\/\S+$/i.test(s)) throw new HttpError(400, `The ${label} must start with https://`); return s; };
const zone = (v: unknown) => { const z = str(v, 60); try { new Intl.DateTimeFormat('en', { timeZone: z }); return z; } catch { throw new HttpError(400, 'Choose a valid time zone'); } };

/** Every setting, its default and its check. `public` ones appear on public pages. */
const SETTINGS: Record<string, { def: unknown; check: (v: unknown) => unknown; public?: boolean }> = {
  org_name: { def: 'nasscom', check: v => str(v, 120) || 'nasscom', public: true },
  support_email: { def: '', check: v => { const s = str(v, 254).toLowerCase(); if (s && !EMAIL_RE.test(s)) throw new HttpError(400, 'Enter a valid support email'); return s; }, public: true },
  website: { def: '', check: url('website'), public: true },
  linkedin: { def: '', check: url('LinkedIn link'), public: true },
  x_url: { def: '', check: url('X link'), public: true },
  timezone: { def: 'Asia/Kolkata', check: zone },
  currency: { def: 'INR', check: v => { const c = str(v, 10).toUpperCase(); if (!/^[A-Z]{3}$/.test(c)) throw new HttpError(400, 'Use a three-letter currency code, such as INR'); return c; } },
  working_days: { def: [1, 2, 3, 4, 5], check: v => {
    const d = Array.isArray(v) ? [...new Set(v.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 7))].sort() : [];
    if (!d.length) throw new HttpError(400, 'Choose at least one working day');
    return d;
  }, public: true },
  event_categories: { def: ['Conference', 'Roundtable', 'Workshop', 'Webinar', 'Pitch day', 'Demo day', 'Networking', 'Masterclass', 'Hackathon', 'Other'], check: list(40) },
  notice_categories: { def: ['Promotion', 'Event', 'Deadline', 'Others'], check: list(40) },
  calendar_public: { def: false, check: v => !!v },
  directory_mentors: { def: false, check: v => !!v, public: true },
  directory_startups: { def: false, check: v => !!v, public: true },
  // The public site's menu: which home sections show, and up to 8 extra items linking out or to a content page.
  public_menu: { def: { sections: { repositories: true, calls: true, events: true, calendar: true, directories: true }, items: [] }, public: true, check: v => {
    const m: any = v && typeof v === 'object' ? v : {}, s = m.sections ?? {};
    const sections = Object.fromEntries(['repositories', 'calls', 'events', 'calendar', 'directories'].map(k => [k, s[k] !== false]));
    const items = (Array.isArray(m.items) ? m.items : []).slice(0, 8).map((x: any) => {
      const title = str(x?.title, 30), kind = x?.kind === 'page' ? 'page' : 'link', url = str(x?.url, 500), page = str(x?.page, 60).toLowerCase();
      if (!title) throw new HttpError(400, 'Each menu item needs a title of up to 30 characters');
      if (kind === 'link' && !/^https:\/\/[^\s<>"]+$/i.test(url)) throw new HttpError(400, `The link of ${title} must start with https://`);
      if (kind === 'page' && !/^[a-z0-9-]{1,60}$/.test(page)) throw new HttpError(400, `Choose the page ${title} opens`);
      return { id: str(x?.id, 40) || crypto.randomUUID(), title, kind, url: kind === 'link' ? url : '', page: kind === 'page' ? page : '' };
    });
    return { sections, items };
  } },
  // Retention periods in days, stated on My data and applied once a day.
  retention: { def: { sign_ins: 365, notifications: 180, audit: 730, event_chat: 365 }, check: v => {
    const r: any = v && typeof v === 'object' ? v : {};
    const day = (k: string, d: number, min: number) => { const n = Math.floor(Number(r[k] ?? d)); if (!(n >= min && n <= 3650)) throw new HttpError(400, `Keep ${k.replace('_', ' ')} between ${min} and 3650 days`); return n; };
    return { sign_ins: day('sign_ins', 365, 30), notifications: day('notifications', 180, 30), audit: day('audit', 730, 365), event_chat: day('event_chat', 365, 30) };
  } },
  deal_disclaimer: { def: 'Listings in the deal room are submitted by startups and recorded by nasscom staff for introductions only. nasscom does not verify, endorse or recommend any listing, does not give investment advice and takes no part in any transaction. Investors make their own enquiries and decisions. Treat everything you read here as confidential and do not share it outside your firm.',
    check: v => { const s = str(v, 2000); if (s.length < 40) throw new HttpError(400, 'Write the disclaimer investors accept, at least a sentence'); return s; } },
};

export async function readSettings(env: Env, onlyPublic = false) {
  const { results } = await env.DB.prepare('SELECT key, value FROM site_settings').all<any>();
  const stored = Object.fromEntries(results.map(r => [r.key, r.value]));
  const out: Record<string, unknown> = {};
  for (const [k, s] of Object.entries(SETTINGS)) {
    if (onlyPublic && !s.public) continue;
    try { out[k] = k in stored ? JSON.parse(stored[k]) : s.def; } catch { out[k] = s.def; }
  }
  return out;
}

on('GET', '/api/settings', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare('SELECT s.key, s.updated_at, u.name FROM site_settings s LEFT JOIN users u ON u.id = s.updated_by ORDER BY s.updated_at DESC LIMIT 1').all<any>();
  return json({ settings: await readSettings(env), last: results[0] ?? null });
});

on('PATCH', '/api/settings', async ({ env, req, user }) => {
  requireAdmin(user);
  const b = await body(req), t = now(), changed: string[] = [];
  const cur = await readSettings(env), stmts = [];
  for (const [k, v] of Object.entries(b ?? {})) {
    const s = SETTINGS[k];
    if (!s) throw new HttpError(400, `Unknown setting: ${k}`);
    if (k === 'calendar_public') requireOwner(user);  // publishing a calendar is the superadmin's call
    const val = s.check(v);
    if (JSON.stringify(val) === JSON.stringify(cur[k])) continue;
    changed.push(k);
    stmts.push(env.DB.prepare('INSERT INTO site_settings (key,value,updated_by,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at')
      .bind(k, JSON.stringify(val), user.id, t));
  }
  if (stmts.length) {
    await env.DB.batch(stmts);
    await audit(env, req, user.id, 'settings.update', changed.join(', '));
  }
  return json({ ok: true, changed, settings: await readSettings(env) });
});

/** What is configured, read from the Worker's environment. Never returns a key or secret, only whether it is there. */
on('GET', '/api/settings/integrations', async ({ env, user }) => {
  requireAdmin(user);
  return json({ integrations: [
    { key: 'microsoft', name: 'Microsoft sign-in', purpose: 'Staff and users sign in with Microsoft 365', ready: !!(env.MS_CLIENT_ID && env.MS_CLIENT_SECRET) },
    { key: 'google', name: 'Google sign-in', purpose: 'Users sign in with Google', ready: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) },
    { key: 'mail', name: 'Mail delivery', purpose: 'Announcements, mailings and sign-in codes', ready: env.MAIL_PROVIDER !== 'none' && !!env.MAIL_PROVIDER, detail: env.MAIL_PROVIDER === 'none' ? 'Switched off until the platform tour' : env.MAIL_PROVIDER },
    { key: 'razorpay', name: 'Razorpay payments', purpose: 'Paid event tickets', ready: !!(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET) },
    { key: 'anthropic', name: 'Claude (Anthropic API)', purpose: 'Optional: the assistant words answers and can add web results. Without it, answers come from the records engine alone', ready: !!env.ANTHROPIC_API_KEY },
    { key: 'files', name: 'File storage', purpose: 'Uploads: documents, banners, library and lesson files', ready: !!env.FILES },
    { key: 'limits', name: 'Rate limits', purpose: 'Slows repeated sign-in attempts and heavy public traffic', ready: !!(env.AUTH_LIMIT && env.API_LIMIT) },
  ] });
});

// ---------------------------------------------------------------------------------------------- hub

const PIN_KEYS = ['users', 'groups', 'directory', 'programs', 'pipelines', 'cohorts', 'events', 'learning', 'funding', 'forms', 'mail', 'announcements', 'noticeboard', 'site', 'calendar', 'usage', 'partners', 'audit', 'integrations'];
const todayIst = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

on('GET', '/api/setup', async ({ env, user }) => {
  requireAdmin(user);
  const today = todayIst();
  const c = await env.DB.prepare(`SELECT
    (SELECT COUNT(*) FROM users WHERE disabled = 0) AS users, (SELECT COUNT(*) FROM users WHERE disabled = 0 AND role != 'applicant') AS staff,
    (SELECT COUNT(*) FROM groups) AS groups, (SELECT COUNT(*) FROM organizations) AS organizations, (SELECT COUNT(*) FROM people) AS people,
    (SELECT COUNT(*) FROM programs) AS programs, (SELECT COUNT(*) FROM spaces WHERE role = 'campaign' AND archived = 0) AS pipelines, (SELECT COUNT(*) FROM spaces WHERE role = 'cohort' AND archived = 0) AS cohorts,
    (SELECT COUNT(*) FROM events WHERE status = 'published') AS events, (SELECT COUNT(*) FROM learning_sessions WHERE cancelled = 0 AND starts_at >= ?1) AS sessions,
    (SELECT COUNT(*) FROM courses WHERE status = 'published') AS courses, (SELECT COUNT(*) FROM funds WHERE status != 'closed') AS funds,
    (SELECT COUNT(*) FROM forms) AS forms, (SELECT COUNT(*) FROM mail_templates) AS templates, (SELECT COUNT(*) FROM announcements) AS announcements,
    (SELECT COUNT(*) FROM notices WHERE active = 1 AND (ends_on IS NULL OR ends_on >= ?1)) AS notices,
    (SELECT COUNT(*) FROM holidays WHERE on_date >= ?1) AS holidays, (SELECT COUNT(*) FROM logins WHERE at > ?2) AS logins30,
    (SELECT COALESCE(SUM(size), 0) FROM files) AS bytes, (SELECT COUNT(*) FROM audit WHERE at > ?2) AS audit30,
    (SELECT COUNT(*) FROM corporate_profiles WHERE partner_status = 'current') AS partners`).bind(today, Date.now() - 30 * 86400_000).first<any>()
    .catch(async () => null);
  const pins = await env.DB.prepare("SELECT value FROM user_prefs WHERE user_id = ? AND key = 'setup.pins'").bind(user.id).first<any>();
  return json({ counts: c ?? await fallbackCounts(env, today), pins: pins ? JSON.parse(pins.value) : [] });
});

/** Counts one by one, so a column renamed elsewhere costs one number rather than the whole hub. */
async function fallbackCounts(env: Env, today: string) {
  const one = (sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).first<any>().then(r => r?.n ?? null).catch(() => null);
  const m = Date.now() - 30 * 86400_000;
  const [users, staff, groups, organizations, people, programs, pipelines, cohorts, events, sessions, courses, funds, forms, templates, announcements, notices, holidays, logins30, bytes, audit30] = await Promise.all([
    one('SELECT COUNT(*) n FROM users WHERE disabled = 0'), one("SELECT COUNT(*) n FROM users WHERE disabled = 0 AND role != 'applicant'"), one('SELECT COUNT(*) n FROM groups'),
    one('SELECT COUNT(*) n FROM organizations'), one('SELECT COUNT(*) n FROM people'), one('SELECT COUNT(*) n FROM programs'), one("SELECT COUNT(*) n FROM spaces WHERE role = 'campaign' AND archived = 0"),
    one("SELECT COUNT(*) n FROM spaces WHERE role = 'cohort' AND archived = 0"), one("SELECT COUNT(*) n FROM events WHERE status = 'published'"), one('SELECT COUNT(*) n FROM learning_sessions WHERE cancelled = 0 AND starts_at >= ?', today),
    one("SELECT COUNT(*) n FROM courses WHERE status = 'published'"), one("SELECT COUNT(*) n FROM funds WHERE status != 'closed'"), one('SELECT COUNT(*) n FROM forms'), one('SELECT COUNT(*) n FROM mail_templates'),
    one('SELECT COUNT(*) n FROM announcements'), one('SELECT COUNT(*) n FROM notices WHERE active = 1 AND (ends_on IS NULL OR ends_on >= ?)', today), one('SELECT COUNT(*) n FROM holidays WHERE on_date >= ?', today),
    one('SELECT COUNT(*) n FROM logins WHERE at > ?', m), one('SELECT COALESCE(SUM(size), 0) n FROM files'), one('SELECT COUNT(*) n FROM audit WHERE at > ?', m),
  ]);
  return { users, staff, groups, organizations, people, programs, pipelines, cohorts, events, sessions, courses, funds, forms, templates, announcements, notices, holidays, logins30, bytes, audit30, partners: await one("SELECT COUNT(*) n FROM corporate_profiles WHERE partner_status = 'current'") };
}

on('PUT', '/api/setup/pins', async ({ env, req, user }) => {
  requireAdmin(user);
  const pins = (await body(req)).pins;
  if (!Array.isArray(pins)) throw new HttpError(400, 'Expected a list of cards');
  const clean = [...new Set(pins.map(p => String(p)))].filter(p => PIN_KEYS.includes(p));
  await env.DB.prepare("INSERT INTO user_prefs (user_id,key,value,updated_at) VALUES (?, 'setup.pins', ?, ?) ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
    .bind(user.id, JSON.stringify(clean), now()).run();
  return json({ ok: true, pins: clean });
});

// ---------------------------------------------------------------------------------------------- calendar

const DAY = /^\d{4}-\d{2}-\d{2}$/, MONTH = /^\d{4}-\d{2}$/;
const monthRange = (m: string | null) => {
  const month = m && MONTH.test(m) ? m : todayIst().slice(0, 7);
  const [y, mo] = month.split('-').map(Number) as [number, number];
  const next = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  return { month, from: `${month}-01`, to: `${next}-01` };
};

on('GET', '/api/calendar', async ({ env, req, user }) => {
  requireStaff(user);
  const { month, from, to } = monthRange(new URL(req.url).searchParams.get('month'));
  const [holidays, events, sessions, funds, settings] = await Promise.all([
    env.DB.prepare('SELECT h.*, u.name AS created_by_name FROM holidays h LEFT JOIN users u ON u.id = h.created_by WHERE on_date >= ? AND on_date < ? ORDER BY on_date').bind(from, to).all(),
    env.DB.prepare("SELECT id, title, substr(starts_at, 1, 10) AS on_date, substr(starts_at, 12, 5) AS time, status FROM events WHERE starts_at >= ? AND starts_at < ? AND status != 'draft' ORDER BY starts_at").bind(from, to).all(),
    env.DB.prepare('SELECT id, title, substr(starts_at, 1, 10) AS on_date, substr(starts_at, 12, 5) AS time, cancelled FROM learning_sessions WHERE starts_at >= ? AND starts_at < ? ORDER BY starts_at').bind(from, to).all(),
    env.DB.prepare("SELECT id, name AS title, closes_on AS on_date FROM funds WHERE status != 'closed' AND closes_on >= ? AND closes_on < ? ORDER BY closes_on").bind(from, to).all(),
    readSettings(env),
  ]);
  return json({ month, holidays: holidays.results, events: events.results, sessions: sessions.results, funds: funds.results, working_days: settings.working_days, public: settings.calendar_public });
});

/** The public calendar: holidays, working days and listed, published events. Off unless the superadmin switches it on. */
export async function publicCalendar(env: Env, req: Request) {
  const settings = await readSettings(env);
  if (!settings.calendar_public) throw new HttpError(404, 'Not found');
  const { month, from, to } = monthRange(new URL(req.url).searchParams.get('month'));
  const [holidays, events] = await Promise.all([
    env.DB.prepare('SELECT on_date, name, kind FROM holidays WHERE on_date >= ? AND on_date < ? ORDER BY on_date').bind(from, to).all(),
    env.DB.prepare("SELECT id, title, substr(starts_at, 1, 10) AS on_date, substr(starts_at, 12, 5) AS time FROM events WHERE status = 'published' AND listed = 1 AND starts_at >= ? AND starts_at < ? ORDER BY starts_at").bind(from, to).all(),
  ]);
  return json({ month, org_name: settings.org_name, working_days: settings.working_days, holidays: holidays.results, events: events.results }, 200, { 'cache-control': 'public, max-age=300' });
}

function holidayValues(b: any) {
  const on_date = str(b.on_date, 10), name = str(b.name, 120);
  // A round trip catches dates that do not exist, such as 30 February, which Date would roll into March.
  if (!DAY.test(on_date) || isNaN(Date.parse(on_date)) || new Date(on_date + 'T00:00:00Z').toISOString().slice(0, 10) !== on_date) throw new HttpError(400, `${on_date || 'The date'} is not a valid date`);
  if (!name) throw new HttpError(400, 'Name the holiday');
  return { on_date, name, kind: b.kind === 'optional' ? 'optional' : 'holiday' };
}

on('POST', '/api/holidays', async ({ env, req, user }) => {
  requireAdmin(user);
  const b = await body(req);
  // One holiday, or a list pasted in as "YYYY-MM-DD, Name" lines.
  const rows = ((Array.isArray(b.holidays) ? b.holidays : [b]) as unknown[]).slice(0, 200).map(holidayValues);
  if (!rows.length) throw new HttpError(400, 'Add a holiday');
  const t = now(), res = await env.DB.batch(rows.map(h => env.DB.prepare('INSERT OR IGNORE INTO holidays (id,on_date,name,kind,created_by,at) VALUES (?,?,?,?,?,?)').bind(uid(), h.on_date, h.name, h.kind, user.id, t)));
  const added = res.reduce((a, r) => a + (r.meta.changes || 0), 0);
  await audit(env, req, user.id, 'holiday.add', rows.length === 1 ? `${rows[0]!.on_date} ${rows[0]!.name}` : `${added} holidays`);
  return json({ ok: true, added, skipped: rows.length - added });
});

on('PATCH', '/api/holidays/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const h = holidayValues(await body(req));
  try {
    const r = await env.DB.prepare('UPDATE holidays SET on_date = ?, name = ?, kind = ? WHERE id = ?').bind(h.on_date, h.name, h.kind, id).run();
    if (!r.meta.changes) throw new HttpError(404, 'Holiday not found');
  } catch (e) { if (String(e).includes('UNIQUE')) throw new HttpError(409, 'That holiday is already on the calendar'); throw e; }
  await audit(env, req, user.id, 'holiday.update', `${h.on_date} ${h.name}`);
  return json({ ok: true });
});

on('DELETE', '/api/holidays/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const h = await env.DB.prepare('SELECT on_date, name FROM holidays WHERE id = ?').bind(id).first<any>();
  if (!h) throw new HttpError(404, 'Holiday not found');
  await env.DB.prepare('DELETE FROM holidays WHERE id = ?').bind(id).run();
  await audit(env, req, user.id, 'holiday.delete', `${h.on_date} ${h.name}`);
  return json({ ok: true });
});

// ---------------------------------------------------------------------------------------------- usage and login history

const MONTH_OF = "strftime('%Y-%m', at / 1000, 'unixepoch', '+330 minutes')";

on('GET', '/api/setup/usage', async ({ env, user }) => {
  requireAdmin(user);
  const one = (sql: string) => env.DB.prepare(sql).first<any>().then(r => r?.n ?? 0).catch(() => null);
  const tables: [string, string][] = [['Users', 'users'], ['Organizations', 'organizations'], ['People', 'people'], ['Records in pipelines', 'items'], ['Form responses', 'form_responses'],
    ['Evaluations', 'evaluations'], ['Event registrations', 'registrations'], ['Tickets and grievances', 'tickets'], ['Notifications', 'notifications'], ['Audit entries', 'audit'], ['Files', 'files']];
  const [counts, files, kinds, ann, camp] = await Promise.all([
    Promise.all(tables.map(([, t]) => one(`SELECT COUNT(*) AS n FROM ${t}`))),
    env.DB.prepare(`SELECT ${MONTH_OF} AS month, COUNT(*) AS files, SUM(size) AS bytes FROM files GROUP BY month ORDER BY month DESC LIMIT 12`).all(),
    env.DB.prepare('SELECT owner_kind AS kind, COUNT(*) AS files, SUM(size) AS bytes FROM files GROUP BY owner_kind ORDER BY bytes DESC').all(),
    env.DB.prepare("SELECT status, COUNT(*) AS n FROM announcement_recipients GROUP BY status").all<any>(),
    env.DB.prepare("SELECT status, COUNT(*) AS n FROM campaign_recipients GROUP BY status").all<any>(),
  ]);
  const by = (rows: any[]) => Object.fromEntries(rows.map(r => [r.status, r.n]));
  return json({
    records: tables.map(([label], i) => ({ label, count: counts[i] })),
    storage: { months: files.results, kinds: kinds.results, ready: !!env.FILES },
    mail: [{ type: 'Announcements', ...by(ann.results) }, { type: 'Mailings', ...by(camp.results) }],
  });
});

/** A short, readable client name from a user agent: browser and system, nothing more. */
export function client(ua: string | null) {
  if (!ua) return 'Unknown';
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Other browser';
  const o = /Windows/.test(ua) ? 'Windows' : /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return o ? `${b} on ${o}` : b;
}

on('GET', '/api/setup/logins', async ({ env, req, user }) => {
  requireAdmin(user);
  const p = new URL(req.url).searchParams, q = str(p.get('q'), 120).toLowerCase(), limit = [50, 100, 200, 500].includes(Number(p.get('limit'))) ? Number(p.get('limit')) : 50;
  const { results } = await env.DB.prepare(`SELECT l.id, l.method, l.ua, l.at, u.name, u.email, u.role FROM logins l JOIN users u ON u.id = l.user_id
    WHERE (? = '' OR lower(u.email) LIKE ? OR lower(u.name) LIKE ?) ORDER BY l.at DESC LIMIT ?`).bind(q, `%${q}%`, `%${q}%`, limit).all<any>();
  return json({ logins: results.map(({ ua, ...r }) => ({ ...r, client: client(ua) })) });
});
