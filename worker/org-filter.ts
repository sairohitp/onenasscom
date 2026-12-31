import { str } from './router';

const KINDS = ['startup', 'corporate', 'investor', 'government', 'academia', 'association', 'nasscom', 'other'];
const like = (s: string) => `%${s.toLowerCase().replace(/[%_\\]/g, '\\$&')}%`;
export const ORG_FROM = 'organizations o LEFT JOIN startup_profiles st ON st.org_id = o.id LEFT JOIN corporate_profiles cp ON cp.org_id = o.id';

export const BLANK = '__blank';

export type ColumnFilter = { sql: string; kind: 'choice' | 'text' | 'number' | 'date' };
/** Filters over a fixed set of columns, in the same address form as record fields: f.<key> for values, fo.<key> for the operator. */
export function columnFilters(p: URLSearchParams, cols: Record<string, ColumnFilter>) {
  const where: string[] = [], args: unknown[] = [];
  for (const [key, c] of Object.entries(cols)) {
    const op = p.get(`fo.${key}`), vals = p.getAll(`f.${key}`).map(v => str(v, 120)).filter(Boolean).slice(0, 50);
    if (op === 'empty') where.push(`COALESCE(${c.sql}, '') = ''`);
    else if (op === 'notempty') where.push(`COALESCE(${c.sql}, '') != ''`);
    else if (!vals.length) continue;
    else if (c.kind === 'choice') { where.push(`COALESCE(${c.sql}, '') ${op === 'not' ? 'NOT IN' : 'IN'} (${vals.map(() => '?').join(',')})`); args.push(...vals); }
    else if (c.kind === 'text') { where.push(`LOWER(COALESCE(${c.sql}, '')) LIKE ? ESCAPE '\\'`); args.push(like(vals[0]!)); }
    else { where.push(`${c.sql} ${op === 'lte' ? '<=' : '>='} ?`); args.push(c.kind === 'number' ? Number(vals[0]) : vals[0]); }
  }
  return { where, args };
}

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
  // The choice "Blank" (BLANK) finds records where the field was never filled in.
  const add = (vals: string[], col: string, lower = false) => {
    if (!vals.length) return;
    const real = vals.filter(v => v !== BLANK), parts: string[] = [];
    if (real.length) { parts.push(`${lower ? `LOWER(${col})` : col} IN (${real.map(() => '?').join(',')})`); cargs.push(...real.map(v => lower ? v.toLowerCase() : v)); }
    if (real.length < vals.length) parts.push(`COALESCE(${col}, '') = ''`);
    conds.push(parts.length > 1 ? `(${parts.join(' OR ')})` : parts[0]!);
  };
  add(many('team', 40), 'o.team_id');
  add(many('spoc', 40), 'o.spoc_id');
  add(many('sector', 120), 'o.sector');
  add(many('partner_status', 20), 'cp.partner_status');
  add(many('city', 100), 'o.city', true);
  add(many('country', 80), 'o.country', true);
  add(many('stage', 60), 'st.funding_stage', true);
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
