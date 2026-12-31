import { isAdmin, isStaff, requireStaff, User } from './access';
import { notifyUsers } from './comms';
import { onOrgSaved } from './intel';
import { rankStanding, type Measures } from './profile-rank';
import { on, parse, str } from './router';
import { audit, body, Env, HttpError, istDay, json, now, uid } from './util';

// Organisation profile at the depth of the Tracxn company profile (feature repository: directory.profile,
// directory.profile-actions; Tracxn SRS section 8). The summary says which of the 19 sections hold data and carries the
// header and Key Metrics; each section then loads on its own as it nears view (T:8.11.5).

const q = (env: Env, sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a);
const J = (v: unknown) => JSON.stringify(v);
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'SGD', 'AED', 'JPY'];
const isDay = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const https = (v: unknown) => { const s = str(v, 500); if (!s) return ''; if (!/^https:\/\/[^\s]+$/i.test(s)) throw new HttpError(400, 'Links must start with https://'); return s; };
const numOrNull = (v: unknown, label: string, min: number | null = 0) => {
  if (v === '' || v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || (min !== null && n < min)) throw new HttpError(400, `Enter a valid ${label}`);
  return n;
};
const pastDay = (v: unknown, label: string, required = false) => {
  if (v === '' || v == null) { if (required) throw new HttpError(400, `Enter the ${label}`); return null; }
  if (!isDay(v)) throw new HttpError(400, `Enter a valid ${label}`);
  if ((v as string) > istDay()) throw new HttpError(400, `The ${label} cannot be in the future`);   // T:16.7.4
  return v as string;
};
const currency = (v: unknown) => { const c = str(v || 'INR', 3).toUpperCase(); if (!CURRENCIES.includes(c)) throw new HttpError(400, 'Choose a supported currency'); return c; };
const list = (v: unknown, max = 40, len = 120) => [...new Set((Array.isArray(v) ? v : []).map(x => str(x, len)).filter(Boolean))].slice(0, max);
const orgOf = async (env: Env, id: string) => {
  const o = await q(env, 'SELECT id, name, sector, sub_sector, kind, parent_id, created_at FROM organizations WHERE id = ? AND archived = 0', id).first<any>();
  if (!o) throw new HttpError(404, 'Organization not found');
  return o;
};
const log = (env: Env, orgId: string, user: User, field: string, before: unknown, after: unknown) =>
  q(env, 'INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)', orgId, user.id, now(), field, before == null ? null : J(before), after == null ? null : J(after));

export const SECTIONS = ['key_metrics', 'about', 'structure', 'market', 'coverage', 'ipo', 'funding', 'valuation', 'people', 'trademarks', 'competitors',
  'financials', 'cap_tables', 'documents', 'investments', 'comparables', 'reports', 'news', 'similars'] as const;
export const METRICS: Record<string, { label: string; money?: boolean; pct?: boolean }> = {
  employees: { label: 'Employees' }, share_price: { label: 'Share price', money: true }, market_cap: { label: 'Market capitalisation', money: true },
  enterprise_value: { label: 'Enterprise value', money: true }, valuation: { label: 'Valuation', money: true }, revenue_run_rate: { label: 'Revenue run rate', money: true },
  customers: { label: 'Customers' }, web_visits: { label: 'Monthly web visits' }, app_downloads: { label: 'App downloads' },
  market_share: { label: 'Market share', pct: true }, share_rank: { label: 'Rank in competitor set' }, dau_mau: { label: 'DAU / MAU', pct: true },
  wau_mau: { label: 'WAU / MAU', pct: true }, d30: { label: 'Day 30 retention', pct: true }, d60: { label: 'Day 60 retention', pct: true },
};
const FIN_ROWS = ['revenue', 'other_income', 'expenses', 'employee_cost', 'ebitda', 'depreciation', 'finance_cost', 'profit_before_tax', 'net_profit',
  'total_assets', 'total_liabilities', 'equity', 'cash', 'borrowings'] as const;

/** Rupee value with the admin's rates, or null when the currency has no rate (never a guessed rate). */
type Rates = Record<string, number>;
const rates = async (env: Env): Promise<Rates> => Object.fromEntries((await q(env, 'SELECT currency, inr FROM fx_rates').all<any>()).results.map(r => [r.currency, r.inr]));
const inr = (amount: number | null | undefined, cur: string, r: Rates) => amount == null ? null : cur === 'INR' ? amount : r[cur] ? amount * r[cur] : null;
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;

// ===================================================================================================== summary

on('GET', '/api/organizations/:id/profile', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const o = await orgOf(env, id);
  const [facts, counts, r, startup] = await Promise.all([
    q(env, 'SELECT * FROM org_facts WHERE org_id = ?', id).first<any>(),
    q(env, `SELECT
      (SELECT COUNT(*) FROM org_entities WHERE org_id = ?1) + (SELECT COUNT(*) FROM organizations WHERE parent_id = ?1 AND archived = 0) + (CASE WHEN ?2 IS NULL THEN 0 ELSE 1 END) AS structure,
      (SELECT COUNT(*) FROM org_metrics WHERE org_id = ?1 AND metric IN ('share_price','market_cap','enterprise_value')) AS market,
      (SELECT COUNT(*) FROM org_rounds WHERE org_id = ?1) AS funding,
      (SELECT COUNT(*) FROM org_rounds WHERE org_id = ?1 AND post_money IS NOT NULL) + (SELECT COUNT(*) FROM org_metrics WHERE org_id = ?1 AND metric = 'valuation') AS valuation,
      (SELECT COUNT(*) FROM people WHERE organization_id = ?1 AND archived = 0) + (SELECT COUNT(*) FROM org_metrics WHERE org_id = ?1 AND metric = 'employees') AS people,
      (SELECT COUNT(*) FROM org_trademarks WHERE org_id = ?1) AS trademarks,
      (SELECT COUNT(*) FROM org_competitors WHERE org_id = ?1) AS competitors,
      (SELECT COUNT(*) FROM org_financials WHERE org_id = ?1) AS financials,
      (SELECT COUNT(*) FROM org_cap_tables WHERE org_id = ?1) AS cap_tables,
      (SELECT COUNT(*) FROM files WHERE owner_kind = 'organization' AND owner_id = ?1) AS documents,
      (SELECT COUNT(DISTINCT round_id) FROM org_round_investors WHERE investor_id = ?1) + (SELECT COUNT(*) FROM org_acquisitions WHERE acquirer_id = ?1) AS investments,
      (SELECT COUNT(*) FROM org_competitors c JOIN org_facts f ON f.org_id = c.competitor_id WHERE c.org_id = ?1 AND f.ticker != '') AS comparables,
      (SELECT COUNT(*) FROM org_news WHERE org_id = ?1) AS news,
      (SELECT COUNT(*) FROM org_milestones WHERE org_id = ?1) AS milestones,
      (SELECT COUNT(*) FROM org_metrics WHERE org_id = ?1 AND metric IN ('market_share','share_rank','dau_mau','wau_mau','d30','d60')) AS share,
      (SELECT COUNT(*) FROM organizations x WHERE x.archived = 0 AND x.id != ?1 AND x.kind = ?3 AND ((?4 != '' AND x.sub_sector = ?4) OR (?5 != '' AND x.sector = ?5))) AS similars`,
      id, o.parent_id, o.kind, o.sub_sector || '', o.sector || '').first<any>(),
    rates(env),
    q(env, 'SELECT founded_year, funding_stage, employees, annual_revenue FROM startup_profiles WHERE org_id = ?', id).first<any>(),
  ]);
  const f = facts ? { ...facts, other_markets: parse(facts.other_markets), geographies: parse(facts.geographies), mobile_apps: parse(facts.mobile_apps), vendors: parse(facts.vendors), key_metrics: parse(facts.key_metrics) } : null;
  const reports = await relatedReports(env, o, true);
  const has: Record<string, number> = {
    about: 1, coverage: o.sector || o.sub_sector || (f && (f.other_markets.length || f.geographies.length)) ? 1 : 0,
    ipo: f?.ipo_on ? 1 : 0, reports: reports.length, ...Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Number(v) || 0])),
  };
  if (f?.ticker) has.market = Math.max(has.market, 1);
  const metrics = await keyMetrics(env, id, o, r, startup, has);
  has.key_metrics = metrics.some(m => m.value != null) ? 1 : 0;
  return json({ facts: f, has, sections: SECTIONS.filter(s => has[s]), key_metrics: metrics, chosen: f?.key_metrics ?? [], metric_catalogue: METRICS,
    standing: await standing(env, id, r), currencies: CURRENCIES });
});

/** The 13 Key Metrics of the Tracxn profile, each with its source flag and a series for its sparkline. */
async function keyMetrics(env: Env, id: string, o: any, r: Rates, startup: any, has: Record<string, number>) {
  const [rounds, metrics, fin, acq] = await Promise.all([
    q(env, 'SELECT round, announced_on, amount, currency, estimated, is_grant, post_money, investors FROM org_rounds WHERE org_id = ? ORDER BY announced_on', id).all<any>(),
    q(env, "SELECT metric, as_of, value, currency, estimated FROM org_metrics WHERE org_id = ? AND metric IN ('employees','market_cap','valuation','enterprise_value') ORDER BY as_of", id).all<any>(),
    q(env, 'SELECT f.period_end, f.revenue, f.ebitda, f.currency, f.estimated FROM org_financials f WHERE f.org_id = ? AND f.revenue IS NOT NULL ORDER BY f.period_end', id).all<any>(),
    q(env, "SELECT (SELECT COUNT(*) FROM org_acquisitions WHERE target_id = ?1 AND status = 'completed') AS acquired, (SELECT announced_on FROM org_acquisitions WHERE target_id = ?1 AND status = 'completed' ORDER BY announced_on DESC LIMIT 1) AS acquired_on", id).first<any>(),
  ]);
  const eq = rounds.results.filter(x => !x.is_grant && x.amount != null);
  let run = 0; const fundSeries = eq.map(x => { const v = inr(x.amount, x.currency, r); if (v != null) run += v; return { at: x.announced_on, v: run, est: x.estimated }; });
  const last = rounds.results[rounds.results.length - 1];
  const post = rounds.results.filter(x => x.post_money != null);
  const series = (m: string) => metrics.results.filter(x => x.metric === m).map(x => ({ at: x.as_of, v: x.currency ? inr(x.value, x.currency, r) : x.value, est: x.estimated }));
  const emp = series('employees'), mcap = series('market_cap'), ev = series('enterprise_value');
  const rev = fin.results.map(x => ({ at: x.period_end, v: inr(x.revenue, x.currency, r), est: x.estimated }));
  const investors = new Set(rounds.results.flatMap(x => String(x.investors || '').split(',').map((s: string) => s.trim().toLowerCase()).filter(Boolean)));
  const linked = (await q(env, 'SELECT COUNT(DISTINCT i.investor_id) AS n FROM org_round_investors i JOIN org_rounds x ON x.id = i.round_id WHERE x.org_id = ?', id).first<any>()).n;
  const lastRev = rev[rev.length - 1]?.v ?? null, lastEv = ev[ev.length - 1]?.v ?? null;
  const st = await standing(env, id, r);
  /** Rupees when a rate exists, otherwise the figure in its own currency, so nothing is hidden for want of a rate. */
  const money = (amount: number | null | undefined, cur: string) => { if (amount == null) return { value: null, currency: 'INR' }; const v = inr(amount, cur, r); return v == null ? { value: amount, currency: cur } : { value: v, currency: 'INR' }; };
  const lastPost = post[post.length - 1];
  const out = [
    { key: 'total_equity_funding', label: 'Total equity funding', money: true, value: fundSeries.length ? run : null, estimated: eq.some(x => x.estimated), series: fundSeries, section: 'funding' },
    { key: 'market_cap', label: 'Market capitalisation', money: true, value: mcap[mcap.length - 1]?.v ?? null, estimated: !!mcap[mcap.length - 1]?.est, series: mcap, section: 'market' },
    { key: 'latest_round', label: 'Latest funding round', text: last ? `${last.round}${last.announced_on ? `, ${last.announced_on}` : ''}` : startup?.funding_stage || null, ...money(last?.amount, last?.currency ?? 'INR'), money: true, estimated: !!last?.estimated, series: [], section: 'funding' },
    { key: 'post_money', label: 'Post-money valuation', money: true, ...money(lastPost?.post_money, lastPost?.currency ?? 'INR'), text: lastPost ? `${lastPost.round}${lastPost.announced_on ? `, ${lastPost.announced_on}` : ''}` : null, estimated: !!post[post.length - 1]?.estimated, series: post.map(x => ({ at: x.announced_on, v: inr(x.post_money, x.currency, r), est: x.estimated })), section: 'valuation' },
    { key: 'competitors', label: 'Competitors', value: has.competitors || null, series: [], section: 'competitors' },
    { key: 'ev_revenue', label: 'EV / revenue', ratio: true, value: lastEv != null && lastRev ? lastEv / lastRev : null, series: [], section: 'comparables' },
    { key: 'investors', label: 'Investors', value: Math.max(investors.size, linked) || null, series: [], section: 'funding' },
    { key: 'ranked', label: 'Rank among competitors', text: st ? `${ordinal(st.ranks.overall)} of ${st.size}` : null, value: null, series: [], section: 'competitors' },
    { key: 'annual_revenue', label: 'Annual revenue', money: true, value: lastRev, estimated: !!rev[rev.length - 1]?.est, series: rev, section: 'financials', text: lastRev == null ? startup?.annual_revenue || null : null },
    { key: 'employees', label: 'Employees', value: emp[emp.length - 1]?.v ?? null, estimated: !!emp[emp.length - 1]?.est, series: emp, section: 'people', text: !emp.length ? startup?.employees || null : null },
    { key: 'investments', label: 'Investments and acquisitions', value: has.investments || null, series: [], section: 'investments' },
    { key: 'similars', label: 'Similar companies', value: has.similars || null, series: [], section: 'similars' },
    { key: 'exit', label: 'Exit details', text: acq?.acquired ? `Acquired${acq.acquired_on ? `, ${acq.acquired_on}` : ''}` : null, value: null, series: [], section: 'investments' },
  ];
  return out;
}
const ordinal = (n: number) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

/**
 * Ranks within the competitor set (the company and its active competitors), on four measures held in onenasscom:
 * size (equity funding), execution (latest revenue), growth (employee growth over about a year) and team (current people
 * with a role on record). Overall is the mean of the four ranks; the score is where overall falls in the set.
 */
async function standing(env: Env, id: string, r: Rates) {
  const set = (await q(env, `SELECT ?1 AS id UNION SELECT c.competitor_id FROM org_competitors c JOIN organizations x ON x.id = c.competitor_id
    LEFT JOIN org_facts f ON f.org_id = x.id WHERE c.org_id = ?1 AND x.archived = 0 AND COALESCE(c.relevant, 1) = 1 AND COALESCE(f.status, 'active') IN ('active','public')`, id).all<any>()).results.map(x => x.id);
  if (set.length < 2) return null;
  const ids = J(set);
  const [fund, rev, emp, team] = await Promise.all([
    q(env, 'SELECT org_id, amount, currency FROM org_rounds WHERE org_id IN (SELECT value FROM json_each(?)) AND is_grant = 0 AND amount IS NOT NULL', ids).all<any>(),
    q(env, 'SELECT org_id, revenue, currency, period_end FROM org_financials WHERE org_id IN (SELECT value FROM json_each(?)) AND revenue IS NOT NULL ORDER BY period_end', ids).all<any>(),
    q(env, "SELECT org_id, as_of, value FROM org_metrics WHERE org_id IN (SELECT value FROM json_each(?)) AND metric = 'employees' ORDER BY as_of", ids).all<any>(),
    q(env, "SELECT organization_id AS org_id, COUNT(*) AS n FROM people WHERE organization_id IN (SELECT value FROM json_each(?)) AND archived = 0 AND former = 0 AND designation != '' GROUP BY organization_id", ids).all<any>(),
  ]);
  const m: Record<string, Record<string, number | null>> = Object.fromEntries(set.map(s => [s, { size: null, execution: null, growth: null, team: null }]));
  for (const x of fund.results) { const v = inr(x.amount, x.currency, r); if (v != null) m[x.org_id].size = (m[x.org_id].size ?? 0) + v; }
  for (const x of rev.results) { const v = inr(x.revenue, x.currency, r); if (v != null) m[x.org_id].execution = v; }
  const byOrg: Record<string, { as_of: string; value: number }[]> = {};
  for (const x of emp.results) (byOrg[x.org_id] ??= []).push(x);
  for (const [o, pts] of Object.entries(byOrg)) {
    const lastP = pts[pts.length - 1], yearAgo = new Date(Date.parse(lastP.as_of) - 365 * 86400e3).toISOString().slice(0, 10);
    const base = [...pts].reverse().find(p => p.as_of <= yearAgo);
    if (base && base.value > 0) m[o].growth = (lastP.value - base.value) / base.value;
  }
  for (const x of team.results) m[x.org_id].team = x.n;
  return rankStanding(id, m as Record<string, Measures>);
}

/** Insights Studio reports that mention the organisation by name or record, or that cover its sector. */
async function relatedReports(env: Env, o: any, countOnly = false) {
  const { results } = await q(env, `SELECT r.id, r.name, r.description, r.updated_at, u.name AS owner_name FROM insight_reports r LEFT JOIN users u ON u.id = r.owner_id
    WHERE r.shared = 1 AND (r.spec LIKE ?1 OR r.name LIKE ?2 OR r.description LIKE ?2 OR (?3 != '' AND r.spec LIKE ?4)) ORDER BY r.updated_at DESC LIMIT ${countOnly ? 50 : 100}`,
    `%${o.id}%`, `%${o.name.replace(/[%_]/g, '')}%`, o.sector || '', `%"${(o.sector || '').replace(/[%_"]/g, '')}"%`).all<any>();
  return results;
}

// ===================================================================================================== sections

on('GET', '/api/organizations/:id/profile/:section', async ({ env, user, params: [id, section] }) => {
  requireStaff(user);
  const o = await orgOf(env, id);
  const r = await rates(env);
  switch (section) {
    case 'about': {
      const [full, facts, people, entities, apps, startup] = await Promise.all([
        q(env, 'SELECT o.*, (SELECT MIN(at) FROM history WHERE item_id = o.id) AS first_on FROM organizations o WHERE o.id = ?', id).first<any>(),
        q(env, 'SELECT f.*, fl.name AS capture_name FROM org_facts f LEFT JOIN files fl ON fl.id = f.capture_file_id WHERE f.org_id = ?', id).first<any>(),
        q(env, "SELECT id, full_name, designation, email, linkedin, is_founder FROM people WHERE organization_id = ? AND archived = 0 AND former = 0 AND (is_founder = 1 OR is_signatory = 1 OR designation LIKE '%founder%' OR designation LIKE '%ceo%' OR designation LIKE '%chief%' OR designation LIKE '%director%' OR designation LIKE '%head%') ORDER BY is_founder DESC, full_name LIMIT 12", id).all<any>(),
        q(env, `SELECT e.*, (SELECT period FROM org_financials f WHERE f.entity_id = e.id ORDER BY period_end DESC LIMIT 1) AS latest_period,
          (SELECT COUNT(*) FROM org_financials f WHERE f.entity_id = e.id) AS statements FROM org_entities e WHERE e.org_id = ? ORDER BY e.name`, id).all<any>(),
        q(env, "SELECT id, name, relation FROM organizations WHERE parent_id = ? AND archived = 0 ORDER BY name_key", id).all<any>(),
        q(env, 'SELECT technology FROM startup_profiles WHERE org_id = ?', id).first<any>(),
      ]);
      return json({ organization: { ...full, tags: parse(full.tags) }, facts: facts ? { ...facts, mobile_apps: parse(facts.mobile_apps), vendors: parse(facts.vendors) } : null,
        key_people: people.results, entities: entities.results, subsidiaries: apps.results, technologies: parse(startup?.technology ?? null) });
    }
    case 'structure': {
      const [entities, children, parent] = await Promise.all([
        q(env, `SELECT e.*, (SELECT revenue FROM org_financials f WHERE f.entity_id = e.id ORDER BY period_end DESC LIMIT 1) AS revenue,
          (SELECT currency FROM org_financials f WHERE f.entity_id = e.id ORDER BY period_end DESC LIMIT 1) AS currency,
          (SELECT period FROM org_financials f WHERE f.entity_id = e.id ORDER BY period_end DESC LIMIT 1) AS period FROM org_entities e WHERE e.org_id = ? ORDER BY e.name`, id).all<any>(),
        q(env, 'SELECT id, name, relation, city, country FROM organizations WHERE parent_id = ? AND archived = 0 ORDER BY name_key', id).all<any>(),
        o.parent_id ? q(env, 'SELECT id, name FROM organizations WHERE id = ?', o.parent_id).first<any>() : Promise.resolve(null),
      ]);
      return json({ entities: entities.results, children: children.results, parent });
    }
    case 'market': {
      const [facts, pts] = await Promise.all([
        q(env, 'SELECT ticker, exchange FROM org_facts WHERE org_id = ?', id).first<any>(),
        q(env, "SELECT id, metric, as_of, value, currency, source, estimated, source_url FROM org_metrics WHERE org_id = ? AND metric IN ('share_price','market_cap','enterprise_value') ORDER BY as_of", id).all<any>(),
      ]);
      const price = pts.results.filter(x => x.metric === 'share_price');
      const lastP = price[price.length - 1];
      const yearAgo = lastP ? new Date(Date.parse(lastP.as_of) - 365 * 86400e3).toISOString().slice(0, 10) : '';
      const yr = price.filter(x => x.as_of > yearAgo).map(x => x.value);
      return json({ ticker: facts?.ticker ?? '', exchange: facts?.exchange ?? '', points: pts.results, range52: yr.length ? { low: Math.min(...yr), high: Math.max(...yr) } : null });
    }
    case 'coverage': {
      const facts = await q(env, 'SELECT other_markets, geographies FROM org_facts WHERE org_id = ?', id).first<any>();
      const full = await q(env, 'SELECT sector, sub_sector, city, state, country FROM organizations WHERE id = ?', id).first<any>();
      return json({ sector: full.sector, sub_sector: full.sub_sector, other_markets: parse(facts?.other_markets ?? '[]'), geographies: parse(facts?.geographies ?? '[]'), home: [full.city, full.state, full.country].filter(Boolean).join(', ') });
    }
    case 'ipo':
      return json(await q(env, 'SELECT ticker, exchange, ipo_on, ipo_price, ipo_raised, ipo_currency, ipo_notes FROM org_facts WHERE org_id = ?', id).first<any>() ?? {});
    case 'funding': {
      const [rounds, links] = await Promise.all([
        q(env, 'SELECT r.*, f.name AS file_name FROM org_rounds r LEFT JOIN files f ON f.id = r.file_id WHERE r.org_id = ? ORDER BY r.announced_on DESC, r.created_at DESC', id).all<any>(),
        q(env, 'SELECT i.round_id, i.investor_id, i.lead, o.name FROM org_round_investors i JOIN org_rounds x ON x.id = i.round_id JOIN organizations o ON o.id = i.investor_id WHERE x.org_id = ?', id).all<any>(),
      ]);
      const caps = (await q(env, 'SELECT id, round_id, as_of FROM org_cap_tables WHERE org_id = ? AND round_id IS NOT NULL', id).all<any>()).results;
      const rows = rounds.results.map(x => ({ ...x, linked: links.results.filter(l => l.round_id === x.id), cap_table: caps.find(c => c.round_id === x.id) ?? null,
        amount_inr: inr(x.amount, x.currency, r), ev_revenue: x.post_money != null && x.revenue_ttm ? x.post_money / x.revenue_ttm : null }));
      const eq = rows.filter(x => !x.is_grant);
      const names = new Set<string>(), leads = new Set<string>();
      for (const x of rows) {
        for (const n of String(x.investors || '').split(',').map((s: string) => s.trim()).filter(Boolean)) names.add(n.toLowerCase());
        for (const n of String(x.lead_investors || '').split(',').map((s: string) => s.trim()).filter(Boolean)) leads.add(n.toLowerCase());
        for (const l of x.linked) { names.add(l.name.toLowerCase()); if (l.lead) leads.add(l.name.toLowerCase()); }
      }
      const lastEv = rows.find(x => x.ev_revenue != null);
      const total = eq.reduce((a, x) => a + (x.amount_inr ?? 0), 0);
      const missing = eq.filter(x => x.amount != null && x.amount_inr == null).length;
      return json({ rounds: rows, summary: {
        rounds: { value: rows.length, breakdown: `${eq.length} equity, ${rows.length - eq.length} grant` },
        funding: { value: eq.length ? total : null, breakdown: eq[0] ? `Latest: ${eq[0].round}${eq[0].announced_on ? `, ${eq[0].announced_on}` : ''}` : '', missing },
        investors: { value: names.size, breakdown: `${leads.size} lead${leads.size === 1 ? '' : 's'}` },
        ev_revenue: { value: lastEv?.ev_revenue ?? null, breakdown: lastEv ? `${lastEv.round}${lastEv.announced_on ? `, ${lastEv.announced_on}` : ''}` : '' },
      } });
    }
    case 'valuation': {
      const [rounds, pts] = await Promise.all([
        q(env, 'SELECT id, round, announced_on, currency, pre_money, post_money, amount, estimated, source_url FROM org_rounds WHERE org_id = ? AND post_money IS NOT NULL ORDER BY announced_on', id).all<any>(),
        q(env, "SELECT id, as_of, value, currency, source, estimated, source_url FROM org_metrics WHERE org_id = ? AND metric = 'valuation' ORDER BY as_of", id).all<any>(),
      ]);
      const hist = [...rounds.results.map(x => ({ at: x.announced_on, value: x.post_money, currency: x.currency, event: `${x.round} (post-money)`, estimated: x.estimated, source_url: x.source_url, round_id: x.id })),
        ...pts.results.map(x => ({ at: x.as_of, value: x.value, currency: x.currency || 'INR', event: 'Valuation', estimated: x.estimated, source_url: x.source_url, metric_id: x.id }))]
        .sort((a, b) => String(a.at).localeCompare(String(b.at)))
        .map((x, i, all) => {
          const v = inr(x.value, x.currency, r), p = i ? all[i - 1] : null, prev = p ? inr(p.value, p.currency, r) : null;
          const step = !p ? null : p.currency === x.currency && p.value ? x.value / p.value : v != null && prev ? v / prev : null;
          return { ...x, value_inr: v, step_up: step };
        });
      return json({ history: hist, latest: hist[hist.length - 1] ?? null });
    }
    case 'people': {
      const [people, counts] = await Promise.all([
        q(env, 'SELECT id, full_name, designation, email, linkedin, is_founder, is_signatory, former FROM people WHERE organization_id = ? AND archived = 0 ORDER BY former, is_founder DESC, full_name', id).all<any>(),
        q(env, "SELECT id, as_of, value, source, estimated, source_url FROM org_metrics WHERE org_id = ? AND metric = 'employees' ORDER BY as_of", id).all<any>(),
      ]);
      const bySource: Record<string, any> = {};
      for (const c of counts.results) bySource[c.source] = c;   // latest per source, as points are in date order
      return json({ people: people.results, counts: counts.results, latest_by_source: bySource });
    }
    case 'trademarks':
      return json({ rows: (await q(env, 'SELECT * FROM org_trademarks WHERE org_id = ? ORDER BY COALESCE(registered_on, filed_on) DESC', id).all<any>()).results });
    case 'competitors': return json(await competitors(env, id, r, 'active'));
    case 'financials': {
      const [ents, rows] = await Promise.all([
        q(env, 'SELECT id, name, registration_no FROM org_entities WHERE org_id = ? ORDER BY name', id).all<any>(),
        q(env, 'SELECT f.*, fl.name AS file_name FROM org_financials f LEFT JOIN files fl ON fl.id = f.file_id WHERE f.org_id = ? ORDER BY f.period_end', id).all<any>(),
      ]);
      return json({ entities: ents.results, statements: rows.results, rows: FIN_ROWS });
    }
    case 'cap_tables': {
      const [tables, holders] = await Promise.all([
        q(env, 'SELECT c.*, r.round AS round_name, f.name AS file_name FROM org_cap_tables c LEFT JOIN org_rounds r ON r.id = c.round_id LEFT JOIN files f ON f.id = c.file_id WHERE c.org_id = ? ORDER BY c.as_of DESC', id).all<any>(),
        q(env, 'SELECT h.*, o.name AS holder_org_name FROM org_cap_holders h JOIN org_cap_tables c ON c.id = h.cap_table_id LEFT JOIN organizations o ON o.id = h.holder_org_id WHERE c.org_id = ? ORDER BY h.pct DESC', id).all<any>(),
      ]);
      return json({ tables: tables.results.map(t => ({ ...t, holders: holders.results.filter(h => h.cap_table_id === t.id) })) });
    }
    case 'documents':
      return json({ rows: (await q(env, "SELECT f.id, f.name, f.type, f.size, f.folder, f.at, u.name AS uploaded_by_name FROM files f LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.owner_kind = 'organization' AND f.owner_id = ? ORDER BY f.at DESC", id).all<any>()).results });
    case 'investments': {
      const [inv, acq] = await Promise.all([
        q(env, `SELECT x.id AS round_id, x.round, x.announced_on, x.amount, x.currency, i.lead, o.id AS org_id, o.name, o.sector, o.country,
          COALESCE(f.status, 'active') AS status FROM org_round_investors i JOIN org_rounds x ON x.id = i.round_id JOIN organizations o ON o.id = x.org_id
          LEFT JOIN org_facts f ON f.org_id = o.id WHERE i.investor_id = ? AND o.archived = 0 ORDER BY x.announced_on DESC`, id).all<any>(),
        q(env, `SELECT a.*, o.sector, o.country FROM org_acquisitions a LEFT JOIN organizations o ON o.id = a.target_id WHERE a.acquirer_id = ? ORDER BY a.announced_on DESC`, id).all<any>(),
      ]);
      const acquiredBy = await q(env, 'SELECT a.*, o.name AS acquirer_name FROM org_acquisitions a JOIN organizations o ON o.id = a.acquirer_id WHERE a.target_id = ? ORDER BY a.announced_on DESC', id).all<any>();
      return json({ investments: inv.results.map(x => ({ ...x, kind: 'investment' })), acquisitions: acq.results, acquired_by: acquiredBy.results });
    }
    case 'comparables': {
      const set = (await q(env, `SELECT ?1 AS id UNION SELECT c.competitor_id FROM org_competitors c JOIN org_facts f ON f.org_id = c.competitor_id WHERE c.org_id = ?1 AND f.ticker != ''`, id).all<any>()).results.map(x => x.id);
      const ids = J(set);
      const [orgs, mets, fins] = await Promise.all([
        q(env, "SELECT o.id, o.name, f.ticker, f.exchange FROM organizations o LEFT JOIN org_facts f ON f.org_id = o.id WHERE o.id IN (SELECT value FROM json_each(?))", ids).all<any>(),
        q(env, "SELECT org_id, metric, value, currency, as_of FROM org_metrics WHERE org_id IN (SELECT value FROM json_each(?)) AND metric IN ('market_cap','enterprise_value') ORDER BY as_of", ids).all<any>(),
        q(env, 'SELECT org_id, revenue, ebitda, net_profit, currency, period_end FROM org_financials WHERE org_id IN (SELECT value FROM json_each(?)) ORDER BY period_end', ids).all<any>(),
      ]);
      const rows = orgs.results.map(x => {
        const lastM = (k: string) => { const p = mets.results.filter(m => m.org_id === x.id && m.metric === k).pop(); return p ? inr(p.value, p.currency || 'INR', r) : null; };
        const fin = fins.results.filter(f => f.org_id === x.id).pop();
        const mc = lastM('market_cap'), ev = lastM('enterprise_value');
        const rev = fin ? inr(fin.revenue, fin.currency, r) : null, eb = fin ? inr(fin.ebitda, fin.currency, r) : null, np = fin ? inr(fin.net_profit, fin.currency, r) : null;
        return { ...x, self: x.id === id, market_cap: mc, enterprise_value: ev, revenue: rev, ebitda: eb, period: fin?.period_end ?? null,
          ev_revenue: ev != null && rev ? ev / rev : null, ev_ebitda: ev != null && eb ? ev / eb : null, pe: mc != null && np && np > 0 ? mc / np : null };
      });
      const peers = rows.filter(x => !x.self);
      const agg = (fn: (xs: number[]) => number | null) => Object.fromEntries(['market_cap', 'enterprise_value', 'revenue', 'ev_revenue', 'ev_ebitda', 'pe'].map(k => [k, fn(peers.map(p => (p as any)[k]).filter((v: any) => v != null))]));
      return json({ rows, mean: agg(mean), median: agg(median) });
    }
    case 'reports': return json({ rows: await relatedReports(env, o) });
    case 'news': return json({ rows: (await q(env, 'SELECT n.*, u.name AS added_by_name FROM org_news n LEFT JOIN users u ON u.id = n.created_by WHERE n.org_id = ? ORDER BY n.published_on DESC LIMIT 500', id).all<any>()).results });
    case 'similars': {
      const { results } = await q(env, `SELECT o.id, o.name, o.sector, o.sub_sector, o.city, o.country, s.founded_year, s.funding_stage,
        (SELECT SUM(amount) FROM org_rounds WHERE org_id = o.id AND currency = 'INR' AND is_grant = 0) AS funding_inr
        FROM organizations o LEFT JOIN startup_profiles s ON s.org_id = o.id LEFT JOIN org_facts f ON f.org_id = o.id
        WHERE o.archived = 0 AND o.id != ?1 AND o.kind = ?2 AND COALESCE(f.status, 'active') IN ('active','public')
          AND ((?3 != '' AND o.sub_sector = ?3) OR (?4 != '' AND o.sector = ?4))
          AND o.id NOT IN (SELECT competitor_id FROM org_competitors WHERE org_id = ?1)
        ORDER BY (o.sub_sector = ?3) DESC, o.updated_at DESC LIMIT 50`, id, o.kind, o.sub_sector || '', o.sector || '').all<any>();
      return json({ rows: results });
    }
    // Further tabs
    case 'landscape': return json(await competitors(env, id, r, 'all'));
    case 'share': {
      const pts = await q(env, "SELECT id, metric, as_of, value, source, estimated FROM org_metrics WHERE org_id = ? AND metric IN ('market_share','share_rank','dau_mau','wau_mau','d30','d60') ORDER BY as_of", id).all<any>();
      const latest: Record<string, any> = {};
      for (const p of pts.results) latest[p.metric] = p;
      return json({ points: pts.results, latest });
    }
    case 'metrics': {
      const [miles, fin, mets] = await Promise.all([
        q(env, 'SELECT m.*, u.name AS added_by_name FROM org_milestones m LEFT JOIN users u ON u.id = m.created_by WHERE m.org_id = ? ORDER BY m.on_date DESC', id).all<any>(),
        q(env, 'SELECT period, period_end, currency, revenue, ebitda, net_profit, expenses, estimated FROM org_financials WHERE org_id = ? ORDER BY period_end', id).all<any>(),
        q(env, 'SELECT id, metric, as_of, value, currency, source, estimated, source_url FROM org_metrics WHERE org_id = ? ORDER BY as_of', id).all<any>(),
      ]);
      return json({ milestones: miles.results, financials: fin.results.map(x => ({ ...x, revenue_inr: inr(x.revenue, x.currency, r), ebitda_inr: inr(x.ebitda, x.currency, r), net_profit_inr: inr(x.net_profit, x.currency, r) })), metrics: mets.results, catalogue: METRICS });
    }
    case 'activity': {
      const [claims, feedback, requests] = await Promise.all([
        q(env, 'SELECT c.*, u.name AS user_name, u.email AS user_email, rv.name AS reviewed_by_name FROM org_claims c JOIN users u ON u.id = c.user_id LEFT JOIN users rv ON rv.id = c.reviewed_by WHERE c.org_id = ? ORDER BY c.created_at DESC', id).all<any>(),
        q(env, 'SELECT section, SUM(helpful) AS yes, COUNT(*) - SUM(helpful) AS no FROM org_section_feedback WHERE org_id = ? GROUP BY section', id).all<any>(),
        q(env, 'SELECT r.id, r.kind, r.section, r.field, r.message, r.status, r.created_at, u.name AS requested_by_name FROM org_requests r LEFT JOIN users u ON u.id = r.requested_by WHERE r.org_id = ? ORDER BY r.created_at DESC LIMIT 100', id).all<any>(),
      ]);
      return json({ claims: claims.results, feedback: feedback.results, requests: requests.results });
    }
  }
  throw new HttpError(404, 'Unknown section');
});

async function competitors(env: Env, id: string, r: Rates, scope: 'active' | 'all') {
  const { results } = await q(env, `SELECT c.competitor_id AS id, c.relevant, c.at, u.name AS added_by_name, o.name, o.sector, o.sub_sector, o.city, o.country, o.description,
    COALESCE(f.status, 'active') AS status, f.short_description, s.founded_year, s.funding_stage,
    (SELECT COUNT(*) FROM org_rounds WHERE org_id = o.id) AS rounds
    FROM org_competitors c JOIN organizations o ON o.id = c.competitor_id LEFT JOIN org_facts f ON f.org_id = o.id LEFT JOIN startup_profiles s ON s.org_id = o.id
    LEFT JOIN users u ON u.id = c.added_by WHERE c.org_id = ? AND o.archived = 0 ORDER BY o.name_key`, id).all<any>();
  const ids = J([id, ...results.map(x => x.id)]);
  const fund = (await q(env, 'SELECT org_id, amount, currency FROM org_rounds WHERE org_id IN (SELECT value FROM json_each(?)) AND is_grant = 0 AND amount IS NOT NULL', ids).all<any>()).results;
  const funding: Record<string, number> = {};
  for (const x of fund) { const v = inr(x.amount, x.currency, r); if (v != null) funding[x.org_id] = (funding[x.org_id] ?? 0) + v; }
  const rows = results.map(x => ({ ...x, funding_inr: funding[x.id] ?? null }));
  const out: any = { rows: scope === 'active' ? rows : rows, own_funding_inr: funding[id] ?? null, standing: await standing(env, id, r) };
  if (scope === 'all') {
    const dist: Record<string, number> = {};
    for (const x of rows) dist[x.status] = (dist[x.status] ?? 0) + 1;
    const markets: Record<string, number> = {};
    for (const x of rows) { const k = x.sub_sector || x.sector; if (k) markets[k] = (markets[k] ?? 0) + 1; }
    out.distribution = dist;
    out.markets = Object.entries(markets).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n }));
    out.news = (await q(env, `SELECT n.id, n.title, n.url, n.publisher, n.published_on, n.category, o.id AS org_id, o.name AS org_name FROM org_news n JOIN organizations o ON o.id = n.org_id
      WHERE n.org_id IN (SELECT competitor_id FROM org_competitors WHERE org_id = ?) ORDER BY n.published_on DESC LIMIT 50`, id).all<any>()).results;
  }
  return out;
}

// ===================================================================================================== editing

/** About, Coverage Areas, IPO and listing facts, Key Metrics choice and the dated website image. */
on('PUT', '/api/organizations/:id/facts', async ({ env, req, user, params: [id] }) => {
  requireStaff(user); await orgOf(env, id);
  const b = await body(req), cur = await q(env, 'SELECT * FROM org_facts WHERE org_id = ?', id).first<any>();
  const v: Record<string, unknown> = {};
  if ('status' in b) { if (!['active', 'acquired', 'acqui_hired', 'deadpooled', 'public'].includes(b.status)) throw new HttpError(400, 'Choose a status'); v.status = b.status; }
  for (const [k, n] of [['email', 200], ['phone', 40], ['twitter', 300], ['short_description', 300], ['ticker', 20], ['exchange', 40], ['ipo_notes', 2000]] as const) if (k in b) v[k] = str(b[k], n);
  if ('email' in v && v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v.email))) throw new HttpError(400, 'Enter a valid email address');
  if ('twitter' in v && v.twitter) v.twitter = https(v.twitter);
  if ('ticker' in v) v.ticker = String(v.ticker).toUpperCase();
  if ('ipo_on' in b) v.ipo_on = pastDay(b.ipo_on, 'listing date');
  if ('ipo_price' in b) v.ipo_price = numOrNull(b.ipo_price, 'issue price');
  if ('ipo_raised' in b) v.ipo_raised = numOrNull(b.ipo_raised, 'amount raised');
  if ('ipo_currency' in b) v.ipo_currency = currency(b.ipo_currency);
  if ('other_markets' in b) v.other_markets = J(list(b.other_markets, 20, 200));
  if ('geographies' in b) v.geographies = J(list(b.geographies, 60, 80));
  if ('vendors' in b) v.vendors = J(list(b.vendors, 60, 120));
  if ('mobile_apps' in b) v.mobile_apps = J((Array.isArray(b.mobile_apps) ? b.mobile_apps : []).slice(0, 20).map((a: any) => ({ name: str(a?.name, 120), platform: ['android', 'ios', 'other'].includes(a?.platform) ? a.platform : 'other', url: a?.url ? https(a.url) : '' })).filter((a: any) => a.name));
  if ('key_metrics' in b) v.key_metrics = J(list(b.key_metrics, 13, 40));
  if ('capture_file_id' in b) {
    if (b.capture_file_id && !(await q(env, "SELECT 1 FROM files WHERE id = ? AND owner_kind = 'organization' AND owner_id = ? AND type LIKE 'image/%'", b.capture_file_id, id).first())) throw new HttpError(400, 'Upload an image of the website first');
    v.capture_file_id = b.capture_file_id || null;
    v.capture_on = b.capture_file_id ? pastDay(b.capture_on || istDay(), 'capture date', true) : null;
  }
  if (!Object.keys(v).length) return json({ ok: true });
  const t = now();
  const changed = Object.keys(v).filter(k => String(cur?.[k] ?? '') !== String(v[k] ?? ''));
  await env.DB.batch([
    cur ? q(env, `UPDATE org_facts SET ${Object.keys(v).map(k => `${k} = ?`).join(', ')}, updated_by = ?, updated_at = ? WHERE org_id = ?`, ...Object.values(v), user.id, t, id)
      : q(env, `INSERT INTO org_facts (org_id, ${Object.keys(v).join(', ')}, updated_by, updated_at) VALUES (?, ${Object.keys(v).map(() => '?').join(', ')}, ?, ?)`, id, ...Object.values(v), user.id, t),
    ...changed.filter(k => k !== 'key_metrics').map(k => log(env, id, user, k, cur?.[k] ?? null, v[k])),
  ]);
  if (changed.length) await onOrgSaved(env, id, user, false, changed.length);
  return json({ ok: true });
});

/** One generic writer per child table: values are cleaned by `clean`, history is kept on the organisation. */
type Spec = { table: string; label: (v: any) => string; clean: (b: any, creating: boolean, env: Env, orgId: string) => Promise<Record<string, unknown>> | Record<string, unknown>; orgCol?: string; hasCreatedBy?: boolean; updated?: boolean };
const SPECS: Record<string, Spec> = {
  entities: { table: 'org_entities', updated: true, label: v => v.name, clean: async (b, c, env, orgId) => {
    const v: Record<string, unknown> = {};
    if (c || 'name' in b) { v.name = str(b.name, 300); if (!v.name) throw new HttpError(400, 'Enter the legal entity name'); }
    if ('registration_no' in b) v.registration_no = str(b.registration_no, 40).toUpperCase();
    if ('location' in b) v.location = str(b.location, 120);
    if ('incorporated_on' in b) v.incorporated_on = pastDay(b.incorporated_on, 'incorporation date');
    if ('parent_entity_id' in b) {
      if (b.parent_entity_id && !(await q(env, 'SELECT 1 FROM org_entities WHERE id = ? AND org_id = ?', b.parent_entity_id, orgId).first())) throw new HttpError(400, 'Choose a parent entity of this organization');
      v.parent_entity_id = b.parent_entity_id || null;
    }
    if ('shares_held' in b) { const n = numOrNull(b.shares_held, 'shareholding'); if (n != null && n > 100) throw new HttpError(400, 'Shares held is a per cent up to 100'); v.shares_held = n; }
    if ('employees' in b) v.employees = numOrNull(b.employees, 'employee count');
    if ('employees_on' in b) v.employees_on = pastDay(b.employees_on, 'employee count date');
    return v;
  } },
  financials: { table: 'org_financials', updated: true, label: v => `statement ${v.period}`, clean: async (b, c, env, orgId) => {
    const v: Record<string, unknown> = {};
    if (c || 'entity_id' in b) { if (!b.entity_id || !(await q(env, 'SELECT 1 FROM org_entities WHERE id = ? AND org_id = ?', str(b.entity_id, 60), orgId).first())) throw new HttpError(400, 'Choose the legal entity the statement belongs to'); v.entity_id = b.entity_id; }   // T:16.7.2
    if (c || 'period' in b) { v.period = str(b.period, 40); if (!v.period) throw new HttpError(400, 'Name the reporting period, for example FY 2024-25'); }
    if (c || 'period_end' in b) v.period_end = pastDay(b.period_end, 'period end date', true);
    if (c || 'currency' in b) v.currency = currency(b.currency);
    for (const k of FIN_ROWS) if (k in b) v[k] = numOrNull(b[k], k.replace(/_/g, ' '), null);
    if ('estimated' in b) v.estimated = b.estimated ? 1 : 0;
    if ('file_id' in b) v.file_id = await fileOf(env, b.file_id, orgId);
    if ('source_url' in b) v.source_url = https(b.source_url);
    return v;
  } },
  'cap-tables': { table: 'org_cap_tables', updated: true, label: v => `cap table ${v.as_of}`, clean: async (b, c, env, orgId) => {
    const v: Record<string, unknown> = {};
    if (c || 'as_of' in b) v.as_of = pastDay(b.as_of, 'cap table date', true);   // T:7.17.12
    if (c || 'event' in b) { v.event = str(b.event, 200); if (!v.event) throw new HttpError(400, 'Name the event behind the cap table, for example Series A allotment'); }   // T:7.17.15
    if ('round_id' in b) { if (b.round_id && !(await q(env, 'SELECT 1 FROM org_rounds WHERE id = ? AND org_id = ?', b.round_id, orgId).first())) throw new HttpError(400, 'Choose a round of this organization'); v.round_id = b.round_id || null; }
    if ('file_id' in b) v.file_id = await fileOf(env, b.file_id, orgId);
    if ('source_url' in b) v.source_url = https(b.source_url);
    return v;
  } },
  metrics: { table: 'org_metrics', label: v => `${METRICS[v.metric]?.label ?? v.metric} ${v.as_of}`, clean: (b, c) => {
    const v: Record<string, unknown> = {};
    if (c || 'metric' in b) { if (!Object.hasOwn(METRICS, b.metric)) throw new HttpError(400, 'Choose a measure'); v.metric = b.metric; }
    if (c || 'as_of' in b) v.as_of = pastDay(b.as_of, 'date of the figure', true);
    if (c || 'value' in b) { const n = numOrNull(b.value, 'value', null); if (n == null) throw new HttpError(400, 'Enter the value'); v.value = n; }
    if ('currency' in b) v.currency = b.currency ? currency(b.currency) : '';
    if (c && METRICS[b.metric]?.money && !v.currency) v.currency = 'INR';
    if (c || 'source' in b) { const s = b.source || 'manual'; if (!['annual_report', 'labour_filing', 'social_media', 'website', 'app_store', 'exchange', 'filing', 'survey', 'manual'].includes(s)) throw new HttpError(400, 'Choose a source'); v.source = s; }
    if ('estimated' in b) v.estimated = b.estimated ? 1 : 0;
    if ('source_url' in b) v.source_url = https(b.source_url);
    return v;
  } },
  milestones: { table: 'org_milestones', label: v => v.title, clean: b => {
    const v: Record<string, unknown> = {};
    if ('on_date' in b || true) v.on_date = pastDay(b.on_date, 'milestone date', true);
    v.title = str(b.title, 200); if (!v.title) throw new HttpError(400, 'Name the milestone');
    v.detail = str(b.detail, 2000);
    return v;
  } },
  news: { table: 'org_news', label: v => v.title, clean: b => {
    const v: Record<string, unknown> = {};
    v.title = str(b.title, 300); if (!v.title) throw new HttpError(400, 'Enter the headline');
    v.url = https(b.url); v.publisher = str(b.publisher, 120);
    v.published_on = pastDay(b.published_on, 'publication date', true);
    v.category = ['company_update', 'transaction', 'partnership', 'people_movement', 'legal', 'other'].includes(b.category) ? b.category : 'other';
    return v;
  } },
  trademarks: { table: 'org_trademarks', label: v => v.mark, clean: b => {
    const v: Record<string, unknown> = {};
    v.mark = str(b.mark, 200); if (!v.mark) throw new HttpError(400, 'Enter the mark');
    v.number = str(b.number, 40); v.class = str(b.class, 40); v.jurisdiction = str(b.jurisdiction || 'India', 80);
    v.status = ['filed', 'objected', 'registered', 'abandoned', 'expired'].includes(b.status) ? b.status : 'registered';
    v.filed_on = pastDay(b.filed_on, 'filing date'); v.registered_on = pastDay(b.registered_on, 'registration date');
    v.source_url = https(b.source_url);
    return v;
  } },
  acquisitions: { table: 'org_acquisitions', orgCol: 'acquirer_id', label: v => `acquisition of ${v.target_name}`, clean: async (b, _c, env, orgId) => {
    const v: Record<string, unknown> = {};
    if (b.target_id) {
      if (b.target_id === orgId) throw new HttpError(400, 'An organization cannot acquire itself');
      const t = await q(env, 'SELECT name FROM organizations WHERE id = ? AND archived = 0', b.target_id).first<any>();
      if (!t) throw new HttpError(400, 'Choose the acquired organization from the directory');
      v.target_id = b.target_id; v.target_name = t.name;
    } else { v.target_id = null; v.target_name = str(b.target_name, 300); if (!v.target_name) throw new HttpError(400, 'Name the acquired company'); }
    v.kind = ['acquisition', 'acqui_hire', 'merger'].includes(b.kind) ? b.kind : 'acquisition';
    v.status = ['announced', 'completed', 'cancelled'].includes(b.status) ? b.status : 'completed';
    v.announced_on = pastDay(b.announced_on, 'announcement date');
    v.amount = numOrNull(b.amount, 'amount'); v.currency = currency(b.currency);
    v.source_url = https(b.source_url);
    return v;
  } },
};
async function fileOf(env: Env, v: unknown, orgId: string) {
  if (!v) return null;
  if (!(await q(env, "SELECT 1 FROM files WHERE id = ? AND owner_kind = 'organization' AND owner_id = ?", v, orgId).first())) throw new HttpError(400, 'Upload the source document to this organization first');
  return String(v);
}

on('POST', '/api/organizations/:id/profile-items/:kind', async ({ env, req, user, params: [id, kind] }) => {
  requireStaff(user); await orgOf(env, id);
  const spec = SPECS[kind]; if (!spec) throw new HttpError(404, 'Unknown section');
  const b = await body(req), v = await spec.clean(b, true, env, id), rid = uid(), t = now();
  const cols = ['id', spec.orgCol ?? 'org_id', 'created_by', 'created_at', ...(spec.updated ? ['updated_at'] : []), ...Object.keys(v)];
  const vals = [rid, id, user.id, t, ...(spec.updated ? [t] : []), ...Object.values(v)];
  const ops = [q(env, `INSERT INTO ${spec.table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...vals), log(env, id, user, kind.replace('-', ' '), null, spec.label(v))];
  if (kind === 'cap-tables') ops.push(...holders(env, rid, b.holders));
  try { await env.DB.batch(ops); } catch (e: any) {
    if (/UNIQUE/.test(String(e?.message))) throw new HttpError(409, 'A statement for this entity and period end is already recorded. Edit that one instead.');
    throw e;
  }
  await onOrgSaved(env, id, user, false, 1);
  return json({ id: rid }, 201);
});
on('PATCH', '/api/organizations/:id/profile-items/:kind/:rid', async ({ env, req, user, params: [id, kind, rid] }) => {
  requireStaff(user); await orgOf(env, id);
  const spec = SPECS[kind]; if (!spec) throw new HttpError(404, 'Unknown section');
  const cur = await q(env, `SELECT * FROM ${spec.table} WHERE id = ? AND ${spec.orgCol ?? 'org_id'} = ?`, rid, id).first<any>();
  if (!cur) throw new HttpError(404, 'Not found');
  const b = await body(req), full = ['milestones', 'news', 'trademarks', 'acquisitions'].includes(kind);
  const v = await spec.clean(full ? { ...cur, ...b } : b, false, env, id);
  if (kind === 'entities' && v.parent_entity_id === rid) throw new HttpError(400, 'An entity cannot be its own parent');
  const ops: D1PreparedStatement[] = [];
  if (Object.keys(v).length) ops.push(q(env, `UPDATE ${spec.table} SET ${Object.keys(v).map(k => `${k} = ?`).join(', ')}${spec.updated ? ', updated_at = ?' : ''} WHERE id = ?`, ...Object.values(v), ...(spec.updated ? [now()] : []), rid));
  if (kind === 'cap-tables' && 'holders' in b) ops.push(q(env, 'DELETE FROM org_cap_holders WHERE cap_table_id = ?', rid), ...holders(env, rid, b.holders));
  if (!ops.length) return json({ ok: true });
  ops.push(log(env, id, user, kind.replace('-', ' '), spec.label(cur), spec.label({ ...cur, ...v })));
  await env.DB.batch(ops);
  return json({ ok: true });
});
on('DELETE', '/api/organizations/:id/profile-items/:kind/:rid', async ({ env, req, user, params: [id, kind, rid] }) => {
  requireStaff(user);
  const spec = SPECS[kind]; if (!spec) throw new HttpError(404, 'Unknown section');
  const cur = await q(env, `SELECT * FROM ${spec.table} WHERE id = ? AND ${spec.orgCol ?? 'org_id'} = ?`, rid, id).first<any>();
  if (!cur) throw new HttpError(404, 'Not found');
  await env.DB.batch([q(env, `DELETE FROM ${spec.table} WHERE id = ?`, rid), log(env, id, user, kind.replace('-', ' '), spec.label(cur), null)]);
  await audit(env, req, user.id, `profile.${kind}.delete`, id, spec.label(cur));
  return json({ ok: true });
});
function holders(env: Env, capId: string, v: unknown) {
  const rows = (Array.isArray(v) ? v : []).slice(0, 300).map((h: any) => ({
    holder: str(h?.holder, 200), org: h?.holder_org_id ? str(h.holder_org_id, 60) : null,
    group: ['founder', 'fund', 'angel', 'corporate', 'esop', 'public', 'other'].includes(h?.holder_group) ? h.holder_group : 'other',
    shares: numOrNull(h?.shares, 'share count'), pct: numOrNull(h?.pct, 'shareholding'), rounds: str(h?.rounds, 300),
  })).filter(h => h.holder);
  const total = rows.reduce((a, h) => a + (h.pct ?? 0), 0);
  if (total > 100.5) throw new HttpError(400, `Holdings add up to ${Math.round(total * 10) / 10}%, over 100%`);
  return rows.map(h => q(env, 'INSERT INTO org_cap_holders (id, cap_table_id, holder, holder_org_id, holder_group, shares, pct, rounds) VALUES (?,?,?,(SELECT id FROM organizations WHERE id = ?),?,?,?,?)', uid(), capId, h.holder, h.org, h.group, h.shares, h.pct, h.rounds));
}

// Competitors: add from the directory, rate relevance, remove.
on('POST', '/api/organizations/:id/competitors', async ({ env, req, user, params: [id] }) => {
  requireStaff(user); await orgOf(env, id);
  const b = await body(req), ids = list(b.ids, 50, 60).filter(x => x !== id);
  if (!ids.length) throw new HttpError(400, 'Choose at least one competitor from the directory');
  const t = now();
  await env.DB.batch(ids.map(c => q(env, 'INSERT OR IGNORE INTO org_competitors (org_id, competitor_id, added_by, at) SELECT ?, id, ?, ? FROM organizations WHERE id = ? AND archived = 0', id, user.id, t, c))
    .concat([log(env, id, user, 'competitors', null, `${ids.length} added`)]));
  return json({ ok: true });
});
on('PATCH', '/api/organizations/:id/competitors/:cid', async ({ env, req, user, params: [id, cid] }) => {
  requireStaff(user);
  const b = await body(req), rel = b.relevant === null ? null : b.relevant ? 1 : 0;
  const r = await q(env, 'UPDATE org_competitors SET relevant = ? WHERE org_id = ? AND competitor_id = ?', rel, id, cid).run();
  if (!r.meta.changes) throw new HttpError(404, 'Competitor not found');
  return json({ ok: true });
});
on('DELETE', '/api/organizations/:id/competitors/:cid', async ({ env, user, params: [id, cid] }) => {
  requireStaff(user);
  const name = (await q(env, 'SELECT name FROM organizations WHERE id = ?', cid).first<any>())?.name ?? '';
  await env.DB.batch([q(env, 'DELETE FROM org_competitors WHERE org_id = ? AND competitor_id = ?', id, cid), log(env, id, user, 'competitors', name, null)]);
  return json({ ok: true });
});

// People: founder and former flags, from the People section.
on('PATCH', '/api/organizations/:id/people/:pid', async ({ env, req, user, params: [id, pid] }) => {
  requireStaff(user);
  const b = await body(req), sets: string[] = [], args: unknown[] = [];
  if ('is_founder' in b) { sets.push('is_founder = ?'); args.push(b.is_founder ? 1 : 0); }
  if ('former' in b) { sets.push('former = ?'); args.push(b.former ? 1 : 0); }
  if (!sets.length) return json({ ok: true });
  const r = await q(env, `UPDATE people SET ${sets.join(', ')}, updated_at = ? WHERE id = ? AND organization_id = ?`, ...args, now(), pid, id).run();
  if (!r.meta.changes) throw new HttpError(404, 'Person not found at this organization');
  return json({ ok: true });
});

// Documents: delete a file held on the profile.
on('DELETE', '/api/organizations/:id/documents/:fid', async ({ env, req, user, params: [id, fid] }) => {
  requireStaff(user);
  const f = await q(env, "SELECT * FROM files WHERE id = ? AND owner_kind = 'organization' AND owner_id = ?", fid, id).first<any>();
  if (!f) throw new HttpError(404, 'Document not found');
  if (f.uploaded_by !== user.id && !isAdmin(user)) throw new HttpError(403, 'Only the person who uploaded it or an admin can delete it');
  await env.DB.batch([q(env, 'DELETE FROM files WHERE id = ?', fid),
    q(env, 'UPDATE org_financials SET file_id = NULL WHERE file_id = ?', fid), q(env, 'UPDATE org_cap_tables SET file_id = NULL WHERE file_id = ?', fid),
    q(env, 'UPDATE org_rounds SET file_id = NULL WHERE file_id = ?', fid), q(env, 'UPDATE org_facts SET capture_file_id = NULL, capture_on = NULL WHERE capture_file_id = ?', fid),
    log(env, id, user, 'document', f.name, null)]);
  await env.FILES?.delete(fid);
  await audit(env, req, user.id, 'profile.document.delete', id, f.name);
  return json({ ok: true });
});

// Helpful or not, per section (T:8.14.4).
on('PUT', '/api/organizations/:id/feedback/:section', async ({ env, req, user, params: [id, section] }) => {
  requireStaff(user); await orgOf(env, id);
  if (![...SECTIONS, 'landscape', 'share', 'metrics'].includes(section as any)) throw new HttpError(400, 'Unknown section');
  const b = await body(req);
  await q(env, 'INSERT INTO org_section_feedback (org_id, section, user_id, helpful, comment, at) VALUES (?,?,?,?,?,?) ON CONFLICT (org_id, section, user_id) DO UPDATE SET helpful = excluded.helpful, comment = excluded.comment, at = excluded.at',
    id, section, user.id, b.helpful ? 1 : 0, str(b.comment, 1000), now()).run();
  return json({ ok: true });
});

// Request a data update for one section (T:8.13.3), through the existing request queue.
on('POST', '/api/organizations/:id/section-update', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const o = await orgOf(env, id), b = await body(req), section = str(b.section, 40);
  if (![...SECTIONS, 'landscape', 'share', 'metrics'].includes(section as any)) throw new HttpError(400, 'Choose the section');
  const message = str(b.message, 2000) || 'Please refresh this section.';
  const rid = uid(), t = now();
  await q(env, "INSERT INTO org_requests (id, org_id, kind, section, message, requested_by, created_at, updated_at) VALUES (?,?,'update',?,?,?,?,?)", rid, id, section, message, user.id, t, t).run();
  const spoc = (await q(env, 'SELECT p.user_id FROM organizations x JOIN people p ON p.id = x.spoc_id WHERE x.id = ?', id).first<any>())?.user_id;
  if (spoc && spoc !== user.id) await notifyUsers(env, [spoc], { kind: 'org.request', title: `${user.name} asked for an update on ${o.name}`, body: `${section.replace(/_/g, ' ')}: ${message}`, link: `/directory/requests?open=${rid}` });
  return json({ id: rid }, 201);
});

// ===================================================================================================== claims

/** A founder claims their company's profile (T:8.14.5); staff approve or reject. Approved claimants can suggest edits. */
on('POST', '/api/organizations/:id/claim', async ({ env, req, user, params: [id] }) => {
  const o = await orgOf(env, id), b = await body(req);
  // Founders can claim only startups listed in the public directory, so names of other records are never confirmed to them.
  if (!isStaff(user) && !(await q(env, 'SELECT 1 FROM startup_profiles WHERE org_id = ? AND listed = 1', id).first())) throw new HttpError(404, 'Organization not found');
  const role = str(b.role_title, 120), email = str(b.work_email, 200).toLowerCase();
  if (!role) throw new HttpError(400, 'Enter your role at the company');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter your work email address');
  const site = (await q(env, 'SELECT website FROM organizations WHERE id = ?', id).first<any>())?.website || '';
  const domain = site.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].toLowerCase();
  const cid = uid(), t = now();
  try {
    await q(env, 'INSERT INTO org_claims (id, org_id, user_id, role_title, work_email, evidence, created_at) VALUES (?,?,?,?,?,?,?)', cid, id, user.id, role, email, str(b.evidence, 2000), t).run();
  } catch { throw new HttpError(409, 'You have already claimed this profile. Staff will review it.'); }
  const spoc = (await q(env, 'SELECT p.user_id FROM organizations x JOIN people p ON p.id = x.spoc_id WHERE x.id = ?', id).first<any>())?.user_id;
  const admins = spoc ? [spoc] : (await q(env, "SELECT id FROM users WHERE role IN ('owner','admin') LIMIT 5").all<any>()).results.map(x => x.id);
  await notifyUsers(env, admins, { kind: 'org.request', title: `${user.name} claimed ${o.name}`, body: `${role}, ${email}${domain && !email.endsWith(`@${domain}`) ? ` (email is not on ${domain})` : ''}`, link: `/organizations/${id}?tab=mine` });
  return json({ id: cid, domain_match: !!domain && email.endsWith(`@${domain}`) }, 201);
});
on('GET', '/api/me/claims', async ({ env, user }) => {
  const { results } = await q(env, 'SELECT c.id, c.org_id, c.status, c.role_title, c.review_note, c.created_at, o.name AS org_name FROM org_claims c JOIN organizations o ON o.id = c.org_id WHERE c.user_id = ? ORDER BY c.created_at DESC', user.id).all<any>();
  return json({ rows: results });
});
on('PATCH', '/api/org-claims/:id', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const c = await q(env, 'SELECT c.*, o.name AS org_name FROM org_claims c JOIN organizations o ON o.id = c.org_id WHERE c.id = ?', id).first<any>();
  if (!c) throw new HttpError(404, 'Claim not found');
  const b = await body(req);
  if (!['approved', 'rejected', 'pending'].includes(b.status)) throw new HttpError(400, 'Choose approve or reject');
  const note = str(b.review_note, 1000);
  if (b.status === 'rejected' && !note) throw new HttpError(400, 'Say why the claim is rejected; the founder sees this');
  await env.DB.batch([q(env, 'UPDATE org_claims SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?', b.status, note, user.id, now(), id),
    log(env, c.org_id, user, 'profile claim', null, `${b.status} for ${c.work_email}`)]);
  await notifyUsers(env, [c.user_id], { kind: 'org.request', title: b.status === 'approved' ? `Your claim on ${c.org_name} is approved` : `Your claim on ${c.org_name} was not approved`, body: note, link: '/portal' });
  return json({ ok: true });
});
/** An approved claimant suggests a correction; it joins the staff request queue as a suggested edit. */
on('POST', '/api/me/claims/:id/edit', async ({ env, req, user, params: [id] }) => {
  const c = await q(env, "SELECT * FROM org_claims WHERE id = ? AND user_id = ? AND status = 'approved'", id, user.id).first<any>();
  if (!c) throw new HttpError(404, 'Approved claim not found');
  const b = await body(req), field = str(b.field, 40), FIELDS = ['legal_name', 'sector', 'sub_sector', 'website', 'linkedin', 'city', 'state', 'country', 'description'];
  if (!FIELDS.includes(field)) throw new HttpError(400, 'Choose the detail to correct');
  const proposed = str(b.proposed, field === 'description' ? 4000 : 300);
  if (!proposed) throw new HttpError(400, 'Enter the corrected value');
  const rid = uid(), t = now();
  await q(env, "INSERT INTO org_requests (id, org_id, kind, field, proposed, message, requested_by, created_at, updated_at) VALUES (?,?,'edit',?,?,?,?,?,?)", rid, c.org_id, field, proposed, str(b.message, 2000), user.id, t, t).run();
  return json({ id: rid }, 201);
});
