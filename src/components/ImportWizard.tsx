import { useEffect, useMemo, useState } from 'preact/hooks';
import { api, post } from '../api';
import { FileUp, SpaceIcon } from '../icons';
import { fail, Field, linkClick, plural, Space, Stage } from '../lib';
import { useApp } from '../main';

type Sheet = { sheet: string; data: unknown[][] };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const BATCH = 200;

/** Small RFC 4180 CSV reader: quoted cells, escaped quotes, CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function guess(header: string, fields: Field[], titleLabel: string): string {
  const h = norm(header), base = h.replace(/\d+$/, '');
  if (!h) return '';
  if (h === norm(titleLabel) || h === 'title' || h === 'unique' + norm(titleLabel)) return '__title';
  if (['status', 'stage', 'outcome', 'collaborationstatus', 'currentstatus'].includes(h)) return '__stage';
  if (['owner', 'assignedto'].includes(h)) return '__owner';
  if (['duedate', 'followupdate', 'due'].includes(h)) return '__due';
  for (const f of fields) {
    const l = norm(f.label), single = l.replace(/s$/, '');
    if (h === l || h === norm(f.key) || base === l || base === single || base.replace(/name$/, '') === single) return f.key;
  }
  return '';
}

function cellValue(v: unknown) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'string') { const t = v.trim(); return t === '#REF!' || t === '#N/A' ? '' : t; }
  return v ?? '';
}

export function ImportWizard({ space }: { space: Space }) {
  const { reload } = useApp();
  const [meta, setMeta] = useState<{ fields: Field[]; stages: Stage[] } | null>(null);
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [headerRow, setHeaderRow] = useState(1);
  const [map, setMap] = useState<string[]>([]);
  const dupMode = space.kind === 'directory' || space.kind === 'crm' ? 'title' : 'exact';
  const [opts, setOpts] = useState<{ createMissingLinks: boolean; skipDuplicates: string | false; createMissingStages: boolean }>({ createMissingLinks: true, skipDuplicates: dupMode, createMissingStages: false });
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ created: number; skipped: number; createdLinks: number; errors: { row: number; message: string }[] } | null>(null);
  const titleLabel = space.settings.titleLabel || 'Title';

  useEffect(() => { api(`/api/spaces/${space.id}?archived=1`).then(r => setMeta({ fields: r.fields, stages: r.stages })).catch(fail); }, []);

  const sheet = sheets?.[sheetIdx];
  const headers = useMemo(() => (sheet?.data[headerRow - 1] || []).map(h => String(h ?? '').trim()), [sheet, headerRow]);
  const body = useMemo(() => (sheet?.data.slice(headerRow) || []).filter(r => r.some(c => cellValue(c) !== '')), [sheet, headerRow]);
  useEffect(() => { if (meta) setMap(headers.map(h => guess(h, meta.fields, titleLabel))); }, [headers, meta]);

  const read = async (file: File) => {
    setResult(null);
    try {
      if (/\.csv$/i.test(file.name)) setSheets([{ sheet: file.name, data: parseCsv(await file.text()) }]);
      else {
        const { default: readExcel } = await import('read-excel-file/universal-single-thread');
        setSheets((await readExcel(await file.arrayBuffer())) as Sheet[]);
      }
      setSheetIdx(0); setHeaderRow(1);
    } catch (e) { fail(new Error(`Could not read this file: ${(e as Error).message}`)); }
  };

  const rows = useMemo(() => body.map((r, n) => {
    const out: any = { row: n + headerRow + 1, data: {} };
    map.forEach((target, c) => {
      const v = cellValue(r[c]);
      if (!target || v === '') return;
      if (target === '__title') out.title = v; else if (target === '__stage') out.stage = v; else if (target === '__owner') out.owner = v; else if (target === '__due') out.due = v;
      else {
        const f = meta!.fields.find(x => x.key === target);
        if (f && (f.type === 'link' || f.type === 'multiselect')) out.data[target] = [...(out.data[target] || []), v];   // several columns can feed one list
        else out.data[target] = v;
      }
    });
    return out;
  }), [body, map, meta]);

  const unknownStages = useMemo(() => {
    if (!meta || !map.includes('__stage')) return [];
    const known = new Set(meta.stages.map(s => s.name.toLowerCase()));
    const c = new Map<string, number>();
    rows.forEach(r => r.stage && !known.has(String(r.stage).toLowerCase()) && c.set(String(r.stage), (c.get(String(r.stage)) || 0) + 1));
    return [...c.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows, meta]);

  const hasTitle = map.includes('__title') || (space.settings.titleFrom || []).some((k: string) => map.includes(k));

  const run = async () => {
    const total = rows.length, agg = { created: 0, skipped: 0, createdLinks: 0, errors: [] as any[] };
    setProgress({ done: 0, total });
    try {
      for (let i = 0; i < total; i += BATCH) {
        const r = await post(`/api/spaces/${space.id}/import`, { rows: rows.slice(i, i + BATCH), options: opts });
        agg.created += r.created; agg.skipped += r.skipped; agg.createdLinks += r.createdLinks; agg.errors.push(...r.errors);
        setProgress({ done: Math.min(i + BATCH, total), total });
      }
    } catch (e) { fail(e); }
    setProgress(null); setResult(agg); reload();
  };

  if (!meta) return <div class="skeleton-rows pad"><i /><i /><i /></div>;
  const targets = [['', 'Skip this column'], ['__title', `${titleLabel} (title)`], ['__stage', 'Stage'], ['__owner', 'Owner (email or name)'], ['__due', 'Due date'], ...meta.fields.map(f => [f.key, f.label])];

  return (
    <div class="settings-page">
      <header class="bar-head"><div class="crumb big"><SpaceIcon icon={space.icon} color={space.color} size={15} />
        <a href={`/s/${space.id}`} onClick={e => linkClick(e, `/s/${space.id}`)}><h1>{space.name}</h1></a><span class="muted">/ Import</span></div></header>
      <div class="settings-body form wide">
        {result ? (
          <section class="panel">
            <h2>Import finished</h2>
            <p>{plural(result.created, 'record')} added{result.skipped ? `, ${plural(result.skipped, 'duplicate')} skipped` : ''}{result.createdLinks ? `, ${plural(result.createdLinks, 'linked record')} created in other spaces` : ''}.</p>
            {result.errors.length > 0 && <><h3>{plural(result.errors.length, 'row')} not imported</h3>
              <ul class="small">{result.errors.slice(0, 50).map(e => <li key={e.row}>Row {e.row}: {e.message}</li>)}</ul></>}
            <div class="row-actions"><a class="btn primary" href={`/s/${space.id}`} onClick={e => linkClick(e, `/s/${space.id}`)}>Open {space.name}</a><button class="btn" onClick={() => { setResult(null); setSheets(null); }}>Import another file</button></div>
          </section>
        ) : !sheets ? (
          <label class="dropzone">
            <FileUp size={28} />
            <b>Choose an Excel (.xlsx) or CSV file</b>
            <span class="muted small">The first row should hold the column names. The file is read in your browser; only the rows you import are sent.</span>
            <input type="file" accept=".xlsx,.csv" onChange={e => e.currentTarget.files?.[0] && read(e.currentTarget.files[0])} />
          </label>
        ) : <>
          <div class="inline-row">
            {sheets.length > 1 && <label class="field"><span>Sheet</span><select value={sheetIdx} onChange={e => setSheetIdx(+e.currentTarget.value)}>{sheets.map((s, i) => <option key={i} value={i}>{s.sheet} ({s.data.length} rows)</option>)}</select></label>}
            <label class="field"><span>Column names are in row</span><input type="number" class="narrow" min={1} max={20} value={headerRow} onInput={e => setHeaderRow(Math.max(1, +e.currentTarget.value || 1))} /></label>
            <span class="grow" /><button class="btn ghost" onClick={() => setSheets(null)}>Choose another file</button>
          </div>

          <h3>Match columns to fields</h3>
          <p class="muted small">Guesses are filled in. Several columns can feed one list field, for example "Startup Name 1" to "Startup Name 37" into Startups.</p>
          <table class="table compact">
            <thead><tr><th>Column in your file</th><th>Example</th><th>Goes into</th></tr></thead>
            <tbody>{headers.map((h, c) => (
              <tr key={c}><td>{h || <span class="muted">Column {c + 1}</span>}</td><td class="muted small truncate-cell">{String(cellValue(body[0]?.[c]) ?? '').slice(0, 60)}</td>
                <td><select aria-label={`Destination for ${h}`} value={map[c] || ''} onChange={e => setMap(map.map((x, i) => i === c ? e.currentTarget.value : x))}>{targets.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td></tr>
            ))}</tbody>
          </table>

          <h3>Options</h3>
          <label class="check-row"><input type="checkbox" checked={!!opts.skipDuplicates} onChange={e => setOpts({ ...opts, skipDuplicates: e.currentTarget.checked && dupMode })} /> {dupMode === 'title' ? `Skip rows whose ${titleLabel.toLowerCase()} already exists in ${space.name}` : `Skip rows that exactly match a record already in ${space.name}`}</label>
          <label class="check-row"><input type="checkbox" checked={opts.createMissingLinks} onChange={e => setOpts({ ...opts, createMissingLinks: e.currentTarget.checked })} /> When a linked name (a startup or corporate) is not found, create it in its space</label>
          {unknownStages.length > 0 && <div class="notice">
            <b>{plural(unknownStages.reduce((a, x) => a + x[1], 0), 'row')} use a status that is not a stage here</b>
            <p class="small">{unknownStages.slice(0, 12).map(([v, n]) => `${v} (${n})`).join(', ')}{unknownStages.length > 12 ? ` and ${unknownStages.length - 12} more` : ''}. They will go to "{meta.stages[0]?.name}" unless you create stages for them. Tidy the spelling in the sheet first if some are the same status written differently.</p>
            <label class="check-row"><input type="checkbox" checked={opts.createMissingStages} onChange={e => setOpts({ ...opts, createMissingStages: e.currentTarget.checked })} /> Create a stage for each of these (up to 20 per batch)</label>
          </div>}

          {!hasTitle && <p class="notice">Choose the column that holds the {titleLabel.toLowerCase()}.</p>}
          <div class="row-actions">
            <span class="muted">{plural(rows.length, 'row')} ready</span><span class="grow" />
            {progress && <progress max={progress.total} value={progress.done} aria-label="Import progress" />}
            <button class="btn primary" disabled={!hasTitle || !!progress || !rows.length} onClick={run}>{progress ? `Importing ${progress.done} of ${progress.total}…` : `Import ${plural(rows.length, 'row')}`}</button>
          </div>
        </>}
      </div>
    </div>
  );
}
