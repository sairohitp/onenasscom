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
  for (const [param, col] of [['team', 'o.team_id'], ['spoc', 'o.spoc_id'], ['parent', 'o.parent_id'], ['sector', 'o.sector']] as const) {
    const v = p.get(param); if (v) { where.push(`${col} = ?`); args.push(v); }
  }
  const ps = p.get('partner_status'); if (ps) { where.push('cp.partner_status = ?'); args.push(ps); }
  const city = str(p.get('city'), 100); if (city) { where.push('LOWER(o.city) = LOWER(?)'); args.push(city); }
  const stage = str(p.get('stage'), 60); if (stage) { where.push('LOWER(st.funding_stage) = LOWER(?)'); args.push(stage); }
  const term = str(p.get('q'), 100);
  if (term) { where.push("(o.name_key LIKE ? ESCAPE '\\' OR LOWER(o.website) LIKE ? ESCAPE '\\' OR LOWER(o.sector) LIKE ? ESCAPE '\\')"); args.push(like(term), like(term), like(term)); }
  return { where, args };
}

/** The list page's address query (tab, status) in the API's terms. */
export function orgApiQuery(pageQuery: string) {
  const p = new URLSearchParams(pageQuery), out = new URLSearchParams();
  const tab = p.get('tab') || 'startups';
  if (tab === 'startups') out.set('kind', 'startup'); else if (tab === 'corporates') out.set('kind', 'corporate');
  for (const k of ['q', 'team', 'spoc', 'sector', 'city', 'stage']) { const v = p.get(k); if (v) out.set(k, v); }
  if (tab === 'corporates' && p.get('status')) out.set('partner_status', p.get('status')!);
  return out;
}
