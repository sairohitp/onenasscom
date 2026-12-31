import { useEffect, useState } from 'react';
import { Check, CirclePlus, ListFilter, Search, X } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { date, dayOf } from '@/lib/format';
import { setQuery } from '@/lib/router';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Sheet, SheetContent, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { Toggle } from '@/components/ui/toggle';
import { DatePicker } from '@/components/app/fields';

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

/** The choice that finds records where a field was never filled in (worker/org-filter.ts). */
export const BLANK = '__blank';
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
      <SheetTrigger asChild><Button variant="outline" size="sm" className="border-dashed"><ListFilter /> Add filter</Button></SheetTrigger>
      <SheetContent className="flex w-full flex-col gap-0 sm:max-w-md">
        <SheetHeader className="border-b"><SheetTitle>Filters</SheetTitle>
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

// ------------------------------------------------------------------------------------------- filter builder

/**
 * A field the reader can filter on. `param` is the address parameter (f.<key> for record fields, which also take an
 * operator in fo.<key>); `on` is the value an on/off filter sets, such as archived=1.
 */
export type FilterField = { param: string; label: string; kind: 'choice' | 'text' | 'number' | 'date' | 'bool'; options?: Option[]; on?: string; group?: string; ops?: boolean };
type Op = 'is' | 'not' | 'contains' | 'gte' | 'lte' | 'empty' | 'notempty';
const OPS: Record<FilterField['kind'], Op[]> = { choice: ['is', 'not', 'empty', 'notempty'], text: ['contains', 'empty', 'notempty'], number: ['gte', 'lte', 'empty', 'notempty'], date: ['gte', 'lte', 'empty', 'notempty'], bool: [] };
const OP_LABEL: Record<Op, string> = { is: 'is any of', not: 'is none of', contains: 'contains', gte: 'at least', lte: 'at most', empty: 'is empty', notempty: 'is not empty' };
const opParam = (f: FilterField) => f.param.startsWith('f.') ? `fo.${f.param.slice(2)}` : f.ops ? `${f.param}.op` : null;
const readOp = (f: FilterField, q: URLSearchParams): Op => { const o = opParam(f); return ((o && q.get(o)) as Op) || (f.kind === 'text' ? 'contains' : f.kind === 'number' || f.kind === 'date' ? 'gte' : 'is'); };
const isOn = (f: FilterField, q: URLSearchParams) => f.kind === 'bool' ? q.get(f.param) === (f.on ?? '1') : q.getAll(f.param).length > 0 || ['empty', 'notempty'].includes(readOp(f, q));

/** Whether a value passes a field's filter, for lists held in the browser. Dates compare by day. */
export function passes(f: FilterField, value: unknown, q: URLSearchParams) {
  if (!isOn(f, q)) return true;
  const op = readOp(f, q), want = q.getAll(f.param), have = (Array.isArray(value) ? value : [value]).filter(v => v != null && v !== '');
  if (f.kind === 'bool') return have.some(Boolean);
  if (op === 'empty') return !have.length;
  if (op === 'notempty') return have.length > 0;
  if (f.kind === 'choice') { const hit = have.some(v => want.includes(String(v))); return op === 'not' ? !hit : hit; }
  if (f.kind === 'text') return have.some(v => String(v).toLowerCase().includes(want[0]!.toLowerCase()));
  if (!have.length) return false;
  const [a, b] = f.kind === 'number' ? [Number(have[0]), Number(want[0])] : [dayOf(have[0] as string | number), want[0]!];
  return op === 'lte' ? a <= b : a >= b;
}
/** The address parameters that hold these filters, set to nothing: what "Clear filters" sends. */
export const clearFilters = (fields: FilterField[]) => Object.fromEntries(fields.flatMap(f => [[f.param, null], ...(opParam(f) ? [[opParam(f)!, null]] : [])]));
export const activeFilters = (fields: FilterField[], q: URLSearchParams) => fields.filter(f => isOn(f, q)).length;

function chipText(f: FilterField, q: URLSearchParams) {
  if (f.kind === 'bool') return f.label;
  const op = readOp(f, q), vals = q.getAll(f.param);
  if (op === 'empty' || op === 'notempty') return `${f.label} ${OP_LABEL[op]}`;
  const names = vals.map(v => f.options?.find(o => o.value === v)?.label ?? (f.kind === 'date' ? date(v) : v));
  const shown = names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
  return op === 'is' ? `${f.label}: ${shown}` : op === 'not' ? `${f.label} not ${shown}` : op === 'contains' ? `${f.label} contains “${shown}”` : `${f.label} ${op === 'gte' ? '≥' : '≤'} ${shown}`;
}

/** Edits one field's filter: an operator, then the values that operator needs. */
function FilterEditor({ f, q, onDone }: { f: FilterField; q: URLSearchParams; onDone: () => void }) {
  const [op, setOp] = useState<Op>(readOp(f, q));
  const [vals, setVals] = useState<string[]>(q.getAll(f.param));
  const [find, setFind] = useState('');
  const apply = (o = op, v = vals) => {
    const p = opParam(f), needs = o !== 'empty' && o !== 'notempty';
    setQuery({ [f.param]: needs ? v.filter(Boolean) : null, ...(p ? { [p]: o === 'is' || (!needs ? false : !v.length) ? null : o } : {}) });
    onDone();
  };
  const ops = OPS[f.kind];
  const lf = find.trim().toLowerCase();
  const opts = (f.options ?? []).filter(o => !lf || o.label.toLowerCase().includes(lf));
  const needs = op !== 'empty' && op !== 'notempty';
  return (
    <div className="flex w-72 flex-col gap-2 p-2">
      <p className="px-1 text-sm font-medium">{f.label}</p>
      {ops.length > 1 && opParam(f) && (
        <div className="grid grid-cols-2 gap-1">
          {ops.map(o => <Button key={o} type="button" size="xs" variant={op === o ? 'secondary' : 'ghost'} className="justify-start" aria-pressed={op === o} onClick={() => setOp(o)}>{OP_LABEL[o]}</Button>)}
        </div>
      )}
      {needs && f.kind === 'choice' && <>
        {(f.options?.length ?? 0) > 8 && <InputGroup className="h-8"><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput autoFocus aria-label={`Find ${f.label}`} placeholder="Find" value={find} onChange={e => setFind(e.target.value)} /></InputGroup>}
        <ul className="max-h-60 overflow-y-auto rounded-md border">
          {opts.map(o => {
            const id = `fb-${f.param}-${o.value}`;
            return (
              <li key={o.value}><label htmlFor={id} className="flex cursor-pointer items-center gap-2 px-2 py-1 text-sm hover:bg-muted">
                <Checkbox id={id} checked={vals.includes(o.value)} onCheckedChange={v => setVals(s => v ? [...s, o.value] : s.filter(x => x !== o.value))} />
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {o.count != null && <span className="text-xs tabular-nums text-muted-foreground">{o.count.toLocaleString('en-IN')}</span>}
              </label></li>
            );
          })}
          {!opts.length && <li className="px-2 py-1.5 text-sm text-muted-foreground">No match</li>}
        </ul>
      </>}
      {needs && f.kind === 'date' && <DatePicker label={f.label} value={vals[0] ?? null} onChange={v => setVals(v ? [v] : [])} />}
      {needs && (f.kind === 'text' || f.kind === 'number') && (
        <Input autoFocus aria-label={f.label} type={f.kind} className="h-8"
          value={vals[0] ?? ''} onChange={e => setVals([e.target.value])} onKeyDown={e => { if (e.key === 'Enter') apply(); }} />
      )}
      <div className="flex justify-end gap-1">
        {isOn(f, q) && <Button type="button" size="sm" variant="ghost" onClick={() => { setQuery({ [f.param]: null, ...(opParam(f) ? { [opParam(f)!]: null } : {}) }); onDone(); }}>Remove</Button>}
        <Button type="button" size="sm" disabled={needs && !vals.filter(Boolean).length} onClick={() => apply()}>Apply</Button>
      </div>
    </div>
  );
}

/**
 * Filters over any combination of fields (docs/DESIGN.md 4.3): applied filters as chips that reopen their editor,
 * and one "Add filter" button listing every field, searchable. Nothing is shown inline until it is chosen.
 */
export function FilterBuilder({ fields, query }: { fields: FilterField[]; query: URLSearchParams }) {
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<FilterField | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const active = fields.filter(f => isOn(f, query));
  const groups = [...new Set(fields.map(f => f.group ?? ''))];
  const clearAll = () => setQuery(clearFilters(active));
  return (
    <>
      {active.map(f => f.kind === 'bool' ? (
        <Badge key={f.param} variant="secondary" className="h-7 gap-1 rounded-md pe-1 font-normal">{f.label}
          <button type="button" className="rounded-sm p-0.5 hover:bg-background" aria-label={`Remove filter ${f.label}`} onClick={() => setQuery({ [f.param]: null })}><X className="size-3" /></button></Badge>
      ) : (
        <Popover key={f.param} open={editing === f.param} onOpenChange={o => setEditing(o ? f.param : null)}>
          <PopoverTrigger asChild>
            <Button variant="secondary" size="sm" className="max-w-72 font-normal"><span className="truncate">{chipText(f, query)}</span></Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-0"><FilterEditor f={f} q={query} onDone={() => setEditing(null)} /></PopoverContent>
        </Popover>
      ))}
      <Popover open={adding} onOpenChange={o => { setAdding(o); if (!o) setPicked(null); }}>
        <PopoverTrigger asChild><Button variant="outline" size="sm" className="border-dashed"><ListFilter /> Add filter</Button></PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0">
          {picked ? <FilterEditor f={picked} q={query} onDone={() => { setAdding(false); setPicked(null); }} /> : (
            <Command className="w-72">
              <CommandInput placeholder="Filter by" />
              <CommandList className="max-h-80">
                <CommandEmpty>No field matches</CommandEmpty>
                {groups.map((g, i) => (
                  <CommandGroup key={g || i} heading={g || undefined}>
                    {fields.filter(f => (f.group ?? '') === g && !isOn(f, query)).map(f => (
                      <CommandItem key={f.param} value={`${f.label} ${f.param}`} onSelect={() => { if (f.kind === 'bool') { setQuery({ [f.param]: f.on ?? '1' }); setAdding(false); } else setPicked(f); }}>
                        <span className="truncate">{f.label}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ))}
              </CommandList>
            </Command>
          )}
        </PopoverContent>
      </Popover>
      {active.length > 1 && <Button variant="ghost" size="sm" onClick={clearAll}>Clear all</Button>}
    </>
  );
}
