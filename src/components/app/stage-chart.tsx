import type { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from 'recharts';
import { num, periodLabel } from '@/lib/format';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';

const config = { count: { label: 'Records', color: 'var(--chart-2)' } } satisfies ChartConfig;

/** A titled chart. It says so when there is nothing to draw yet. */
export function ChartCard({ title, empty, children }: { title: ReactNode; empty?: boolean; children: ReactNode }) {
  return <Card><CardHeader><CardTitle>{title}</CardTitle></CardHeader><CardContent>{empty ? <p className="text-muted-foreground">Nothing yet</p> : children}</CardContent></Card>;
}

/** The same numbers for screen readers. */
function Numbers({ label, head, rows }: { label: string; head: string; rows: { name: string; count: number }[] }) {
  return (
    <table className="sr-only">
      <caption>{label}</caption>
      <thead><tr><th>{head}</th><th>Records</th></tr></thead>
      <tbody>{rows.map(d => <tr key={d.name}><td>{d.name}</td><td>{d.count}</td></tr>)}</tbody>
    </table>
  );
}

/**
 * Records per stage, one horizontal bar each (magnitude by category: one hue, no legend for a single series).
 * Bars are labelled at their ends, there is a hover tooltip, and a hidden table carries the same numbers for screen readers.
 */
export function StageChart({ stages, label = 'Records by stage' }: { stages: { name: string; count?: number }[]; label?: string }) {
  const data = stages.map(s => ({ name: s.name, count: s.count ?? 0 }));
  const longest = Math.max(0, ...data.map(d => d.name.length));
  return (
    <figure>
      <figcaption className="sr-only">{label}</figcaption>
      <ChartContainer config={config} className="aspect-auto w-full" style={{ height: data.length * 28 + 8 }} aria-hidden="true">
        <BarChart data={data} layout="vertical" margin={{ left: 0, right: 48, top: 0, bottom: 0 }} barCategoryGap={6}>
          <YAxis dataKey="name" type="category" width={Math.min(220, longest * 7.5 + 16)} tickLine={false} axisLine={false} interval={0} />
          <XAxis type="number" hide />
          <ChartTooltip cursor={false} content={<ChartTooltipContent hideIndicator />} />
          <Bar dataKey="count" fill="var(--color-count)" radius={[0, 4, 4, 0]} maxBarSize={18} minPointSize={1} isAnimationActive={false}>
            <LabelList dataKey="count" position="right" className="fill-foreground text-xs tabular-nums" formatter={(v: unknown) => num(Number(v))} />
          </Bar>
        </BarChart>
      </ChartContainer>
      <Numbers label={label} head="Stage" rows={data} />
    </figure>
  );
}

/** Counts over time, one column per day or month ("2026-12-31", "2026-12"). Give it every period, empty ones too (lastPeriods). */
export function TimeChart({ points, label, height = 180 }: { points: { at: string; count: number }[]; label: string; height?: number }) {
  const data = points.map(p => ({ name: periodLabel(p.at), count: p.count }));
  // Months of one year need no year on the axis; the title or the year chosen above says it.
  const oneYear = points.every(p => p.at.length === 7 && p.at.slice(0, 4) === points[0]!.at.slice(0, 4));
  const wide = num(Math.ceil(Math.max(1, ...points.map(p => p.count)) * 1.5)).length;
  return (
    <figure>
      <figcaption className="sr-only">{label}</figcaption>
      <ChartContainer config={config} className="aspect-auto w-full" style={{ height }} aria-hidden="true">
        <BarChart data={data} margin={{ left: 0, right: 4, top: 4, bottom: 0 }} barCategoryGap={data.length > 31 ? 1 : 4}>
          <CartesianGrid vertical={false} strokeOpacity={0.4} />
          <XAxis dataKey="name" tickLine={false} axisLine={false} padding={{ left: 14 }} minTickGap={12} interval="equidistantPreserveStart" tickFormatter={v => oneYear ? String(v).slice(0, 3) : String(v)} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={wide * 8 + 12} tickFormatter={v => num(Number(v))} />
          <ChartTooltip cursor={false} content={<ChartTooltipContent hideIndicator />} />
          <Bar dataKey="count" fill="var(--color-count)" radius={[3, 3, 0, 0]} maxBarSize={32} isAnimationActive={false} />
        </BarChart>
      </ChartContainer>
      <Numbers label={label} head="Period" rows={data.filter(d => d.count)} />
    </figure>
  );
}
