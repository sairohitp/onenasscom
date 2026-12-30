import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  flexRender, getCoreRowModel, useReactTable, type ColumnDef, type RowSelectionState, type SortingState, type VisibilityState,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ArrowUpDown, Bookmark, Download, ExternalLink, Eye, LayoutGrid, LayoutList, Rows3, RotateCw, Search, SlidersHorizontal, Trash2, TriangleAlert, X } from 'lucide-react';
import { api, del, patch, post, upload } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { num } from '@/lib/format';
import { linkClick, navigate, setQuery } from '@/lib/router';
import { listView, presetsFor, savePresets, setListView, type ListView, type Preset } from '@/lib/list-prefs';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ButtonGroup } from '@/components/ui/button-group';
import { Checkbox } from '@/components/ui/checkbox';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Badge } from '@/components/ui/badge';
import { Field, FieldContent, FieldDescription, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Switch } from '@/components/ui/switch';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Kbd } from '@/components/ui/kbd';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

// ------------------------------------------------------------------------------------------- data source

export type Page<T> = { rows: T[]; total: number; next: string | null; [k: string]: any };

/**
 * Endless list over a cursor API (docs/ENGINEERING.md A5): no pagination, the next page loads as the reader nears the end.
 * `url` already carries the filters; changing it starts over.
 */
export function useCursor<T extends { id: string }>(url: string | null, opts: { pageSize?: number; onPage?: (p: Page<T>) => void } = {}) {
  const size = opts.pageSize ?? 100;
  const [state, setState] = useState<{ rows: T[]; total: number; next: string | null; loading: boolean; error: string | null; done: boolean }>(
    { rows: [], total: 0, next: null, loading: !!url, error: null, done: false });
  const gen = useRef(0), inflight = useRef(false);
  const onPage = useRef(opts.onPage); onPage.current = opts.onPage;

  const fetchPage = useCallback(async (after: string | null, g: number) => {
    if (!url) return;
    inflight.current = true;
    setState(s => ({ ...s, loading: true, error: null }));
    try {
      const sep = url.includes('?') ? '&' : '?';
      const p = await api<Page<T>>(`${url}${sep}limit=${size}${after ? `&after=${encodeURIComponent(after)}` : ''}`);
      if (g !== gen.current) return;
      onPage.current?.(p);
      // Later pages may leave the total out (the server counts once, on the first page), so keep the one already known.
      setState(s => ({ rows: after ? [...s.rows, ...p.rows] : p.rows, total: after ? (p.total ?? s.total) : (p.total ?? p.rows.length), next: p.next, loading: false, error: null, done: !p.next }));
    } catch (e) {
      if (g !== gen.current) return;
      setState(s => ({ ...s, loading: false, error: (e as Error).message }));
    } finally { if (g === gen.current) inflight.current = false; }
  }, [url, size]);

  const reload = useCallback(() => { const g = ++gen.current; fetchPage(null, g); }, [fetchPage]);
  useEffect(() => { const g = ++gen.current; setState({ rows: [], total: 0, next: null, loading: !!url, error: null, done: false }); fetchPage(null, g); }, [fetchPage]);
  const live = useRef(state); live.current = state;
  const loadMore = useCallback(() => { const s = live.current; if (!inflight.current && s.next && !s.error) fetchPage(s.next, gen.current); }, [fetchPage]);
  const update = useCallback((id: string, patch: Partial<T> | null) => setState(s => ({
    ...s, rows: patch === null ? s.rows.filter(r => r.id !== id) : s.rows.map(r => r.id === id ? { ...r, ...patch } : r), total: patch === null ? s.total - 1 : s.total,
  })), []);
  return { ...state, url, reload, loadMore, update };
}

// ------------------------------------------------------------------------------------------- table

export type ColumnMeta = { priority?: boolean; className?: string; align?: 'end'; sortKey?: string; label?: string; hidden?: boolean };
declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData, TValue> { priority?: boolean; className?: string; align?: 'end'; sortKey?: string; label?: string; hidden?: boolean }
}

type Props<T extends { id: string }> = {
  id: string;                                 // remembers column choices per table
  columns: ColumnDef<T, any>[];
  source: ReturnType<typeof useCursor<T>>;
  noun: [string, string];                     // ['organization', 'organizations']
  search?: { value: string; onChange: (v: string) => void; placeholder?: string };
  sort?: { value: SortingState; onChange: (s: SortingState) => void; extra?: { id: string; label: string }[] }; // extra: sort keys that are not columns
  filters?: ReactNode;                        // filter chips
  actions?: ReactNode;                        // right side of the toolbar (view switch, primary button)
  onOpen?: (row: T) => void;
  activeId?: string | null;
  selectable?: boolean;
  bulk?: (ids: string[], clear: () => void) => ReactNode;
  rowMenu?: (row: T) => ReactNode;            // context menu items
  exportName?: string;
  exportRow?: (row: T) => Record<string, unknown>;
  empty?: { title: string; description: string; action?: ReactNode; icon?: ReactNode };
  height?: string;                            // CSS height of the scroll frame
  saved?: boolean;                            // offer saved searches (the page keeps its whole state in the address)
  applied?: { key: string; label: string; onRemove: () => void }[];   // applied filters, shown as chips with Clear all
  onClearAll?: () => void;
  filterCount?: number;                       // filters applied by the page's own filter builder (counted in the status bar)
  knownParams?: string[];                     // address parameters this page understands; others are flagged as not applying here
  preview?: { title: (row: T) => string; body: (row: T) => ReactNode; href: (row: T) => string };  // side panel over the list
  guide?: { title: string; body: ReactNode }; // short how-to below the list, which the reader can hide
  views?: boolean;                            // offer cards and grid beside the table (default on)
  extraLayouts?: ExtraLayout[];               // further layouts the page renders itself, such as a board
};
export type ExtraLayout = { value: string; label: string; icon: ReactNode; onSelect: () => void };
// Parameters every list page may carry; they never count as filters.
const GLOBAL_PARAMS = ['q', 'sort', 'tab', 'new', 'export', 'view', 'layout', 'id', 'open', 'next', 'ref', 'utm_source', 'utm_medium', 'utm_campaign'];

/** The one list component (docs/DESIGN.md 4): endless scroll, virtual rows, two-line cells, sticky header and first column. */
export function DataTable<T extends { id: string }>(p: Props<T>) {
  const { source } = p;
  const store = `table:${p.id}`;
  const [visibility, setVisibility] = useState<VisibilityState>(() => {
    const hidden = Object.fromEntries(p.columns.filter(c => c.meta?.hidden).map(c => [c.id ?? (c as any).accessorKey, false]));
    try { return { ...hidden, ...JSON.parse(localStorage.getItem(store) || '{}') }; } catch { return hidden; }
  });
  const [sizes, setSizes] = useState<Record<string, number>>(() => { try { return JSON.parse(localStorage.getItem(store + ':w') || '{}'); } catch { return {}; } });
  const [order, setOrder] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(store + ':order') || '[]'); } catch { return []; } });
  const [density, setDensity] = useState<Density>(() => (localStorage.getItem(store + ':density') as Density) || defaultDensity());
  useEffect(() => { localStorage.setItem(store + ':order', JSON.stringify(order)); }, [order, store]);
  useEffect(() => { localStorage.setItem(store + ':density', density); }, [density, store]);
  // The layout is kept in the address (?layout=cards) so a shared link opens the same way; otherwise the person's last choice.
  const [view, setView] = useState<ListView>(() => {
    if (p.views === false) return 'table';
    const l = new URLSearchParams(location.search).get('layout');
    return l === 'cards' || l === 'grid' || l === 'table' ? l : listView();
  });
  const chooseView = (v: ListView) => { setView(v); setListView(v); setQuery({ layout: v === 'table' ? null : v }); };
  const [previewRow, setPreviewRow] = useState<T | null>(null);
  const [guideHidden, setGuideHidden] = useState(() => localStorage.getItem(store + ':guide') === 'hidden');
  // A first page that has not arrived within 10 seconds offers a retry and the status page.
  const [slow, setSlow] = useState(false);
  useEffect(() => { setSlow(false); if (!source.loading || source.rows.length) return; const t = setTimeout(() => setSlow(true), 10_000); return () => clearTimeout(t); }, [source.loading, source.rows.length]);
  const loc = typeof location !== 'undefined' ? location.search : '';
  const foreign = useMemo(() => p.knownParams ? [...new URLSearchParams(loc).keys()].filter(k => !GLOBAL_PARAMS.includes(k) && !p.knownParams!.includes(k)) : [], [loc, p.knownParams]);
  const [selection, setSelection] = useState<RowSelectionState>({});
  useEffect(() => { localStorage.setItem(store, JSON.stringify(visibility)); }, [visibility, store]);
  useEffect(() => { localStorage.setItem(store + ':w', JSON.stringify(sizes)); }, [sizes, store]);
  useEffect(() => setSelection({}), [source.total]);

  const columns = useMemo<ColumnDef<T, any>[]>(() => p.selectable ? [{
    id: 'select', size: 40, enableSorting: false, enableHiding: false, enableResizing: false,
    header: ({ table }) => <Checkbox aria-label="Select all loaded rows" checked={table.getIsAllRowsSelected() || (table.getIsSomeRowsSelected() && 'indeterminate')} onCheckedChange={v => table.toggleAllRowsSelected(!!v)} />,
    cell: ({ row }) => <Checkbox aria-label="Select row" checked={row.getIsSelected()} onCheckedChange={v => row.toggleSelected(!!v)} onClick={e => e.stopPropagation()} />,
  }, ...p.columns] : p.columns, [p.columns, p.selectable]);
  const allColumns = useMemo<ColumnDef<T, any>[]>(() => p.preview ? [...columns, {
    id: 'preview', size: 48, enableSorting: false, enableHiding: false, enableResizing: false, header: () => <span className="sr-only">Preview</span>, meta: { priority: true },
    cell: ({ row }) => <Button variant="ghost" size="icon" className="size-7" aria-label="Preview" onClick={e => { e.stopPropagation(); setPreviewRow(row.original); }}><Eye /></Button>,
  }] : columns, [columns, p.preview]);

  const firstId = (p.columns[0] as any)?.id ?? (p.columns[0] as any)?.accessorKey;
  const table = useReactTable({
    data: source.rows, columns: allColumns, getRowId: r => r.id, getCoreRowModel: getCoreRowModel(),
    manualSorting: true, enableMultiSort: false, columnResizeMode: 'onChange',
    state: { sorting: p.sort?.value ?? [], columnVisibility: visibility, rowSelection: selection, columnSizing: sizes, columnOrder: order, columnPinning: { left: [...(p.selectable ? ['select'] : []), firstId] } },
    onColumnOrderChange: u => setOrder(o => typeof u === 'function' ? u(o) : u),
    onSortingChange: u => p.sort?.onChange(typeof u === 'function' ? u(p.sort.value) : u),
    onColumnVisibilityChange: setVisibility, onRowSelectionChange: setSelection,
    onColumnSizingChange: u => setSizes(s => typeof u === 'function' ? u(s) : u),
    defaultColumn: { size: 180, minSize: 64, maxSize: 640 },
  });
  const rows = table.getRowModel().rows;

  const frame = useRef<HTMLDivElement>(null);
  const scroller = () => frame.current?.querySelector<HTMLDivElement>('[data-slot=table-container]') ?? null;
  // The table ends at the bottom of the window, so its status bar is always in view without scrolling the page.
  const [fit, setFit] = useState<number | null>(null);
  useEffect(() => {
    if (p.height || view !== 'table') return;
    const measure = () => { const el = frame.current; if (el) setFit(Math.max(320, Math.floor(innerHeight - (el.getBoundingClientRect().top + scrollY) - 12))); };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(document.body);
    addEventListener('resize', measure);
    return () => { ro.disconnect(); removeEventListener('resize', measure); };
  }, [p.height, view]);
  const virt = useVirtualizer({ count: rows.length, getScrollElement: scroller, estimateSize: () => ROW_H[density] + 1, overscan: 12 });
  useEffect(() => { virt.measure(); }, [density, virt]);
  const items = virt.getVirtualItems();
  const last = items[items.length - 1]?.index ?? 0;
  useEffect(() => { if (rows.length && last >= rows.length - 25) source.loadMore(); }, [last, rows.length, source.loadMore]);

  // "/" focuses the table search (docs/DESIGN.md 7).
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === '/' && !(e.target as HTMLElement).closest('input,textarea,[contenteditable],[role=dialog]')) { e.preventDefault(); searchRef.current?.focus(); } };
    addEventListener('keydown', h); return () => removeEventListener('keydown', h);
  }, []);

  const [exporting, setExporting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  // "Open again" from the export log lands here with ?export=<table id>.
  useEffect(() => { if (p.exportRow && new URLSearchParams(location.search).get('export') === p.id) setExportOpen(true); }, [p.id]);
  /** Rows to export: the ticked ones, or everything that matches (walks the cursor, bounded). */
  const exportRows = async (onlyIds: string[] | null) => {
    if (onlyIds) return source.rows.filter(r => onlyIds.includes(r.id));
    let all = [...source.rows], next = source.next, pages = 0;
    // Up to 50,000 rows; past that the export asks for narrower filters.
    while (next && pages++ < 250) {
      const url = source.url;
      if (!url) break;
      const r = await api<Page<T>>(`${url}${url.includes('?') ? '&' : '?'}limit=200&after=${encodeURIComponent(next)}`);
      all = all.concat(r.rows); next = r.next;
    }
    return all;
  };
  const runExport = async (o: { fields: string[]; format: 'csv' | 'xlsx'; scope: 'all' | 'selected' }) => {
    if (!p.exportRow) return;
    // A whole list that is not all loaded yet is prepared in the background and kept in the Exports panel for 30 days.
    if (o.scope === 'all' && source.next) return runBackground(o);
    setExporting(true);
    try {
      const rowsOut = (await exportRows(o.scope === 'selected' ? selected : null)).map(p.exportRow);
      const head = o.fields, data = [head, ...rowsOut.map(r => head.map(h => r[h]))];
      const { toCsv, download, downloadXlsx } = await import('@/lib/csv');
      const name = p.exportName ?? p.id;
      const q = new URLSearchParams(location.search); q.delete('export');
      await post('/api/exports', { table_id: p.id, label: document.title.split(' · ')[0] || name, path: `${location.pathname}${q.size ? `?${q}` : ''}`, fields: head, rows: rowsOut.length, format: o.format, scope: o.scope, confirm: true });
      if (o.format === 'xlsx') await downloadXlsx(`${name}.xlsx`, data); else download(`${name}.csv`, toCsv(data));
      ok(`Exported ${num(rowsOut.length)} ${rowsOut.length === 1 ? p.noun[0] : p.noun[1]}`);
      setExportOpen(false);
    } catch (e) { fail(e); } finally { setExporting(false); }
  };
  const runBackground = async (o: { fields: string[]; format: 'csv' | 'xlsx' }) => {
    const name = p.exportName ?? p.id, q = new URLSearchParams(location.search); q.delete('export');
    const label = document.title.split(' · ')[0] || name;
    setExportOpen(false);
    let rec: { id: string } | null = null;
    try {
      rec = await post<{ id: string }>('/api/exports', { table_id: p.id, label, path: `${location.pathname}${q.size ? `?${q}` : ''}`, fields: o.fields, rows: source.total, format: o.format, scope: 'all', confirm: true, background: true });
      dispatchEvent(new Event('exports-changed'));
      ok(`Preparing ${num(source.total)} ${p.noun[1]} in the background. Keep working; the file appears under Exports at the top of the page.`);
      const rowsOut = (await exportRows(null)).map(p.exportRow!);
      const data = [o.fields, ...rowsOut.map(r => o.fields.map(h => r[h]))];
      const { toCsv, xlsxBlob } = await import('@/lib/csv');
      const blob = o.format === 'xlsx' ? await xlsxBlob(data) : new Blob([toCsv(data)], { type: 'text/csv;charset=utf-8' });
      const up = await upload(new File([blob], `${name}.${o.format}`, { type: blob.type || 'application/octet-stream' }), 'export', rec.id);
      await patch(`/api/exports/${rec.id}`, { file_id: up.id, rows: rowsOut.length });
      ok(`Your export of ${num(rowsOut.length)} ${p.noun[1]} is ready under Exports.`);
    } catch (e) {
      if (rec) patch(`/api/exports/${rec.id}`, { status: 'failed' }).catch(() => {});
      fail(e);
    } finally { dispatchEvent(new Event('exports-changed')); }
  };
  const exportFields = useMemo(() => p.exportRow && source.rows[0] ? Object.keys(p.exportRow(source.rows[0])) : [], [p.exportRow, source.rows[0]]);

  const selected = Object.keys(selection).filter(k => selection[k]);
  const status = source.loading && !source.rows.length ? `Loading ${p.noun[1]}` : summary(source.rows.length, source.total, p.noun, p.sort?.value, table, (p.applied?.length || p.filterCount) ?? 0, p.search?.value);
  const pad = (i: number) => (items[i]?.start ?? 0);
  const padTop = items.length ? pad(0) : 0;
  const padBottom = items.length ? virt.getTotalSize() - items[items.length - 1].end : 0;
  // The first (name) column is pinned: it cannot be hidden or moved, so every view keeps the record's name.
  const hidable = table.getAllLeafColumns().filter(c => c.getCanHide() && c.id !== firstId && c.id !== 'preview');
  const pinStyle = (colId: string) => { const c = table.getColumn(colId); return c?.getIsPinned() ? { left: c.getStart('left'), position: 'sticky' as const } : undefined; };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {p.search && (
          <InputGroup className="h-8 w-full sm:w-96">
            <InputGroupAddon><Search /></InputGroupAddon>
            <InputGroupInput data-list-search ref={searchRef} value={p.search.value} onChange={e => p.search!.onChange(e.target.value)} aria-label={p.search.placeholder ?? `Search ${p.noun[1]}`}
              placeholder={p.search.placeholder ?? `Search ${num(source.total)} ${p.noun[1]}`} />
            <InputGroupAddon align="inline-end">
              {p.search.value ? <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => p.search!.onChange('')}><X /></InputGroupButton> : <Kbd>/</Kbd>}
            </InputGroupAddon>
          </InputGroup>
        )}
        {p.filters}
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {p.saved && <SavedSearches />}
          <ButtonGroup>
            <ViewOptions table={p.id}
              layouts={[...(p.views !== false ? BASE_LAYOUTS.map(l => ({ ...l, onSelect: () => chooseView(l.value as ListView) })) : []), ...(p.extraLayouts ?? [])]}
              layout={view} density={view === 'table' ? density : undefined} setDensity={setDensity}
              sort={p.sort && { value: p.sort.value, onChange: p.sort.onChange, columns: [...(p.sort.extra ?? []), ...table.getAllLeafColumns().filter(c => c.getCanSort()).map(c => ({ id: c.id, label: colLabel(c) }))] }}
              columns={hidable.map(c => ({ id: c.id, label: colLabel(c), visible: c.getIsVisible(), toggle: (v: boolean) => c.toggleVisibility(v) }))}
              order={table.getAllLeafColumns().map(c => c.id)} setOrder={setOrder}
              applyPreset={cols => { setVisibility(Object.fromEntries(hidable.map(c => [c.id, cols.includes(c.id)]))); setOrder([firstId, ...cols.filter(c => c !== firstId)]); }}
              useAsDefault={() => { setDefaultDensity(density); if (view === 'table' || view === 'cards' || view === 'grid') setListView(view); ok('Used as the default for every list'); }}
              reset={() => { setOrder([]); setVisibility(Object.fromEntries(p.columns.filter(c => c.meta?.hidden).map(c => [c.id ?? (c as any).accessorKey, false]))); setSizes({}); setDensity(defaultDensity()); }} />
            {p.exportRow && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" size="sm" disabled={exporting || !source.total}>{exporting ? <Spinner /> : <Download />} Export</Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setExportOpen(true)}>Export to Excel or CSV</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => print()}>Print or save as PDF</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </ButtonGroup>
          {exportOpen && <ExportDialog id={p.id} fields={exportFields} total={source.total} selected={selected.length} noun={p.noun} busy={exporting} onClose={() => setExportOpen(false)} onExport={runExport} />}
          {p.actions}
        </div>
      </div>

      {((p.applied?.length ?? 0) > 0 || foreign.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Applied filters">
          {p.applied?.map(a => <Badge key={a.key} variant="secondary" className="gap-1 py-0.5 pe-1 font-normal">{a.label}<button type="button" className="rounded-sm p-0.5 hover:bg-background" aria-label={`Remove filter ${a.label}`} onClick={a.onRemove}><X className="size-3" /></button></Badge>)}
          {foreign.map(k => <Badge key={k} variant="outline" className="gap-1 py-0.5 pe-1 font-normal"><TriangleAlert className="size-3" />Filter “{k}” does not apply to this list and is ignored<button type="button" className="rounded-sm p-0.5 hover:bg-muted" aria-label={`Remove ${k}`} onClick={() => setQuery({ [k]: null })}><X className="size-3" /></button></Badge>)}
          {(p.applied?.length ?? 0) > 1 && p.onClearAll && <Button variant="ghost" size="xs" onClick={p.onClearAll}>Clear all</Button>}
        </div>
      )}

      {selected.length > 0 && p.bulk && (
        <div role="region" aria-label="Selected rows" className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/50 px-3 py-2">
          <span className="text-sm font-medium tabular-nums">{num(selected.length)} selected</span>
          {p.bulk(selected, () => setSelection({}))}
          <Button variant="ghost" size="sm" className="ms-auto" onClick={() => setSelection({})}>Clear selection</Button>
        </div>
      )}

      {source.error && !source.rows.length ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load {p.noun[1]}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">{source.error}<Button variant="outline" size="sm" onClick={source.reload}><RotateCw /> Retry</Button>
            <span>If it keeps failing, check your connection, sign in again, or see the <a href="/status" className="underline underline-offset-4" onClick={e => linkClick(e, '/status')}>status page</a>.</span></AlertDescription>
        </Alert>
      ) : slow ? (
        <Alert>
          <AlertTitle>Still loading {p.noun[1]}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">This is taking longer than usual.<Button variant="outline" size="sm" onClick={() => { setSlow(false); source.reload(); }}><RotateCw /> Retry</Button>
            <a href="/status" className="underline underline-offset-4" onClick={e => linkClick(e, '/status')}>Status page</a></AlertDescription>
        </Alert>
      ) : !source.loading && !source.rows.length ? (
        <Empty className="border">
          <EmptyHeader>
            {p.empty?.icon && <EmptyMedia variant="icon">{p.empty.icon}</EmptyMedia>}
            <EmptyTitle>{p.search?.value ? `No ${p.noun[1]} match “${p.search.value}”` : p.applied?.length || p.filterCount ? `No ${p.noun[1]} match these filters` : p.empty?.title ?? `No ${p.noun[1]} yet`}</EmptyTitle>
            <EmptyDescription>{p.search?.value ? 'Check the spelling, or clear the search and filters.' : p.applied?.length ? `${p.applied.map(a => a.label).join(', ')} leaves nothing to show. Remove a filter to widen the list.` : p.filterCount ? 'Remove a filter to widen the list.' : p.empty?.description}</EmptyDescription>
          </EmptyHeader>
          {(p.search?.value || p.applied?.length || p.filterCount || p.empty?.action) && <EmptyContent>{p.search?.value ? <Button variant="outline" size="sm" onClick={() => p.search!.onChange('')}>Clear search</Button> : (p.applied?.length || p.filterCount) && p.onClearAll ? <Button variant="outline" size="sm" onClick={p.onClearAll}>Clear filters</Button> : p.empty?.action}</EmptyContent>}
        </Empty>
      ) : view !== 'table' ? (
        <div className="flex flex-col gap-3">
          <ul className={cn('grid gap-3', view === 'cards' ? 'sm:grid-cols-2 xl:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6')} aria-label={p.noun[1]}>
            {rows.map(row => {
              const cells = row.getVisibleCells().filter(c => c.column.id !== 'select' && c.column.id !== 'preview');
              const [head, ...rest] = cells;
              return (
                <li key={row.id} data-state={row.getIsSelected() || row.id === p.activeId ? 'selected' : undefined}
                  className={cn('group/card relative flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-3 text-sm data-[state=selected]:border-ring', p.onOpen && 'cursor-pointer hover:bg-muted/50')}
                  onClick={e => { if (p.onOpen && !(e.target as HTMLElement).closest('a,button,input,[role=checkbox],[role=menuitem]')) p.onOpen(row.original); }}
                  onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) p.onOpen?.(row.original); }} tabIndex={p.onOpen ? 0 : undefined}>
                  <div className="flex min-w-0 items-start gap-2">
                    {p.selectable && <Checkbox aria-label="Select" checked={row.getIsSelected()} onCheckedChange={v => row.toggleSelected(!!v)} onClick={e => e.stopPropagation()} className="mt-0.5" />}
                    <div className="min-w-0 flex-1 font-medium">{head && flexRender(head.column.columnDef.cell, head.getContext())}</div>
                    {p.preview && <Button variant="ghost" size="icon" className="size-7 shrink-0" aria-label="Preview" onClick={e => { e.stopPropagation(); setPreviewRow(row.original); }}><Eye /></Button>}
                  </div>
                  <dl className="grid gap-1">
                    {/* Fields with a known empty value are skipped, so a card shows what the record has. */}
                    {rest.filter(c => !c.column.accessorFn || (c.getValue() != null && c.getValue() !== '')).slice(0, view === 'cards' ? 6 : 2).map(c => (
                      <div key={c.id} className="flex min-w-0 gap-2 [&:has(dd:empty)]:hidden"><dt className="w-28 shrink-0 truncate text-xs leading-5 text-muted-foreground">{String(c.column.columnDef.meta?.label ?? (typeof c.column.columnDef.header === 'string' ? c.column.columnDef.header : c.column.id))}</dt>
                        <dd className="min-w-0 flex-1 truncate">{flexRender(c.column.columnDef.cell, c.getContext())}</dd></div>
                    ))}
                  </dl>
                </li>
              );
            })}
            {source.loading && Array.from({ length: source.rows.length ? 3 : 9 }, (_, i) => <li key={`sk${i}`}><Skeleton className={view === 'cards' ? 'h-36' : 'h-24'} /></li>)}
          </ul>
          <LoadMore source={source} />
          <div className="sticky bottom-0 z-10 -mx-px rounded-md border bg-background/95 px-3 py-1.5 text-xs text-muted-foreground tabular-nums backdrop-blur" aria-live="polite">{status}</div>
        </div>
      ) : (
        <div ref={frame} style={!p.height && fit ? { maxHeight: fit } : undefined}
          className={cn('flex flex-col overflow-hidden rounded-lg border', '[&>[data-slot=table-container]]:min-h-0 [&>[data-slot=table-container]]:flex-1 [&>[data-slot=table-container]]:overflow-auto', p.height)}>
          <Table className="table-fixed" style={{ width: table.getTotalSize(), minWidth: '100%' }}>
            <TableHeader className="sticky top-0 z-10 bg-muted [&_tr]:border-b">
              {table.getHeaderGroups().map(hg => (
                <TableRow key={hg.id} className="hover:bg-transparent">
                  {hg.headers.map(h => {
                    const meta = h.column.columnDef.meta, sorted = h.column.getIsSorted();
                    return (
                      <TableHead key={h.id} style={{ width: h.getSize(), ...pinStyle(h.column.id) }} aria-sort={sorted ? (sorted === 'asc' ? 'ascending' : 'descending') : undefined}
                        className={cn('relative h-9 bg-muted text-xs font-medium text-muted-foreground', h.column.getIsPinned() && 'z-10', !meta?.priority && h.column.id !== 'select' && h.column.id !== firstId && 'max-md:hidden', meta?.align === 'end' && 'text-end', meta?.className)}>
                        {h.isPlaceholder ? null : h.column.getCanSort() && p.sort ? (
                          <button type="button" className={cn('inline-flex items-center gap-1 hover:text-foreground', meta?.align === 'end' && 'flex-row-reverse')} onClick={h.column.getToggleSortingHandler()}>
                            {flexRender(h.column.columnDef.header, h.getContext())}
                            {sorted === 'asc' ? <ArrowUp className="size-3" /> : sorted === 'desc' ? <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-40" />}
                          </button>
                        ) : flexRender(h.column.columnDef.header, h.getContext())}
                        {h.column.getCanResize() && (
                          <div role="separator" aria-orientation="vertical" aria-label="Resize column" onMouseDown={h.getResizeHandler()} onTouchStart={h.getResizeHandler()} onDoubleClick={() => h.column.resetSize()}
                            className={cn('absolute top-0 end-0 h-full w-1.5 cursor-col-resize touch-none select-none hover:bg-border', h.column.getIsResizing() && 'bg-ring')} />
                        )}
                      </TableHead>
                    );
                  })}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {padTop > 0 && <tr aria-hidden="true"><td style={{ height: padTop }} colSpan={allColumns.length} /></tr>}
              {items.map(v => {
                const row = rows[v.index];
                const tr = (
                  <TableRow key={row.id} data-index={v.index} data-state={row.getIsSelected() || row.id === p.activeId ? 'selected' : undefined}
                    className={cn('group/row', DENSITY_ROW[density], p.onOpen && 'cursor-pointer')}
                    onClick={e => { if (p.onOpen && !(e.target as HTMLElement).closest('a,button,input,[role=checkbox],[role=menuitem]')) p.onOpen(row.original); }}
                    onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) p.onOpen?.(row.original); }} tabIndex={p.onOpen ? 0 : undefined}>
                    {row.getVisibleCells().map(c => {
                      const meta = c.column.columnDef.meta;
                      return (
                        <TableCell key={c.id} style={pinStyle(c.column.id)}
                          className={cn(DENSITY_CELL[density], 'text-sm whitespace-normal', c.column.getIsPinned() && 'z-[1] bg-background group-hover/row:bg-muted group-data-[state=selected]/row:bg-muted', !meta?.priority && c.column.id !== 'select' && c.column.id !== firstId && 'max-md:hidden', meta?.align === 'end' && 'text-end tabular-nums', meta?.className)}>
                          {flexRender(c.column.columnDef.cell, c.getContext())}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                );
                return p.rowMenu ? (
                  <ContextMenu key={row.id}>
                    <ContextMenuTrigger asChild>{tr}</ContextMenuTrigger>
                    <ContextMenuContent className="w-52">{p.rowMenu(row.original)}</ContextMenuContent>
                  </ContextMenu>
                ) : tr;
              })}
              {padBottom > 0 && <tr aria-hidden="true"><td style={{ height: padBottom }} colSpan={allColumns.length} /></tr>}
              {source.loading && Array.from({ length: source.rows.length ? 3 : 12 }, (_, i) => (
                <TableRow key={`sk${i}`} className="h-10 hover:bg-transparent">
                  {table.getVisibleLeafColumns().map(c => <TableCell key={c.id} className={cn(!c.columnDef.meta?.priority && c.id !== 'select' && c.id !== firstId && 'max-md:hidden')}><Skeleton className="h-4 w-3/4" /></TableCell>)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex shrink-0 items-center justify-between gap-2 border-t bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground" aria-live="polite">
            <span className="min-w-0 truncate tabular-nums">{status}</span>
            {source.loading && source.rows.length > 0 && <span className="inline-flex items-center gap-1.5"><Spinner className="size-3" /> Loading more</span>}
            {source.error && source.rows.length > 0 && <Button variant="ghost" size="xs" onClick={source.loadMore}><RotateCw /> Retry</Button>}
          </div>
        </div>
      )}
      {p.guide && !guideHidden && (
        <aside className="flex flex-col gap-1 rounded-lg border bg-muted/40 p-3 text-sm" aria-label={p.guide.title}>
          <div className="flex items-center gap-2"><p className="me-auto font-medium">{p.guide.title}</p>
            <Button variant="ghost" size="xs" onClick={() => { localStorage.setItem(store + ':guide', 'hidden'); setGuideHidden(true); }}>Hide guide</Button></div>
          <div className="text-muted-foreground">{p.guide.body}</div>
        </aside>
      )}
      {p.guide && guideHidden && <Button variant="link" size="xs" className="self-start px-0 text-muted-foreground" onClick={() => { localStorage.removeItem(store + ':guide'); setGuideHidden(false); }}>Show guide</Button>}
      {p.preview && (
        <Sheet open={!!previewRow} onOpenChange={o => !o && setPreviewRow(null)}>
          <SheetContent className="flex w-full flex-col gap-0 sm:max-w-lg">
            {previewRow && <>
              <SheetHeader><SheetTitle>{p.preview.title(previewRow)}</SheetTitle><SheetDescription className="sr-only">Preview of this {p.noun[0]}. Close it to return to the same place in the list.</SheetDescription></SheetHeader>
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">{p.preview.body(previewRow)}</div>
              <SheetFooter className="border-t">
                <Button asChild><a href={p.preview.href(previewRow)} onClick={e => { const to = p.preview!.href(previewRow); setPreviewRow(null); linkClick(e, to); }}><ExternalLink /> Open full page</a></Button>
              </SheetFooter>
            </>}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

/** Sort order kept in the page address (?sort=name or ?sort=-updated), so a copied link opens the list in the same order. */
export function useUrlSort(def: SortingState): [SortingState, (s: SortingState) => void] {
  const raw = new URLSearchParams(typeof location !== 'undefined' ? location.search : '').get('sort');
  const value: SortingState = raw ? [{ id: raw.replace(/^-/, ''), desc: raw.startsWith('-') }] : def;
  const set = (s: SortingState) => {
    const x = s[0], d = def[0];
    setQuery({ sort: !x || (d && x.id === d.id && x.desc === d.desc) ? null : `${x.desc ? '-' : ''}${x.id}` });
  };
  return [value, set];
}

// ------------------------------------------------------------------------------------------- view, export and saved searches

type Density = 'compact' | 'comfortable' | 'relaxed';
const ROW_H: Record<Density, number> = { compact: 28, comfortable: 36, relaxed: 48 };
const DENSITY_ROW: Record<Density, string> = { compact: 'h-7', comfortable: 'h-9', relaxed: 'h-12' };
const DENSITY_CELL: Record<Density, string> = { compact: 'py-0', comfortable: 'py-1', relaxed: 'py-2.5' };
const DENSITY_LABEL: Record<Density, string> = { compact: 'Compact', comfortable: 'Standard', relaxed: 'Spacious' };
// Dense by default: the team reads lists the way it reads spreadsheets. "Use as defaults" changes it for every list.
const defaultDensity = (): Density => (localStorage.getItem('onenasscom.density') as Density) || 'compact';
const setDefaultDensity = (d: Density) => { try { localStorage.setItem('onenasscom.density', d); } catch { /* storage blocked */ } };
const BASE_LAYOUTS = [
  { value: 'table', label: 'Table', icon: <Rows3 /> },
  { value: 'cards', label: 'Cards', icon: <LayoutList /> },
  { value: 'grid', label: 'Grid', icon: <LayoutGrid /> },
];
const colLabel = (c: any) => String(c.columnDef.meta?.label ?? (typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id));

/**
 * Every view choice in one panel, as in a Finder window's view options: layout, sort, row height, columns and their
 * order, saved column sets, and "Use as defaults". Kept per table in this browser; presets follow the account.
 */
export function ViewOptions({ table, layouts, layout, density, setDensity, sort, columns = [], order = [], setOrder, applyPreset, useAsDefault, reset }: {
  table: string; layouts: ExtraLayout[]; layout: string;
  density?: Density; setDensity?: (d: Density) => void;
  sort?: { value: SortingState; onChange: (s: SortingState) => void; columns: { id: string; label: string }[] };
  columns?: { id: string; label: string; visible: boolean; toggle: (v: boolean) => void }[]; order?: string[]; setOrder?: (o: string[]) => void;
  applyPreset?: (cols: string[]) => void; useAsDefault?: () => void; reset?: () => void;
}) {
  const ids = columns.map(c => c.id);
  const [presets, setPresets] = useState<Preset[]>(() => presetsFor(table));
  const [name, setName] = useState('');
  const current = () => [...columns].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).filter(c => c.visible).map(c => c.id);
  const store = (list: Preset[], msg: string) => { setPresets(list); savePresets(table, list).then(() => ok(msg)).catch(fail); };
  const saveCurrent = () => { const n = name.trim(); if (!n) return; store([...presets.filter(x => x.name.toLowerCase() !== n.toLowerCase()), { name: n, columns: current() }].slice(-10), `Preset ${n} saved`); setName(''); };
  const move = (id: string, by: -1 | 1) => {
    const o = [...order], i = o.indexOf(id);
    // Step past columns that cannot be moved (selection, the pinned name column).
    let j = i + by;
    while (j >= 0 && j < o.length && !ids.includes(o[j])) j += by;
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]]; setOrder?.(o);
  };
  const sorted = [...columns].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const s = sort?.value[0];
  const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="flex flex-col gap-1.5 border-b px-3 py-2.5 last:border-b-0"><h3 className="text-xs font-medium text-muted-foreground">{title}</h3>{children}</section>;
  return (
    <Popover>
      <PopoverTrigger asChild><Button variant="outline" size="sm"><SlidersHorizontal /> View</Button></PopoverTrigger>
      <PopoverContent align="end" className="max-h-[min(80dvh,680px)] w-80 overflow-y-auto p-0">
        {layouts.length > 1 && <Section title="Layout">
          <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${layouts.length}, minmax(0, 1fr))` }} role="group" aria-label="Layout">
            {layouts.map(l => (
              <button key={l.value} type="button" aria-pressed={layout === l.value} onClick={l.onSelect}
                className={cn('flex min-w-0 flex-col items-center gap-1 rounded-md border px-1 py-1.5 text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 [&_svg]:size-4', layout === l.value && 'border-foreground/40 bg-muted font-medium')}>
                {l.icon}<span className="w-full truncate text-center">{l.label}</span>
              </button>
            ))}
          </div>
        </Section>}
        {sort && sort.columns.length > 0 && <Section title="Sort by">
          <div className="flex gap-1.5">
            <Select value={s?.id ?? ''} onValueChange={id => sort.onChange([{ id, desc: s?.desc ?? false }])}>
              <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label="Sort by"><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>{sort.columns.map(c => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}</SelectContent>
            </Select>
            <ToggleGroup type="single" variant="outline" size="sm" value={s ? (s.desc ? 'desc' : 'asc') : ''} onValueChange={v => v && s && sort.onChange([{ id: s.id, desc: v === 'desc' }])} aria-label="Direction">
              <ToggleGroupItem value="asc" aria-label="Ascending"><ArrowUp /></ToggleGroupItem>
              <ToggleGroupItem value="desc" aria-label="Descending"><ArrowDown /></ToggleGroupItem>
            </ToggleGroup>
          </div>
        </Section>}
        {density && setDensity && <Section title="Row height">
          <ToggleGroup type="single" variant="outline" size="sm" value={density} onValueChange={v => v && setDensity(v as Density)} aria-label="Row height" className="grid w-full grid-cols-3">
            {(['compact', 'comfortable', 'relaxed'] as Density[]).map(d => <ToggleGroupItem key={d} value={d} className="min-w-0 text-xs">{DENSITY_LABEL[d]}</ToggleGroupItem>)}
          </ToggleGroup>
        </Section>}
        {sorted.length > 0 && <Section title="Show columns">
          <ul className="max-h-64 overflow-auto rounded-md border">
            {sorted.map((c, i) => (
              <li key={c.id} className="flex items-center gap-2 border-b px-2 py-0.5 last:border-b-0">
                <Checkbox id={`col-${c.id}`} checked={c.visible} onCheckedChange={v => c.toggle(!!v)} />
                <Label htmlFor={`col-${c.id}`} className="min-w-0 flex-1 truncate py-1 text-xs font-normal">{c.label}</Label>
                <Button variant="ghost" size="icon-xs" aria-label={`Move ${c.label} left`} disabled={i === 0} onClick={() => move(c.id, -1)}><ArrowUp /></Button>
                <Button variant="ghost" size="icon-xs" aria-label={`Move ${c.label} right`} disabled={i === sorted.length - 1} onClick={() => move(c.id, 1)}><ArrowDown /></Button>
              </li>
            ))}
          </ul>
        </Section>}
        {applyPreset && sorted.length > 0 && <Section title="Column sets">
          {presets.length > 0 && <ul className="rounded-md border">{presets.map(x => (
            <li key={x.name} className="flex items-center gap-1 border-b px-2 py-0.5 last:border-b-0">
              <button type="button" className="min-w-0 flex-1 truncate py-1 text-start text-xs hover:underline" onClick={() => { applyPreset(x.columns); ok(`Columns set to ${x.name}`); }}>{x.name}</button>
              <span className="text-xs text-muted-foreground tabular-nums">{x.columns.length}</span>
              <Button variant="ghost" size="icon-xs" aria-label={`Delete preset ${x.name}`} onClick={() => store(presets.filter(y => y.name !== x.name), `Preset ${x.name} deleted`)}><X /></Button>
            </li>
          ))}</ul>}
          <form className="flex gap-1.5" onSubmit={e => { e.preventDefault(); saveCurrent(); }}>
            <Input aria-label="Name for these columns" placeholder="Name these columns" maxLength={40} value={name} onChange={e => setName(e.target.value)} className="h-8" />
            <Button type="submit" variant="outline" size="sm" disabled={!name.trim()}>Save</Button>
          </form>
        </Section>}
        {(useAsDefault || reset) && <div className="flex gap-2 px-3 py-2.5">
          {useAsDefault && <Button variant="outline" size="sm" className="flex-1" onClick={useAsDefault}>Use as defaults</Button>}
          {reset && <Button variant="ghost" size="sm" className="flex-1" onClick={reset}>Reset</Button>}
        </div>}
      </PopoverContent>
    </Popover>
  );
}

/** The status bar: how many there are, how many are loaded, the sort, and what narrows the list. */
function summary(shown: number, total: number, noun: [string, string], sort: SortingState | undefined, table: any, filters: number, search?: string) {
  const parts = [`${num(total)} ${total === 1 ? noun[0] : noun[1]}${shown < total ? ` · ${num(shown)} loaded` : ''}`];
  const s = sort?.[0];
  if (s) { const c = table.getColumn(s.id); parts.push(`Sorted by ${(c ? colLabel(c) : s.id).toLowerCase()}, ${s.desc ? 'descending' : 'ascending'}`); }
  if (search) parts.push(`Matching “${search}”`);
  if (filters) parts.push(`${filters} ${filters === 1 ? 'filter' : 'filters'}`);
  return parts.join(' · ');
}

/** Choose the rows and fields, the format, and confirm internal use; the export is logged with its filters (Account, Exports). */
function ExportDialog({ id, fields, total, selected, noun, busy, onClose, onExport }: {
  id: string; fields: string[]; total: number; selected: number; noun: [string, string]; busy: boolean; onClose: () => void;
  onExport: (o: { fields: string[]; format: 'csv' | 'xlsx'; scope: 'all' | 'selected' }) => void;
}) {
  const [chosen, setChosen] = useState<string[]>(() => {
    try { const saved = JSON.parse(sessionStorage.getItem(`export:${id}`) || 'null'); sessionStorage.removeItem(`export:${id}`); if (Array.isArray(saved)) return fields.filter(f => saved.includes(f)); } catch { /* all */ }
    return fields;
  });
  const [format, setFormat] = useState<'csv' | 'xlsx'>('xlsx');
  const [scope, setScope] = useState<'all' | 'selected'>(selected ? 'selected' : 'all');
  const [agree, setAgree] = useState(false);
  const toggle = (f: string, on: boolean) => setChosen(c => on ? fields.filter(x => x === f || c.includes(x)) : c.filter(x => x !== f));
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`Export ${noun[1]}`} className="sm:max-w-lg">
      <div className="flex flex-col gap-4">
        <FieldSet>
          <FieldLegend variant="label">Rows</FieldLegend>
          <RadioGroup value={scope} onValueChange={v => setScope(v as 'all' | 'selected')}>
            <div className="flex items-center gap-2"><RadioGroupItem value="all" id="ex-all" /><Label htmlFor="ex-all" className="font-normal">The whole list ({num(total)} {total === 1 ? noun[0] : noun[1]})</Label></div>
            <div className="flex items-center gap-2"><RadioGroupItem value="selected" id="ex-sel" disabled={!selected} /><Label htmlFor="ex-sel" className="font-normal">Ticked rows only ({num(selected)})</Label></div>
          </RadioGroup>
          {scope === 'all' && total > 200 && <FieldDescription>Long lists are prepared in the background, up to 50,000 rows, and kept under Exports for 30 days.</FieldDescription>}
        </FieldSet>
        <FieldSet>
          <div className="flex items-center justify-between">
            <FieldLegend variant="label">Fields ({chosen.length} of {fields.length})</FieldLegend>
            <div className="flex gap-1"><Button variant="ghost" size="xs" onClick={() => setChosen(fields)}>Select all</Button><Button variant="ghost" size="xs" onClick={() => setChosen([])}>Clear all</Button></div>
          </div>
          <ul className="grid max-h-56 grid-cols-2 gap-x-3 gap-y-1.5 overflow-auto rounded-md border p-2">
            {fields.map(f => <li key={f} className="flex items-center gap-2"><Checkbox id={`ef-${f}`} checked={chosen.includes(f)} onCheckedChange={v => toggle(f, !!v)} /><Label htmlFor={`ef-${f}`} className="truncate font-normal">{f}</Label></li>)}
          </ul>
        </FieldSet>
        <FieldSet>
          <FieldLegend variant="label">Format</FieldLegend>
          <RadioGroup value={format} onValueChange={v => setFormat(v as 'csv' | 'xlsx')} className="flex gap-4">
            <div className="flex items-center gap-2"><RadioGroupItem value="xlsx" id="ex-x" /><Label htmlFor="ex-x" className="font-normal">Excel (.xlsx)</Label></div>
            <div className="flex items-center gap-2"><RadioGroupItem value="csv" id="ex-c" /><Label htmlFor="ex-c" className="font-normal">CSV</Label></div>
          </RadioGroup>
        </FieldSet>
        <Field orientation="horizontal">
          <Checkbox id="ex-ok" checked={agree} onCheckedChange={v => setAgree(!!v)} />
          <FieldContent><FieldLabel htmlFor="ex-ok" className="font-normal">This export is for internal Nasscom use only</FieldLabel>
            <FieldDescription>It holds personal and business data. Exports are logged with your name, the filters and the fields.</FieldDescription></FieldContent>
        </Field>
        <Button disabled={busy || !agree || !chosen.length} onClick={() => onExport({ fields: chosen, format, scope })}>{busy && <Spinner />} Export</Button>
      </div>
    </ResponsiveDialog>
  );
}

type View = { id: string; name: string; path: string; query: string; alert: number; new: number | null };
/** Name the current filters and search, open them again later, and (where offered) hear about new matches in the app. */
function SavedSearches() {
  const path = location.pathname;
  const [rows, setRows] = useState<View[] | null>(null);
  const [alertable, setAlertable] = useState(false);
  const [saving, setSaving] = useState(false);
  const load = () => api(`/api/saved-views?path=${encodeURIComponent(path)}`).then(r => { setRows(r.rows); setAlertable(r.alertable.includes(path)); }).catch(() => setRows([]));
  useEffect(() => { load(); }, [path]);
  const open = (v: View) => { patch(`/api/saved-views/${v.id}`, { seen: true }).catch(() => {}); navigate(`${v.path}${v.query ? `?${v.query}` : ''}`); };
  const remove = async (v: View) => { try { await del(`/api/saved-views/${v.id}`); ok('Saved search deleted'); load(); } catch (e) { fail(e); } };
  const fresh = rows?.reduce((n, v) => n + (v.new ?? 0), 0) ?? 0;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="outline" size="sm"><Bookmark /> Saved{fresh > 0 && <Badge className="h-4 px-1 tabular-nums">{num(fresh)}</Badge>}</Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuItem onSelect={() => setSaving(true)}>Save this search…</DropdownMenuItem>
          {!!rows?.length && <DropdownMenuSeparator />}
          {rows?.map(v => (
            <DropdownMenuItem key={v.id} onSelect={() => open(v)} className="group/sv">
              <span className="min-w-0 flex-1 truncate">{v.name}</span>
              {!!v.new && <Badge variant="secondary" className="tabular-nums">{num(v.new)} new</Badge>}
              <Button variant="ghost" size="icon-xs" aria-label={`Delete ${v.name}`} className="opacity-0 group-hover/sv:opacity-100 focus-visible:opacity-100" onClick={e => { e.stopPropagation(); e.preventDefault(); remove(v); }}><Trash2 /></Button>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {saving && <SaveSearchDialog path={path} alertable={alertable} onClose={() => setSaving(false)} onSaved={() => { setSaving(false); load(); }} />}
    </>
  );
}

function SaveSearchDialog({ path, alertable, onClose, onSaved }: { path: string; alertable: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(document.title.split(' · ')[0] || '');
  const [alert, setAlert] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await post('/api/saved-views', { path, query: location.search, name: name.trim(), alert }); ok('Search saved. Find it under Saved and on Home.'); onSaved(); } catch (err) { fail(err); }
    setBusy(false);
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Save this search" description="Keeps the tab, filters and search text as they are now.">
      <form onSubmit={save} className="flex flex-col gap-4">
        <Field><FieldLabel htmlFor="sv-name">Name</FieldLabel><Input id="sv-name" autoFocus value={name} onChange={e => setName(e.target.value)} maxLength={80} /></Field>
        {alertable && <Field orientation="horizontal"><Switch id="sv-alert" checked={alert} onCheckedChange={setAlert} />
          <div className="flex flex-col gap-1"><FieldLabel htmlFor="sv-alert" className="font-normal">Tell me when a new organisation matches</FieldLabel><FieldDescription>An in-app notification; nothing is emailed.</FieldDescription></div></Field>}
        <Button type="submit" disabled={busy || !name.trim()}>{busy && <Spinner />} Save search</Button>
      </form>
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- cells

/** Cell text clamped to two lines; the full value shows in a tooltip only when it is cut off. */
export function Clamp({ children, className, lines = 2 }: { children: ReactNode; className?: string; lines?: 1 | 2 }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  const body = <span ref={ref} onMouseEnter={() => { const el = ref.current; if (el) setCut(el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1); }}
    className={cn(lines === 1 ? 'line-clamp-1' : 'line-clamp-2', 'break-words', className)}>{children}</span>;
  if (!cut) return body;
  return <Tooltip><TooltipTrigger asChild>{body}</TooltipTrigger><TooltipContent arrow={false} sideOffset={4} collisionPadding={8} className="max-w-sm border bg-popover text-sm break-words whitespace-pre-line text-popover-foreground shadow-md [&_[data-slot=badge]]:h-auto [&_[data-slot=badge]]:shrink [&_[data-slot=badge]]:rounded-none [&_[data-slot=badge]]:border-0 [&_[data-slot=badge]]:bg-transparent [&_[data-slot=badge]]:p-0 [&_[data-slot=badge]]:text-sm [&_[data-slot=badge]]:whitespace-normal">{children}</TooltipContent></Tooltip>;
}

/** Endless lists outside a table: loads the next page as this marker scrolls into view. */
export function LoadMore({ source }: { source: { next: string | null; loading: boolean; loadMore: () => void } }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el || !source.next) return;
    const io = new IntersectionObserver(e => { if (e[0].isIntersecting) source.loadMore(); }, { rootMargin: '400px' });
    io.observe(el); return () => io.disconnect();
  }, [source.next, source.loadMore]);
  return source.next ? <div ref={ref} className="flex justify-center py-4">{source.loading && <Spinner />}</div> : null;
}
