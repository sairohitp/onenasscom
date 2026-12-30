// CSV in and out. Export guards against formula injection (docs/ENGINEERING.md S4, OWASP CSV Injection).

/** A cell that starts with = + - @ tab or CR is run as a formula by Excel; prefix it with an apostrophe. */
export const safeCell = (v: unknown) => {
  const s = v == null ? '' : Array.isArray(v) ? v.join('; ') : String(v);
  const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
};
export const toCsv = (rows: unknown[][]) => '\ufeff' + rows.map(r => r.map(safeCell).join(',')).join('\r\n');
export function download(name: string, text: string, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** RFC 4180: quoted cells may hold commas, doubled quotes and line breaks. */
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
  return rows.filter(r => r.some(c => c.trim()));
}

/** First sheet of a .csv or .xlsx file as objects keyed by its header row. Legacy .xls is not readable in the browser. */
export async function readSheet(f: File): Promise<{ columns: string[]; rows: Record<string, string>[] }> {
  let data: unknown[][];
  if (/\.csv$/i.test(f.name)) data = parseCsv(await f.text());
  else if (/\.xlsx$/i.test(f.name)) {
    const { default: readExcel } = await import('read-excel-file/universal-single-thread');
    data = ((await readExcel(await f.arrayBuffer())) as { data: unknown[][] }[])[0]?.data ?? [];
  } else throw new Error('Use a .csv or .xlsx file. Save .xls files as .xlsx first.');
  const columns = (data[0] || []).map(h => String(h ?? '').trim()).filter(Boolean);
  const rows = data.slice(1).filter(r => r.some(c => String(c ?? '').trim()))
    .map(r => Object.fromEntries(columns.map((c, i) => [c, String(r[i] ?? '').trim()])));
  return { columns, rows };
}

/** Writes rows as an .xlsx workbook (NFR-11); the first row is the header. Numbers stay numbers, everything else is text. */
export async function downloadXlsx(name: string, rows: unknown[][]) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const data = rows.map((r, i) => r.map(v => v == null || v === '' ? null : i > 0 && typeof v === 'number' ? { type: Number, value: v } : { type: String, value: String(v), ...(i === 0 ? { fontWeight: 'bold' as const } : {}) }));
  await writeXlsxFile(data as any, { sheet: 'Export' }, { worker: false }).toFile(name);
}

/** The same workbook as downloadXlsx, as a Blob, for exports stored in the background. */
export async function xlsxBlob(rows: unknown[][]) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const data = rows.map((r, i) => r.map(v => v == null || v === '' ? null : i > 0 && typeof v === 'number' ? { type: Number, value: v } : { type: String, value: String(v), ...(i === 0 ? { fontWeight: 'bold' as const } : {}) }));
  return writeXlsxFile(data as any, { sheet: 'Export' }, { worker: false }).toBlob();
}
