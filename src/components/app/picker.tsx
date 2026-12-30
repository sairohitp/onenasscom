import { useEffect, useState, type ReactNode } from 'react';
import { ChevronsUpDown, Search, Star } from 'lucide-react';
import { api, put } from '@/lib/api';
import { fail } from '@/lib/app';
import { num } from '@/lib/format';
import { navigate } from '@/lib/router';
import { cn } from '@/lib/utils';
import { useDebounced } from '@/hooks/use-debounced';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandItem, CommandList } from '@/components/ui/command';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

/** One row in a picker: the name, where it belongs, its category and whether it is active. */
export type PickRow = { id: string; name: string; sub?: string | null; label: string; active: boolean; favourite: boolean; count?: string; to: string };
type Scope = [value: string, label: string];

/**
 * A central modal for choosing one of many (hundreds of) programs or pipelines: search, scope chips,
 * an All / Active / Inactive filter and favourites, which list first. Keyboard: type to search, arrows to move, Enter to open.
 */
export function PickerDialog<R>({ open, onOpenChange, title, scopes, url, map, favourite, currentId }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; scopes: Scope[];
  url: (o: { q: string; status: string; fav: boolean; scope: string }) => string;
  map: (raw: R) => PickRow;
  favourite: (row: PickRow, on: boolean) => Promise<unknown>;
  currentId?: string;
}) {
  const [q, setQ] = useState('');
  const [scope, setScope] = useState(scopes[0][0]);
  const [status, setStatus] = useState('all');
  const [fav, setFav] = useState(false);
  const [rows, setRows] = useState<PickRow[] | null>(null);
  const dq = useDebounced(q, 150);
  const load = () => api<{ rows: R[] }>(url({ q: dq, status, fav, scope })).then(r => setRows(r.rows.map(map))).catch(fail);
  useEffect(() => { if (open) load(); }, [open, dq, status, fav, scope]);
  const star = async (r: PickRow) => {
    setRows(rs => rs && rs.map(x => x.id === r.id ? { ...x, favourite: !r.favourite } : x));
    try { await favourite(r, !r.favourite); } catch (e) { fail(e); load(); }
  };
  const pick = (r: PickRow) => { onOpenChange(false); navigate(r.to); };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(640px,85dvh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="border-b px-4 py-3"><DialogTitle>{title}</DialogTitle></DialogHeader>
        <Command shouldFilter={false} className="min-h-0 flex-1 rounded-none">
          <div className="flex items-center gap-2 border-b px-3">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            {/* Arrow keys and Enter bubble from this input to the Command root, which moves the selection. */}
            <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search" aria-label={`Search ${title.toLowerCase()}`}
              className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
          </div>
          <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
            {scopes.length > 1 && scopes.map(([v, l]) => (
              <Button key={v} size="sm" variant={scope === v ? 'secondary' : 'ghost'} className="h-7 rounded-full px-3" aria-pressed={scope === v} onClick={() => setScope(v)}>{l}</Button>
            ))}
            <Button size="sm" variant={fav ? 'secondary' : 'ghost'} className="h-7 rounded-full px-3" aria-pressed={fav} onClick={() => setFav(!fav)}><Star className={cn(fav && 'fill-current')} /> Favourites</Button>
            <ToggleGroup type="single" variant="outline" size="sm" value={status} onValueChange={v => v && setStatus(v)} aria-label="Status" className="ms-auto">
              <ToggleGroupItem value="all" className="h-7 px-2.5">All</ToggleGroupItem>
              <ToggleGroupItem value="active" className="h-7 px-2.5">Active</ToggleGroupItem>
              <ToggleGroupItem value="inactive" className="h-7 px-2.5">Inactive</ToggleGroupItem>
            </ToggleGroup>
          </div>
          <CommandList className="max-h-none min-h-0 flex-1 overflow-y-auto p-1">
            {!rows ? <div className="flex flex-col gap-1 p-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div> : <>
              <CommandEmpty>No match</CommandEmpty>
              {rows.map(r => (
                <CommandItem key={r.id} value={r.id} onSelect={() => pick(r)} className={cn('gap-2 py-1.5', r.id === currentId && 'bg-accent/60')}>
                  <Button variant="ghost" size="icon-xs" aria-label={r.favourite ? `Remove ${r.name} from favourites` : `Add ${r.name} to favourites`} aria-pressed={r.favourite}
                    onClick={e => { e.stopPropagation(); star(r); }} onPointerDown={e => e.stopPropagation()}>
                    <Star className={cn(r.favourite && 'fill-current')} />
                  </Button>
                  <span className="min-w-0 flex-1 truncate">{r.name}{r.sub && <span className="text-muted-foreground"> · {r.sub}</span>}</span>
                  {r.count && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{r.count}</span>}
                  <Badge variant="outline" className={cn('shrink-0 font-normal', !r.active && 'text-muted-foreground')}>{r.active ? r.label : `${r.label}, inactive`}</Badge>
                </CommandItem>
              ))}
            </>}
          </CommandList>
          {rows && <div className="border-t px-4 py-1.5 text-xs tabular-nums text-muted-foreground">{num(rows.length)} shown{rows.length >= 500 ? ', refine the search to see more' : ''}</div>}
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
  id: r.id, name: r.name, sub: r.program, label: ROLE_LABEL[r.role] ?? 'Tracker', active: !!r.active, favourite: !!r.favourite, count: num(r.total),
  to: r.role === 'campaign' ? `/campaigns/${r.id}` : r.role === 'cohort' ? `/startups/${r.id}` : `/programs/${r.program_id}?tab=${r.id}`,
});

/** Every pipeline the person can see: campaigns, startup pipelines and program trackers. The given scope is chosen first. */
export function PipelinePicker({ open, onOpenChange, currentId, scope = 'campaign' }: { open: boolean; onOpenChange: (o: boolean) => void; currentId?: string; scope?: string }) {
  const all: Scope[] = [['all', 'All pipelines'], ['campaign', 'Campaigns'], ['cohort', 'Startup pipelines'], ['tracker', 'Trackers']];
  return <PickerDialog<RawPipeline> open={open} onOpenChange={onOpenChange} title="Pipelines" currentId={currentId}
    scopes={[...all.filter(s => s[0] === scope), ...all.filter(s => s[0] !== scope)]} map={toPipelineRow}
    url={o => `/api/pipelines?kind=${o.scope}&q=${encodeURIComponent(o.q)}&status=${o.status}&fav=${o.fav ? 1 : 0}`}
    favourite={(r, on) => put(`/api/pipelines/${r.id}/favourite`, { on })} />;
}

type RawProgram = { id: string; name: string; short: string; archived: number; favourite: number; campaigns: number; cohorts: number; trackers: number };

/** Programs, archived ones under Inactive. Switching keeps the section given in keepTab (campaigns, people, settings). */
export function ProgramPicker({ open, onOpenChange, currentId, keepTab }: { open: boolean; onOpenChange: (o: boolean) => void; currentId?: string; keepTab?: string }) {
  const map = (r: RawProgram): PickRow => ({
    id: r.id, name: r.short || r.name, sub: r.short && r.short !== r.name ? r.name : null, label: 'Program', active: !r.archived, favourite: !!r.favourite,
    count: `${num(r.campaigns)} campaigns, ${num(r.cohorts + r.trackers)} trackers`, to: `/programs/${r.id}${keepTab ? `?tab=${keepTab}` : ''}`,
  });
  return <PickerDialog<RawProgram> open={open} onOpenChange={onOpenChange} title="Programs" currentId={currentId} scopes={[['all', 'All programs']]} map={map}
    url={o => `/api/programs?q=${encodeURIComponent(o.q)}&status=${o.status}&fav=${o.fav ? 1 : 0}`}
    favourite={(r, on) => put(`/api/programs/${r.id}/favourite`, { on })} />;
}
