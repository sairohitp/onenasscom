import { EMAIL_RE, HttpError } from './util';

export const FIELD_TYPES = ['text', 'longtext', 'number', 'date', 'select', 'multiselect', 'email', 'phone', 'url', 'user', 'link', 'checkbox'] as const;
export type FieldType = typeof FIELD_TYPES[number];
export interface Field { id: string; key: string; label: string; type: FieldType; options: any; required: number; public?: number }

const MAX_TEXT = 10_000;

/** Turns any input (form or spreadsheet cell) into the stored form for a field, or throws a readable error. */
export function coerce(f: Field, v: unknown): unknown {
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return null;
  const s = () => String(v).trim().slice(0, MAX_TEXT);
  switch (f.type) {
    case 'text': case 'longtext': case 'phone': return s() || null;
    case 'number': {
      const n = typeof v === 'number' ? v : Number(String(v).replace(/[, ]/g, ''));
      if (!Number.isFinite(n)) throw new HttpError(400, `${f.label}: "${s()}" is not a number`);
      return n;
    }
    case 'date': {
      const d = v instanceof Date ? v : new Date(typeof v === 'number' && v < 100000 ? Date.UTC(1899, 11, 30) + v * 864e5 : String(v));
      if (isNaN(d.getTime())) throw new HttpError(400, `${f.label}: "${s()}" is not a date`);
      return d.toISOString().slice(0, 10);
    }
    case 'email': {
      const e = s().toLowerCase();
      if (!EMAIL_RE.test(e)) throw new HttpError(400, `${f.label}: "${e}" is not an email address`);
      return e;
    }
    case 'url': {
      let u = s();
      if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
      try { const p = new URL(u); if (!/^https?:$/.test(p.protocol)) throw 0; return p.toString(); }
      catch { throw new HttpError(400, `${f.label}: "${s()}" is not a web address`); }
    }
    case 'checkbox': return v === true || /^(true|yes|y|1)$/i.test(s());
    case 'select': return matchOption(f, s());
    case 'multiselect': return [...new Set((Array.isArray(v) ? v : String(v).split(/[,;\n]/)).map(x => matchOption(f, String(x).trim())).filter(Boolean))];
    case 'user': return s();
    case 'link': {
      const ids = (Array.isArray(v) ? v : [v]).map(String).filter(x => /^[0-9a-f-]{36}$/.test(x));
      return f.options?.multiple ? [...new Set(ids)] : ids.slice(0, 1);
    }
  }
}

/** Case-insensitive match against the field's options; unknown values are kept so imports never lose data. */
function matchOption(f: Field, v: string) {
  if (!v) return null;
  const hit = (f.options?.choices || []).find((c: string) => c.toLowerCase() === v.toLowerCase());
  return hit ?? v.slice(0, 200);
}

/** Validates a partial data object against the space's fields. Unknown keys are dropped. */
export function cleanData(fields: Field[], input: Record<string, unknown>, opts: { publicOnly?: boolean; requireAll?: boolean } = {}) {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (opts.publicOnly && !f.public) continue;
    if (!(f.key in input)) { if (opts.requireAll && f.required) throw new HttpError(400, `${f.label} is required`); continue; }
    const v = coerce(f, input[f.key]);
    if (f.required && (v === null || (Array.isArray(v) && !v.length)) && opts.requireAll) throw new HttpError(400, `${f.label} is required`);
    out[f.key] = v;
  }
  if (JSON.stringify(out).length > 64_000) throw new HttpError(413, 'This record is too large');
  return out;
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'field';
