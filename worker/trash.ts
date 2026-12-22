// Recycle bin (docs/SRS 17.1 gap 3). Deleting a record first copies it, and every row the delete will remove or clear, into
// `trash` in the same batch (one transaction), so nothing is lost if either half fails. Restore writes it all back the same way.
// The dependents are found from the live schema (foreign keys), so a table added later is covered without changes here.
import { Env, HttpError, now } from './util';

export type Kind = 'item' | 'organization' | 'person';
const TABLE: Record<Kind, string> = { item: 'items', organization: 'organizations', person: 'people' };
export const KEEP_DAYS = 30;
const MAX_PAYLOAD = 1_800_000;   // D1 caps a row at 2 MB

type Row = Record<string, unknown>;
type Fk = { t: string; col: string; ref: string; refcol: string; od: string };
type Col = { t: string; col: string; pk: number; notnull: number };
type Schema = { fks: Fk[]; cols: Map<string, Col[]> };
type Snap = { root: Row; rows: Record<string, Row[]>; cleared: { t: string; col: string; pk: string; keys: unknown[] }[]; trimmed?: boolean };

let cached: Schema | null = null;   // the schema only changes with a deploy, which starts a new isolate
async function schema(env: Env): Promise<Schema> {
  if (cached) return cached;
  const [f, c] = await env.DB.batch<any>([
    env.DB.prepare(`SELECT m.name AS t, f."from" AS col, f."table" AS ref, f."to" AS refcol, f.on_delete AS od FROM sqlite_master m, pragma_foreign_key_list(m.name) f
      WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%'`),
    env.DB.prepare(`SELECT m.name AS t, p.name AS col, p.pk, p."notnull" FROM sqlite_master m, pragma_table_info(m.name) p
      WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%'`),
  ]);
  const cols = new Map<string, Col[]>();
  for (const r of c.results as Col[]) (cols.get(r.t) ?? cols.set(r.t, []).get(r.t)!).push(r);
  return (cached = { fks: f.results as Fk[], cols });
}
const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
const pkOf = (s: Schema, t: string) => (s.cols.get(t) ?? []).filter(c => c.pk > 0).map(c => c.col);

/** Reads everything deleting these records would remove: their rows, cascaded rows (any depth), cleared references, links and history. */
async function capture(env: Env, kind: Kind, ids: string[]): Promise<Map<string, Snap>> {
  const s = await schema(env), table = TABLE[kind], J = JSON.stringify(ids);
  const snaps = new Map<string, Snap>();
  const owner = new Map<string, string>();   // `${table}\u0000${key}` -> root id, to file a nested row under its record
  const { results: roots } = await env.DB.prepare(`SELECT * FROM ${q(table)} WHERE id IN (SELECT value FROM json_each(?))`).bind(J).all<Row>();
  for (const r of roots) { snaps.set(String(r.id), { root: r, rows: {}, cleared: [] }); owner.set(`${table}\u0000id\u0000${r.id}`, String(r.id)); }
  if (!snaps.size) return snaps;

  // Links and history have no foreign keys (triggers remove them), so they are captured by name.
  const [lf, lt, hi] = await env.DB.batch<Row>([
    env.DB.prepare('SELECT * FROM links WHERE from_item IN (SELECT value FROM json_each(?))').bind(J),
    env.DB.prepare('SELECT * FROM links WHERE to_item IN (SELECT value FROM json_each(?))').bind(J),
    env.DB.prepare('SELECT * FROM history WHERE item_id IN (SELECT value FROM json_each(?))').bind(J),
  ]);
  const file = (id: string, t: string, r: Row) => { const sn = snaps.get(id); if (sn) (sn.rows[t] ??= []).push(r); };
  for (const r of lf.results) file(String(r.from_item), 'links', r);
  for (const r of lt.results) if (!snaps.has(String(r.from_item))) file(String(r.to_item), 'links', r);
  for (const r of hi.results) file(String(r.item_id), 'history', r);

  // Walk ON DELETE CASCADE / SET NULL references level by level: one batch per level keeps within D1's per-request query limit.
  let level: { t: string; rows: Row[] }[] = [{ t: table, rows: roots }];
  for (let depth = 0; depth < 4 && level.length; depth++) {
    const asks: { fk: Fk; keys: unknown[] }[] = [];
    for (const { t, rows } of level) for (const fk of s.fks.filter(f => f.ref === t && (f.od === 'CASCADE' || f.od === 'SET NULL'))) {
      const keys = [...new Set(rows.map(r => r[fk.refcol]).filter(v => v != null))];
      if (keys.length) asks.push({ fk, keys });
    }
    if (!asks.length) break;
    const res = await env.DB.batch<Row>(asks.map(({ fk, keys }) =>
      env.DB.prepare(`SELECT * FROM ${q(fk.t)} WHERE ${q(fk.col)} IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(keys))));
    const next: { t: string; rows: Row[] }[] = [];
    asks.forEach(({ fk }, i) => {
      const got = res[i].results;
      for (const r of got) {
        const root = owner.get(`${fk.ref}\u0000${fk.refcol}\u0000${r[fk.col]}`);
        if (!root) continue;
        if (fk.od === 'CASCADE') {
          file(root, fk.t, r);
          for (const c of s.fks.filter(f => f.ref === fk.t)) owner.set(`${fk.t}\u0000${c.refcol}\u0000${r[c.refcol]}`, root);
        } else {
          const pk = pkOf(s, fk.t);
          if (pk.length !== 1 || snaps.has(String(r[pk[0]])) && fk.t === table) continue;   // a self-reference among the deleted needs no clearing
          const sn = snaps.get(root)!;
          let e = sn.cleared.find(x => x.t === fk.t && x.col === fk.col);
          if (!e) sn.cleared.push(e = { t: fk.t, col: fk.col, pk: pk[0], keys: [] });
          e.keys.push(r[pk[0]]);
        }
      }
      if (fk.od === 'CASCADE' && got.length) next.push({ t: fk.t, rows: got });
    });
    level = next;
  }
  return snaps;
}

const titleOf = (kind: Kind, r: Row) => String((kind === 'person' ? r.full_name : kind === 'organization' ? r.name : r.title) ?? '').slice(0, 300);

/**
 * Statements that move these records to the bin. Run them FIRST in the same batch as the delete itself.
 * shortcut: a dependent row added between this read and the delete is removed without a copy; the window is one round trip.
 */
export async function toTrash(env: Env, kind: Kind, ids: string[], userId: string): Promise<D1PreparedStatement[]> {
  const snaps = await capture(env, kind, ids), t = now();
  const out: Row[] = [];
  for (const [id, sn] of snaps) {
    let payload = JSON.stringify(sn);
    if (payload.length > MAX_PAYLOAD) {   // only a record with an enormous activity log: keep the newest history that fits
      const h = (sn.rows.history ?? []).sort((a, b) => Number(b.at) - Number(a.at));
      while (h.length && payload.length > MAX_PAYLOAD) { h.splice(Math.floor(h.length / 2)); sn.rows.history = h; sn.trimmed = true; payload = JSON.stringify(sn); }
      if (payload.length > MAX_PAYLOAD) throw new HttpError(413, 'This record is too large to move to the recycle bin, so it was not deleted.');
    }
    out.push({ id, kind, space_id: kind === 'item' ? sn.root.space_id : null, title: titleOf(kind, sn.root), deleted_by: userId, deleted_at: t, payload });
  }
  return [
    env.DB.prepare('DELETE FROM trash WHERE deleted_at < ?').bind(t - KEEP_DAYS * 86_400_000),
    ...chunk(out).map(c => env.DB.prepare(`INSERT OR REPLACE INTO trash (id, kind, space_id, title, deleted_by, deleted_at, payload)
      SELECT json_extract(value,'$.id'), json_extract(value,'$.kind'), json_extract(value,'$.space_id'), json_extract(value,'$.title'),
             json_extract(value,'$.deleted_by'), json_extract(value,'$.deleted_at'), json_extract(value,'$.payload') FROM json_each(?)`).bind(JSON.stringify(c))),
  ];
}

/** Rows into JSON parameters of at most ~900 KB each (a bound value may be up to 2 MB). */
function chunk<T>(rows: T[]): T[][] {
  const out: T[][] = [];
  let cur: T[] = [], size = 0;
  for (const r of rows) {
    const n = JSON.stringify(r).length;
    if (cur.length && size + n > 900_000) { out.push(cur); cur = []; size = 0; }
    cur.push(r); size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Puts a binned record back, with everything that went with it. References to rows that no longer exist are cleared or dropped. */
export async function restore(env: Env, id: string, fix?: (root: Row) => Promise<void>) {
  const bin = await env.DB.prepare('SELECT * FROM trash WHERE id = ?').bind(id).first<any>();
  if (!bin) throw new HttpError(404, 'This record is no longer in the recycle bin');
  const kind = bin.kind as Kind, table = TABLE[kind], s = await schema(env);
  const sn = JSON.parse(bin.payload) as Snap;
  if (await env.DB.prepare(`SELECT 1 FROM ${q(table)} WHERE id = ?`).bind(id).first()) throw new HttpError(409, 'A record with this id already exists');
  await fix?.(sn.root);

  const plan: { t: string; rows: Row[] }[] = [{ t: table, rows: [sn.root] }, ...Object.entries(sn.rows).filter(([t]) => t !== 'links' && t !== 'history').map(([t, rows]) => ({ t, rows }))];
  // Which referenced rows exist: the ones being restored, plus a lookup per referenced table.
  const coming = new Set<string>();
  for (const { t, rows } of plan) for (const r of rows) for (const c of s.cols.get(t) ?? []) coming.add(`${t}\u0000${c.col}\u0000${r[c.col]}`);
  const asks: { ref: string; refcol: string; keys: unknown[] }[] = [];
  for (const { t, rows } of plan) for (const fk of s.fks.filter(f => f.t === t)) {
    const keys = [...new Set(rows.map(r => r[fk.col]).filter(v => v != null && !coming.has(`${fk.ref}\u0000${fk.refcol}\u0000${v}`)))];
    if (keys.length) asks.push({ ref: fk.ref, refcol: fk.refcol, keys });
  }
  const linkEnds = [...new Set((sn.rows.links ?? []).flatMap(l => [l.from_item, l.to_item]).filter(v => v !== id))];
  const res = await env.DB.batch<{ v: unknown }>([
    ...asks.map(a => env.DB.prepare(`SELECT ${q(a.refcol)} AS v FROM ${q(a.ref)} WHERE ${q(a.refcol)} IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(a.keys))),
    env.DB.prepare(`SELECT id AS v FROM items WHERE id IN (SELECT value FROM json_each(?1)) UNION SELECT id FROM organizations WHERE id IN (SELECT value FROM json_each(?1))
      UNION SELECT id FROM people WHERE id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(linkEnds)),
  ]);
  const exists = new Set(coming);
  asks.forEach((a, i) => res[i].results.forEach(r => exists.add(`${a.ref}\u0000${a.refcol}\u0000${r.v}`)));
  const ends = new Set(res[asks.length].results.map(r => String(r.v)));

  const ops: D1PreparedStatement[] = [];
  for (const { t, rows } of plan) {
    const cols = (s.cols.get(t) ?? []).map(c => c.col);
    if (!cols.length) continue;   // a table dropped since the delete
    const keep: Row[] = [];
    rows: for (const r of rows) {
      const row = { ...r };
      for (const fk of s.fks.filter(f => f.t === t)) {
        if (row[fk.col] == null || exists.has(`${fk.ref}\u0000${fk.refcol}\u0000${row[fk.col]}`)) continue;
        if (!s.cols.get(t)!.find(c => c.col === fk.col)!.notnull) { row[fk.col] = null; continue; }
        if (t === table) throw new HttpError(409, `It cannot be restored: the ${fk.ref.replace(/s$/, '')} it belonged to has been deleted.`);
        continue rows;   // a required parent is gone, so this dependent row goes too
      }
      keep.push(row);
    }
    ops.push(...insertRows(env, t, cols, keep, t !== table));
  }
  ops.push(...insertRows(env, 'links', ['from_item', 'field_id', 'to_item'], (sn.rows.links ?? []).filter(l => ends.has(String(l.from_item === id ? l.to_item : l.from_item))), true));
  ops.push(...insertRows(env, 'history', (s.cols.get('history') ?? []).map(c => c.col), sn.rows.history ?? [], true));
  for (const c of sn.cleared)   // put back references the delete cleared, unless someone has set them to something else since
    ops.push(env.DB.prepare(`UPDATE ${q(c.t)} SET ${q(c.col)} = ? WHERE ${q(c.pk)} IN (SELECT value FROM json_each(?)) AND ${q(c.col)} IS NULL`).bind(id, JSON.stringify(c.keys)));
  ops.push(env.DB.prepare('DELETE FROM trash WHERE id = ?').bind(id));
  await env.DB.batch(ops);
  return { kind, root: sn.root, trimmed: !!sn.trimmed };
}

function insertRows(env: Env, t: string, cols: string[], rows: Row[], ignore: boolean) {
  if (!rows.length) return [];
  const sql = `INSERT ${ignore ? 'OR IGNORE ' : ''}INTO ${q(t)} (${cols.map(q).join(', ')}) SELECT ${cols.map(c => `json_extract(value, '$.' || json_quote(${sqlStr(c)}))`).join(', ')} FROM json_each(?)`;
  return chunk(rows.map(r => Object.fromEntries(cols.map(c => [c, r[c] ?? null])))).map(c => env.DB.prepare(sql).bind(JSON.stringify(c)));
}
const sqlStr = (s: string) => `'${s.replace(/'/g, "''")}'`;

export async function listTrash(env: Env, where: { kind?: Kind; space?: string }) {
  const cond = where.space ? 'space_id = ?' : 'kind = ?';
  const { results } = await env.DB.prepare(`SELECT t.id, t.kind, t.space_id, t.title, t.deleted_at, u.name AS deleted_by FROM trash t LEFT JOIN users u ON u.id = t.deleted_by
    WHERE ${cond} AND t.deleted_at >= ? ORDER BY t.deleted_at DESC LIMIT 500`).bind(where.space ?? where.kind, now() - KEEP_DAYS * 86_400_000).all<any>();
  return results;
}
