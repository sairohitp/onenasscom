import { useEffect, useState } from 'react';
import { Check, CirclePlus, ListFilter, Search, X } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { Toggle } from '@/components/ui/toggle';

export type Option = { value: string; label: string; count?: number };

/** A filter chip (Popover + Command), as in the shadcn data-table layout. Single choice: the API filters by one value. */
export function FacetFilter({ title, options, value, onChange }: { title: string; options: Option[]; value: string | null; onChange: (v: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const picked = options.find(o => o.value === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="border-dashed">
          <CirclePlus /> {title}
          {picked && <><Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4" /><Badge variant="secondary" className="rounded-sm px-1 font-normal">{picked.label}</Badge></>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder={title} />
          <CommandList>
            <CommandEmpty>No match.</CommandEmpty>
            <CommandGroup>
              {options.map(o => (
                <CommandItem key={o.value} value={o.label} onSelect={() => { onChange(o.value === value ? null : o.value); setOpen(false); }}>
                  <span className={cn('flex size-4 items-center justify-center rounded-sm border', o.value === value ? 'border-primary bg-primary text-primary-foreground' : 'opacity-50')}>
                    {o.value === value && <Check className="size-3 text-current" />}
                  </span>
                  <span className="truncate">{o.label}</span>
                  {o.count != null && <span className="ms-auto text-xs tabular-nums text-muted-foreground">{o.count.toLocaleString('en-IN')}</span>}
                </CommandItem>
              ))}
            </CommandGroup>
            {value && <><CommandSeparator /><CommandGroup><CommandItem onSelect={() => { onChange(null); setOpen(false); }} className="justify-center">Clear filter</CommandItem></CommandGroup></>}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** On/off filter such as "Only mine" or "Archived". */
export function ToggleFilter({ label, pressed, onChange, icon }: { label: string; pressed: boolean; onChange: (v: boolean) => void; icon?: React.ReactNode }) {
  return <Toggle variant="outline" size="sm" pressed={pressed} onPressedChange={onChange} aria-label={label}>{icon}{label}</Toggle>;
}

export function ResetFilters({ show, onClick }: { show: boolean; onClick: () => void }) {
  return show ? <Button variant="ghost" size="sm" onClick={onClick}>Reset <X /></Button> : null;
}

// ------------------------------------------------------------------------------------------- filter panel

export type FilterDef = { key: string; label: string; options: Option[]; regions?: boolean };
export type FilterGroup = { title: string; filters: FilterDef[] };
export type FilterValues = Record<string, string[]>;
export type Match = 'all' | 'any';

// Predefined regions select every country of the region that appears in the list (T:6.12.6).
const REGIONS: Record<string, string[]> = {
  'South Asia': ['India', 'Bangladesh', 'Sri Lanka', 'Nepal', 'Pakistan', 'Bhutan', 'Maldives'],
  'Asia Pacific': ['Singapore', 'Japan', 'China', 'Australia', 'Indonesia', 'Malaysia', 'Vietnam', 'Thailand', 'Philippines', 'South Korea', 'New Zealand', 'Hong Kong', 'Taiwan'],
  'Middle East': ['United Arab Emirates', 'UAE', 'Saudi Arabia', 'Qatar', 'Israel', 'Oman', 'Bahrain', 'Kuwait'],
  Europe: ['United Kingdom', 'UK', 'Germany', 'France', 'Netherlands', 'Sweden', 'Switzerland', 'Ireland', 'Spain', 'Italy', 'Finland', 'Denmark', 'Norway', 'Belgium', 'Austria', 'Poland', 'Estonia', 'Portugal'],
  'North America': ['United States', 'USA', 'United States of America', 'Canada', 'Mexico'],
  Africa: ['South Africa', 'Nigeria', 'Kenya', 'Egypt', 'Rwanda', 'Ghana'],
};
const same = (a: FilterValues, b: FilterValues) => JSON.stringify(Object.entries(a).filter(([, v]) => v.length).sort()) === JSON.stringify(Object.entries(b).filter(([, v]) => v.length).sort());

/**
 * All filters in one side panel: grouped by theme, a finder over filter names and options, counts beside options,
 * several choices per filter, AND or OR between filters, and the number of matches before anything is applied.
 */
export function FilterPanel({ groups, values, match, onApply, count, noun }: {
  groups: FilterGroup[]; values: FilterValues; match: Match; onApply: (v: FilterValues, m: Match) => void;
  count: (v: FilterValues, m: Match) => Promise<number>; noun: [string, string];
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FilterValues>(values);
  const [mode, setMode] = useState<Match>(match);
  const [find, setFind] = useState('');
  const [more, setMore] = useState<Record<string, boolean>>({});
  const [n, setN] = useState<number | null>(null);
  useEffect(() => { if (open) { setDraft(values); setMode(match); setFind(''); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    setN(null);
    const t = setTimeout(() => count(draft, mode).then(setN).catch(() => setN(null)), 300);
    return () => clearTimeout(t);
  }, [draft, mode, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (k: string, v: string) => setDraft(d => { const cur = d[k] ?? []; return { ...d, [k]: cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v] }; });
  const picked = Object.values(draft).reduce((a, v) => a + v.length, 0);
  const applied = Object.values(values).reduce((a, v) => a + v.length, 0);
  const lf = find.trim().toLowerCase();
  const changed = !same(draft, values) || (mode !== match && picked > 1);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild><Button variant="outline" size="sm"><ListFilter /> Filters{applied > 0 && <Badge variant="secondary" className="rounded-sm px-1 font-normal tabular-nums">{applied}</Badge>}</Button></SheetTrigger>
      <SheetContent className="flex w-full flex-col gap-0 sm:max-w-md">
        <SheetHeader className="border-b"><SheetTitle>Filters</SheetTitle><SheetDescription>Choose options, check the number of matches, then apply.</SheetDescription>
          <InputGroup className="mt-2"><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput aria-label="Find a filter" placeholder="Find a filter or option" value={find} onChange={e => setFind(e.target.value)} /></InputGroup>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {groups.map(g => {
            const defs = g.filters.map(f => ({ f, opts: !lf || f.label.toLowerCase().includes(lf) ? f.options : f.options.filter(o => o.label.toLowerCase().includes(lf)) })).filter(x => x.opts.length);
            if (!defs.length) return null;
            return (
              <section key={g.title} className="mb-4 flex flex-col gap-3">
                <h3 className="text-xs font-medium text-muted-foreground">{g.title}</h3>
                {defs.map(({ f, opts }) => {
                  const shown = more[f.key] || lf ? opts : opts.slice(0, 8);
                  const present = new Set(f.options.map(o => o.value.toLowerCase()));
                  return (
                    <fieldset key={f.key} className="flex flex-col gap-1">
                      <legend className="mb-1 text-sm font-medium">{f.label}{(draft[f.key]?.length ?? 0) > 0 && <span className="ms-1 font-normal text-muted-foreground">({draft[f.key].length})</span>}</legend>
                      {f.regions && !lf && <div className="mb-1 flex flex-wrap gap-1">{Object.entries(REGIONS).filter(([, cs]) => cs.some(c => present.has(c.toLowerCase()))).map(([r, cs]) => (
                        <Button key={r} type="button" variant="outline" size="xs" onClick={() => setDraft(d => ({ ...d, [f.key]: [...new Set([...(d[f.key] ?? []), ...f.options.filter(o => cs.some(c => c.toLowerCase() === o.value.toLowerCase())).map(o => o.value)])] }))}>{r}</Button>
                      ))}</div>}
                      {shown.map(o => {
                        const id = `fp-${f.key}-${o.value}`;
                        return (
                          <label key={o.value} htmlFor={id} className="flex cursor-pointer items-center gap-2 rounded-sm px-1 py-0.5 text-sm hover:bg-muted">
                            <Checkbox id={id} checked={draft[f.key]?.includes(o.value) ?? false} onCheckedChange={() => toggle(f.key, o.value)} />
                            <span className="min-w-0 flex-1 truncate">{o.label}</span>
                            {o.count != null && <span className="text-xs tabular-nums text-muted-foreground">{o.count.toLocaleString('en-IN')}</span>}
                          </label>
                        );
                      })}
                      {!lf && opts.length > 8 && <Button type="button" variant="link" size="xs" className="self-start px-1" onClick={() => setMore(m => ({ ...m, [f.key]: !m[f.key] }))}>{more[f.key] ? 'Show fewer' : `Show all ${opts.length}`}</Button>}
                    </fieldset>
                  );
                })}
              </section>
            );
          })}
          {lf && groups.every(g => g.filters.every(f => !f.label.toLowerCase().includes(lf) && !f.options.some(o => o.label.toLowerCase().includes(lf)))) && <p className="text-sm text-muted-foreground">No filter or option matches “{find}”.</p>}
          <section className="flex flex-col gap-2 border-t pt-3">
            <h3 className="text-xs font-medium text-muted-foreground">Combine filters</h3>
            <RadioGroup value={mode} onValueChange={v => setMode(v as Match)}>
              <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="all" /> Match all filters (AND)</label>
              <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="any" /> Match any filter (OR)</label>
            </RadioGroup>
            <p className="text-xs text-muted-foreground">Several options within one filter always match any of them.</p>
          </section>
        </div>
        <SheetFooter className="flex-row items-center gap-2 border-t">
          <span className="me-auto text-sm tabular-nums text-muted-foreground" aria-live="polite">{n == null ? 'Counting' : `${n.toLocaleString('en-IN')} ${n === 1 ? noun[0] : noun[1]} match`}</span>
          <Button variant="ghost" disabled={!picked && !applied} onClick={() => { setDraft({}); if (applied) { onApply({}, mode); setOpen(false); } }}>Clear all</Button>
          <Button disabled={!picked || !changed} onClick={() => { onApply(draft, mode); setOpen(false); }}>Apply</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
