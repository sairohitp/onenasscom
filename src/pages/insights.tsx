import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChartColumn, Download, Pin, PinOff, Plus, Printer, Save, Trash2, X } from 'lucide-react';
import { api, del, patch, post, put } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { download, downloadXlsx, toCsv } from '@/lib/csv';
import { ago, num } from '@/lib/format';
import { linkClick, navigate, useLocation } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { MultiChoice } from '@/components/app/fields';
import { ReportChart, ReportTable, type ReportResult, type ReportSpec } from '@/components/app/report-chart';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, NotFound, useConfirm } from '@/components/app/states';

// Insights Studio (feature wave 5): reports on any data source, grouped by up to two fields, saved, shared, pinned to
// Home, exported to Excel or CSV and printed. Routes: /insights, /insights/new, /insights/:id.

type Catalog = { sources: { key: string; label: string; dateLabel: string; dims: { key: string; label: string }[]; measures: { key: string; label: string; unit: string }[] }[]; maxRows: number };
type ReportRow = { id: string; name: string; description: string; spec: ReportSpec; shared: boolean; owner_name: string; mine: boolean; can_edit: boolean; pinned: boolean; updated_at: number };
type Filter = ReportSpec['filters'][number];

const OPS: Record<string, string> = { is: 'is', is_not: 'is not', contains: 'contains', empty: 'is blank', not_empty: 'is not blank' };
const CHARTS: Record<ReportSpec['chart'], string> = { bar: 'Bars', column: 'Columns', line: 'Line', table: 'Table' };
const blank = (source = 'organizations'): ReportSpec => ({ source, dims: [], measure: 'count', filters: [], chart: 'bar', sort: 'value_desc', limit: 25 });

/** Starting points for common questions; each opens in the builder to be changed and saved. */
export const TEMPLATES: { key: string; name: string; spec: ReportSpec }[] = [
  { key: 'startups-sector', name: 'Startups by sector', spec: { ...blank(), dims: ['sector'], filters: [{ field: 'type', op: 'is', value: ['Startup'] }], limit: 15 } },
  { key: 'startups-stage', name: 'Startups by funding stage', spec: { ...blank(), dims: ['stage'], filters: [{ field: 'type', op: 'is', value: ['Startup'] }] } },
  { key: 'orgs-month', name: 'Organizations added each month', spec: { ...blank(), dims: ['added_month'], chart: 'line', sort: 'label', limit: 24 } },
  { key: 'applications-round', name: 'Applications by round in each campaign', spec: { ...blank('applications'), dims: ['campaign', 'stage'], limit: 10 } },
  { key: 'orders-month', name: 'Event order value by month', spec: { ...blank('orders'), dims: ['month'], measure: 'total', chart: 'column', sort: 'label', limit: 24 } },
  { key: 'funding-fund', name: 'Amount awarded by fund', spec: { ...blank('funding'), dims: ['fund'], measure: 'amount', filters: [{ field: 'kind', op: 'is', value: ['recipient'] }] } },
  { key: 'meetings-pipeline', name: 'Mentoring minutes by pipeline', spec: { ...blank('meetings'), dims: ['pipeline'], measure: 'minutes', filters: [{ field: 'status', op: 'is', value: ['completed'] }] } },
  { key: 'tickets-open', name: 'Open tickets by issue type', spec: { ...blank('tickets'), dims: ['issue_type'], filters: [{ field: 'status', op: 'is', value: ['open'] }] } },
];

function useGet<T>(url: string | null) {
  const [d, setD] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => url ? api<T>(url).then(r => { setD(r); setErr(null); }).catch(e => setErr(e.message)) : Promise.resolve();
  useEffect(() => { setD(null); load(); }, [url]);
  return { d, err, load, setD };
}

export default function Insights({ path }: { path: string }) {
  if (path === '/insights') return <Reports />;
  if (path === '/insights/new') return <Builder key="new" />;
  const m = path.match(/^\/insights\/([0-9a-f-]{36})$/);
  return m ? <Builder key={m[1]} id={m[1]} /> : <NotFound />;
}

// ================================================================================================ list

function Reports() {
  useCrumbs([{ label: 'Insights Studio' }]);
  const { d, err, load } = useGet<{ rows: ReportRow[] }>('/api/insights/reports');
  return (
    <Page>
      <PageHeader title="Insights Studio" description="Reports on live records across modules. Group by up to two fields, chart the result, save it for colleagues and pin it to Home."
        actions={<Button onClick={() => navigate('/insights/new')}><Plus /> New report</Button>} />
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">Start from a question</h2>
        <div className="flex flex-wrap gap-2">
          {TEMPLATES.map(t => <Button key={t.key} variant="outline" size="sm" onClick={() => navigate(`/insights/new?template=${t.key}`)}>{t.name}</Button>)}
        </div>
      </section>
      {err ? <LoadError message={err} retry={load} /> : !d ? <div className="flex flex-col gap-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-11" />)}</div> : !d.rows.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><ChartColumn /></EmptyMedia><EmptyTitle>No saved reports yet</EmptyTitle>
          <EmptyDescription>Build one from New report or a question above. Reports you share appear here for every colleague.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader className="bg-muted"><TableRow><TableHead className="w-[40%]">Report</TableHead><TableHead>Owner</TableHead><TableHead>Sharing</TableHead><TableHead>On Home</TableHead><TableHead>Updated</TableHead></TableRow></TableHeader>
            <TableBody>{d.rows.map(r => (
              <TableRow key={r.id} className="cursor-pointer" onClick={() => navigate(`/insights/${r.id}`)}>
                <TableCell className="whitespace-normal"><a href={`/insights/${r.id}`} onClick={e => linkClick(e, `/insights/${r.id}`)} className="font-medium hover:underline">{r.name}</a>
                  {r.description && <p className="line-clamp-1 text-muted-foreground">{r.description}</p>}</TableCell>
                <TableCell>{r.mine ? 'You' : r.owner_name}</TableCell>
                <TableCell className="text-muted-foreground">{r.shared ? 'All staff' : 'Only me'}</TableCell>
                <TableCell className="text-muted-foreground">{r.pinned ? 'Pinned' : ''}</TableCell>
                <TableCell className="tabular-nums text-muted-foreground">{ago(r.updated_at)}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
    </Page>
  );
}

// ================================================================================================ builder and viewer

function Builder({ id }: { id?: string }) {
  const { query } = useLocation();
  const catalog = useGet<Catalog>('/api/insights/catalog');
  const saved = useGet<{ report: ReportRow; result: ReportResult }>(id ? `/api/insights/reports/${id}` : null);
  const template = TEMPLATES.find(t => t.key === query.get('template'));
  // The assistant and ask bars open a report here with its spec in the address.
  const fromLink = useMemo(() => { try { const v = query.get('spec'); return v ? JSON.parse(decodeURIComponent(escape(atob(v.replace(/-/g, '+').replace(/_/g, '/'))))) as ReportSpec : null; } catch { return null; } }, []);
  const [spec, setSpec] = useState<ReportSpec | null>(id ? null : fromLink ?? template?.spec ?? blank());
  const [result, setResult] = useState<ReportResult | null>(null);
  const [runErr, setRunErr] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState<'new' | 'edit' | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const report = saved.d?.report;
  const title = report?.name ?? template?.name ?? 'New report';
  useCrumbs([{ label: 'Insights Studio', to: '/insights' }, { label: title }]);

  useEffect(() => { if (saved.d) { setSpec(saved.d.report.spec); setResult(saved.d.result); } }, [saved.d]);
  const debounced = useDebounced(spec, 500);
  const key = JSON.stringify(debounced);
  const savedKey = report ? JSON.stringify(report.spec) : '';
  useEffect(() => {
    if (!debounced || (report && key === savedKey && result)) return;
    let live = true;
    setRunning(true);
    post<ReportResult>('/api/insights/run', { spec: debounced }).then(r => { if (live) { setResult(r); setRunErr(null); } }).catch(e => { if (live) setRunErr(e.message); }).finally(() => live && setRunning(false));
    return () => { live = false; };
  }, [key]);

  const src = catalog.d?.sources.find(s => s.key === spec?.source);
  const dirty = !!report && !!spec && JSON.stringify(spec) !== savedKey;
  if (catalog.err) return <Page><LoadError message={catalog.err} retry={catalog.load} /></Page>;
  if (saved.err) return <Page><LoadError message={saved.err} retry={saved.load} /></Page>;
  if (!catalog.d || !spec || !src) return <Page><Skeleton className="h-96" /></Page>;
  const set = (p: Partial<ReportSpec>) => setSpec({ ...spec, ...p });
  const dimLabel = (k: string) => src.dims.find(d => d.key === k)?.label ?? k;

  const exportRows = () => result ? [result.columns, ...result.rows] : [];
  const fileName = (title || 'report').replace(/[^\w -]+/g, '').trim() || 'report';
  const togglePin = async () => {
    if (!report) return;
    try {
      if (report.pinned) await del(`/api/insights/reports/${report.id}/pin`); else await put(`/api/insights/reports/${report.id}/pin`, {});
      saved.setD({ ...saved.d!, report: { ...report, pinned: !report.pinned } });
      ok(report.pinned ? 'Unpinned from Home' : 'Pinned to Home');
    } catch (e) { fail(e); }
  };
  const remove = async () => {
    if (!report || !(await confirm({ title: `Delete ${report.name}?`, description: 'The report and its pins on Home are removed for everyone. The records it reads are not changed.', action: 'Delete report', destructive: true }))) return;
    try { await del(`/api/insights/reports/${report.id}`); ok('Report deleted'); navigate('/insights'); } catch (e) { fail(e); }
  };

  return (
    <Page>
      <PageHeader title={title} description={report?.description || 'Choose a source, then group, measure and filter. The preview updates as you go.'}
        actions={<>
          <Button variant="outline" onClick={() => navigate('/insights')}><ArrowLeft /> Reports</Button>
          {report && <Button variant="outline" onClick={togglePin}>{report.pinned ? <><PinOff /> Unpin</> : <><Pin /> Pin to Home</>}</Button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" disabled={!result}><Download /> Export</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => downloadXlsx(`${fileName}.xlsx`, exportRows()).catch(fail)}>Excel (.xlsx)</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => download(`${fileName}.csv`, toCsv(exportRows()))}>CSV</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => window.print()}><Printer /> Print or save as PDF</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {report?.can_edit && <Button variant="outline" size="icon" aria-label="Delete report" onClick={remove}><Trash2 /></Button>}
          {report?.can_edit ? <Button disabled={!dirty} onClick={() => setSaving('edit')}><Save /> Save changes</Button> : <Button onClick={() => setSaving('new')}><Save /> {report ? 'Save a copy' : 'Save report'}</Button>}
        </>}>
        {report && <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Badge variant="outline" className="font-normal">{report.shared ? 'Shared with all staff' : 'Only you'}</Badge>
          <span>{report.mine ? 'Yours' : `By ${report.owner_name}`}</span>
          {report.can_edit && dirty && <span>Unsaved changes. <button className="underline" onClick={() => setSaving('new')}>Save as a new report</button></span>}
        </div>}
      </PageHeader>

      <div className="grid items-start gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
        <Card className="print:hidden">
          <CardContent>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="r-source">Data source</FieldLabel>
                <Select value={spec.source} onValueChange={v => setSpec({ ...blank(v), chart: spec.chart })}>
                  <SelectTrigger id="r-source" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{catalog.d.sources.map(s => <SelectItem key={s.key} value={s.key}>{s.label}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="r-measure">Measure</FieldLabel>
                <Select value={spec.measure} onValueChange={measure => set({ measure })}>
                  <SelectTrigger id="r-measure" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{src.measures.map(m => <SelectItem key={m.key} value={m.key}>{m.label}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              {[0, 1].map(i => (i === 0 || spec.dims.length >= 1) && (
                <Field key={i}>
                  <FieldLabel htmlFor={`r-dim${i}`}>{i === 0 ? 'Group by' : 'Then split by'}</FieldLabel>
                  <Select value={spec.dims[i] ?? '_none'} onValueChange={v => {
                    const dims = [...spec.dims]; if (v === '_none') dims.splice(i); else dims[i] = v;
                    set({ dims: [...new Set(dims)] });
                  }}>
                    <SelectTrigger id={`r-dim${i}`} className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="_none">{i === 0 ? 'Nothing: one total' : 'Nothing'}</SelectItem>
                      {src.dims.filter(d => i === 0 || d.key !== spec.dims[0]).map(d => <SelectItem key={d.key} value={d.key}>{d.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
              ))}
              <FiltersEditor source={spec.source} dims={src.dims} filters={spec.filters} onChange={filters => set({ filters })} />
              <Field>
                <Label>{src.dateLabel}</Label>
                <div className="grid grid-cols-2 gap-2">
                  <Input type="date" aria-label="From" value={spec.from ?? ''} onChange={e => set({ from: e.target.value || undefined })} />
                  <Input type="date" aria-label="To" value={spec.to ?? ''} onChange={e => set({ to: e.target.value || undefined })} />
                </div>
                <FieldDescription>Leave blank for all time.</FieldDescription>
              </Field>
              {spec.dims.length > 0 && <>
                <Field>
                  <Label>Show as</Label>
                  <ToggleGroup type="single" variant="outline" value={spec.chart} onValueChange={v => v && set({ chart: v as ReportSpec['chart'] })} className="w-full">
                    {Object.entries(CHARTS).map(([k, l]) => <ToggleGroupItem key={k} value={k} className="flex-1">{l}</ToggleGroupItem>)}
                  </ToggleGroup>
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field>
                    <FieldLabel htmlFor="r-sort">Order</FieldLabel>
                    <Select value={spec.sort} onValueChange={sort => set({ sort })}>
                      <SelectTrigger id="r-sort" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="value_desc">Largest first</SelectItem><SelectItem value="value_asc">Smallest first</SelectItem><SelectItem value="label">By name</SelectItem></SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="r-limit">Groups shown</FieldLabel>
                    <Input id="r-limit" type="number" min={1} max={100} value={spec.limit} onChange={e => set({ limit: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })} />
                  </Field>
                </div>
              </>}
            </FieldGroup>
          </CardContent>
        </Card>

        <div className="print-sheet flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{title}</CardTitle>
              <CardDescription>
                {src.label}{spec.dims.length ? `, by ${spec.dims.map(dimLabel).join(' and ')}` : ''}{spec.filters.length ? `, ${spec.filters.length === 1 ? 'one filter' : `${spec.filters.length} filters`}` : ''}
                {spec.from || spec.to ? `, ${spec.from ?? 'start'} to ${spec.to ?? 'today'}` : ''}
                {result && <> · {num(result.read)} records read · {running ? 'Updating' : `as of ${new Date(result.computed_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`}</>}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {runErr ? <Alert variant="destructive"><AlertDescription>{runErr}</AlertDescription></Alert>
                : !result ? <Skeleton className="h-64" />
                : <>
                  <ReportChart result={result} spec={spec} />
                  {spec.dims.length > 0 && spec.chart !== 'table' && <ReportTable result={result} />}
                  {spec.dims.length === 2 && spec.chart !== 'table' && <p className="text-xs text-muted-foreground">The chart names the three largest values of {dimLabel(spec.dims[1]).toLowerCase()} and folds the rest into Other; the table lists every one.</p>}
                </>}
            </CardContent>
          </Card>
        </div>
      </div>
      {saving && <SaveDialog mode={saving} report={report} spec={spec} defaultName={template?.name ?? ''} onClose={() => setSaving(null)}
        onSaved={newId => { setSaving(null); if (newId) navigate(`/insights/${newId}`); else saved.load(); }} />}
      {confirmDialog}
    </Page>
  );
}

function FiltersEditor({ source, dims, filters, onChange }: { source: string; dims: { key: string; label: string }[]; filters: Filter[]; onChange: (f: Filter[]) => void }) {
  const setAt = (i: number, f: Filter) => onChange(filters.map((x, j) => j === i ? f : x));
  return (
    <Field>
      <Label>Filters</Label>
      <div className="flex flex-col gap-3">
        {filters.map((f, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-md border p-2">
            <div className="flex gap-2">
              <Select value={f.field} onValueChange={field => setAt(i, { field, op: f.op })}>
                <SelectTrigger className="min-w-0 flex-1" aria-label="Field"><SelectValue /></SelectTrigger>
                <SelectContent>{dims.map(d => <SelectItem key={d.key} value={d.key}>{d.label}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={f.op} onValueChange={op => setAt(i, { field: f.field, op, value: op === 'contains' ? '' : op === 'is' || op === 'is_not' ? [] : undefined })}>
                <SelectTrigger className="w-28" aria-label="Condition"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(OPS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
              </Select>
              <Button variant="ghost" size="icon" aria-label="Remove filter" onClick={() => onChange(filters.filter((_, j) => j !== i))}><X /></Button>
            </div>
            {(f.op === 'is' || f.op === 'is_not') && <FilterValues source={source} field={f.field} value={Array.isArray(f.value) ? f.value : f.value ? [f.value] : []} onChange={value => setAt(i, { ...f, value })} />}
            {f.op === 'contains' && <Input aria-label="Text" value={String(f.value ?? '')} onChange={e => setAt(i, { ...f, value: e.target.value })} placeholder="Text to look for" />}
          </div>
        ))}
        <Button variant="outline" size="sm" className="self-start" disabled={filters.length >= 10} onClick={() => onChange([...filters, { field: dims[0].key, op: 'is', value: [] }])}><Plus /> Add filter</Button>
      </div>
    </Field>
  );
}

function FilterValues({ source, field, value, onChange }: { source: string; field: string; value: string[]; onChange: (v: string[]) => void }) {
  const { d } = useGet<{ values: { value: string; count: number }[] }>(`/api/insights/values?source=${source}&field=${field}`);
  const choices = useMemo(() => d?.values.map(v => v.value) ?? [], [d]);
  return <MultiChoice value={value} choices={choices} onChange={onChange} placeholder={d ? 'Choose values' : 'Loading values'} />;
}

function SaveDialog({ mode, report, spec, defaultName, onClose, onSaved }: { mode: 'new' | 'edit'; report?: ReportRow; spec: ReportSpec; defaultName: string; onClose: () => void; onSaved: (newId?: string) => void }) {
  const editing = mode === 'edit' && report;
  const [name, setName] = useState(editing ? report.name : report ? `${report.name} (copy)` : defaultName);
  const [description, setDescription] = useState(editing ? report.description : report?.description ?? '');
  const [shared, setShared] = useState(editing ? report.shared : false);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      if (editing) { await patch(`/api/insights/reports/${report.id}`, { name, description, spec, shared, updated_at: report.updated_at }); ok('Report saved'); onSaved(); }
      else { const r = await post<{ id: string }>('/api/insights/reports', { name, description, spec, shared }); ok('Report saved'); onSaved(r.id); }
    } catch (e) { fail(e); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={editing ? 'Save changes' : 'Save report'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy || !name.trim()} onClick={save}>Save</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="s-name">Name</FieldLabel><Input id="s-name" value={name} onChange={e => setName(e.target.value)} maxLength={120} autoFocus /></Field>
        <Field><FieldLabel htmlFor="s-desc">What it answers</FieldLabel><Textarea id="s-desc" value={description} onChange={e => setDescription(e.target.value)} maxLength={500} rows={2} /></Field>
        {(!editing || report.mine) && <Field orientation="horizontal">
          <Checkbox id="s-shared" checked={shared} onCheckedChange={v => setShared(!!v)} />
          <FieldLabel htmlFor="s-shared" className="font-normal">Share with all staff</FieldLabel>
        </Field>}
      </FieldGroup>
    </ResponsiveDialog>
  );
}
