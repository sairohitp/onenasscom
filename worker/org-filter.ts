import { str } from './router';

const KINDS = ['startup', 'corporate', 'investor', 'government', 'academia', 'association', 'nasscom', 'other'];
const like = (s: string) => `%${s.toLowerCase().replace(/[%_\\]/g, '\\$&')}%`;
export const ORG_FROM = 'organizations o LEFT JOIN startup_profiles st ON st.org_id = o.id LEFT JOIN corporate_profiles cp ON cp.org_id = o.id';

/** The organisations list's filters from its address query; shared by the list, saved searches and their alerts so all three agree. */
export function orgWhere(p: URLSearchParams) {
  const where = ['o.archived = 0'], args: unknown[] = [];
  const kind = p.get('kind');
  if (kind === 'startup') where.push('st.org_id IS NOT NULL');
  else if (kind === 'corporate') where.push('cp.org_id IS NOT NULL');
  else if (kind && KINDS.includes(kind)) { where.push('o.kind = ?'); args.push(kind); }
  else where.push("o.kind != 'nasscom'");
  // Attribute filters. A value may list several choices separated by "|" (any of them matches);
  // match=any joins the filters with OR instead of AND, the Boolean mode of the filter panel.
  const conds: string[] = [], cargs: unknown[] = [];
  const many = (param: string, max = 60) => (p.get(param) ?? '').split('|').map(v => str(v, max)).filter(Boolean).slice(0, 50);
  const add = (vals: string[], sql: (ph: string) => string, lower = false) => {
    if (!vals.length) return;
    conds.push(sql(vals.map(() => '?').join(','))); cargs.push(...vals.map(v => lower ? v.toLowerCase() : v));
  };
  add(many('team', 40), ph => `o.team_id IN (${ph})`);
  add(many('spoc', 40), ph => `o.spoc_id IN (${ph})`);
  add(many('sector', 120), ph => `o.sector IN (${ph})`);
  add(many('partner_status', 20), ph => `cp.partner_status IN (${ph})`);
  add(many('city', 100), ph => `LOWER(o.city) IN (${ph})`, true);
  add(many('country', 80), ph => `LOWER(o.country) IN (${ph})`, true);
  add(many('stage', 60), ph => `LOWER(st.funding_stage) IN (${ph})`, true);
  if (conds.length) { where.push(p.get('match') === 'any' && conds.length > 1 ? `(${conds.join(' OR ')})` : conds.join(' AND ')); args.push(...cargs); }
  const parent = p.get('parent'); if (parent) { where.push('o.parent_id = ?'); args.push(parent); }
  const term = str(p.get('q'), 100);
  if (term) { where.push("(o.name_key LIKE ? ESCAPE '\\' OR LOWER(o.website) LIKE ? ESCAPE '\\' OR LOWER(o.sector) LIKE ? ESCAPE '\\')"); args.push(like(term), like(term), like(term)); }
  return { where, args };
}

/** The list page's address query (tab, status) in the API's terms. */
export function orgApiQuery(pageQuery: string) {
  const p = new URLSearchParams(pageQuery), out = new URLSearchParams();
  const tab = p.get('tab') || 'startups';
  if (tab === 'startups') out.set('kind', 'startup'); else if (tab === 'corporates') out.set('kind', 'corporate');
  for (const k of ['q', 'team', 'spoc', 'sector', 'city', 'country', 'stage', 'match']) { const v = p.get(k); if (v) out.set(k, v); }
  if (tab === 'corporates' && p.get('status')) out.set('partner_status', p.get('status')!);
  return out;
}
