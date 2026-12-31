import { useEffect, useState, type ReactNode } from 'react';
import { ChevronsUpDown, Search, Star } from 'lucide-react';
import { api, put } from '@/lib/api';
import { fail, useApp } from '@/lib/app';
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
export type PickRow = { id: string; name: string; sub?: string | null; group?: string; label: string; active: boolean; favourite: boolean; count?: string; to: string };
type Scope = [value: string, label: string];

/**
 * A central modal for choosing one of many (hundreds of) programs or pipelines: search, scope buttons, All / Active / Inactive
 * and favorites, which list first. Keyboard: type to search, arrows to move, Enter to choose. It opens the chosen page, or
 * hands the row to `onPick` when it fills a form field; `none` offers an empty choice there.
 */
export function PickerDialog<R>({ open, onOpenChange, title, scopes, url, map, favourite, currentId, onPick, none }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; scopes: Scope[];
  url: (o: { q: string; status: string; fav: boolean; scope: string }) => string;
  map: (raw: R) => PickRow;
  favourite: (row: PickRow, on: boolean) => Promise<unknown>;
  currentId?: string | null; onPick?: (r: PickRow | null) => void; none?: string;
}) {
  const [q, setQ] = useState('');
  const [scope, setScope] = useState(scopes[0]![0]);
  const [status, setStatus] = useState('all');
  const [fav, setFav] = useState(false);
  const [rows, setRows] = useState<PickRow[] | null>(null);
  const dq = useDebounced(q, 150);
  const load = () => api<{ rows: R[] }>(url({ q: dq, status, fav, scope })).then(r => setRows(r.rows.map(map))).catch(fail);
  useEffect(() => { if (open) load(); else setQ(''); }, [open, dq, status, fav, scope]); // eslint-disable-line react-hooks/exhaustive-deps
  const star = async (r: PickRow) => {
    setRows(rs => rs && rs.map(x => x.id === r.id ? { ...x, favourite: !r.favourite } : x));
    try { await favourite(r, !r.favourite); } catch (e) { fail(e); load(); }
  };
  const pick = (r: PickRow | null) => { onOpenChange(false); if (onPick) onPick(r); else if (r) navigate(r.to); };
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
          <div className="flex flex-wrap items-center gap-1 border-b px-3 py-1.5">
            {scopes.length > 1 && scopes.map(([v, l]) => (
              <Button key={v} type="button" size="xs" variant={scope === v ? 'secondary' : 'ghost'} aria-pressed={scope === v} onClick={() => setScope(v)}>{l}</Button>
            ))}
            <Button type="button" size="xs" variant={fav ? 'secondary' : 'ghost'} aria-pressed={fav} onClick={() => setFav(!fav)}><Star className={cn(fav && 'fill-current')} /> Favorites</Button>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger size="sm" className="ms-auto h-7" aria-label="Status"><SelectValue /></SelectTrigger>
              <SelectContent align="end"><SelectItem value="all">All statuses</SelectItem><SelectItem value="active">Active</SelectItem><SelectItem value="inactive">Inactive</SelectItem></SelectContent>
            </Select>
          </div>
          <CommandList className="max-h-none min-h-0 flex-1 overflow-y-auto px-1">
            {!rows ? <div className="flex flex-col gap-1 p-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-7 w-full" />)}</div> : <>
              <CommandEmpty>{fav && !q ? 'No favorites yet' : 'No match'}</CommandEmpty>
              {none && !q && !fav && <CommandGroup><CommandItem value="none" onSelect={() => pick(null)} className={cn('py-1.5', !currentId && 'bg-accent')}>{none}</CommandItem></CommandGroup>}
              {[...groups].map(([g, list]) => (
                <CommandGroup key={g} heading={g || undefined}>
                  {list.map(r => (
                    <CommandItem key={r.id} value={r.id} onSelect={() => pick(r)} className={cn('gap-2 py-1', r.id === currentId && 'bg-accent')}>
                      <Button type="button" variant="ghost" size="icon-xs" aria-label={r.favourite ? `Remove ${r.name} from favorites` : `Add ${r.name} to favorites`} aria-pressed={r.favourite}
                        onClick={e => { e.stopPropagation(); star(r); }} onPointerDown={e => e.stopPropagation()}>
                        <Star className={cn(r.favourite ? 'fill-current' : 'text-muted-foreground')} />
                      </Button>
                      <span className={cn('min-w-0 flex-1 truncate', !r.active && 'text-muted-foreground')}>{r.name}{r.sub && <span className="ms-2 text-muted-foreground">{r.sub}</span>}</span>
                      {r.count && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{r.count}</span>}
                      {(scopes.length > 1 && scope === 'all' || !r.active) && <Badge variant="outline" className={cn('shrink-0 font-normal', !r.active && 'text-muted-foreground')}>{r.active ? r.label : 'Inactive'}</Badge>}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </>}
          </CommandList>
          {rows && <div className="border-t bg-muted px-4 py-1 text-xs tabular-nums text-muted-foreground">{rows.length >= 500 ? 'First 500 shown' : plural(rows.length, 'match', 'matches')}</div>}
        </Command>
      </DialogContent>
    </Dialog>
  );
}

/** A page title that opens a picker: the current name with a chevron, in the title's own size. */
export function PickerTitle({ children, onClick, label }: { children: ReactNode; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} aria-haspopup="dialog"
      className="-ms-2 inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-0.5 text-start outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50">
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
  return <PickerDialog<RawPipeline> open={open} onOpenChange={onOpenChange} title={title} currentId={currentId} onPick={onPick} none={none}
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
  return <PickerDialog<RawProgram> open={open} onOpenChange={onOpenChange} title="Programs" currentId={currentId} onPick={onPick} none={none} scopes={[['all', 'All programs']]} map={map}
    url={o => `/api/programs?q=${encodeURIComponent(o.q)}&status=${o.status}&fav=${o.fav ? 1 : 0}`}
    favourite={(r, on) => put(`/api/programs/${r.id}/favourite`, { on })} />;
}

// ------------------------------------------------------------------------------------------- the same pickers as form fields

/** Looks like a select and opens the central picker, so a form never has to offer hundreds of programs in a drop-down. */
function PickField({ id, text, placeholder, disabled, onOpen }: { id?: string; text?: string; placeholder: string; disabled?: boolean; onOpen: () => void }) {
  return (
    <Button id={id} type="button" variant="outline" disabled={disabled} aria-haspopup="dialog" onClick={onOpen} className={cn('w-full justify-between font-normal', !text && 'text-muted-foreground')}>
      <span className="min-w-0 truncate">{text ?? placeholder}</span><ChevronsUpDown className="text-muted-foreground" />
    </Button>
  );
}

export function ProgramField({ id, value, onChange, disabled, none }: { id?: string; value: string | null | undefined; onChange: (id: string | null) => void; disabled?: boolean; none?: string }) {
  const { boot } = useApp();
  const [open, setOpen] = useState(false);
  const p = boot.programs.find(x => x.id === value);
  return <>
    <PickField id={id} disabled={disabled} onOpen={() => setOpen(true)} placeholder={none ?? 'Choose a program'} text={p && (p.short || p.name)} />
    <ProgramPicker open={open} onOpenChange={setOpen} currentId={value} none={none} onPick={r => onChange(r?.id ?? null)} />
  </>;
}

export function CampaignField({ id, value, onChange, disabled, none, title = 'Campaigns' }: { id?: string; value: string | null | undefined; onChange: (id: string | null, name?: string) => void; disabled?: boolean; none?: string; title?: string }) {
  const { boot } = useApp();
  const [open, setOpen] = useState(false);
  return <>
    <PickField id={id} disabled={disabled} onOpen={() => setOpen(true)} placeholder={none ?? 'Choose a campaign'} text={boot.spaces.find(x => x.id === value)?.name} />
    <PipelinePicker open={open} onOpenChange={setOpen} currentId={value} only title={title} none={none} onPick={r => onChange(r?.id ?? null, r?.name)} />
  </>;
}
