// A month as a Monday-first grid of days. Non-working days are shaded; each day lists what falls on it.
import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ButtonGroup } from '@/components/ui/button-group';

export type DayEntry = { key: string; label: ReactNode; muted?: boolean };
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const shiftMonth = (m: string, by: number) => { const [y, mo] = m.split('-').map(Number) as [number, number]; const d = new Date(Date.UTC(y, mo - 1 + by, 1)); return d.toISOString().slice(0, 7); };
export const monthLabel = (m: string) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
export const todayIst = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

/** The month's name with back, forward and Today; `null` means the current month. */
export function MonthNav({ month, onChange }: { month: string; onChange: (m: string | null) => void }) {
  return (
    <div className="flex items-center gap-2">
      <ButtonGroup>
        <Button variant="outline" size="icon-sm" aria-label="Previous month" onClick={() => onChange(shiftMonth(month, -1))}><ChevronLeft /></Button>
        <Button variant="outline" size="icon-sm" aria-label="Next month" onClick={() => onChange(shiftMonth(month, 1))}><ChevronRight /></Button>
      </ButtonGroup>
      <Button variant="outline" size="sm" disabled={month === todayIst().slice(0, 7)} onClick={() => onChange(null)}>Today</Button>
      <h2 className="font-semibold" aria-live="polite">{monthLabel(month)}</h2>
    </div>
  );
}

export function MonthGrid({ month, workingDays, entries }: { month: string; workingDays: number[]; entries: Record<string, DayEntry[]> }) {
  const [y, mo] = month.split('-').map(Number) as [number, number];
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate(), lead = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7, today = todayIst();
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  return (
    <div className="overflow-x-auto rounded-lg border">
      <div role="grid" aria-label={monthLabel(month)} className="grid min-w-[44rem] grid-cols-7">
        <div role="row" className="contents">{WEEK.map((w, i) => (
          <div role="columnheader" key={w} className={`border-b px-2 py-1.5 text-sm font-medium ${workingDays.includes(i + 1) ? '' : 'text-muted-foreground'}`}>{w}</div>
        ))}</div>
        {Array.from({ length: cells.length / 7 }, (_, r) => (
          <div role="row" key={r} className="contents">{cells.slice(r * 7, r * 7 + 7).map((d, i) => {
            const iso = d ? `${month}-${String(d).padStart(2, '0')}` : '', list = d ? entries[iso] ?? [] : [];
            const off = !workingDays.includes(i + 1) || list.some(e => e.muted);
            return (
              <div role="gridcell" key={i} aria-label={d ? new Date(iso + 'T00:00:00').toDateString() : undefined}
                className={`min-h-24 border-b border-e p-1.5 text-sm last:border-e-0 [&:nth-child(7n)]:border-e-0 ${!d ? 'bg-muted/30' : off ? 'bg-muted/50' : ''}`}>
                {d && <>
                  <div className={`mb-1 flex size-6 items-center justify-center rounded-full tabular-nums ${iso === today ? 'bg-foreground font-medium text-background' : off ? 'text-muted-foreground' : ''}`}>{d}</div>
                  <ul className="flex flex-col gap-0.5">{list.map(e => <li key={e.key} className="truncate">{e.label}</li>)}</ul>
                </>}
              </div>
            );
          })}</div>
        ))}
      </div>
    </div>
  );
}
