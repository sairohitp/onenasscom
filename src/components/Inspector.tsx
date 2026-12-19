import { useEffect, useState } from 'preact/hooks';
import { api, del, patch, put } from '../api';
import { Archive, Copy, SpaceIcon, Trash2, X } from '../icons';
import { cx, fail, Field, fullDate, Item, linkClick, recordPath, shortDate, Space, Stage, toast, useKey } from '../lib';
import { useApp } from '../main';
import { DateInput, Editor, Refs } from './Fields';

type Detail = { item: Item; level: string; history: any[]; backlinks: any[]; refs: Refs; evaluations: any[] };

export function Inspector({ id, space, stages, fields, onClose, version, hideStages }: { id: string; space: Space; stages: Stage[]; fields: Field[]; onClose: () => void; version: number; hideStages?: boolean }) {
  const { boot, me } = useApp();
  const [d, setD] = useState<Detail | null>(null);
  const [tab, setTab] = useState<'details' | 'history' | 'evaluation'>('details');
  const load = () => api<Detail>(`/api/items/${id}`).then(setD).catch(e => { fail(e); onClose(); });
  useEffect(() => { setD(null); load(); }, [id]);
  useEffect(() => { if (d) load(); }, [version]);   // a live update touched this record
  useKey(e => { if (e.key === 'Escape' && !(e.target as HTMLElement).closest('input,textarea,select')) onClose(); }, [onClose]);

  const shell = (body: any, label = 'Loading record') => <>
    <div class="scrim" onClick={onClose} aria-hidden="true" />
    <aside class="inspector" aria-label={label}>{body}</aside>
  </>;
  if (!d) return shell(<div class="inspector-body" aria-busy="true"><div class="skeleton-title" /><div class="skeleton-rows"><i /><i /><i /><i /><i /><i /></div></div>);
  const { item } = d;
  const can = d.level === 'edit' || d.level === 'manage';
  const save = async (body: any) => {
    try { await patch(`/api/items/${id}`, body); await load(); } catch (e) { fail(e); }
  };
  const saveField = (k: string, v: any) => save({ data: { [k]: v } });
  const label = (k: string) => {
    if (k === 'stage_id') return 'Stage'; if (k === 'owner_id') return 'Owner'; if (k === 'due_date') return 'Due date'; if (k === 'title') return 'Title';
    if (k.startsWith('data.')) return fields.find(f => f.key === k.slice(5))?.label ?? k.slice(5);
    return k[0].toUpperCase() + k.slice(1);
  };
  const show = (k: string, raw: string | null) => {
    if (raw == null) return 'empty';
    let v: any; try { v = JSON.parse(raw); } catch { v = raw; }
    if (k === 'stage_id') return stages.find(s => s.id === v)?.name ?? 'removed stage';
    if (k === 'owner_id') return boot.users.find(u => u.id === v)?.name ?? 'someone';
    if (k === 'archived') return v ? 'archived' : 'active';
    const f = fields.find(x => `data.${x.key}` === k);
    if (f?.type === 'link') return (v || []).map((x: string) => d.refs[x]?.title ?? 'a record').join(', ') || 'empty';
    if (f?.type === 'user') return boot.users.find(u => u.id === v)?.name ?? 'someone';
    if (Array.isArray(v)) return v.join(', ') || 'empty';
    return String(v).slice(0, 120);
  };
  const criteria: { key: string; label: string; max: number }[] = space.settings.criteria || [];

  return shell(<>
      <div class="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'details'} onClick={() => setTab('details')}>Details</button>
        {space.kind === 'program' && !!criteria.length && <button role="tab" aria-selected={tab === 'evaluation'} onClick={() => setTab('evaluation')}>Evaluation</button>}
        <button role="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')}>History</button>
        <button class="icon-btn" aria-label="Close panel" onClick={onClose}><X size={16} /></button>
      </div>
      <div class="inspector-body">
        <div class="crumb"><SpaceIcon icon={space.icon} color={space.color} size={11} /> {space.name}
          <button class="icon-btn" title="Copy link" aria-label="Copy link" onClick={() => navigator.clipboard.writeText(`${location.origin}/s/${space.id}?item=${item.id}`).then(() => toast('Link copied'))}><Copy size={14} /></button>
        </div>
        <textarea class="title-edit" rows={1} value={item.title} disabled={!can} aria-label="Title"
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
          onBlur={e => { const t = e.currentTarget.value.trim(); if (t && t !== item.title) save({ title: t }); }} />

        {tab === 'details' && <>
          <div class="props">
            {!hideStages && <label class="prop"><span>{space.role === 'campaign' ? 'Round' : 'Status'}</span>
              <select value={item.stage_id ?? ''} disabled={!can} onChange={e => save({ stage_id: e.currentTarget.value })}>
                {stages.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select></label>}
            {space.kind !== 'program' && <>
              <label class="prop"><span>Owner</span>
                <select value={item.owner_id ?? ''} disabled={!can} onChange={e => save({ owner_id: e.currentTarget.value || null })}>
                  <option value="">Nobody</option>{boot.users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select></label>
              {!hideStages && <div class="prop"><label for="f-due">{space.role === 'tasks' ? 'Due' : 'Follow up on'}</label><DateInput id="f-due" v={item.due_date} disabled={!can} onSave={v => save({ due_date: v })} /></div>}
            </>}
            {fields.map(f => (
              <div class={cx('prop', f.type === 'longtext' && 'stack')} key={f.id}>
                <label for={`f-${f.key}`}>{f.label}{f.public ? <small class="muted"> (on form)</small> : null}</label>
                <Editor f={f} v={item.data[f.key]} refs={d.refs} users={boot.users} disabled={!can} onSave={v => saveField(f.key, v)} />
              </div>
            ))}
          </div>

          {d.backlinks.length > 0 && <div class="section">
            <h3>Linked records</h3>
            <ul class="rows">{d.backlinks.slice(0, 50).map(b => {
              const s = boot.spaces.find(x => x.id === b.space_id), to = recordPath(s, b.id, b.space_id);
              return <li key={b.id}><a class="row-link" href={to} onClick={e => linkClick(e, to)}>
                <span class="truncate grow">{b.title}</span><span class="muted small">{s?.name}</span></a></li>;
            })}</ul>
          </div>}

          <p class="meta muted small">Created {fullDate(item.created_at)} · Updated {fullDate(item.updated_at)}</p>
          {can && <div class="danger-zone">
            <button class="btn ghost" onClick={() => save({ archived: !item.archived }).then(() => toast(item.archived ? 'Restored' : 'Archived'))}><Archive size={14} /> {item.archived ? 'Restore' : 'Archive'}</button>
            {d.level === 'manage' && <button class="btn ghost danger" onClick={async () => {
              if (!confirm(`Delete "${item.title}" permanently? Its history goes too. Archive keeps it instead.`)) return;
              try { await del(`/api/items/${id}`); toast('Deleted'); onClose(); } catch (e) { fail(e); }
            }}><Trash2 size={14} /> Delete</button>}
          </div>}
        </>}

        {tab === 'evaluation' && <Evaluation id={id} criteria={criteria} evals={d.evaluations} stage={stages.find(s => s.id === item.stage_id)} meId={me.id} can={can} onSaved={load} />}

        {tab === 'history' && <ol class="history">
          {d.history.map(h => (
            <li key={h.id}>
              <b>{h.user_name || 'Someone'}</b>{' '}
              {h.field === 'created' ? 'created this record' : h.field === 'imported' ? 'imported this record' : h.field === 'applied' ? 'submitted this application'
                : <>changed <b>{label(h.field)}</b> from <i>{show(h.field.replace(/^data\./, 'data.'), h.before)}</i> to <i>{show(h.field, h.after)}</i></>}
              <time class="muted small">{fullDate(h.at)}</time>
            </li>
          ))}
        </ol>}
      </div>
    </>, item.title);
}

function Evaluation({ id, criteria, evals, stage, meId, can, onSaved }: { id: string; criteria: any[]; evals: any[]; stage?: Stage; meId: string; can: boolean; onSaved: () => void }) {
  const mine = evals.find(e => e.user_id === meId && e.stage_id === stage?.id);
  const [scores, setScores] = useState<Record<string, number>>(mine?.scores || {});
  const [comment, setComment] = useState(mine?.comment || '');
  useEffect(() => { setScores(mine?.scores || {}); setComment(mine?.comment || ''); }, [mine?.id, mine?.at]);
  const max = criteria.reduce((a, c) => a + c.max, 0);
  const total = criteria.reduce((a, c) => a + (scores[c.key] || 0), 0);
  const here = evals.filter(e => e.stage_id === stage?.id);

  if (!criteria.length) return <p class="muted">No evaluation criteria yet. Add them in this program's settings.</p>;
  return (
    <div class="section">
      <h3>Your scores for {stage?.name}</h3>
      {criteria.map(c => (
        <label class="prop" key={c.key}><span>{c.label} <small class="muted">out of {c.max}</small></span>
          <input type="number" min={0} max={c.max} step={0.5} value={scores[c.key] ?? ''} disabled={!can}
            onInput={e => setScores({ ...scores, [c.key]: Number(e.currentTarget.value) })} /></label>
      ))}
      <label class="prop stack"><span>Comment</span><textarea rows={3} value={comment} disabled={!can} onInput={e => setComment(e.currentTarget.value)} /></label>
      <div class="row-actions"><span class="num">Total <b>{total}</b> / {max}</span>
        {can && <button class="btn primary" onClick={() => put(`/api/items/${id}/evaluation`, { scores, comment }).then(() => { toast('Scores saved'); onSaved(); }).catch(fail)}>Save scores</button>}
      </div>
      <h3>All evaluators</h3>
      {!evals.length ? <p class="muted small">No one has scored this application yet.</p> : (
        <table class="table compact">
          <thead><tr><th>Evaluator</th><th>Round</th><th class="num">Total</th><th>Comment</th></tr></thead>
          <tbody>{evals.map(e => <tr key={e.id} class={cx(e.stage_id !== stage?.id && 'muted')}><td>{e.user_name}</td><td>{e.stage_name}</td><td class="num">{e.total}</td><td class="small">{e.comment}</td></tr>)}</tbody>
        </table>
      )}
      {here.length > 0 && <p class="small muted">Average this round: <b class="num">{(here.reduce((a, e) => a + e.total, 0) / here.length).toFixed(1)}</b> from {here.length} evaluator{here.length > 1 ? 's' : ''}. Updated {shortDate(new Date(Math.max(...here.map(e => e.at))).toISOString())}.</p>}
    </div>
  );
}
