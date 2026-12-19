import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../api';
import { ExternalLink, X } from '../icons';
import { Field, Person, shortDate } from '../lib';

export type Refs = Record<string, { title: string; ref: string; space_id?: string }>;

/** Read-only rendering of a field value: plain text, chips for lists and links. */
export function Value({ f, v, refs, users, compact }: { f: Field; v: any; refs: Refs; users: Person[]; compact?: boolean }) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null;
  switch (f.type) {
    case 'link': return <>{(v as string[]).map(id => <span key={id} class="chip link-chip">{refs[id]?.title ?? '…'}</span>)}</>;
    case 'multiselect': return <>{(v as string[]).map(x => <span key={x} class="chip">{x}</span>)}</>;
    case 'select': return <span class="chip">{v}</span>;
    case 'user': return <span class="chip">{users.find(u => u.id === v)?.name ?? 'Unknown'}</span>;
    case 'date': return <span class="chip">{shortDate(v)}</span>;
    case 'checkbox': return v ? <span class="chip">{f.label}</span> : null;
    case "number": return <span class="chip num">{Number(v).toLocaleString("en-IN")}</span>;
    case 'url': return compact ? <span class="chip truncate">{String(v).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</span>
      : <a href={v} target="_blank" rel="noopener noreferrer">{String(v).replace(/^https?:\/\//, '')}</a>;
    case 'email': return compact ? <span class="chip">{v}</span> : <a href={`mailto:${v}`}>{v}</a>;
    default: return compact ? <span class="chip truncate">{String(v).slice(0, 60)}</span> : <span class="pre">{String(v)}</span>;
  }
}

/** Editor for one field. Saves on change, or on blur for typed text. */
export function Editor({ f, v, refs, users, onSave, disabled }: { f: Field; v: any; refs: Refs; users: Person[]; onSave: (v: any) => void; disabled?: boolean }) {
  const id = `f-${f.key}`;
  const [text, setText] = useState(v ?? '');
  useEffect(() => setText(v ?? ''), [v]);
  const commit = () => { if ((text || null) !== (v ?? null)) onSave(text === '' ? null : text); };
  const textProps = { id, value: text, disabled, onInput: (e: any) => setText(e.currentTarget.value), onBlur: commit, onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' && f.type !== 'longtext') (e.currentTarget as HTMLElement).blur(); } };

  switch (f.type) {
    case 'longtext': return <textarea {...textProps} rows={3} />;
    case 'number': return <input {...textProps} type="number" inputMode="decimal" />;
    case 'date': return <input id={id} type="date" value={v ?? ''} disabled={disabled} onChange={e => onSave(e.currentTarget.value || null)} />;
    case 'email': return <div class="with-action"><input {...textProps} type="email" />{v && <a class="icon-btn" href={`mailto:${v}`} aria-label="Write email"><ExternalLink size={14} /></a>}</div>;
    case 'url': return <div class="with-action"><input {...textProps} type="url" />{v && <a class="icon-btn" href={v} target="_blank" rel="noopener noreferrer" aria-label="Open link"><ExternalLink size={14} /></a>}</div>;
    case 'phone': return <input {...textProps} type="tel" />;
    case 'checkbox': return <input id={id} type="checkbox" class="switch" checked={!!v} disabled={disabled} onChange={e => onSave(e.currentTarget.checked)} />;
    case 'select': {
      const choices: string[] = f.options?.choices || [];
      return (
        <select id={id} value={v ?? ''} disabled={disabled} onChange={e => onSave(e.currentTarget.value || null)}>
          <option value="">Not set</option>
          {v && !choices.includes(v) && <option value={v}>{v}</option>}
          {choices.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      );
    }
    case 'multiselect': {
      const cur: string[] = v || [];
      return (
        <div class="chips-edit">
          {cur.map(x => <span key={x} class="chip">{x}{!disabled && <button aria-label={`Remove ${x}`} onClick={() => onSave(cur.filter(y => y !== x))}><X size={11} /></button>}</span>)}
          {!disabled && <input id={id} class="chip-input" placeholder="Add…" list={`${id}-l`} onKeyDown={e => {
            const t = e.currentTarget;
            if (e.key === 'Enter' && t.value.trim()) { onSave([...new Set([...cur, t.value.trim()])]); t.value = ''; }
          }} />}
          <datalist id={`${id}-l`}>{(f.options?.choices || []).filter((c: string) => !cur.includes(c)).map((c: string) => <option key={c} value={c} />)}</datalist>
        </div>
      );
    }
    case 'user': return (
      <select id={id} value={v ?? ''} disabled={disabled} onChange={e => onSave(e.currentTarget.value || null)}>
        <option value="">Nobody</option>
        {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
      </select>
    );
    case 'link': return <LinkEditor id={id} f={f} v={v || []} refs={refs} onSave={onSave} disabled={disabled} />;
    default: return <input {...textProps} type="text" />;
  }
}

function LinkEditor({ id, f, v, refs, onSave, disabled }: { id: string; f: Field; v: string[]; refs: Refs; onSave: (v: string[]) => void; disabled?: boolean }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<any[]>([]);
  const timer = useRef<number>(0);
  useEffect(() => {
    clearTimeout(timer.current);
    if (q.trim().length < 2) { setHits([]); return; }
    timer.current = setTimeout(() => api(`/api/search?q=${encodeURIComponent(q)}&space=${f.options.space}`).then(r => setHits(r.results.filter((x: any) => !v.includes(x.id)).slice(0, 8))).catch(() => {}), 200) as any;
  }, [q]);
  const add = (h: any) => { refs[h.id] = { title: h.title, ref: h.ref }; onSave(f.options.multiple ? [...v, h.id] : [h.id]); setQ(''); };
  return (
    <div class="chips-edit">
      {v.map(x => <span key={x} class="chip link-chip">{refs[x]?.title ?? '…'}{!disabled && <button aria-label="Remove link" onClick={() => onSave(v.filter(y => y !== x))}><X size={11} /></button>}</span>)}
      {!disabled && (f.options.multiple || !v.length) && (
        <div class="link-search">
          <input id={id} class="chip-input" placeholder="Search to link…" value={q} onInput={e => setQ(e.currentTarget.value)} autocomplete="off" />
          {hits.length > 0 && <ul class="menu">{hits.map(h => <li key={h.id}><button onClick={() => add(h)}><span class="ref">{h.ref}</span> {h.title}</button></li>)}</ul>}
        </div>
      )}
    </div>
  );
}
