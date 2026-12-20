import { Bar, BarChart, LabelList, XAxis, YAxis } from 'recharts';
import { num } from '@/lib/format';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';

const config = { count: { label: 'Records', color: 'var(--chart-2)' } } satisfies ChartConfig;

/**
 * Records per stage, one horizontal bar each (magnitude by category: one hue, no legend for a single series).
 * Bars are labelled at their ends, there is a hover tooltip, and a hidden table carries the same numbers for screen readers.
 */
export function StageChart({ stages, label = 'Records by stage' }: { stages: { name: string; count?: number }[]; label?: string }) {
  const data = stages.map(s => ({ name: s.name, count: s.count ?? 0 }));
  return (
    <figure className="space-y-2">
      <figcaption className="text-sm font-medium">{label}</figcaption>
      <ChartContainer config={config} className="aspect-auto w-full" style={{ height: Math.max(120, data.length * 32 + 16) }} aria-hidden="true">
        <BarChart data={data} layout="vertical" margin={{ left: 0, right: 48, top: 0, bottom: 0 }} barCategoryGap={6}>
          <YAxis dataKey="name" type="category" width={140} tickLine={false} axisLine={false} tick={{ fontSize: 12 }} interval={0} />
          <XAxis type="number" hide />
          <ChartTooltip cursor={false} content={<ChartTooltipContent hideIndicator />} />
          <Bar dataKey="count" fill="var(--color-count)" radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={false}>
            <LabelList dataKey="count" position="right" className="fill-foreground text-xs tabular-nums" formatter={(v: unknown) => num(Number(v))} />
          </Bar>
        </BarChart>
      </ChartContainer>
      <table className="sr-only">
        <caption>{label}</caption>
        <thead><tr><th>Stage</th><th>Records</th></tr></thead>
        <tbody>{data.map(d => <tr key={d.name}><td>{d.name}</td><td>{d.count}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
