// Ranks within a competitor set (feature directory.profile, Tracxn T:8.4 Competitors). Pure, so it is unit tested.

export type Measures = Record<'size' | 'execution' | 'growth' | 'team', number | null>;
const KEYS = ['size', 'execution', 'growth', 'team'] as const;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * Rank on each measure (1 is best, ties share a rank; a missing measure has no rank), overall as the order of the mean
 * of the ranks a company has, and a 0 to 100 score from where overall falls in the set. Null when the company has no
 * measure at all or the set has fewer than two companies.
 */
export function rankStanding(id: string, m: Record<string, Measures>) {
  const set = Object.keys(m);
  if (set.length < 2 || !m[id]) return null;
  const rankOf = (k: typeof KEYS[number], org: string) => { const v = m[org][k]; return v == null ? null : 1 + set.filter(s => (m[s][k] ?? -Infinity) > v).length; };
  const all = set.map(s => { const rk = Object.fromEntries(KEYS.map(k => [k, rankOf(k, s)])) as Record<typeof KEYS[number], number | null>; const have = Object.values(rk).filter((x): x is number => x != null); return { s, rk, avg: have.length ? mean(have) : null }; });
  const me = all.find(x => x.s === id)!;
  if (me.avg == null) return null;
  const overall = 1 + all.filter(x => x.avg != null && x.avg < me.avg!).length;
  return { size: set.length, ranks: { overall, ...me.rk }, score: Math.round(100 * (set.length - overall) / (set.length - 1)), measures: m[id] };
}
