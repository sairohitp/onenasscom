import { useEffect, useState, type ReactNode } from 'react';
import { Check, ChevronsUpDown, Plus, Search, Star, X } from 'lucide-react';
import { api, put } from '@/lib/api';
import { fail, useApp, type Item, type Space } from '@/lib/app';
import { num, plural } from '@/lib/format';
import { navigate } from '@/lib/router';
import { cn } from '@/lib/utils';
import { useDebounced } from '@/hooks/use-debounced';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from '@/components/ui/command';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

/** One row in a picker: the name, the heading it sits under, its category and whether it is active. */
export type PickRow = { id: string; name: string; sub?: string | null; group?: string; label: string; active: boolean; favourite?: boolean; count?: string; to?: string };
type Scope = [value: string, label: string];
const ANY: Scope[] = [['all', 'All statuses'], ['active', 'Active'], ['inactive', 'Inactive']];

/**
 * A central modal for choosing from a long set (programs, pipelines, startups, people): search, scope buttons, statuses and
 * favorites, which list first. Keyboard: type to search, arrows to move, Enter to choose. It opens the chosen page, or hands
 * the row to `onPick` when it fills a form field; `none` offers an empty choice there. With `picked` it stays open and each
 * choice is ticked on or off. `local` searches rows the page already has instead of asking the server.
 */
export function PickerDialog<R>({ open, onOpenChange, title, noun, scopes = [['all', '']], statuses = ANY, url, map, local, favourite, currentId, onPick, none, picked }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; noun: [string, string]; scopes?: Scope[]; statuses?: Scope[] | false;
  url?: (o: { q: string; status: string; fav: boolean; scope: string }) => string;
  map?: (raw: R) => PickRow; local?: PickRow[];
  favourite?: (row: PickRow, on: boolean) => Promise<unknown>;
  currentId?: string | null; onPick?: (r: PickRow | null) => void; none?: string; picked?: string[];
}) {
  const [q, setQ] = useState('');
  const [scope, setScope] = useState(scopes[0]![0]);
  const [status, setStatus] = useState('all');
  const [fav, setFav] = useState(false);
  const [rows, setRows] = useState<PickRow[] | null>(null);
  const dq = useDebounced(q, 150);
  const load = () => {
    if (!local) return api<{ rows: R[] }>(url!({ q: dq, status, fav, scope })).then(r => setRows(r.rows.map(map!))).catch(fail);
    const words = dq.trim().toLowerCase();
    setRows(local.filter(r => !words || `${r.name} ${r.sub ?? ''} ${r.group ?? ''}`.toLowerCase().includes(words)));
  };
  useEffect(() => { if (open) load(); else setQ(''); }, [open, dq, status, fav, scope]); // eslint-disable-line react-hooks/exhaustive-deps
  const star = async (r: PickRow) => {
    if (!favourite) return;
    setRows(rs => rs && rs.map(x => x.id === r.id ? { ...x, favourite: !r.favourite } : x));
    try { await favourite(r, !r.favourite); } catch (e) { fail(e); load(); }
  };
  const pick = (r: PickRow | null) => { if (!picked) onOpenChange(false); if (onPick) onPick(r); else if (r?.to) navigate(r.to); };
  const bar = scopes.length > 1 || favourite || statuses;
  const groups = new Map<string, PickRow[]>();
  for (const r of rows ?? []) { const g = r.favourite ? 'Favorites' : r.group ?? ''; groups.set(g, [...groups.get(g) ?? [], r]); }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="h-[min(640px,85dvh)] sm:max-w-xl" aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <Command shouldFilter={false} className="min-h-0 flex-1 rounded-none">
          <div className="flex items-center gap-2 border-y px-4">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            {/* Arrow keys and Enter bubble from this input to the Command root, which moves the selection. */}
            <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${title.toLowerCase()}`} aria-label={`Search ${title.toLowerCase()}`}
              className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
          </div>
          {bar && <div className="flex flex-wrap items-center gap-1 border-b px-3 py-1.5">
            {scopes.length > 1 && scopes.map(([v, l]) => (
              <Button key={v} type="button" size="xs" variant={scope === v ? 'secondary' : 'ghost'} aria-pressed={scope === v} onClick={() => setScope(v)}>{l}</Button>
            ))}
            {favourite && <Button type="button" size="xs" variant={fav ? 'secondary' : 'ghost'} aria-pressed={fav} onClick={() => setFav(!fav)}><Star className={cn(fav && 'fill-current')} /> Favorites</Button>}
            {statuses && <Select value={status} onValueChange={setStatus}>
              <SelectTrigger size="sm" className="ms-auto h-7" aria-label="Status"><SelectValue /></SelectTrigger>
              <SelectContent align="end">{statuses.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
            </Select>}
          </div>}
          <CommandList className="max-h-none min-h-0 flex-1 overflow-y-auto px-1">
            {!rows ? <div className="flex flex-col gap-1 p-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-7 w-full" />)}</div> : <>
              <CommandEmpty>{fav && !q ? 'No favorites yet' : 'No match'}</CommandEmpty>
              {none && !q && !fav && <CommandGroup><CommandItem value="none" onSelect={() => pick(null)} className={cn('py-1.5', !currentId && 'bg-accent')}>{none}</CommandItem></CommandGroup>}
              {[...groups].map(([g, list]) => (
                <CommandGroup key={g} heading={g || undefined}>
                  {list.map(r => (
                    <CommandItem key={r.id} value={r.id} onSelect={() => pick(r)} aria-checked={picked && picked.includes(r.id)} className={cn('gap-2', favourite ? 'py-1' : 'py-1.5', r.id === currentId && 'bg-accent')}>
                      {picked && <span aria-hidden className={cn('flex size-4 shrink-0 items-center justify-center rounded-[4px] border', picked.includes(r.id) && 'border-primary bg-primary text-primary-foreground')}>{picked.includes(r.id) && <Check className="size-3 text-current" />}</span>}
                      {favourite && <Button type="button" variant="ghost" size="icon-xs" aria-label={r.favourite ? `Remove ${r.name} from favorites` : `Add ${r.name} to favorites`} aria-pressed={r.favourite}
                        onClick={e => { e.stopPropagation(); star(r); }} onPointerDown={e => e.stopPropagation()}>
                        <Star className={cn(r.favourite ? 'fill-current' : 'text-muted-foreground')} />
                      </Button>}
                      <span className={cn('min-w-0 flex-1 truncate', !r.active && 'text-muted-foreground')}>{r.name}{r.sub && <span className="ms-2 text-muted-foreground">{r.sub}</span>}</span>
                      {r.count && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{r.count}</span>}
                      {(scopes.length > 1 && scope === 'all' || !r.active) && <Badge variant="outline" className={cn('shrink-0 font-normal', !r.active && 'text-muted-foreground')}>{r.active || !favourite ? r.label : 'Inactive'}</Badge>}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </>}
          </CommandList>
          <div className="flex min-h-7 items-center justify-between gap-3 border-t bg-muted px-4 py-1 text-xs tabular-nums text-muted-foreground">
            <span>{rows && (rows.length >= 500 ? `First 500 ${noun[1]}` : q.trim() ? plural(rows.length, 'match', 'matches') : plural(rows.length, noun[0], noun[1]))}{picked && !!picked.length && `, ${num(picked.length)} chosen`}</span>
            {picked && <Button type="button" size="sm" className="my-1" onClick={() => onOpenChange(false)}>Done</Button>}
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

/** A page title that opens a picker: the current name with a chevron, in the title's own size. */
export function PickerTitle({ children, onClick, label }: { children: ReactNode; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} aria-haspopup="dialog"
      className="-ms-2 inline-flex max-w-[calc(100%+0.5rem)] items-center gap-1.5 rounded-md px-2 py-0.5 text-start outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50">
      <span className="truncate">{children}</span><ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

const ROLE_LABEL: Record<string, string> = { campaign: 'Campaign', cohort: 'Startup pipeline', engagements: 'Engagements', deliverables: 'Deliverables', partnerships: 'Partnerships', tasks: 'Team tasks' };
type RawPipeline = { id: string; name: string; role: string; program_id: string | null; program: string | null; active: number; favourite: number; total: number };
const toPipelineRow = (r: RawPipeline): PickRow => ({
  id: r.id, name: r.name, group: r.program ?? 'No program', label: ROLE_LABEL[r.role] ?? 'Tracker', active: !!r.active, favourite: !!r.favourite, count: num(r.total),
  to: r.role === 'campaign' ? `/campaigns/${r.id}` : r.role === 'cohort' ? `/startups/${r.id}` : `/programs/${r.program_id}?tab=${r.id}`,
});

/** Every pipeline the person can see: campaigns, startup pipelines and program trackers. The given scope is chosen first. */
export function PipelinePicker({ open, onOpenChange, currentId, scope = 'campaign', only, title = 'Pipelines', onPick, none }: {
  open: boolean; onOpenChange: (o: boolean) => void; currentId?: string | null; scope?: string; only?: boolean; title?: string; onPick?: (r: PickRow | null) => void; none?: string;
}) {
  const all: Scope[] = [['all', 'All pipelines'], ['campaign', 'Campaigns'], ['cohort', 'Startup pipelines'], ['tracker', 'Trackers']];
  return <PickerDialog<RawPipeline> open={open} onOpenChange={onOpenChange} title={title} noun={scope === 'campaign' && only ? ['campaign', 'campaigns'] : ['pipeline', 'pipelines']} currentId={currentId} onPick={onPick} none={none}
    scopes={[...all.filter(s => s[0] === scope), ...(only ? [] : all.filter(s => s[0] !== scope))]} map={toPipelineRow}
    url={o => `/api/pipelines?kind=${o.scope}&q=${encodeURIComponent(o.q)}&status=${o.status}&fav=${o.fav ? 1 : 0}`}
    favourite={(r, on) => put(`/api/pipelines/${r.id}/favourite`, { on })} />;
}

type RawProgram = { id: string; name: string; short: string; archived: number; favourite: number; campaigns: number; cohorts: number; trackers: number };

/** Programs, archived ones under Inactive. Switching keeps the section given in keepTab (campaigns, people, settings). */
export function ProgramPicker({ open, onOpenChange, currentId, keepTab, onPick, none }: {
  open: boolean; onOpenChange: (o: boolean) => void; currentId?: string | null; keepTab?: string; onPick?: (r: PickRow | null) => void; none?: string;
}) {
  const map = (r: RawProgram): PickRow => ({
    id: r.id, name: r.short || r.name, sub: r.short && r.short !== r.name ? r.name : null, label: 'Program', active: !r.archived, favourite: !!r.favourite,
    count: [r.campaigns && plural(r.campaigns, 'campaign'), r.cohorts && plural(r.cohorts, 'startup pipeline'), r.trackers && plural(r.trackers, 'tracker')].filter(Boolean).join(', '), to: `/programs/${r.id}${keepTab ? `?tab=${keepTab}` : ''}`,
  });
  return <PickerDialog<RawProgram> open={open} onOpenChange={onOpenChange} title="Programs" noun={['program', 'programs']} currentId={currentId} onPick={onPick} none={none} map={map}
    url={o => `/api/programs?q=${encodeURIComponent(o.q)}&status=${o.status}&fav=${o.fav ? 1 : 0}`}
    favourite={(r, on) => put(`/api/programs/${r.id}/favourite`, { on })} />;
}

// ------------------------------------------------------------------------------------------- the same pickers as form fields

/** Looks like a select and opens the central picker, so a form never has to offer hundreds of programs in a drop-down. */
function PickField({ id, text, placeholder, disabled, required, onOpen, label }: { id?: string; text?: string; placeholder: string; disabled?: boolean; required?: boolean; onOpen: () => void; label?: string }) {
  return (
    <Button id={id} type="button" variant="outline" disabled={disabled} aria-label={label && (text ? `${label}: ${text}` : label)} aria-required={required || undefined} aria-haspopup="dialog" onClick={onOpen} className={cn('w-full justify-between font-normal', !text && 'text-muted-foreground')}>
      <span className="min-w-0 truncate">{text ?? placeholder}</span><ChevronsUpDown className="text-muted-foreground" />
    </Button>
  );
}

/** One of a set the page already has (staff, time zones, categories), in the central picker. `none` offers "nobody" or "not set". */
export function ChoiceField({ id, value, rows, title, noun, onChange, placeholder, none, required, disabled, label }: {
  id?: string; value: string | null | undefined; rows: { id: string; name: string; sub?: string | null; group?: string }[]; title: string; noun: [string, string]; onChange: (id: string | null) => void;
  placeholder: string; none?: string; required?: boolean; disabled?: boolean; label?: string;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <PickField id={id} label={label} disabled={disabled} required={required} onOpen={() => setOpen(true)} placeholder={placeholder} text={rows.find(r => r.id === value)?.name} />
    <PickerDialog open={open} onOpenChange={setOpen} title={title} noun={noun} statuses={false} currentId={value} none={none} local={rows.map(r => ({ ...r, label: '', active: true }))} onPick={r => onChange(r?.id ?? null)} />
  </>;
}

export function ProgramField({ id, value, onChange, disabled, required, none }: { id?: string; value: string | null | undefined; onChange: (id: string | null) => void; disabled?: boolean; required?: boolean; none?: string }) {
  const { boot } = useApp();
  const [open, setOpen] = useState(false);
  const p = boot.programs.find(x => x.id === value);
  return <>
    <PickField id={id} disabled={disabled} required={required} onOpen={() => setOpen(true)} placeholder={none ?? 'Choose a program'} text={p && (p.short || p.name)} />
    <ProgramPicker open={open} onOpenChange={setOpen} currentId={value} none={none} onPick={r => onChange(r?.id ?? null)} />
  </>;
}

/** A campaign or a startup pipeline, chosen in the central picker. */
export function PipelineField({ id, value, onChange, disabled, required, none, scope = 'cohort', title = scope === 'campaign' ? 'Campaigns' : 'Startup pipelines' }: {
  id?: string; value: string | null | undefined; onChange: (id: string | null, name?: string) => void; disabled?: boolean; required?: boolean; none?: string; scope?: 'campaign' | 'cohort'; title?: string;
}) {
  const { boot } = useApp();
  const [open, setOpen] = useState(false);
  return <>
    <PickField id={id} disabled={disabled} required={required} onOpen={() => setOpen(true)} placeholder={none ?? (scope === 'campaign' ? 'Choose a campaign' : 'Choose a pipeline')} text={boot.spaces.find(x => x.id === value)?.name} />
    <PipelinePicker open={open} onOpenChange={setOpen} currentId={value} scope={scope} only title={title} none={none} onPick={r => onChange(r?.id ?? null, r?.name)} />
  </>;
}
export const CampaignField = (p: Omit<Parameters<typeof PipelineField>[0], 'scope'>) => <PipelineField {...p} scope="campaign" />;

// ------------------------------------------------------------------------------------------- startups and people

const STARTUP: Record<string, string> = { active: 'Active', graduated: 'Graduated', dropped: 'Dropped off', closed: 'Closed' };
const APPLICATION: Record<string, string> = { active: 'Active', onboarded: 'Onboarded', rejected: 'Rejected', withdrawn: 'Withdrawn' };
type Named = { id: string; title: string };

function StartupDialog({ space, open, onOpenChange, currentId, picked, onPick }: { space: Space; open: boolean; onOpenChange: (o: boolean) => void; currentId?: string; picked?: string[]; onPick: (i: Item) => void }) {
  const [byId] = useState(() => new Map<string, Item>());
  const cohort = space.role === 'cohort', names = cohort ? STARTUP : APPLICATION;
  const map = (i: Item): PickRow => {
    byId.set(i.id, i);
    return { id: i.id, name: i.title, sub: i.data.founder_name || i.data.email || null, label: names[i.status ?? 'active'] ?? '', active: (i.status ?? 'active') === 'active' };
  };
  return <PickerDialog<Item> open={open} onOpenChange={onOpenChange} title={`${cohort ? 'Startups' : 'Applications'} in ${space.name}`} noun={cohort ? ['startup', 'startups'] : ['application', 'applications']} currentId={currentId} picked={picked} map={map}
    statuses={[['all', 'All statuses'], ...Object.entries(names) as Scope[]]} onPick={r => r && onPick(byId.get(r.id)!)}
    url={o => `/api/spaces/${space.id}/items?q=${encodeURIComponent(o.q)}&limit=200&sort=title&dir=asc${o.status === 'all' ? '' : `&status=${o.status}`}`} />;
}

/** One record of a pipeline: a startup, or an application in a campaign. */
export function StartupField({ id, space, value, onChange, required }: { id?: string; space: Space; value: Named | null; onChange: (i: Item) => void; required?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <PickField id={id} required={required} onOpen={() => setOpen(true)} placeholder={space.role === 'cohort' ? 'Choose a startup' : 'Choose an application'} text={value?.title} />
    <StartupDialog space={space} open={open} onOpenChange={setOpen} currentId={value?.id} onPick={onChange} />
  </>;
}

/** The chosen ones as removable chips, with a button that opens the picker for more. */
function Chosen({ id, rows, onRemove, onAdd, add, required }: { id?: string; rows: { id: string; name: string }[]; onRemove: (id: string) => void; onAdd: () => void; add: string; required?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-required={required || undefined}>
      {rows.map(r => <Badge key={r.id} variant="secondary" className="max-w-full gap-1 pe-1 font-normal"><span className="truncate">{r.name}</span>
        <button type="button" aria-label={`Remove ${r.name}`} className="rounded-sm p-0.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50" onClick={() => onRemove(r.id)}><X className="size-3" /></button></Badge>)}
      <Button id={id} type="button" variant="outline" size="sm" aria-haspopup="dialog" onClick={onAdd}><Plus /> {add}</Button>
    </div>
  );
}

/** Several startups of a pipeline. */
export function StartupsField({ id, space, value, onChange, required }: { id?: string; space: Space; value: Named[]; onChange: (v: Named[]) => void; required?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <Chosen id={id} required={required} add="Add startups" rows={value.map(v => ({ id: v.id, name: v.title }))} onRemove={x => onChange(value.filter(v => v.id !== x))} onAdd={() => setOpen(true)} />
    <StartupDialog space={space} open={open} onOpenChange={setOpen} picked={value.map(v => v.id)} onPick={i => onChange(value.some(v => v.id === i.id) ? value.filter(v => v.id !== i.id) : [...value, { id: i.id, title: i.title }])} />
  </>;
}

export type PickedFund = { id: string; name: string; currency: string };
type RawFund = PickedFund & { source: string; status: string };
const FUND: Record<string, string> = { open: 'Open', upcoming: 'Upcoming', closed: 'Closed' };
/** One of the funds. `none` stands for money from anywhere else. */
export function FundField({ id, value, onChange, required, none }: { id?: string; value: PickedFund | null; onChange: (f: PickedFund | null) => void; required?: boolean; none?: string }) {
  const [open, setOpen] = useState(false);
  const [byId] = useState(() => new Map<string, RawFund>());
  return <>
    <PickField id={id} required={required} onOpen={() => setOpen(true)} placeholder={none ?? 'Choose a fund'} text={value?.name} />
    <PickerDialog<RawFund> open={open} onOpenChange={setOpen} title="Funds" noun={['fund', 'funds']} currentId={value?.id} none={none} statuses={[['all', 'All statuses'], ...Object.entries(FUND) as Scope[]]}
      map={f => { byId.set(f.id, f); return { id: f.id, name: f.name, sub: f.source || null, label: FUND[f.status] ?? '', active: f.status === 'open' }; }}
      url={o => `/api/funds?q=${encodeURIComponent(o.q)}${o.status === 'all' ? '' : `&status=${o.status}`}`} onPick={r => onChange(r && byId.get(r.id)!)} />
  </>;
}

export type Person = { id: string; name: string; email: string; role?: string };
/** People with an account: staff are listed at once, everyone else (founders, mentors) is found by typing three letters. `staff` keeps it to staff. */
function PeopleDialog({ open, onOpenChange, currentId, picked, onPick, none, staff }: { open: boolean; onOpenChange: (o: boolean) => void; currentId?: string | null; picked?: string[]; onPick: (p: Person | null) => void; none?: string; staff?: boolean }) {
  const [byId] = useState(() => new Map<string, Person>());
  const map = (p: Person): PickRow => { byId.set(p.id, p); return { id: p.id, name: p.name, sub: p.email, label: '', active: true, group: staff ? undefined : p.role === 'applicant' ? 'Founders, mentors and guests' : 'Staff' }; };
  return <PickerDialog<Person> open={open} onOpenChange={onOpenChange} title={staff ? 'Staff' : 'People'} noun={['person', 'people']} statuses={false} currentId={currentId} picked={picked} none={none} map={map}
    onPick={r => onPick(r && byId.get(r.id)!)} url={o => `/api/users/search?q=${encodeURIComponent(o.q)}${staff ? '&staff=1' : ''}`} />;
}
export function PersonField({ id, value, label, onChange, required, none = 'Nobody' }: { id?: string; value: string | null; label: string | null; onChange: (id: string | null, name: string | null) => void; required?: boolean; none?: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <PickField id={id} required={required} onOpen={() => setOpen(true)} placeholder={required ? 'Choose a person' : none} text={label ?? undefined} />
    <PeopleDialog open={open} onOpenChange={setOpen} currentId={value} none={required ? undefined : none} onPick={p => onChange(p?.id ?? null, p?.name ?? null)} />
  </>;
}
export function PeopleField({ id, value, onChange, required, add = 'Add people', staff }: { id?: string; value: Person[]; onChange: (v: Person[]) => void; required?: boolean; add?: string; staff?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <Chosen id={id} required={required} add={add} rows={value} onRemove={x => onChange(value.filter(v => v.id !== x))} onAdd={() => setOpen(true)} />
    <PeopleDialog open={open} onOpenChange={setOpen} staff={staff} picked={value.map(v => v.id)} onPick={p => p && onChange(value.some(v => v.id === p.id) ? value.filter(v => v.id !== p.id) : [...value, p])} />
  </>;
}
