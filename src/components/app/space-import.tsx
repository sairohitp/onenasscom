import { useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, FileSpreadsheet, FileUp, X } from 'lucide-react';
import { post } from '@/lib/api';
import { fail, useApp, type Space } from '@/lib/app';
import { parseCsv } from '@/lib/csv';
import { num, plural } from '@/lib/format';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Attachment, AttachmentAction, AttachmentActions, AttachmentContent, AttachmentDescription, AttachmentMedia, AttachmentTitle } from '@/components/ui/attachment';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '@/components/ui/native-select';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Trace, TraceDescription, TraceIcon, TraceLine, TraceTitle } from '@/components/ui/trace';
import type { Meta } from '@/components/app/space-view';

type Sheet = { sheet: string; data: unknown[][] };
type Row = { row: number; title?: string; stage?: string; owner?: string; due?: string; data: Record<string, unknown> };
type Step = { title: string; detail?: string; status?: 'running' | 'error' };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const BATCH = 200;

/** Best guess of where a column goes, from its heading. */
function guess(header: string, meta: Meta, titleLabel: string): string {
  const h = norm(header), base = h.replace(/\d+$/, '');
  if (!h) return '';
  if (h === norm(titleLabel) || h === 'title' || h === 'name') return '__title';
  if (['status', 'stage', 'outcome', 'currentstatus', 'round'].includes(h)) return '__stage';
  if (['owner', 'assignedto'].includes(h)) return '__owner';
  if (['duedate', 'followupdate', 'due'].includes(h)) return '__due';
  for (const f of meta.fields) {
    const l = norm(f.label), single = l.replace(/s$/, '');
    if (h === l || h === norm(f.key) || base === l || base === single || base.replace(/name$/, '') === single) return f.key;
  }
  return '';
}
const cell = (v: unknown) => v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'string' ? (['#REF!', '#N/A'].includes(v.trim()) ? '' : v.trim()) : v ?? '';

/**
 * Import from Excel or CSV (docs/DESIGN.md 5.4): the file is read in the browser, columns are matched to fields with guesses
 * filled in, then rows go up in batches of 200 with progress and a step-by-step trace of what happened.
 */
export function ImportPanel({ space, meta, onClose }: { space: Space; meta: Meta; onClose: () => void }) {
  const { reload } = useApp();
  const titleLabel: string = space.settings.titleLabel || 'Title';
  const [file, setFile] = useState<File | null>(null);
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [headerRow, setHeaderRow] = useState(1);
  const [map, setMap] = useState<string[]>([]);
  const dupMode = space.kind === 'directory' || space.kind === 'crm' ? 'title' : 'exact';
  const [opts, setOpts] = useState({ createMissingLinks: true, skipDuplicates: dupMode as string | false, createMissingStages: false });
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [result, setResult] = useState<{ created: number; skipped: number; createdLinks: number; errors: { row: number; message: string }[] } | null>(null);

  const sheet = sheets?.[sheetIdx];
  const headers = useMemo(() => (sheet?.data[headerRow - 1] || []).map(h => String(h ?? '').trim()), [sheet, headerRow]);
  const body = useMemo(() => (sheet?.data.slice(headerRow) || []).filter(r => r.some(c => cell(c) !== '')), [sheet, headerRow]);
  const setGuesses = (hs: string[]) => setMap(hs.map(h => guess(h, meta, titleLabel)));

  const read = async (f: File) => {
    setResult(null); setSteps([]); setFile(f);
    try {
      let s: Sheet[];
      if (/\.csv$/i.test(f.name)) s = [{ sheet: f.name, data: parseCsv(await f.text()) }];
      else {
        const { default: readExcel } = await import('read-excel-file/universal-single-thread');
        s = (await readExcel(await f.arrayBuffer())) as Sheet[];
      }
      setSheets(s); setSheetIdx(0); setHeaderRow(1);
      setGuesses((s[0]?.data[0] || []).map(h => String(h ?? '').trim()));
    } catch (e) { setFile(null); fail(new Error(`Could not read this file: ${(e as Error).message}`)); }
  };

  const rows = useMemo<Row[]>(() => body.map((r, n) => {
    const out: Row = { row: n + headerRow + 1, data: {} };
    map.forEach((target, c) => {
      const v = cell(r[c]);
      if (!target || v === '') return;
      if (target === '__title') out.title = String(v); else if (target === '__stage') out.stage = String(v);
      else if (target === '__owner') out.owner = String(v); else if (target === '__due') out.due = String(v);
      else {
        const f = meta.fields.find(x => x.key === target);
        // Several columns can feed one list ("Startup 1" to "Startup 37" into Startups).
        out.data[target] = f && (f.type === 'link' || f.type === 'multiselect') ? [...((out.data[target] as unknown[]) || []), v] : v;
      }
    });
    return out;
  }), [body, map, meta, headerRow]);

  const unknownStages = useMemo(() => {
    if (!map.includes('__stage')) return [];
    const known = new Set(meta.stages.map(s => s.name.toLowerCase())), c = new Map<string, number>();
    rows.forEach(r => r.stage && !known.has(r.stage.toLowerCase()) && c.set(r.stage, (c.get(r.stage) || 0) + 1));
    return [...c.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows, meta, map]);
  const hasTitle = map.includes('__title') || (space.settings.titleFrom || []).some((k: string) => map.includes(k));

  const run = async () => {
    const total = rows.length, agg = { created: 0, skipped: 0, createdLinks: 0, errors: [] as { row: number; message: string }[] };
    const log: Step[] = [{ title: `Read ${file?.name}`, detail: `${plural(total, 'row')} from ${sheet?.sheet}` }, { title: `Matched ${plural(map.filter(Boolean).length, 'column')}` }];
    setSteps([...log]); setProgress({ done: 0, total });
    for (let i = 0; i < total; i += BATCH) {
      const label = `Rows ${num(i + 1)} to ${num(Math.min(i + BATCH, total))}`;
      setSteps([...log, { title: label, status: 'running' }]);
      try {
        const r = await post(`/api/spaces/${space.id}/import`, { rows: rows.slice(i, i + BATCH), options: opts });
        agg.created += r.created; agg.skipped += r.skipped; agg.createdLinks += r.createdLinks; agg.errors.push(...r.errors);
        log.push({ title: label, detail: `${num(r.created)} added${r.skipped ? `, ${num(r.skipped)} skipped` : ''}${r.errors.length ? `, ${num(r.errors.length)} not imported` : ''}`, status: r.errors.length ? 'error' : undefined });
      } catch (e) {
        log.push({ title: label, detail: (e as Error).message, status: 'error' });
        setSteps([...log]); fail(e); break;
      }
      setSteps([...log]); setProgress({ done: Math.min(i + BATCH, total), total });
    }
    setProgress(null); setResult(agg); reload();
  };

  const targets: [string, string][] = meta.fields.map(f => [f.key, f.label]);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onClose}><ArrowLeft /> {space.name}</Button>
        <h1 className="text-xl font-semibold">Import records</h1>
      </div>

      {result ? (
        <Card className="max-w-3xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><CheckCircle2 className="size-5" /> Import finished</CardTitle>
            <CardDescription>{plural(result.created, 'record')} added{result.skipped ? `, ${plural(result.skipped, 'duplicate')} skipped` : ''}{result.createdLinks ? `, ${plural(result.createdLinks, 'organisation')} created in the directory` : ''}.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Steps steps={steps} />
            {result.errors.length > 0 && (
              <Alert variant="destructive"><AlertCircle />
                <AlertTitle>{plural(result.errors.length, 'row')} not imported</AlertTitle>
                <AlertDescription><ul className="list-disc ps-4">{result.errors.slice(0, 30).map(e => <li key={e.row}>Row {e.row}: {e.message}</li>)}</ul>{result.errors.length > 30 && <p>And {num(result.errors.length - 30)} more.</p>}</AlertDescription>
              </Alert>
            )}
            <div className="flex gap-2"><Button onClick={onClose}>Open {space.name}</Button><Button variant="outline" onClick={() => { setResult(null); setSheets(null); setFile(null); }}>Import another file</Button></div>
          </CardContent>
        </Card>
      ) : !sheets ? (
        <label className="flex max-w-3xl cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed p-10 text-center hover:bg-muted/40 focus-within:ring-2 focus-within:ring-ring/50">
          <FileUp className="size-7 text-muted-foreground" />
          <span className="font-medium">Choose an Excel (.xlsx) or CSV file</span>
          <span className="max-w-md text-sm text-muted-foreground">The first row should hold the column names. The file is read on this device; only the rows you import are sent.</span>
          <input type="file" accept=".xlsx,.csv" className="sr-only" onChange={e => e.currentTarget.files?.[0] && read(e.currentTarget.files[0])} />
        </label>
      ) : (
        <div className="flex max-w-5xl flex-col gap-6">
          <div className="flex flex-wrap items-end gap-4">
            {file && (
              <Attachment>
                <AttachmentMedia><FileSpreadsheet /></AttachmentMedia>
                <AttachmentContent><AttachmentTitle>{file.name}</AttachmentTitle><AttachmentDescription>{plural(body.length, 'row')} with data</AttachmentDescription></AttachmentContent>
                <AttachmentActions><AttachmentAction size="icon-xs" aria-label="Choose another file" onClick={() => { setSheets(null); setFile(null); }}><X /></AttachmentAction></AttachmentActions>
              </Attachment>
            )}
            {sheets.length > 1 && (
              <Field className="w-56">
                <FieldLabel htmlFor="imp-sheet">Sheet</FieldLabel>
                <Select value={String(sheetIdx)} onValueChange={v => { setSheetIdx(+v); setGuesses((sheets[+v]?.data[headerRow - 1] || []).map(h => String(h ?? '').trim())); }}>
                  <SelectTrigger id="imp-sheet" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{sheets.map((s, i) => <SelectItem key={i} value={String(i)}>{s.sheet} ({num(s.data.length)} rows)</SelectItem>)}</SelectContent>
                </Select>
              </Field>
            )}
            <Field className="w-40">
              <FieldLabel htmlFor="imp-head">Column names in row</FieldLabel>
              <Input id="imp-head" type="number" min={1} max={20} value={headerRow} onChange={e => { const n = Math.max(1, +e.target.value || 1); setHeaderRow(n); setGuesses((sheet?.data[n - 1] || []).map(h => String(h ?? '').trim())); }} />
            </Field>
          </div>

          <section className="space-y-2" aria-labelledby="imp-map">
            <h2 id="imp-map" className="text-base font-semibold">Match columns to fields</h2>
            <p className="text-sm text-muted-foreground">Guesses are filled in. Several columns can feed one list field.</p>
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader><TableRow><TableHead className="w-1/3">Column in your file</TableHead><TableHead className="w-1/3">Example</TableHead><TableHead>Goes into</TableHead></TableRow></TableHeader>
                <TableBody>{headers.map((h, c) => (
                  <TableRow key={c}>
                    <TableCell className="font-medium">{h || <span className="text-muted-foreground">Column {c + 1}</span>}</TableCell>
                    <TableCell className="max-w-64 truncate text-muted-foreground">{String(cell(body[0]?.[c]) ?? '').slice(0, 80)}</TableCell>
                    <TableCell>
                      {/* Native select: dozens of these in one table stay fast and work with the keyboard as people expect. */}
                      <NativeSelect size="sm" aria-label={`Destination for ${h || `column ${c + 1}`}`} value={map[c] || ''} onChange={e => setMap(map.map((x, i) => i === c ? e.target.value : x))}>
                        <NativeSelectOption value="">Skip this column</NativeSelectOption>
                        <NativeSelectOptGroup label="Record">
                          <NativeSelectOption value="__title">{titleLabel} (title)</NativeSelectOption>
                          {!space.settings.hideStages && <NativeSelectOption value="__stage">Stage</NativeSelectOption>}
                          {space.kind === 'tracker' && <><NativeSelectOption value="__owner">Owner (email or name)</NativeSelectOption><NativeSelectOption value="__due">Follow-up date</NativeSelectOption></>}
                        </NativeSelectOptGroup>
                        <NativeSelectOptGroup label="Fields">{targets.map(([k, l]) => <NativeSelectOption key={k} value={k}>{l}</NativeSelectOption>)}</NativeSelectOptGroup>
                      </NativeSelect>
                    </TableCell>
                  </TableRow>
                ))}</TableBody>
              </Table>
            </div>
          </section>

          <FieldGroup className="gap-3">
            <h2 className="text-base font-semibold">Options</h2>
            <Field orientation="horizontal">
              <Checkbox id="o-dup" checked={!!opts.skipDuplicates} onCheckedChange={v => setOpts({ ...opts, skipDuplicates: v ? dupMode : false })} />
              <FieldLabel htmlFor="o-dup" className="font-normal">{dupMode === 'title' ? `Skip rows whose ${titleLabel.toLowerCase()} already exists here` : 'Skip rows that exactly match a record already here'}</FieldLabel>
            </Field>
            <Field orientation="horizontal">
              <Checkbox id="o-links" checked={opts.createMissingLinks} onCheckedChange={v => setOpts({ ...opts, createMissingLinks: !!v })} />
              <FieldLabel htmlFor="o-links" className="font-normal">Add organisations that are not in the directory yet</FieldLabel>
            </Field>
            {unknownStages.length > 0 && (
              <Alert>
                <AlertCircle />
                <AlertTitle>{plural(unknownStages.reduce((a, x) => a + x[1], 0), 'row')} use a status that is not a stage here</AlertTitle>
                <AlertDescription className="space-y-2">
                  <p>{unknownStages.slice(0, 12).map(([v, n]) => `${v} (${n})`).join(', ')}{unknownStages.length > 12 ? ` and ${unknownStages.length - 12} more` : ''}. They go to "{meta.stages[0]?.name}" unless stages are created for them.</p>
                  <Field orientation="horizontal">
                    <Checkbox id="o-stages" checked={opts.createMissingStages} onCheckedChange={v => setOpts({ ...opts, createMissingStages: !!v })} />
                    <FieldLabel htmlFor="o-stages" className="font-normal">Create a stage for each (up to 20 per batch)</FieldLabel>
                  </Field>
                </AlertDescription>
              </Alert>
            )}
            {!hasTitle && <FieldDescription className="text-destructive">Choose the column that holds the {titleLabel.toLowerCase()}.</FieldDescription>}
          </FieldGroup>

          {steps.length > 0 && <Steps steps={steps} />}
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-muted-foreground">{plural(rows.length, 'row')} ready</span>
            {progress && <Progress className="w-48" value={(progress.done / Math.max(progress.total, 1)) * 100} aria-label="Import progress" />}
            <Button className="ms-auto" disabled={!hasTitle || !!progress || !rows.length} onClick={run}>{progress ? `Importing ${num(progress.done)} of ${num(progress.total)}` : `Import ${plural(rows.length, 'row')}`}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** What the import did, step by step (Trace): batches in progress shimmer, failed ones show in red. */
function Steps({ steps }: { steps: Step[] }) {
  return (
    <Trace aria-label="Import steps" className="gap-1 rounded-lg border p-3 text-sm">
      {steps.map((s, i) => (
        <div key={i}>
          <TraceLine status={s.status}>
            <TraceIcon>{s.status === 'error' ? <AlertCircle className="size-3.5" /> : <CheckCircle2 className="size-3.5" />}</TraceIcon>
            <TraceTitle>{s.title}</TraceTitle>
            {s.detail && <TraceDescription>{s.detail}</TraceDescription>}
          </TraceLine>
        </div>
      ))}
    </Trace>
  );
}
