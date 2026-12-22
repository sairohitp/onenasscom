import { useCallback, useEffect, useMemo, useState, type DragEvent, type ReactNode } from 'react';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import { Archive, ArchiveRestore, Download, ExternalLink, FileSpreadsheet, LayoutGrid, List, Printer, UserCheck, Inbox, KanbanSquare, Megaphone, MoreHorizontal, Plus, Search, Settings, Table2, Trash2, Upload } from 'lucide-react';
import { api, patch, post } from '@/lib/api';
import { fail, ok, useApp, type Field as F, type Item, type Refs, type Space, type Stage } from '@/lib/app';
import { ago, date, isOverdue, num, plural } from '@/lib/format';
import { navigate, setQuery, useLocation } from '@/lib/router';
import { cn } from '@/lib/utils';
import { useDebounced } from '@/hooks/use-debounced';
import { useLive } from '@/hooks/use-live';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Clamp, DataTable, useCursor } from '@/components/app/data-table';
import { RefList, Value } from '@/components/app/fields';
import { FacetFilter, ResetFilters, ToggleFilter } from '@/components/app/filters';
import { RecordSheet, tracksWork } from '@/components/app/record-sheet';
import { RecycleBin } from '@/components/app/recycle-bin';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { LoadError } from '@/components/app/states';
import { useConfirm } from '@/components/app/states';
import { PageHeader } from '@/components/app/shell';
import { ImportPanel } from '@/components/app/space-import';
import { SpaceSettings } from '@/components/app/space-settings';
import { Announce } from '@/components/app/announce';
import { PipelineBulk, StatusBadge, STATUS_LABEL } from '@/components/app/pipeline';
import { CohortBulk, MilestoneProgress, StartupStatusSelect, STARTUP_STATUS } from '@/components/app/startups';
import { LoadMore } from '@/components/app/data-table';

export type Meta = { space: Space; level: 'view' | 'edit' | 'manage'; fields: F[]; stages: Stage[]; total: number };

const WIDTH: Record<string, number> = { longtext: 300, link: 220, multiselect: 240, date: 130, number: 120, checkbox: 90, email: 220, url: 180 };
const SORTABLE = (f: F) => !['link', 'multiselect', 'longtext'].includes(f.type);

/**
 * A space's records (docs/DESIGN.md 4): an endless table or a board, a record sheet at ?item=, and the space's tools
 * (import, settings, mail) at ?panel=. Embedded inside program tabs and campaigns without its own page header.
 */
export function SpaceView({ space, embedded, intro }: { space: Space; embedded?: boolean; intro?: ReactNode }) {
  const { query } = useLocation();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const loadMeta = useCallback(() => api<Meta>(`/api/spaces/${space.id}/meta`).then(m => { setMeta(m); setErr(null); }).catch(e => setErr((e as Error).message)), [space.id]);
  useEffect(() => { setMeta(null); loadMeta(); }, [loadMeta]);

  const panel = query.get('panel');
  if (err) return <LoadError message={err} retry={loadMeta} />;
  if (!meta) return <div className="space-y-3" aria-busy="true"><Skeleton className="h-8 w-72" /><Skeleton className="h-[60dvh] w-full" /></div>;
  const close = () => setQuery({ panel: null });
  if (panel === 'import' && meta.level !== 'view') return <ImportPanel space={space} meta={meta} onClose={() => { close(); loadMeta(); }} />;
  if (panel === 'settings' && meta.level === 'manage') return <SpaceSettings space={space} meta={meta} onClose={() => { close(); loadMeta(); }} />;
  if ((panel === 'announce' || panel === 'mail') && meta.level !== 'view') {
    // The pipeline composer (SRS 5.3): the selection travels in session storage, the filters in the URL.
    const ids = JSON.parse(sessionStorage.getItem(`announce:${space.id}`) || '[]') as string[];
    const stage = query.get('stage');
    return <Announce preset={{ kind: 'space', id: space.id, label: space.name, ids, filter: stage ? { stage_id: stage } : undefined }}
      onClose={() => { sessionStorage.removeItem(`announce:${space.id}`); close(); }} onSent={id => navigate(`/announcements/${id}`)} />;
  }
  return <Records space={space} meta={meta} embedded={embedded} intro={intro} reloadMeta={loadMeta} />;
}

function Records({ space, meta, embedded, intro, reloadMeta }: { space: Space; meta: Meta; embedded?: boolean; intro?: ReactNode; reloadMeta: () => void }) {
  const { boot } = useApp();
  const { query } = useLocation();
  const s = space.settings;
  const can = meta.level !== 'view', manage = meta.level === 'manage';
  const titleLabel: string = s.titleLabel || 'Record';
  const noun: [string, string] = [titleLabel.toLowerCase(), titleLabel.toLowerCase().endsWith('s') ? titleLabel.toLowerCase() : `${titleLabel.toLowerCase()}s`];
  const hideStages = !!s.hideStages, titleFrom: string[] = s.titleFrom || [];
  const cohort = space.role === 'cohort';
  const view = cohort ? (query.get('view') === 'grid' ? 'grid' : 'table') : s.listOnly ? 'table' : query.get('view') ?? (s.defaultView === 'kanban' ? 'board' : 'table');
  const openId = query.get('item');

  const [q, setQ] = useState(query.get('q') ?? '');
  const dq = useDebounced(q);
  useEffect(() => { setQuery({ q: dq || null }); }, [dq]);
  const stage = query.get('stage'), archived = query.get('archived') === '1';
  const pipeline = space.role === 'campaign';
  // Pipelines filter on any single-choice answer (FR-APP-06); other spaces on the choices shown as columns.
  const facets = meta.fields.filter(f => f.type === 'select' && (pipeline || f.on_card)).slice(0, pipeline ? 6 : 2);
  const status = query.get('status'), tag = query.get('tag'), mineEval = query.get('evaluator') === 'me';
  const [tagOptions, setTagOptions] = useState<{ value: string; label: string; count: number }[]>([]);
  useEffect(() => { if (pipeline) api<{ tags: { tag: string; n: number }[] }>(`/api/spaces/${space.id}/analytics`).then(r => setTagOptions(r.tags.map(t => ({ value: t.tag, label: t.tag, count: t.n })))).catch(() => undefined); }, [space.id, pipeline]);
  const [sorting, setSorting] = useState<SortingState>(space.kind === 'directory' ? [{ id: 'title', desc: false }] : [{ id: 'updated', desc: true }]);
  const [refs, setRefs] = useState<Refs>({});
  const [adding, setAdding] = useState<string | null>(null);
  const [bin, setBin] = useState(false);
  const [sheetVersion, setSheetVersion] = useState(0);
  const [boardVersion, setBoardVersion] = useState(0);
  const [confirm, dialog] = useConfirm();

  const params = new URLSearchParams();
  if (dq) params.set('q', dq);
  if (stage) params.set('stage', stage);
  if (archived) params.set('archived', '1');
  if ((pipeline || cohort) && status) params.set('status', status);
  if (pipeline && tag) params.set('tag', tag);
  if (pipeline && mineEval) params.set('evaluator', 'me');
  for (const f of facets) { const v = query.get(`f.${f.key}`); if (v) params.set(`f.${f.key}`, v); }
  const sortId = sorting[0]?.id ?? 'updated';
  params.set('sort', sortId); params.set('dir', sorting[0]?.desc ? 'desc' : 'asc');
  const source = useCursor<Item>(view === 'table' || view === 'grid' ? `/api/spaces/${space.id}/items?${params}` : null, { onPage: p => setRefs(r => ({ ...r, ...p.refs })) });

  // Live: patch the changed row in place so the reader keeps their scroll position; structure changes reload.
  useLive(space.id, async m => {
    if (m.t === 'space') { reloadMeta(); source.reload(); setBoardVersion(v => v + 1); return; }
    if (m.id && m.id === openId) setSheetVersion(v => v + 1);
    if (m.t === 'removed' && m.id) { source.update(m.id, null); setBoardVersion(v => v + 1); return; }
    if (m.t === 'item' && m.id) {
      try { const r = await api<{ item: Item; refs: Refs }>(`/api/items/${m.id}`); setRefs(x => ({ ...x, ...r.refs })); source.update(m.id, r.item); } catch { /* access lost or deleted */ }
      setBoardVersion(v => v + 1);
    }
  });

  const open = (id: string | null) => setQuery({ item: id });
  const stageOf = (i: Item) => meta.stages.find(x => x.id === i.stage_id);

  const columns = useMemo<ColumnDef<Item>[]>(() => {
    const [a, b] = titleFrom.map(k => meta.fields.find(f => f.key === k)).filter(Boolean) as F[];
    const cols: ColumnDef<Item>[] = [{
      id: 'title', header: a && b ? `${a.label} and ${b.label}` : titleLabel, size: a && b ? 300 : 340, enableHiding: false, meta: { priority: true, label: titleLabel },
      cell: ({ row: { original: i } }) => a && b ? (
        <div className="min-w-0">
          <Clamp lines={1} className="font-medium">{i.data[a.key]?.length ? <RefList ids={i.data[a.key]} refs={refs} max={1} /> : i.title}</Clamp>
          {!!i.data[b.key]?.length && <Clamp lines={1} className="text-xs text-muted-foreground">with <RefList ids={i.data[b.key]} refs={refs} max={2} /></Clamp>}
        </div>
      ) : cohort ? (
        <div className="flex min-w-0 items-center gap-2">
          <Avatar className="size-7 rounded-md"><AvatarFallback className="rounded-md text-xs leading-none">{i.title.slice(0, 2).toUpperCase()}</AvatarFallback></Avatar>
          <Clamp lines={1} className="font-medium">{i.title}</Clamp>
        </div>
      ) : <Clamp className="font-medium">{i.title}</Clamp>,
    }];
    if (!hideStages) cols.push({ id: 'stage', header: space.role === 'campaign' ? 'Round' : 'Stage', size: 150, enableSorting: false, meta: { priority: true },
      cell: ({ row: { original: i } }) => { const g = stageOf(i); return g ? <Badge variant={g.kind === 'done' ? 'secondary' : 'outline'} className="max-w-full truncate font-normal">{g.name}</Badge> : null; } });
    if (cohort) cols.push(
      { id: 'status', header: 'Status', size: 150, enableSorting: false, cell: ({ row: { original: i } }) => <StartupStatusSelect id={i.id} value={i.status} disabled={!can} onChanged={st => source.update(i.id, { ...i, status: st as Item['status'] })} /> },
      { id: 'milestones', header: 'Milestones', size: 140, enableSorting: false, cell: ({ row: { original: i } }) => <MilestoneProgress m={i.milestones} /> },
    );
    if (pipeline) cols.push(
      { id: 'status', header: 'Status', size: 110, enableSorting: false, cell: ({ row: { original: i } }) => <StatusBadge status={i.status} /> },
      { id: 'tags', header: 'Tags', size: 180, enableSorting: false, cell: ({ row: { original: i } }) => i.tags?.length ? <Clamp lines={1} className="text-muted-foreground">{i.tags.join(', ')}</Clamp> : null },
    );
    // Pipelines offer every answer as a column (edit columns, FR-APP-07); those not on the card start hidden.
    for (const f of meta.fields.filter(x => (x.on_card || pipeline) && !(a && b && titleFrom.includes(x.key)))) cols.push({
      id: f.key, header: f.label, size: WIDTH[f.type] ?? 180, enableSorting: SORTABLE(f), meta: { align: f.type === 'number' ? 'end' : undefined, hidden: !f.on_card },
      cell: ({ row: { original: i } }) => f.type === 'multiselect' ? <Value compact f={f} v={i.data[f.key]} refs={refs} users={boot.users} /> : <Clamp lines={f.type === 'longtext' ? 2 : 1}><Value f={f} v={i.data[f.key]} refs={refs} users={boot.users} /></Clamp>,
    });
    if (space.kind === 'program' && !cohort) cols.push({ id: 'score', header: 'Score', size: 90, enableSorting: false, meta: { align: 'end' },
      cell: ({ row: { original: i } }) => i.score ? <span className="tabular-nums">{i.score.avg}</span> : null });
    if (space.role === 'tasks') cols.push(
      { id: 'owner', header: 'Owner', size: 120, enableSorting: false, cell: ({ row: { original: i } }) => { const u = boot.users.find(x => x.id === i.owner_id); return u ? <Clamp lines={1}>{u.name}</Clamp> : null; } },
      { id: 'due', header: 'Due', size: 120, enableSorting: false, cell: ({ row: { original: i } }) => i.due_date ? <span className={cn('tabular-nums', isOverdue(i.due_date) && 'text-destructive')}>{date(i.due_date, true)}</span> : null },
    );
    cols.push({ id: 'updated', header: 'Updated', size: 120, cell: ({ row: { original: i } }) => <span className="text-muted-foreground tabular-nums">{ago(i.updated_at)}</span> });
    return cols;
  }, [meta, refs, boot.users, space]);

  const bulk = async (action: 'move' | 'archive' | 'unarchive' | 'delete', ids: string[], clear: () => void, stage_id?: string) => {
    if (action === 'delete' && !await confirm({ title: `Delete ${plural(ids.length, noun[0], noun[1])}?`, description: `They go to the recycle bin with their history, where they can be restored for 30 days. Archive keeps them in place instead.`, action: 'Delete', destructive: true })) return;
    try {
      await post(`/api/spaces/${space.id}/bulk`, { ids, action, stage_id });
      clear(); source.reload(); reloadMeta();
      ok(action === 'move' ? `Moved ${plural(ids.length, noun[0], noun[1])}` : action === 'delete' ? `Deleted ${plural(ids.length, noun[0], noun[1])}` : action === 'archive' ? 'Archived' : 'Restored');
    } catch (e) { fail(e); }
  };

  const toolMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="outline" size="icon-sm" aria-label="More actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {can && <DropdownMenuItem onSelect={() => setQuery({ panel: 'import' })}><Upload /> Import from Excel or CSV</DropdownMenuItem>}
        <DropdownMenuItem onSelect={() => exportXlsx(space)}><FileSpreadsheet /> Export all as Excel</DropdownMenuItem>
        <DropdownMenuItem asChild><a href={`/api/spaces/${space.id}/export`} download><Download /> Export all as CSV</a></DropdownMenuItem>
        <DropdownMenuItem onSelect={() => print()}><Printer /> Print or save as PDF</DropdownMenuItem>
        {s.publish && <DropdownMenuItem asChild><a href={`/r/${space.key}`} target="_blank" rel="noopener"><ExternalLink /> Open public page</a></DropdownMenuItem>}
        {can && <DropdownMenuItem onSelect={() => { sessionStorage.removeItem(`announce:${space.id}`); setQuery({ panel: 'announce' }); }}><Megaphone /> Send announcement</DropdownMenuItem>}
        {manage && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => setQuery({ panel: 'settings' })}><Settings /> Fields and stages</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setBin(true)}><Trash2 /> Recycle bin</DropdownMenuItem></>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const viewSwitch = cohort ? (
    <ToggleGroup type="single" variant="outline" size="sm" value={view} onValueChange={v => v && setQuery({ view: v === 'grid' ? 'grid' : null })} aria-label="Layout">
      <ToggleGroupItem value="table" aria-label="List"><List /> List</ToggleGroupItem>
      <ToggleGroupItem value="grid" aria-label="Grid"><LayoutGrid /> Grid</ToggleGroupItem>
    </ToggleGroup>
  ) : !s.listOnly && (
    <ToggleGroup type="single" variant="outline" size="sm" value={view} onValueChange={v => v && setQuery({ view: v })} aria-label="View">
      <ToggleGroupItem value="table" aria-label="Table"><Table2 /> Table</ToggleGroupItem>
      <ToggleGroupItem value="board" aria-label="Board"><KanbanSquare /> Board</ToggleGroupItem>
    </ToggleGroup>
  );
  const addButton = can && !archived && <Button size="sm" onClick={() => setAdding(stage ?? meta.stages[0]?.id ?? '')}><Plus /> Add {noun[0]}</Button>;
  const stageOptions = meta.stages.map(g => ({ value: g.id, label: g.name, count: g.count }));
  const filters = <>
    {!hideStages && !intro && view === 'table' && <FacetFilter title={space.role === 'campaign' ? 'Round' : 'Stage'} options={stageOptions} value={stage} onChange={v => setQuery({ stage: v })} />}
    {facets.map(f => <FacetFilter key={f.key} title={f.label} options={(f.options?.choices || []).map((c: string) => ({ value: c, label: c }))} value={query.get(`f.${f.key}`)} onChange={v => setQuery({ [`f.${f.key}`]: v })} />)}
    {pipeline && <FacetFilter title="Status" options={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))} value={status} onChange={v => setQuery({ status: v })} />}
    {pipeline && tagOptions.length > 0 && <FacetFilter title="Tag" options={tagOptions} value={tag} onChange={v => setQuery({ tag: v })} />}
    {pipeline && <ToggleFilter label="Mine to evaluate" icon={<UserCheck />} pressed={mineEval} onChange={v => setQuery({ evaluator: v ? 'me' : null })} />}
    <ToggleFilter label="Archived" icon={<Archive />} pressed={archived} onChange={v => setQuery({ archived: v ? '1' : null })} />
    <ResetFilters show={!!(stage || archived || status || tag || mineEval || facets.some(f => query.get(`f.${f.key}`)))} onClick={() => setQuery({ stage: null, archived: null, status: null, tag: null, evaluator: null, ...Object.fromEntries(facets.map(f => [`f.${f.key}`, null])) })} />
  </>;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {!embedded && <PageHeader title={space.name} description={space.description} actions={<div className="flex items-center gap-2">{toolMenu}</div>} />}
      {intro}
      {view === 'table' ? (
        <DataTable<Item>
          id={`space:${space.id}`} columns={columns} source={source} noun={noun}
          search={{ value: q, onChange: setQ, placeholder: `Search ${num(source.total)} ${source.total === 1 ? noun[0] : noun[1]}` }}
          sort={{ value: sorting, onChange: setSorting }} filters={filters}
          actions={<>{viewSwitch}{embedded && toolMenu}{addButton}</>}
          onOpen={r => open(r.id)} activeId={openId} selectable={can}
          bulk={(ids, clear) => <>
            {!hideStages && !archived && (
              <Select onValueChange={v => bulk('move', ids, clear, v)}>
                <SelectTrigger size="sm" className="w-44" aria-label="Move to stage"><SelectValue placeholder="Move to stage" /></SelectTrigger>
                <SelectContent>{meta.stages.map(g => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}</SelectContent>
              </Select>
            )}
            {pipeline && !archived && <PipelineBulk space={space} ids={ids} clear={clear} onDone={() => { source.reload(); reloadMeta(); }} />}
            {cohort && !archived && <CohortBulk space={space} ids={ids} clear={clear} onDone={() => { source.reload(); reloadMeta(); }} />}
            <Button variant="outline" size="sm" onClick={() => { sessionStorage.setItem(`announce:${space.id}`, JSON.stringify(ids)); setQuery({ panel: 'announce' }); }}><Megaphone /> Send announcement</Button>
            <Button variant="outline" size="sm" onClick={() => bulk(archived ? 'unarchive' : 'archive', ids, clear)}>{archived ? <ArchiveRestore /> : <Archive />}{archived ? 'Restore' : 'Archive'}</Button>
            {manage && <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={() => bulk('delete', ids, clear)}><Trash2 /> Delete</Button>}
          </>}
          rowMenu={r => <>
            <ContextMenuItem onSelect={() => open(r.id)}>Open</ContextMenuItem>
            <ContextMenuItem onSelect={() => navigator.clipboard.writeText(`${location.href.split('?')[0]}?item=${r.id}`).then(() => ok('Link copied'))}>Copy link</ContextMenuItem>
            {can && <><ContextMenuSeparator /><ContextMenuItem onSelect={() => patch(`/api/items/${r.id}`, { archived: !r.archived }).then(() => { source.update(r.id, null); ok(r.archived ? 'Restored' : 'Archived'); }).catch(fail)}>{r.archived ? 'Restore' : 'Archive'}</ContextMenuItem></>}
          </>}
          empty={{
            title: archived ? `No archived ${noun[1]}` : `No ${noun[1]} yet`, icon: <Inbox />,
            description: archived ? 'Archived records appear here.' : space.description || `Add the first ${noun[0]}, or import a sheet.`,
            action: can && !archived ? <div className="flex gap-2"><Button size="sm" onClick={() => setAdding(meta.stages[0]?.id ?? '')}><Plus /> Add {noun[0]}</Button><Button size="sm" variant="outline" onClick={() => setQuery({ panel: 'import' })}><Upload /> Import</Button></div> : undefined,
          }}
        />
      ) : view === 'grid' ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <InputGroup className="h-8 w-full sm:w-72">
              <InputGroupAddon><Search /></InputGroupAddon>
              <InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${noun[1]}`} aria-label={`Search ${noun[1]}`} />
            </InputGroup>
            {filters}
            <div className="ms-auto flex items-center gap-2">{viewSwitch}{embedded && toolMenu}{addButton}</div>
          </div>
          {!source.rows.length && !source.loading ? <p className="text-muted-foreground">No {noun[1]} match.</p> : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{source.rows.map(i => (
              <div key={i.id} role="button" tabIndex={0} onClick={() => open(i.id)} onKeyDown={e => e.key === 'Enter' && open(i.id)}
                className={cn('flex cursor-pointer flex-col gap-2 rounded-lg border p-3 outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring/50', openId === i.id && 'border-foreground/30')}>
                <div className="flex items-center gap-2">
                  <Avatar className="size-8 rounded-md"><AvatarFallback className="rounded-md text-xs leading-none">{i.title.slice(0, 2).toUpperCase()}</AvatarFallback></Avatar>
                  <div className="min-w-0"><Clamp lines={1} className="font-medium">{i.title}</Clamp><Clamp lines={1} className="text-muted-foreground">{[i.data.founder_name, i.data.email].filter(Boolean).join(', ') || 'No founder yet'}</Clamp></div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  {cohort ? <StartupStatusSelect id={i.id} value={i.status} disabled={!can} onChanged={st => source.update(i.id, { ...i, status: st as Item['status'] })} /> : null}
                  <MilestoneProgress m={i.milestones} />
                </div>
                {i.data.onboarding_date && <span className="text-muted-foreground">Onboarded {date(i.data.onboarding_date)}</span>}
              </div>
            ))}</div>
          )}
          <LoadMore source={source} />
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <InputGroup className="h-8 w-full sm:w-72">
              <InputGroupAddon><Search /></InputGroupAddon>
              <InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${noun[1]}`} aria-label={`Search ${noun[1]}`} />
            </InputGroup>
            {filters}
            <div className="ms-auto flex items-center gap-2">{viewSwitch}{embedded && toolMenu}{addButton}</div>
          </div>
          <Board space={space} meta={meta} q={dq} archived={archived} can={can && !archived} version={boardVersion} onOpen={open} openId={openId} onAdd={setAdding} />
        </>
      )}

      {openId && <RecordSheet key={openId} id={openId} space={space} version={sheetVersion} onClose={() => open(null)}
        onChanged={it => { if (it) source.update(it.id, it); else if (openId) source.update(openId, null); setBoardVersion(v => v + 1); }} />}
      {adding !== null && <AddDialog space={space} meta={meta} stageId={adding} titleLabel={titleLabel} onClose={() => setAdding(null)}
        onCreated={id => { setAdding(null); source.reload(); reloadMeta(); setBoardVersion(v => v + 1); open(id); }} />}
      {bin && <RecycleBin source={`/api/spaces/${space.id}/trash`} what={noun[1]} onClose={() => setBin(false)} onRestored={() => { source.reload(); reloadMeta(); setBoardVersion(v => v + 1); }} />}
      {dialog}
    </div>
  );
}

// ------------------------------------------------------------------------------------------- board

/** One lane per stage, each its own endless list; drag a card between or within lanes to move it. */
function Board({ space, meta, q, archived, can, version, onOpen, openId, onAdd }: {
  space: Space; meta: Meta; q: string; archived: boolean; can: boolean; version: number; onOpen: (id: string) => void; openId: string | null; onAdd: (stage: string) => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  const [moved, setMoved] = useState(0);
  const cardFields = meta.fields.filter(f => f.on_card).slice(0, 3);
  const drop = async (e: DragEvent<HTMLElement>, stage: Stage, lane: Item[]) => {
    e.preventDefault(); setOver(null);
    const id = e.dataTransfer.getData('text/plain');
    if (!id) return;
    const rest = lane.filter(i => i.id !== id);
    const els = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-card]')].filter(el => el.dataset.card !== id);
    const idx = els.findIndex(el => e.clientY < el.getBoundingClientRect().top + el.offsetHeight / 2);
    const at = idx < 0 ? rest.length : idx;
    const prev = rest[at - 1]?.position, next = rest[at]?.position;
    const position = prev == null && next == null ? Date.now() : prev == null ? next! - 1000 : next == null ? prev + 1000 : (prev + next) / 2;
    try { await patch(`/api/items/${id}`, { stage_id: stage.id, position }); setMoved(m => m + 1); } catch (err) { fail(err); }
  };
  return (
    <ScrollArea className="w-full rounded-lg">
      <div className="flex gap-3 pb-3" role="list" aria-label="Board">
        {meta.stages.map(g => (
          <Lane key={g.id} space={space} stage={g} fields={cardFields} q={q} archived={archived} can={can} version={version + moved} over={over === g.id} openId={openId}
            onOpen={onOpen} onAdd={() => onAdd(g.id)} onDragOver={() => can && setOver(g.id)} onDragLeave={() => setOver(null)} onDrop={drop} />
        ))}
      </div>
      <ScrollBar orientation="horizontal" />
    </ScrollArea>
  );
}

function Lane({ space, stage, fields, q, archived, can, version, over, openId, onOpen, onAdd, onDragOver, onDragLeave, onDrop }: {
  space: Space; stage: Stage; fields: F[]; q: string; archived: boolean; can: boolean; version: number; over: boolean; openId: string | null;
  onOpen: (id: string) => void; onAdd: () => void; onDragOver: () => void; onDragLeave: () => void; onDrop: (e: DragEvent<HTMLElement>, s: Stage, lane: Item[]) => void;
}) {
  const { boot } = useApp();
  const [refs, setRefs] = useState<Refs>({});
  const p = new URLSearchParams({ stage: stage.id, sort: 'position', dir: 'asc' });
  if (q) p.set('q', q);
  if (archived) p.set('archived', '1');
  const src = useCursor<Item>(`/api/spaces/${space.id}/items?${p}`, { pageSize: 50, onPage: pg => setRefs(r => ({ ...r, ...pg.refs })) });
  useEffect(() => { if (version) src.reload(); }, [version]);
  return (
    <section role="listitem" aria-label={stage.name}
      className={cn('flex max-h-[calc(100dvh-16rem)] w-72 shrink-0 flex-col rounded-lg border bg-muted/40', over && 'ring-2 ring-ring/50')}
      onDragOver={e => { if (can) { e.preventDefault(); onDragOver(); } }} onDragLeave={onDragLeave} onDrop={e => can && onDrop(e, stage, src.rows)}>
      <header className="flex items-center gap-2 px-3 py-2">
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{stage.name}</h3>
        <span className="text-xs tabular-nums text-muted-foreground">{num(src.total)}</span>
        {can && <Button variant="ghost" size="icon-xs" aria-label={`Add to ${stage.name}`} onClick={onAdd}><Plus /></Button>}
      </header>
      <ul className="flex min-h-12 flex-col gap-2 overflow-y-auto px-2 pb-2" onScroll={e => { const el = e.currentTarget; if (el.scrollTop + el.clientHeight > el.scrollHeight - 200) src.loadMore(); }}>
        {src.rows.map(i => {
          const owner = boot.users.find(u => u.id === i.owner_id);
          return (
            <li key={i.id} data-card={i.id} draggable={can} onDragStart={e => { e.dataTransfer.setData('text/plain', i.id); e.dataTransfer.effectAllowed = 'move'; }}
              className={cn('rounded-md border bg-card p-3 text-sm shadow-xs', can && 'cursor-grab active:cursor-grabbing', i.id === openId && 'ring-2 ring-ring/50')}>
              <button className="block w-full text-start font-medium outline-none focus-visible:underline" onClick={() => onOpen(i.id)}><span className="line-clamp-2">{i.title}</span></button>
              {(fields.length > 0 || i.due_date || owner || i.score) && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  {fields.map(f => <span key={f.key} className="max-w-full truncate"><Value f={f} v={i.data[f.key]} refs={refs} users={boot.users} /></span>)}
                  {i.score && <Badge variant="outline" className="font-normal tabular-nums">Score {i.score.avg}</Badge>}
                  {tracksWork(space) && i.due_date && <span className={cn('tabular-nums', isOverdue(i.due_date) && 'text-destructive')}>{date(i.due_date, true)}</span>}
                  {tracksWork(space) && owner && <Avatar className="ms-auto size-6"><AvatarFallback className="text-xs leading-none" title={owner.name}>{owner.name.slice(0, 1)}</AvatarFallback></Avatar>}
                </div>
              )}
            </li>
          );
        })}
        {src.loading && <li className="flex justify-center py-2"><Spinner /></li>}
        {!src.loading && !src.rows.length && <li className="px-1 py-3 text-center text-xs text-muted-foreground">Nothing here</li>}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------------------------------- add

function AddDialog({ space, meta, stageId, titleLabel, onClose, onCreated }: { space: Space; meta: Meta; stageId: string; titleLabel: string; onClose: () => void; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [stage, setStage] = useState(stageId);
  const [busy, setBusy] = useState(false);
  const optional = (space.settings.titleFrom || []).length > 0;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!optional && !title.trim()) return;
    setBusy(true);
    try { const r = await post<{ id: string }>(`/api/spaces/${space.id}/items`, { title: title.trim(), stage_id: stage || undefined }); ok(`${titleLabel} added`); onCreated(r.id); }
    catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => { if (!o) onClose(); }} title={`New ${titleLabel.toLowerCase()}`} description={`In ${space.name}. Fill in the other details in the panel that opens next.`} className="sm:max-w-md">
      <form id="add-record" onSubmit={submit} className="pb-4 sm:pb-0">
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="add-title">{titleLabel}{optional && <span className="font-normal text-muted-foreground"> (optional)</span>}</FieldLabel>
            <Input id="add-title" autoFocus value={title} maxLength={300} required={!optional} onChange={e => setTitle(e.target.value)} />
            {optional && <FieldDescription>Left empty, it is filled from the {(space.settings.titleFrom as string[]).map(k => meta.fields.find(f => f.key === k)?.label.toLowerCase()).join(' and ')} you link.</FieldDescription>}
          </Field>
          {!space.settings.hideStages && meta.stages.length > 1 && (
            <Field>
              <FieldLabel htmlFor="add-stage">{space.role === 'campaign' ? 'Round' : 'Stage'}</FieldLabel>
              <Select value={stage} onValueChange={setStage}>
                <SelectTrigger id="add-stage" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{meta.stages.map(g => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || (!optional && !title.trim())}>{busy && <Spinner />} Create</Button>
          </div>
        </FieldGroup>
      </form>
    </ResponsiveDialog>
  );
}

/** The server's CSV export, rewritten as an Excel workbook (NFR-11). */
async function exportXlsx(space: Space) {
  try {
    const res = await fetch(`/api/spaces/${space.id}/export`, { credentials: 'same-origin' });
    if (!res.ok) throw new Error('Export failed. Try again.');
    const { parseCsv, downloadXlsx } = await import('@/lib/csv');
    await downloadXlsx(`${space.name}.xlsx`, parseCsv((await res.text()).replace(/^\ufeff/, '')));
  } catch (e) { fail(e); }
}
