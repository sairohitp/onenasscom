import type { ReactNode } from 'react';
import { num } from '@/lib/format';
import { full } from '@/lib/money-format';
import { linkClick } from '@/lib/router';
import { cn } from '@/lib/utils';

/** An amount in full, with its currency; nothing when it is not known. */
export const Money = ({ n, cur = 'INR' }: { n: number | null | undefined; cur?: string }) => n == null ? null : <span className={cn('whitespace-nowrap tabular-nums', !n && 'text-muted-foreground')}>{full(n, cur)}</span>;

export type Figure = [label: string, value: ReactNode, to?: string] | false | null | undefined;

/** One figure per currency ("Committed"), or one a currency when there are several: rupees and dollars are never added together. */
export function perCurrency<T extends { currency?: string }>(label: string, rows: T[], n: (r: T) => number | null | undefined): Figure[] {
  const sums = new Map<string, number>();
  for (const r of rows) sums.set(r.currency ?? 'INR', (sums.get(r.currency ?? 'INR') ?? 0) + (n(r) ?? 0));
  return [...sums].map(([cur, total]) => [sums.size > 1 ? `${label}, ${cur}` : label, full(total, cur)]);
}

/** Headline figures above a list: one strip as wide as its contents, wrapping on phones. A figure with a link opens what it counts. */
export function Figures({ items, label }: { items: Figure[]; label?: string }) {
  return (
    <dl aria-label={label} className="flex flex-wrap gap-x-8 gap-y-2">
      {items.map(f => {
        if (!f) return null;
        const [name, value, to] = f, shown = typeof value === 'number' ? num(value) : value;
        return (
          <div key={name}>
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="text-2xl leading-7 font-semibold tabular-nums">
              {to ? <a href={to} onClick={e => linkClick(e, to)} className="underline-offset-4 outline-none hover:underline focus-visible:underline">{shown}</a> : shown}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
