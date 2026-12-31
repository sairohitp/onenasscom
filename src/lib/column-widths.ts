export type WidthNeed = {
  want: number;      // the width that shows everything
  floor: number;     // the least it should shrink to
  snug?: number;     // the least it may shrink to when only that keeps the table from scrolling sideways
  roomy: number;     // what it gets when the table has to scroll sideways anyway
  fixed?: boolean;   // sized by hand, or a tick box: never stretched or shrunk
  still?: boolean;   // numbers: may shrink but take no spare width, so they stay beside each other on a wide screen
  weight?: number;   // how firmly it holds its width when there is too little (the name column holds most)
};

/**
 * Shares a table's width between its columns. Spare width goes to the text columns in proportion. When there is too little,
 * the widest columns give way first and none drops below its floor, or below its snug width when the floors do not fit;
 * past that the table scrolls sideways.
 */
export function shareWidth(cols: WidthNeed[], width: number): number[] {
  const sum = (a: number[]) => a.reduce((n, x) => n + x, 0), want = cols.map(c => c.want);
  if (!width) return want;
  if (sum(want) <= width) {
    const loose = sum(cols.map(c => c.fixed || c.still ? 0 : c.want)), spare = width - sum(want);
    return cols.map(c => c.fixed || c.still || !loose ? c.want : Math.floor(c.want + spare * c.want / loose));
  }
  const least = (c: WidthNeed, tight: boolean) => tight ? Math.min(c.floor, c.snug ?? c.floor) : c.floor;
  const tight = sum(cols.map(c => c.fixed ? c.want : Math.min(c.want, c.floor))) > width;
  const capped = (cap: number) => cols.map(c => c.fixed ? c.want : Math.min(c.want, Math.max(least(c, tight), cap * (c.weight ?? 1))));
  if (sum(capped(0)) > width) return cols.map(c => c.roomy);
  let lo = 0, hi = Math.max(...want);
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (sum(capped(mid)) <= width) lo = mid; else hi = mid; }
  return capped(lo).map(Math.floor);
}
