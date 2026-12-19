import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api, patch, post } from '../api';
import { Archive, ArrowDown, ArrowUp, CalendarDays, ChevronRight, Columns3, Copy, Download, ExternalLink, List, Mail, Plus, Search, Settings, SpaceIcon, STAGE_ICON, Trash2, Upload } from '../icons';
import { cx, fail, Field, initials, isOverdue, Item, linkClick, navigate, plural, recordPath, setQuery, shortDate, Space, Stage, toast, useLocation } from '../lib';
import { useApp } from '../main';
import { Refs, Value } from './Fields';
import { Inspector } from './Inspector';

type Data = { space: Space; level: string; stages: Stage[]; fields: Field[]; items: Item[]; refs: Refs };
const PAGE = 100;

export function SpaceView({ space, embedded }: { space: Space; embedded?: boolean }) {
  const { boot, reload } = useApp();
  const { query } = useLocation();
  const [d, setD] = useState<Data | null>(null);
  const [archived, setArchived] = useState(false);
  const [filter, setFilter] = useState('');
  const [adding, setAdding] = useState<string | null>(null);   // stage id the add dialog opens in
  const [version, setVersion] = useState(0);
  const listOnly = !!space.settings.listOnly;
  const view = listOnly ? 'list' : query.get('view') || space.settings.defaultView || 'kanban';
  const openId = query.get('item');

  const load = () => api<Data>(`/api/spaces/${space.id}${archived ? '?archived=1' : ''}`).then(setD).catch(fail);
  useEffect(() => { load(); }, [space.id, archived]);
  useLive(space.id, async msg => {
    if (msg.t === 'space') { load(); reload(); return; }
    if (msg.t === 'removed') { setD(x => x && { ...x, items: x.items.filter(i => i.id !== msg.id) }); return; }
    try {
      const r = await api(`/api/items/${msg.id}`);
      setD(x => {
        if (!x) return x;
        const keep = !!r.item.archived === archived;
        const items = x.items.some(i => i.id === msg.id) ? x.items.map(i => i.id === msg.id ? { ...r.item, score: i.score } : i).filter(i => keep || i.id !== msg.id)
          : keep ? [...x.items, r.item] : x.items;
        return { ...x, items, refs: { ...x.refs, ...r.refs } };
      });
      if (msg.id === openId) setVersion(v => v + 1);
    } catch { /* lost access or deleted */ }
  });

  const shown = useMemo(() => {
    if (!d) return [];
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return d.items;
    return d.items.filter(i => {
      const hay = `${i.title} ${JSON.stringify(i.data)} ${Object.values(i.data).flat().map(v => d.refs[v as string]?.title || '').join(' ')}`.toLowerCase();
      return words.every(w => hay.includes(w));
    });
  }, [d, filter]);

  if (!d) return <div class="space-loading" aria-busy="true"><div class="skeleton-rows"><i /><i /><i /><i /><i /></div></div>;
  const hideStages = !!space.settings.hideStages;
  const can = d.level === 'edit' || d.level === 'manage';
  const titleLabel = space.settings.titleLabel || 'record';
  const cardFields = d.fields.filter(f => f.on_card);
  // Startups and corporates open as full profiles; other records open in the side panel.
  const open = (id: string | null) => id && (space.role === 'startups' || space.role === 'corporates') ? navigate(recordPath(space, id)) : setQuery('item', id);

  return (
    <div class={cx('space', openId && 'with-inspector')}>
      <div class="space-main">
        <header class={cx('bar-head', embedded && 'embedded')}>
          {embedded ? <span class="muted small">{plural(d.items.length, (titleLabel || 'record').toLowerCase())}</span>
            : <div class="crumb big"><SpaceIcon icon={space.icon} color={space.color} size={15} /><h1>{space.name}</h1></div>}
          <div class="toolbar">
            {space.kind === 'crm' && <a class="btn" href={`/s/${space.id}/campaigns`} onClick={e => linkClick(e, `/s/${space.id}/campaigns`)}><Mail size={14} /> Campaigns</a>}
            {space.settings.publish && <a class="btn" href={`/r/${space.key}`} target="_blank" rel="noopener"><ExternalLink size={14} /> Public page</a>}
            {can && <a class="btn" href={`/s/${space.id}/import`} onClick={e => linkClick(e, `/s/${space.id}/import`)}><Upload size={14} /> Import</a>}
            {can && <a class="btn" href={`/api/spaces/${space.id}/export`} download><Download size={14} /> Export</a>}
            {d.level === 'manage' && <a class="btn icon" href={`/s/${space.id}/settings`} aria-label="Space settings" title="Space settings" onClick={e => linkClick(e, `/s/${space.id}/settings`)}><Settings size={15} /></a>}
          </div>
        </header>
        <div class="subbar">
          {!listOnly && <div class="seg" role="group" aria-label="View">
            <button aria-pressed={view !== 'list'} onClick={() => setQuery('view', 'kanban')}><Columns3 size={14} /> Board</button>
            <button aria-pressed={view === 'list'} onClick={() => setQuery('view', 'list')}><List size={14} /> List</button>
          </div>}
          <label class="filter"><Search size={14} /><input placeholder={`Filter ${plural(d.items.length, 'record')}`} value={filter} onInput={e => setFilter(e.currentTarget.value)} aria-label="Filter records" /></label>
          <button class={cx('btn ghost', archived && 'on')} aria-pressed={archived} onClick={() => setArchived(!archived)}><Archive size={14} /> Archived</button>
          <span class="grow" />
          {can && !archived && <button class="btn primary" onClick={() => setAdding(d.stages[0]?.id ?? '')}><Plus size={15} /> Add {titleLabel.toLowerCase()}</button>}
        </div>

        {!d.items.length && !archived ? (
          <div class="empty-page">
            <h2>{space.name} is empty</h2>
            <p class="muted">{space.description}</p>
            {can && <div class="row-actions center">
              <a class="btn primary" href={`/s/${space.id}/import`} onClick={e => linkClick(e, `/s/${space.id}/import`)}><Upload size={14} /> Import from Excel or CSV</a>
              <button class="btn" onClick={() => setAdding(d.stages[0]?.id ?? '')}><Plus size={14} /> Add one by hand</button>
            </div>}
          </div>
        ) : view === 'list'
          ? <ListView d={d} items={shown} cardFields={cardFields} can={can} open={open} openId={openId} titleLabel={titleLabel} onChanged={load} hideStages={hideStages} />
          : <Board d={d} items={shown} cardFields={cardFields} can={can && !archived} open={open} openId={openId} onAdd={setAdding} setD={setD} />}
      </div>

      {openId && <Inspector key={openId} id={openId} space={space} stages={d.stages} fields={d.fields} version={version} hideStages={hideStages} onClose={() => open(null)} />}
      {adding !== null && <AddDialog space={space} stages={hideStages ? [] : d.stages} stageId={adding} titleLabel={titleLabel} onClose={() => setAdding(null)} onCreated={id => { setAdding(null); open(id); }} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- live updates

function useLive(spaceId: string, onMessage: (m: any) => void) {
  const cb = useRef(onMessage);
  cb.current = onMessage;
  useEffect(() => {
    let ws: WebSocket | null = null, closed = false, retry = 1000, ping: number;
    const connect = () => {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/spaces/${spaceId}/live`);
      ws.onopen = () => { retry = 1000; ping = setInterval(() => ws?.readyState === 1 && ws.send('ping'), 30000) as any; };
      ws.onmessage = e => { if (e.data !== 'pong') try { cb.current(JSON.parse(e.data)); } catch { /* ignore malformed */ } };
      ws.onclose = () => { clearInterval(ping); if (!closed) setTimeout(connect, retry = Math.min(retry * 2, 30000)); };
    };
    connect();
    return () => { closed = true; clearInterval(ping); ws?.close(); };
  }, [spaceId]);
}

// ---------------------------------------------------------------------------------------------- board

function Card({ i, d, cardFields, active, can, open }: { i: Item; d: Data; cardFields: Field[]; active: boolean; can: boolean; open: (id: string) => void }) {
  const { boot } = useApp();
  const owner = boot.users.find(u => u.id === i.owner_id);
  const same = (id: string) => d.refs[id]?.title?.trim().toLowerCase() === i.title.trim().toLowerCase();
  return (
    <li class={cx('card', active && 'active')} draggable={can} data-id={i.id}
      onDragStart={e => { e.dataTransfer!.setData('text/plain', i.id); e.dataTransfer!.effectAllowed = 'move'; (e.currentTarget as HTMLElement).classList.add('dragging'); }}
      onDragEnd={e => (e.currentTarget as HTMLElement).classList.remove('dragging')}>
      <button class="card-hit" onClick={() => open(i.id)} aria-label={`Open ${i.title}`} />
      <div class="card-top"><div class="card-title">{i.title}</div>{owner && <span class="avatar xs" title={owner.name}>{initials(owner.name)}</span>}</div>
      <div class="chips">
        {cardFields.map(f => <Value key={f.id} f={f} v={f.type === 'link' ? (i.data[f.key] || []).filter((x: string) => !same(x)) : i.data[f.key]} refs={d.refs} users={boot.users} compact />)}
        {i.due_date && <span class={cx('chip', isOverdue(i.due_date) && 'danger')}><CalendarDays size={11} />{shortDate(i.due_date)}</span>}
        {i.score && <span class="chip num" title={`Average of ${i.score.n} evaluator(s) this round`}>Score {i.score.avg}</span>}
      </div>
    </li>
  );
}

function Board({ d, items, cardFields, can, open, openId, onAdd, setD }: { d: Data; items: Item[]; cardFields: Field[]; can: boolean; open: (id: string) => void; openId: string | null; onAdd: (s: string) => void; setD: (f: (x: Data | null) => Data | null) => void }) {
  const [limit, setLimit] = useState<Record<string, number>>({});
  const [over, setOver] = useState<string | null>(null);
  const byStage = useMemo(() => {
    const m = new Map<string, Item[]>(d.stages.map(s => [s.id, []]));
    for (const i of items) (m.get(i.stage_id ?? '') ?? m.get(d.stages[0]?.id))?.push(i);
    for (const l of m.values()) l.sort((a, b) => a.position - b.position || a.seq - b.seq);
    return m;
  }, [items, d.stages]);

  const drop = async (e: DragEvent, stage: Stage) => {
    e.preventDefault(); setOver(null);
    const id = e.dataTransfer!.getData('text/plain');
    const item = d.items.find(i => i.id === id);
    if (!item) return;
    // Place it between the cards it was dropped between.
    const lane = (byStage.get(stage.id) || []).filter(i => i.id !== id);
    const els = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.card:not(.dragging)')];
    const idx = els.findIndex(el => e.clientY < el.getBoundingClientRect().top + el.offsetHeight / 2);
    const at = idx < 0 ? lane.length : idx;
    const prev = lane[at - 1]?.position, next = lane[at]?.position;
    const position = prev == null && next == null ? Date.now() : prev == null ? next! - 1000 : next == null ? prev + 1000 : (prev + next) / 2;
    if (item.stage_id === stage.id && item.position === position) return;
    setD(x => x && { ...x, items: x.items.map(i => i.id === id ? { ...i, stage_id: stage.id, position } : i) });
    try { await patch(`/api/items/${id}`, { stage_id: stage.id, position }); } catch (err) { fail(err); }
  };

  return (
    <div class="board" role="list" aria-label="Board">
      {d.stages.map(s => {
        const lane = byStage.get(s.id) || [];
        const n = limit[s.id] ?? PAGE;
        const Icon = STAGE_ICON[s.kind];
        return (
          <section key={s.id} class={cx('lane', over === s.id && 'over')} role="listitem" aria-label={s.name}
            onDragOver={e => { if (can) { e.preventDefault(); setOver(s.id); } }} onDragLeave={() => setOver(null)} onDrop={e => can && drop(e, s)}>
            <header class="lane-head"><Icon size={15} class={`c-${s.color} stage-icon`} /><b>{s.name}</b><span class="count">{lane.length.toLocaleString('en-IN')}</span>
              {can && <button class="icon-btn" aria-label={`Add to ${s.name}`} onClick={() => onAdd(s.id)}><Plus size={15} /></button>}</header>
            <ul class="cards">
              {lane.slice(0, n).map(i => <Card key={i.id} i={i} d={d} cardFields={cardFields} active={i.id === openId} can={can} open={open} />)}
            </ul>
            {lane.length > n && <button class="btn ghost more" onClick={() => setLimit({ ...limit, [s.id]: n + PAGE })}>Show {Math.min(PAGE, lane.length - n)} more</button>}
          </section>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- list

function ListView({ d, items, cardFields, can, open, openId, titleLabel, onChanged, hideStages }: { d: Data; items: Item[]; cardFields: Field[]; can: boolean; open: (id: string) => void; openId: string | null; titleLabel: string; onChanged: () => void; hideStages?: boolean }) {
  const { boot } = useApp();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<{ k: string; dir: 1 | -1 }>({ k: 'seq', dir: -1 });
  const [n, setN] = useState(200);
  const cols = cardFields.length ? cardFields : d.fields.slice(0, 3);
  const stageOf = (i: Item) => d.stages.find(s => s.id === i.stage_id);
  const val = (i: Item, k: string): any => {
    if (k === 'seq') return i.seq; if (k === 'title') return i.title.toLowerCase(); if (k === 'stage') return stageOf(i)?.position ?? 0;
    if (k === 'due') return i.due_date || '9999'; if (k === 'score') return i.score?.avg ?? -1;
    const v = i.data[k]; const f = d.fields.find(x => x.key === k);
    if (f?.type === 'link') return (v || []).map((x: string) => d.refs[x]?.title || '').join().toLowerCase();
    return Array.isArray(v) ? v.join().toLowerCase() : typeof v === 'string' ? v.toLowerCase() : v ?? '';
  };
  const rows = useMemo(() => [...items].sort((a, b) => { const x = val(a, sort.k), y = val(b, sort.k); return (x > y ? 1 : x < y ? -1 : 0) * sort.dir; }), [items, sort]);
  const Th = ({ k, children, cls }: { k: string; children: any; cls?: string }) => (
    <th class={cls} aria-sort={sort.k === k ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
      <button onClick={() => setSort({ k, dir: sort.k === k ? (-sort.dir as 1 | -1) : 1 })}>{children}{sort.k === k && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button>
    </th>
  );
  const bulk = async (action: string, stage_id?: string) => {
    if (action === 'delete' && !confirm(`Delete ${plural(sel.size, 'record')} permanently?`)) return;
    try { await post(`/api/spaces/${d.space.id}/bulk`, { ids: [...sel], action, stage_id }); setSel(new Set()); onChanged(); toast('Done'); } catch (e) { fail(e); }
  };
  const all = rows.length > 0 && rows.every(r => sel.has(r.id));

  return (
    <div class="list-wrap">
      {sel.size > 0 && (
        <div class="bulkbar" role="region" aria-label="Selected records">
          <b>{plural(sel.size, 'selected', 'selected')}</b>
          {!hideStages && <label>Move to <select onChange={e => { if (e.currentTarget.value) bulk('move', e.currentTarget.value); e.currentTarget.value = ''; }}>
            <option value="">Choose stage…</option>{d.stages.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
          <button class="btn ghost" onClick={() => bulk(items[0]?.archived ? 'unarchive' : 'archive')}><Archive size={14} /> {items[0]?.archived ? 'Restore' : 'Archive'}</button>
          {d.level === 'manage' && <button class="btn ghost danger" onClick={() => bulk('delete')}><Trash2 size={14} /> Delete</button>}
          <button class="btn ghost" onClick={() => setSel(new Set())}>Clear</button>
        </div>
      )}
      <table class="table">
        <thead><tr>
          {can && <th class="check"><input type="checkbox" aria-label="Select all" checked={all} onChange={() => setSel(all ? new Set() : new Set(rows.map(r => r.id)))} /></th>}
          <Th k="title">{titleLabel}</Th>{!hideStages && <Th k="stage">Stage</Th>}
          {cols.map(f => <Th key={f.id} k={f.key}>{f.label}</Th>)}
          {d.space.kind === 'program' ? <Th k="score" cls="num">Score</Th> : <><th>Owner</th><Th k="due">Due</Th></>}
        </tr></thead>
        <tbody>
          {rows.slice(0, n).map(i => {
            const s = stageOf(i), owner = boot.users.find(u => u.id === i.owner_id);
            return (
              <tr key={i.id} class={cx(i.id === openId && 'active')} onClick={e => { if (!(e.target as HTMLElement).closest('input,a,button')) open(i.id); }}>
                {can && <td class="check"><input type="checkbox" aria-label={`Select ${i.title}`} checked={sel.has(i.id)} onChange={() => { const x = new Set(sel); x.has(i.id) ? x.delete(i.id) : x.add(i.id); setSel(x); }} /></td>}
                <td class="title-cell"><button class="link-btn" onClick={() => open(i.id)}>{i.title}</button></td>
                {!hideStages && <td>{s && <span class="chip">{s.name}</span>}</td>}
                {cols.map(f => <td key={f.id} class="cell"><Value f={f} v={i.data[f.key]} refs={d.refs} users={boot.users} compact /></td>)}
                {d.space.kind === 'program' ? <td class="num">{i.score ? i.score.avg : ''}</td>
                  : <><td>{owner && <span class="avatar xs" title={owner.name}>{initials(owner.name)}</span>}</td>
                    <td class={cx(isOverdue(i.due_date) && 'danger-text')}>{shortDate(i.due_date)}</td></>}
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length > n && <button class="btn ghost more" onClick={() => setN(n + 200)}>Show {Math.min(200, rows.length - n)} more of {rows.length.toLocaleString('en-IN')}</button>}
      {!rows.length && <p class="muted center pad">No records match.</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- add

function AddDialog({ space, stages, stageId, titleLabel, onClose, onCreated }: { space: Space; stages: Stage[]; stageId: string; titleLabel: string; onClose: () => void; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [stage, setStage] = useState(stageId);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const submit = async (e: Event) => {
    e.preventDefault(); setBusy(true);
    try { const r = await post(`/api/spaces/${space.id}/items`, { title, stage_id: stage }); onCreated(r.id); } catch (err) { fail(err); setBusy(false); }
  };
  const optional = (space.settings.titleFrom || []).length > 0;
  return (
    <dialog ref={ref} class="dialog" onClose={onClose} aria-labelledby="add-title">
      <form onSubmit={submit}>
        <h2 id="add-title">New {titleLabel.toLowerCase()} in {space.name}</h2>
        <label class="field"><span>{titleLabel}{optional && <small class="muted"> (optional, filled from the fields you link)</small>}</span>
          <input autoFocus required={!optional} value={title} onInput={e => setTitle(e.currentTarget.value)} maxLength={300} /></label>
        {stages.length > 0 && <label class="field"><span>Stage</span><select value={stage} onChange={e => setStage(e.currentTarget.value)}>{stages.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        <p class="muted small">You can fill in the other details in the panel that opens next.</p>
        <div class="row-actions"><button type="button" class="btn" onClick={() => ref.current?.close()}>Cancel</button><button class="btn primary" disabled={busy}>Create</button></div>
      </form>
    </dialog>
  );
}

