import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, XAxis, YAxis } from 'recharts';
import { num } from '@/lib/format';
import { compact } from '@/lib/money-format';
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

// One renderer for Insights Studio results, pins on Home and assistant answers. Greys carry the series; Nasscom red is
// kept for a single highlighted series (docs/DESIGN.md: one accent). Every chart has the same numbers in a table.

export type ReportSpec = { source: string; dims: string[]; measure: string; filters: { field: string; op: string; value?: string | string[] }[]; from?: string; to?: string; chart: 'table' | 'bar' | 'column' | 'line'; sort: string; limit: number };
export type ReportResult = { columns: string[]; rows: (string | number)[][]; unit: 'count' | 'inr' | 'minutes'; total: number; groups: number; shown: number; read: number; computed_at: number };

export const fmtValue = (v: number, unit: ReportResult['unit']) => unit === 'inr' ? (compact(v, 'INR') || '₹0') : unit === 'minutes' ? `${num(Math.round(v))} min` : num(v);
const SERIES = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)'];
const MAX_SERIES = 3;   // three named series and Other; more cannot be told apart in greys

/** Two-dimension rows pivoted to one row per first-dimension value, with the second dimension's top values as series. */
function pivot(r: ReportResult) {
  const totals = new Map<string, number>();
  for (const row of r.rows) totals.set(String(row[1]), (totals.get(String(row[1])) ?? 0) + Number(row[2]));
  const named = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_SERIES).map(e => e[0]);
  const labels = totals.size > MAX_SERIES ? [...named, 'Other'] : named;
  // Series keys are s0, s1... so they are safe as CSS custom property names; labels carry the values' own names.
  const byCat = new Map<string, Record<string, number | string>>();
  for (const row of r.rows) {
    const cat = String(row[0]), i = named.indexOf(String(row[1])), k = `s${i < 0 ? labels.length - 1 : i}`;
    const o = byCat.get(cat) ?? { name: cat };
    o[k] = (Number(o[k]) || 0) + Number(row[2]);
    byCat.set(cat, o);
  }
  return { data: [...byCat.values()], series: labels.map((_, i) => `s${i}`), labels };
}

export function ReportChart({ result, spec, height, compactView }: { result: ReportResult; spec: Pick<ReportSpec, 'dims' | 'chart'>; height?: number; compactView?: boolean }) {
  const unit = result.unit, measure = result.columns[result.columns.length - 1];
  if (!spec.dims.length) return (
    <div className="flex flex-col gap-1 py-2">
      <span className="text-sm text-muted-foreground">{measure}</span>
      <span className="text-3xl font-semibold tabular-nums">{fmtValue(result.total, unit)}</span>
    </div>
  );
  if (!result.rows.length) return <p className="py-6 text-sm text-muted-foreground">No records match this report.</p>;
  if (spec.chart === 'table') return <ReportTable result={result} />;
  const two = spec.dims.length === 2;
  const { data, series, labels } = two ? pivot(result) : { data: result.rows.map(r => ({ name: String(r[0]), v: Number(r[1]) })), series: ['v'], labels: [measure] };
  const config: ChartConfig = Object.fromEntries(series.map((s, i) => [s, { label: labels[i], color: two ? SERIES[i % SERIES.length] : 'var(--chart-2)' }]));
  const tick = (v: unknown) => fmtValue(Number(v), unit);
  const label = (v: unknown) => fmtValue(Number(v), unit);
  const tip = <ChartTooltip cursor={false} content={<ChartTooltipContent formatter={(v, n) => <span className="flex w-full justify-between gap-3"><span className="text-muted-foreground">{config[String(n)]?.label ?? String(n)}</span><span className="font-medium tabular-nums">{fmtValue(Number(v), unit)}</span></span>} />} />;
  const legend = two ? <ChartLegend content={<ChartLegendContent />} /> : null;

  if (spec.chart === 'bar') {
    const auto = Math.max(96, data.length * (two ? 30 : 28) + (two ? 48 : 16)), h = height ? Math.min(height, auto) : auto;
    return (
      <ChartContainer config={config} className="aspect-auto w-full" style={{ height: h }}>
        <BarChart data={data} layout="vertical" margin={{ left: 0, right: two ? 12 : 56, top: 0, bottom: 0 }} barCategoryGap={6}>
          <YAxis dataKey="name" type="category" width={compactView ? 110 : 170} tickLine={false} axisLine={false} tick={{ fontSize: 12 }} interval={0} tickFormatter={(v: string) => v.length > 26 ? v.slice(0, 25) + '…' : v} />
          <XAxis type="number" hide />
          {tip}{legend}
          {series.map((s, i) => (
            <Bar key={s} dataKey={s} stackId={two ? 'a' : undefined} fill={`var(--color-${s})`} radius={two ? (i === series.length - 1 ? [0, 4, 4, 0] : 0) : [0, 4, 4, 0]} maxBarSize={20} isAnimationActive={false} stroke="var(--background)" strokeWidth={two ? 1 : 0}>
              {!two && <LabelList dataKey="v" position="right" className="fill-foreground text-xs tabular-nums" formatter={label} />}
            </Bar>
          ))}
        </BarChart>
      </ChartContainer>
    );
  }
  const h = height ?? 280;
  if (spec.chart === 'line') return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height: h }}>
      <LineChart data={data} margin={{ left: 4, right: 16, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeOpacity={0.4} />
        <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} minTickGap={16} />
        <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 12 }} width={64} tickFormatter={tick} />
        {tip}{legend}
        {series.map(s => <Line key={s} dataKey={s} type="linear" stroke={`var(--color-${s})`} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />)}
      </LineChart>
    </ChartContainer>
  );
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height: h }}>
      <BarChart data={data} margin={{ left: 4, right: 8, top: 16, bottom: 0 }} barCategoryGap={6}>
        <CartesianGrid vertical={false} strokeOpacity={0.4} />
        <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} interval="preserveStartEnd" tickFormatter={(v: string) => v.length > 14 ? v.slice(0, 13) + '…' : v} />
        <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 12 }} width={64} tickFormatter={tick} />
        {tip}{legend}
        {series.map((s, i) => (
          <Bar key={s} dataKey={s} stackId={two ? 'a' : undefined} fill={`var(--color-${s})`} radius={two ? (i === series.length - 1 ? [4, 4, 0, 0] : 0) : [4, 4, 0, 0]} maxBarSize={40} isAnimationActive={false} stroke="var(--background)" strokeWidth={two ? 1 : 0}>
            {!two && data.length <= 12 && <LabelList dataKey="v" position="top" className="fill-foreground text-xs tabular-nums" formatter={label} />}
          </Bar>
        ))}
      </BarChart>
    </ChartContainer>
  );
}

export function ReportTable({ result, max }: { result: ReportResult; max?: number }) {
  const rows = max ? result.rows.slice(0, max) : result.rows;
  const last = result.columns.length - 1;
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader className="bg-muted"><TableRow>{result.columns.map((c, i) => <TableHead key={c + i} className={i === last ? 'text-right' : ''}>{c}</TableHead>)}</TableRow></TableHeader>
        <TableBody>
          {rows.map((r, i) => <TableRow key={i}>{r.map((v, j) => <TableCell key={j} className={j === last ? 'text-right tabular-nums' : 'whitespace-normal'}>{j === last ? fmtValue(Number(v), result.unit) : String(v)}</TableCell>)}</TableRow>)}
          {result.columns.length > 1 && <TableRow className="font-medium"><TableCell colSpan={last}>Total{result.groups > result.shown ? ` (all ${num(result.groups)} groups, ${num(result.shown)} shown)` : ''}</TableCell><TableCell className="text-right tabular-nums">{fmtValue(result.total, result.unit)}</TableCell></TableRow>}
        </TableBody>
      </Table>
    </div>
  );
}
