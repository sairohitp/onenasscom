import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { ago, dateTime, dayName, dayOf, num, time } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { cn } from '@/lib/utils';
import { DataTable, useUrlSort, type ExtraLayout, type RowActions } from '@/components/app/data-table';
import { activeFilters, clearFilters, FilterBuilder, passes, type FilterField } from '@/components/app/filters';

/**
 * One column of a list held in the browser. `value` is what sorting, filters, search, export and "is this column blank"
 * read; `cell` is only how it looks, and a column without one shows its value in the way its kind is always shown.
 */
export type Col<T> = {
  id: string; label: string;
  value?: (row: T) => unknown;
  cell?: (row: T) => ReactNode;
  kind?: 'text' | 'choice' | 'number' | 'date' | 'moment' | 'bool';
  names?: Record<string, string>;             // labels for a choice column's values, in their natural order
  size?: number;
  end?: boolean;                              // numbers align to the end on their own
  priority?: boolean;                         // stays on phones
  hidden?: boolean;                           // off until chosen in View
  filter?: boolean;                           // false keeps it out of Add filter
};

/** Columns as a page writes them: a condition that does not hold leaves its column out. */
export type Cols<T> = (Col<T> | false | null | undefined | '')[];

const list = (v: unknown) => (Array.isArray(v) ? v : [v]).filter(x => x != null && x !== '');
const shown = <T,>(c: Col<T>, v: unknown) => list(v).map(x => c.names?.[String(x)] ?? String(x)).join(', ');

function look<T>(c: Col<T>, v: unknown): ReactNode {
  if (c.kind === 'number') return v == null ? null : <span className={cn('tabular-nums', !v && 'text-muted-foreground')}>{num(v as number)}</span>;
  if (c.kind === 'bool') return v ? 'Yes' : null;
  if (v == null || v === '') return null;
  if (c.kind === 'date') return <span className="tabular-nums">{dateTime(v as string)}</span>;
  if (c.kind === 'moment') return <time dateTime={new Date(v as number).toISOString()} title={dateTime(v as number)} className="tabular-nums text-muted-foreground">{ago(v as number)}</time>;
  return shown(c, v);
}
const written = <T,>(c: Col<T>, v: unknown) => c.kind === 'number' ? v ?? '' : c.kind === 'bool' ? (v ? 'Yes' : 'No') : v == null || v === '' ? '' : c.kind === 'date' ? dateTime(v as string) : c.kind === 'moment' ? dateTime(v as number) : shown(c, v);

/** Sorting: numbers by size, choices in their natural order, words by alphabet, blanks last either way. */
function compare<T>(c: Col<T>, desc: boolean) {
  const order = c.names && Object.keys(c.names);
  const key = (r: T) => { const v = c.value!(r); if (typeof v === 'number') return v; if (typeof v === 'boolean') return v ? 1 : null; const x = list(v)[0]; return x == null ? null : order?.includes(String(x)) ? order.indexOf(String(x)) : shown(c, v); };
  return (a: T, b: T) => {
    const x = key(a), y = key(b);
    if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1;
    const n = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true, sensitivity: 'base' });
    return desc ? -n : n;
  };
}

const isDay = <T,>(c: Col<T>) => c.kind === 'date' || c.kind === 'moment';
const dayIn = (v: unknown) => v == null || v === '' ? '' : dayOf(v as string | number);
const groupName = <T,>(c: Col<T>, v: unknown) => isDay(c) ? (dayIn(v) ? dayName(dayIn(v)) : 'No date') : shown(c, v) || `No ${c.label.toLowerCase()}`;
/** The rows of each day together, the days in the order they first come up. */
function byDay<T>(rows: T[], c: Col<T>) {
  const m = new Map<string, T[]>();
  for (const r of rows) { const d = dayIn(c.value!(r)); m.set(d, [...m.get(d) ?? [], r]); }
  return [...m.values()];
}

/**
 * A list whose rows are already in the browser, on the same table as the directory: search, Add filter over any column,
 * sorting, the View panel, export and the status bar all come from the column definitions.
 */
export function RowsTable<T extends { id: string }>(p: {
  id: string; rows: T[] | null; cols: Cols<T>; noun: [string, string];
  error?: string | null; reload?: () => void;
  scope?: string;                             // prefix for this list's address parameters when a page has several lists
  sort?: string;                              // default order: a column id, "-" first for descending; '' keeps the order the rows came in
  group?: string;                             // the column whose values head the rows until the reader chooses another in View
  href?: (row: T) => string; onOpen?: (row: T) => void; activeId?: string | null;
  text?: (row: T) => string;                  // more words to search, beyond the columns
  filters?: ReactNode; actions?: ReactNode; empty?: { title: string; action?: ReactNode };
  selectable?: boolean; bulk?: (ids: string[], clear: () => void) => ReactNode; rowMenu?: (row: T) => ReactNode; rowActions?: (row: T) => RowActions;
  extraLayouts?: ExtraLayout<T>[]; card?: (row: T) => ReactNode; views?: boolean; exportName?: string | false; height?: string; saved?: boolean;
}) {
  const { query } = useLocation();
  const cols = useMemo(() => p.cols.filter(c => !!c), [p.cols]);
  const at = (k: string) => p.scope ? `${p.scope}.${k}` : k;
  const [q, setQ] = useState(query.get(at('q')) ?? '');
  useEffect(() => { const t = setTimeout(() => setQuery({ [at('q')]: q || null }), 250); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = p.sort ?? cols[0]!.id;
  const [sorting, setSorting] = useUrlSort(first ? [{ id: first.replace(/^-/, ''), desc: first.startsWith('-') }] : [], at('sort'));
  const chosen = query.get(at('group')) ?? p.group ?? '', grouped = cols.find(c => c.id === chosen && c.value);

  const fields = useMemo<FilterField[]>(() => cols.filter(c => c.value && c.filter !== false && c.id !== cols[0]!.id && (p.rows ?? []).some(r => list(c.value!(r)).length)).map(c => {
    const kind = c.kind === 'moment' ? 'date' : c.kind ?? 'text';
    const seen = new Map<string, number>();
    if (kind === 'choice') for (const r of p.rows ?? []) for (const v of list(c.value!(r))) seen.set(String(v), (seen.get(String(v)) ?? 0) + 1);
    const names = c.names && Object.keys(c.names);
    const options = [...seen].map(([value, count]) => ({ value, count, label: c.names?.[value] ?? value }))
      .sort((a, b) => names ? names.indexOf(a.value) - names.indexOf(b.value) : b.count - a.count || a.label.localeCompare(b.label));
    return { param: at(c.id), label: c.label, kind, options, ops: kind !== 'bool' };
  }), [cols, p.rows, p.scope]); // eslint-disable-line react-hooks/exhaustive-deps

  const address = query.toString();
  const rows = useMemo(() => {
    const words = q.trim().toLowerCase(), by = cols.filter(c => c.value);
    const kept = (p.rows ?? []).filter(r => fields.every(f => passes(f, cols.find(c => at(c.id) === f.param)!.value!(r), query))
      && (!words || `${by.map(c => c.kind === 'moment' || c.kind === 'number' ? '' : written(c, c.value!(r))).join(' ')} ${p.text?.(r) ?? ''}`.toLowerCase().includes(words)));
    const s = sorting[0], c = s && by.find(x => x.id === s.id), order = c && compare(c, s.desc);
    const sorted = order ? [...kept].sort(order) : kept;
    if (!grouped) return sorted;
    // Days run the way the list came in, or the way it is sorted when that is by the day itself; other groups in their own order.
    if (isDay(grouped)) return byDay(c === grouped ? sorted : kept, grouped).flatMap(d => order ? d.sort(order) : d);
    const groups = compare(grouped, false);
    return [...kept].sort((a, b) => groups(a, b) || (order ? order(a, b) : 0));
  }, [p.rows, cols, fields, address, q, sorting[0]?.id, sorting[0]?.desc, grouped]); // eslint-disable-line react-hooks/exhaustive-deps
  const heading = useMemo(() => grouped && ((r: T) => groupName(grouped, grouped.value!(r))), [grouped]);
  const groups = cols.filter(c => c.value && (c.kind === 'choice' || isDay(c)) && fields.some(f => f.param === at(c.id)));

  // Under a day's heading a row needs only its time, and a plain date has nothing left to say.
  const inDay = grouped && isDay(grouped) && !grouped.cell ? grouped.id : null, timed = (v: unknown) => typeof v === 'number' || String(v ?? '').length > 10;
  const columns = useMemo<ColumnDef<T, any>[]>(() => cols.map((c, i) => ({
    id: c.id, header: c.label, size: c.size ?? (i ? c.kind === 'number' ? 110 : c.kind === 'moment' || c.kind === 'date' ? 130 : 170 : 300), enableSorting: !!c.value, enableHiding: i > 0,
    ...(c.value ? { accessorFn: (r: T) => c.value!(r) } : { accessorFn: undefined }),
    ...(c.kind === 'number' || c.kind === 'moment' ? { sortDescFirst: true } : {}),
    meta: { label: c.label, priority: i === 0 || c.priority, hidden: c.hidden || (c.id === inDay && !(p.rows ?? []).some(r => timed(c.value!(r)))), align: c.end ?? c.kind === 'number' ? 'end' as const : undefined },
    cell: ({ row: { original: r } }: { row: { original: T } }) => {
      const v = c.value?.(r), body = c.cell ? c.cell(r) : c.id === inDay && timed(v) ? <span className="tabular-nums">{time(v as string | number)}</span> : look(c, v);
      if (i || !p.href) return i ? body : <span className="font-medium">{body}</span>;
      const to = p.href(r);
      return <a href={to} className="font-medium outline-none hover:underline focus-visible:underline" onClick={e => { e.stopPropagation(); linkClick(e, to); }}>{body}</a>;
    },
  }) as ColumnDef<T, any>), [cols, p.href, inDay, p.rows]);

  const narrowed = activeFilters(fields, query), short = !!p.scope && (p.rows?.length ?? 0) <= 8 && !narrowed && !q;
  const source = { rows, total: rows.length, next: null, loading: p.rows === null && !p.error, error: p.error ?? null, done: true, url: null, reload: p.reload ?? (() => {}), loadMore: () => {}, update: () => {} };
  return (
    <DataTable<T> id={p.id} columns={columns} source={source} noun={p.noun} bare={short && !p.filters && !p.actions} saved={p.saved}
      group={heading} groupBy={groups.length ? { value: grouped?.id ?? '', onChange: id => setQuery({ [at('group')]: id === (p.group ?? 'none') ? null : id }), columns: groups.map(c => ({ id: c.id, label: c.label })) } : undefined}
      search={{ value: q, onChange: setQ, placeholder: p.rows?.length ? `Search ${num(p.rows.length)} ${p.rows.length === 1 ? p.noun[0] : p.noun[1]}` : `Search ${p.noun[1]}` }}
      sort={{ value: sorting, onChange: setSorting }}
      filters={<>{p.filters}{fields.length > 0 && <FilterBuilder fields={fields} query={query} />}</>}
      filterCount={narrowed} onClearAll={() => setQuery(clearFilters(fields))} actions={p.actions} empty={p.empty}
      onOpen={p.onOpen ?? (p.href && (r => navigate(p.href!(r))))} activeId={p.activeId} selectable={p.selectable} bulk={p.bulk} rowMenu={p.rowMenu} rowActions={p.rowActions} extraLayouts={p.extraLayouts} card={p.card} views={p.views} height={p.height}
      {...(p.exportName === false ? {} : { exportName: p.exportName ?? p.id, exportRow: (r: T) => Object.fromEntries(cols.filter(c => c.value).map(c => [c.label, written(c, c.value!(r))])) })} />
  );
}
