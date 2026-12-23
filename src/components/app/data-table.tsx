import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  flexRender, getCoreRowModel, useReactTable, type ColumnDef, type RowSelectionState, type SortingState, type VisibilityState,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ArrowUpDown, Bookmark, Download, RotateCw, Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { num } from '@/lib/format';
import { navigate } from '@/lib/router';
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
      setState(s => ({ rows: after ? [...s.rows, ...p.rows] : p.rows, total: p.total ?? p.rows.length, next: p.next, loading: false, error: null, done: !p.next }));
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
  sort?: { value: SortingState; onChange: (s: SortingState) => void };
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
};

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
  const [density, setDensity] = useState<Density>(() => (localStorage.getItem(store + ':density') as Density) || 'comfortable');
  useEffect(() => { localStorage.setItem(store + ':order', JSON.stringify(order)); }, [order, store]);
  useEffect(() => { localStorage.setItem(store + ':density', density); }, [density, store]);
  const [selection, setSelection] = useState<RowSelectionState>({});
  useEffect(() => { localStorage.setItem(store, JSON.stringify(visibility)); }, [visibility, store]);
  useEffect(() => { localStorage.setItem(store + ':w', JSON.stringify(sizes)); }, [sizes, store]);
  useEffect(() => setSelection({}), [source.total]);

  const columns = useMemo<ColumnDef<T, any>[]>(() => p.selectable ? [{
    id: 'select', size: 40, enableSorting: false, enableHiding: false, enableResizing: false,
    header: ({ table }) => <Checkbox aria-label="Select all loaded rows" checked={table.getIsAllRowsSelected() || (table.getIsSomeRowsSelected() && 'indeterminate')} onCheckedChange={v => table.toggleAllRowsSelected(!!v)} />,
    cell: ({ row }) => <Checkbox aria-label="Select row" checked={row.getIsSelected()} onCheckedChange={v => row.toggleSelected(!!v)} onClick={e => e.stopPropagation()} />,
  }, ...p.columns] : p.columns, [p.columns, p.selectable]);

  const firstId = (p.columns[0] as any)?.id ?? (p.columns[0] as any)?.accessorKey;
  const table = useReactTable({
    data: source.rows, columns, getRowId: r => r.id, getCoreRowModel: getCoreRowModel(),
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
    while (next && pages++ < 60) {
      const url = source.url;
      if (!url) break;
      const r = await api<Page<T>>(`${url}${url.includes('?') ? '&' : '?'}limit=200&after=${encodeURIComponent(next)}`);
      all = all.concat(r.rows); next = r.next;
    }
    return all;
  };
  const runExport = async (o: { fields: string[]; format: 'csv' | 'xlsx'; scope: 'all' | 'selected' }) => {
    if (!p.exportRow) return;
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
  const exportFields = useMemo(() => p.exportRow && source.rows[0] ? Object.keys(p.exportRow(source.rows[0])) : [], [p.exportRow, source.rows[0]]);

  const selected = Object.keys(selection).filter(k => selection[k]);
  const pad = (i: number) => (items[i]?.start ?? 0);
  const padTop = items.length ? pad(0) : 0;
  const padBottom = items.length ? virt.getTotalSize() - items[items.length - 1].end : 0;
  const hidable = table.getAllLeafColumns().filter(c => c.getCanHide());
  const pinStyle = (colId: string) => { const c = table.getColumn(colId); return c?.getIsPinned() ? { left: c.getStart('left'), position: 'sticky' as const } : undefined; };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {p.search && (
          <InputGroup className="h-8 w-full sm:w-96">
            <InputGroupAddon><Search /></InputGroupAddon>
            <InputGroupInput ref={searchRef} value={p.search.value} onChange={e => p.search!.onChange(e.target.value)} aria-label={p.search.placeholder ?? `Search ${p.noun[1]}`}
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
            <ViewMenu columns={hidable.map(c => ({ id: c.id, label: String(c.columnDef.meta?.label ?? (typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id)), visible: c.getIsVisible(), toggle: (v: boolean) => c.toggleVisibility(v) }))}
              order={table.getAllLeafColumns().map(c => c.id)} setOrder={setOrder} density={density} setDensity={setDensity}
              reset={() => { setOrder([]); setVisibility(Object.fromEntries(p.columns.filter(c => c.meta?.hidden).map(c => [c.id ?? (c as any).accessorKey, false]))); setSizes({}); setDensity('comfortable'); }} />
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
          <AlertDescription className="flex flex-wrap items-center gap-3">{source.error}<Button variant="outline" size="sm" onClick={source.reload}><RotateCw /> Retry</Button></AlertDescription>
        </Alert>
      ) : !source.loading && !source.rows.length ? (
        <Empty className="border">
          <EmptyHeader>
            {p.empty?.icon && <EmptyMedia variant="icon">{p.empty.icon}</EmptyMedia>}
            <EmptyTitle>{p.search?.value ? `No ${p.noun[1]} match “${p.search.value}”` : p.empty?.title ?? `No ${p.noun[1]} yet`}</EmptyTitle>
            <EmptyDescription>{p.search?.value ? 'Check the spelling, or clear the search and filters.' : p.empty?.description}</EmptyDescription>
          </EmptyHeader>
          {(p.search?.value || p.empty?.action) && <EmptyContent>{p.search?.value ? <Button variant="outline" size="sm" onClick={() => p.search!.onChange('')}>Clear search</Button> : p.empty?.action}</EmptyContent>}
        </Empty>
      ) : (
        <div ref={frame} className={cn('overflow-hidden rounded-lg border', '[&>[data-slot=table-container]]:overflow-auto', p.height ?? '[&>[data-slot=table-container]]:max-h-[calc(100dvh-15rem)]')}>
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
              {padTop > 0 && <tr aria-hidden="true"><td style={{ height: padTop }} colSpan={columns.length} /></tr>}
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
              {padBottom > 0 && <tr aria-hidden="true"><td style={{ height: padBottom }} colSpan={columns.length} /></tr>}
              {source.loading && Array.from({ length: source.rows.length ? 3 : 12 }, (_, i) => (
                <TableRow key={`sk${i}`} className="h-10 hover:bg-transparent">
                  {table.getVisibleLeafColumns().map(c => <TableCell key={c.id} className={cn(!c.columnDef.meta?.priority && c.id !== 'select' && c.id !== firstId && 'max-md:hidden')}><Skeleton className="h-4 w-3/4" /></TableCell>)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center justify-between gap-2 border-t bg-muted/40 px-3 py-2 text-xs text-muted-foreground" aria-live="polite">
            <span className="tabular-nums">Showing {num(source.rows.length)} of {num(source.total)} {source.total === 1 ? p.noun[0] : p.noun[1]}</span>
            {source.loading && source.rows.length > 0 && <span className="inline-flex items-center gap-1.5"><Spinner className="size-3" /> Loading more</span>}
            {source.error && source.rows.length > 0 && <Button variant="ghost" size="xs" onClick={source.loadMore}><RotateCw /> Retry</Button>}
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------- view, export and saved searches

type Density = 'compact' | 'comfortable' | 'relaxed';
const ROW_H: Record<Density, number> = { compact: 32, comfortable: 40, relaxed: 52 };
const DENSITY_ROW: Record<Density, string> = { compact: 'h-8', comfortable: 'h-10', relaxed: 'h-13' };
const DENSITY_CELL: Record<Density, string> = { compact: 'py-0.5', comfortable: 'py-1.5', relaxed: 'py-3' };

/** Columns to show and their order, row density, and a reset; kept per table in this browser. */
function ViewMenu({ columns, order, setOrder, density, setDensity, reset }: {
  columns: { id: string; label: string; visible: boolean; toggle: (v: boolean) => void }[]; order: string[]; setOrder: (o: string[]) => void;
  density: Density; setDensity: (d: Density) => void; reset: () => void;
}) {
  const ids = columns.map(c => c.id);
  const move = (id: string, by: -1 | 1) => {
    const o = [...order], i = o.indexOf(id);
    // Step past columns that cannot be moved (selection, the pinned name column).
    let j = i + by;
    while (j >= 0 && j < o.length && !ids.includes(o[j])) j += by;
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]]; setOrder(o);
  };
  const sorted = [...columns].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return (
    <Popover>
      <PopoverTrigger asChild><Button variant="outline" size="sm"><SlidersHorizontal /> View</Button></PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-0">
        <div className="flex flex-col gap-3 p-3">
          <FieldSet>
            <FieldLegend variant="label">Density</FieldLegend>
            <RadioGroup value={density} onValueChange={v => setDensity(v as Density)} className="flex gap-3">
              {(['compact', 'comfortable', 'relaxed'] as Density[]).map(d => (
                <div key={d} className="flex items-center gap-1.5"><RadioGroupItem value={d} id={`dn-${d}`} /><Label htmlFor={`dn-${d}`} className="font-normal capitalize">{d}</Label></div>
              ))}
            </RadioGroup>
          </FieldSet>
          {sorted.length > 0 && <FieldSet>
            <FieldLegend variant="label">Columns</FieldLegend>
            <ul className="max-h-72 overflow-auto rounded-md border">
              {sorted.map((c, i) => (
                <li key={c.id} className="flex items-center gap-2 border-b px-2 py-1 last:border-b-0">
                  <Checkbox id={`col-${c.id}`} checked={c.visible} onCheckedChange={v => c.toggle(!!v)} />
                  <Label htmlFor={`col-${c.id}`} className="min-w-0 flex-1 truncate font-normal">{c.label}</Label>
                  <Button variant="ghost" size="icon-xs" aria-label={`Move ${c.label} left`} disabled={i === 0} onClick={() => move(c.id, -1)}><ArrowUp /></Button>
                  <Button variant="ghost" size="icon-xs" aria-label={`Move ${c.label} right`} disabled={i === sorted.length - 1} onClick={() => move(c.id, 1)}><ArrowDown /></Button>
                </li>
              ))}
            </ul>
          </FieldSet>}
          <Button variant="ghost" size="sm" onClick={reset}>Reset to default</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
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
  return <Tooltip><TooltipTrigger asChild>{body}</TooltipTrigger><TooltipContent className="max-w-sm whitespace-pre-line">{children}</TooltipContent></Tooltip>;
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
