import { useEffect, useState } from 'preact/hooks';
import { api, del, patch, put } from '../api';
import { ArrowDown, ArrowUp, Plus, SPACE_ICONS, SpaceIcon, Trash2 } from '../icons';
import { fail, Field, linkClick, navigate, Space, Stage, toast } from '../lib';
import { useApp } from '../main';

const COLORS = ['gray', 'blue', 'indigo', 'teal', 'green', 'yellow', 'orange', 'red', 'pink', 'purple'];
const TYPE_LABEL: Record<string, string> = { text: 'Short text', longtext: 'Long text', number: 'Number', date: 'Date', select: 'One choice', multiselect: 'Several choices', email: 'Email', phone: 'Phone', url: 'Web link', user: 'Team member', link: 'Link to another space', checkbox: 'Yes / no' };
const move = <T,>(a: T[], i: number, d: number) => { const b = [...a]; const j = i + d; if (j < 0 || j >= b.length) return b; [b[i], b[j]] = [b[j], b[i]]; return b; };

export function SpaceSettings({ space }: { space: Space }) {
  const { reload, me } = useApp();
  const [tab, setTab] = useState<'general' | 'stages' | 'fields' | 'access'>('general');
  const [d, setD] = useState<{ stages: Stage[]; fields: Field[] } | null>(null);
  const load = () => api(`/api/spaces/${space.id}?archived=1`).then(r => setD({ stages: r.stages, fields: r.fields })).catch(fail);
  useEffect(() => { load(); }, [space.id]);
  if (space.level !== 'manage') return <div class="empty-page"><h1>Only space managers can change settings</h1></div>;

  return (
    <div class="settings-page">
      <header class="bar-head"><div class="crumb big"><SpaceIcon icon={space.icon} color={space.color} size={15} />
        <a href={`/s/${space.id}`} onClick={e => linkClick(e, `/s/${space.id}`)}><h1>{space.name}</h1></a><span class="muted">/ Settings</span></div></header>
      <div class="tabs page-tabs" role="tablist">
        {(['general', 'stages', 'fields', 'access'] as const).map(t => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t === 'stages' ? 'Stages' : t === 'fields' ? 'Fields' : t === 'access' ? 'Access' : 'General'}</button>)}
      </div>
      <div class="settings-body">
        {tab === 'general' && <General space={space} onSaved={reload} canArchive={me.role === 'owner' || me.role === 'admin'} />}
        {tab === 'stages' && d && <Stages space={space} initial={d.stages} onSaved={() => { load(); reload(); }} />}
        {tab === 'fields' && d && <Fields space={space} initial={d.fields} onSaved={load} />}
        {tab === 'access' && <Access space={space} onSaved={reload} />}
      </div>
    </div>
  );
}

function General({ space, onSaved, canArchive }: { space: Space; onSaved: () => void; canArchive: boolean }) {
  const [s, setS] = useState({ name: space.name, icon: space.icon, color: space.color, description: space.description, settings: { ...space.settings } });
  const set = (k: string, v: any) => setS({ ...s, [k]: v });
  const setting = (k: string, v: any) => setS({ ...s, settings: { ...s.settings, [k]: v } });
  const criteria: any[] = s.settings.criteria || [];
  const save = async (e: Event) => { e.preventDefault(); try { await patch(`/api/spaces/${space.id}`, s); await onSaved(); toast('Saved'); } catch (err) { fail(err); } };
  return (
    <form class="form" onSubmit={save}>
      <label class="field"><span>Name</span><input value={s.name} maxLength={80} onInput={e => set('name', e.currentTarget.value)} required /></label>
      <label class="field"><span>Description</span><textarea rows={2} value={s.description} maxLength={500} onInput={e => set('description', e.currentTarget.value)} /></label>
      <fieldset class="field"><legend>Icon</legend><div class="swatches">
        {Object.keys(SPACE_ICONS).map(i => <button type="button" key={i} class="swatch" aria-pressed={s.icon === i} aria-label={i} onClick={() => set('icon', i)}><SpaceIcon icon={i} color={s.color} size={13} /></button>)}
      </div></fieldset>
      <fieldset class="field"><legend>Color</legend><div class="swatches">
        {COLORS.map(c => <button type="button" key={c} class={`swatch dot-swatch c-${c}`} aria-pressed={s.color === c} aria-label={c} onClick={() => set('color', c)} />)}
      </div></fieldset>
      <label class="field"><span>What one record is called</span><input value={s.settings.titleLabel || ''} maxLength={40} onInput={e => setting('titleLabel', e.currentTarget.value)} placeholder="For example: Startup, Connect, Application" /></label>
      <label class="field"><span>Opens in</span><select value={s.settings.defaultView || 'kanban'} onChange={e => setting('defaultView', e.currentTarget.value)}><option value="kanban">Board</option><option value="list">List</option></select></label>

      {space.kind === 'crm' && <label class="field"><span>Field that holds the email address</span><input value={s.settings.emailField || 'email'} onInput={e => setting('emailField', e.currentTarget.value)} /></label>}

      {space.kind === 'program' && <>
        <h3>Application form</h3>
        <label class="check-row"><input type="checkbox" class="switch" checked={!!s.settings.open} onChange={e => setting('open', e.currentTarget.checked)} /> Accepting applications</label>
        <p class="muted small">Public link: <code>{location.origin}/apply/{space.key}</code>. Fields marked "On the form" in Fields appear on it; applicants see only the public label of their current stage.</p>
        <label class="field"><span>Introduction shown above the form</span><textarea rows={3} value={s.settings.intro || ''} maxLength={2000} onInput={e => setting('intro', e.currentTarget.value)} /></label>
        <h3>Evaluation criteria</h3>
        {criteria.map((c, i) => (
          <div class="inline-row" key={i}>
            <input aria-label="Criterion" value={c.label} onInput={e => setting('criteria', criteria.map((x, j) => j === i ? { ...x, label: e.currentTarget.value, key: x.key || e.currentTarget.value.toLowerCase().replace(/[^a-z0-9]+/g, '_') } : x))} />
            <label class="small">out of <input type="number" class="narrow" min={1} max={100} value={c.max} onInput={e => setting('criteria', criteria.map((x, j) => j === i ? { ...x, max: Number(e.currentTarget.value) || 10 } : x))} /></label>
            <button type="button" class="icon-btn" aria-label="Remove criterion" onClick={() => setting('criteria', criteria.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
          </div>
        ))}
        <button type="button" class="btn ghost" onClick={() => setting('criteria', [...criteria, { key: `c${Date.now().toString(36)}`, label: 'New criterion', max: 10 }])}><Plus size={14} /> Add criterion</button>
      </>}

      <div class="row-actions">
        {canArchive && <button type="button" class="btn ghost danger" onClick={async () => {
          if (!confirm(`Archive ${space.name}? It disappears for everyone. Data is kept and an administrator can restore it from the database.`)) return;
          try { await del(`/api/spaces/${space.id}`); await onSaved(); navigate('/'); } catch (err) { fail(err); }
        }}>Archive space</button>}
        <span class="grow" /><button class="btn primary">Save changes</button>
      </div>
    </form>
  );
}

function Stages({ space, initial, onSaved }: { space: Space; initial: Stage[]; onSaved: () => void }) {
  const [rows, setRows] = useState(initial.map(s => ({ ...s })));
  const set = (i: number, k: string, v: string) => setRows(rows.map((r, j) => j === i ? { ...r, [k]: v } : r));
  const save = async () => { try { await put(`/api/spaces/${space.id}/stages`, { stages: rows }); toast('Stages saved'); onSaved(); } catch (e) { fail(e); } };
  return (
    <div class="form wide">
      <p class="muted">Stages are the columns on the board, in order. <b>Open</b> and <b>Active</b> count as in progress; <b>Done</b> and <b>Closed</b> count as finished. Removing a stage moves its records to the first stage.</p>
      <table class="table compact">
        <thead><tr><th>Order</th><th>Name</th><th>Color</th><th>Type</th>{space.kind === 'program' && <th>Applicant sees</th>}<th /></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={r.id || i}>
            <td class="nowrap"><button class="icon-btn" aria-label="Move up" onClick={() => setRows(move(rows, i, -1))}><ArrowUp size={14} /></button><button class="icon-btn" aria-label="Move down" onClick={() => setRows(move(rows, i, 1))}><ArrowDown size={14} /></button></td>
            <td><input aria-label="Stage name" value={r.name} maxLength={60} onInput={e => set(i, 'name', e.currentTarget.value)} /></td>
            <td><select aria-label="Color" value={r.color} onChange={e => set(i, 'color', e.currentTarget.value)}>{COLORS.map(c => <option key={c}>{c}</option>)}</select></td>
            <td><select aria-label="Type" value={r.kind} onChange={e => set(i, 'kind', e.currentTarget.value)}><option value="open">Open</option><option value="active">Active</option><option value="done">Done</option><option value="closed">Closed</option></select></td>
            {space.kind === 'program' && <td><input aria-label="Label applicants see" value={r.public_label} maxLength={60} onInput={e => set(i, 'public_label', e.currentTarget.value)} /></td>}
            <td><button class="icon-btn" aria-label="Remove stage" disabled={rows.length < 2} onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 size={14} /></button></td>
          </tr>
        ))}</tbody>
      </table>
      <div class="row-actions"><button class="btn ghost" onClick={() => setRows([...rows, { id: '', name: 'New stage', color: 'gray', kind: 'active', public_label: '', position: rows.length } as Stage])}><Plus size={14} /> Add stage</button><span class="grow" /><button class="btn primary" onClick={save}>Save stages</button></div>
    </div>
  );
}

function Fields({ space, initial, onSaved }: { space: Space; initial: Field[]; onSaved: () => void }) {
  const { boot } = useApp();
  const [rows, setRows] = useState(initial.map(f => ({ ...f })));
  const set = (i: number, k: string, v: any) => setRows(rows.map((r, j) => j === i ? { ...r, [k]: v } : r));
  const save = async () => { try { await put(`/api/spaces/${space.id}/fields`, { fields: rows }); toast('Fields saved'); onSaved(); } catch (e) { fail(e); } };
  return (
    <div class="form wide">
      <p class="muted">Every record has a title, stage, owner and due date. Add the other columns your team tracks here. A field's type cannot change once it is saved.</p>
      <table class="table compact">
        <thead><tr><th>Order</th><th>Label</th><th>Type</th><th>Options</th><th>On card</th><th>Required</th>{space.kind === 'program' && <th>On the form</th>}<th /></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={r.id || i}>
            <td class="nowrap"><button class="icon-btn" aria-label="Move up" onClick={() => setRows(move(rows, i, -1))}><ArrowUp size={14} /></button><button class="icon-btn" aria-label="Move down" onClick={() => setRows(move(rows, i, 1))}><ArrowDown size={14} /></button></td>
            <td><input aria-label="Field label" value={r.label} maxLength={60} onInput={e => set(i, 'label', e.currentTarget.value)} /></td>
            <td>{r.id ? <span class="muted small">{TYPE_LABEL[r.type]}</span> : <select aria-label="Field type" value={r.type} onChange={e => set(i, 'type', e.currentTarget.value)}>{boot.fieldTypes.map(t => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select>}</td>
            <td>
              {(r.type === 'select' || r.type === 'multiselect') && <textarea aria-label="Choices, one per line" rows={2} placeholder="One choice per line" value={(r.options?.choices || []).join('\n')} onInput={e => set(i, 'options', { choices: e.currentTarget.value.split('\n') })} />}
              {r.type === 'link' && <div class="inline-row">
                <select aria-label="Linked space" value={r.options?.space || ''} disabled={!!r.id} onChange={e => set(i, 'options', { ...r.options, space: e.currentTarget.value })}>
                  <option value="">Choose a space…</option>{boot.spaces.filter(s => s.id !== space.id).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                <label class="small"><input type="checkbox" checked={!!r.options?.multiple} onChange={e => set(i, 'options', { ...r.options, multiple: e.currentTarget.checked })} /> several</label>
              </div>}
            </td>
            <td><input type="checkbox" aria-label="Show on card" checked={!!r.on_card} onChange={e => set(i, 'on_card', e.currentTarget.checked)} /></td>
            <td><input type="checkbox" aria-label="Required" checked={!!r.required} onChange={e => set(i, 'required', e.currentTarget.checked)} /></td>
            {space.kind === 'program' && <td><input type="checkbox" aria-label="On the public form" checked={!!r.public} onChange={e => set(i, 'public', e.currentTarget.checked)} /></td>}
            <td><button class="icon-btn" aria-label="Remove field" onClick={() => confirm(`Remove "${r.label}"? Its values stay in history but disappear from records.`) && setRows(rows.filter((_, j) => j !== i))}><Trash2 size={14} /></button></td>
          </tr>
        ))}</tbody>
      </table>
      <div class="row-actions"><button class="btn ghost" onClick={() => setRows([...rows, { id: '', key: '', label: 'New field', type: 'text', options: {}, on_card: 0, required: 0, public: 0, position: rows.length }])}><Plus size={14} /> Add field</button><span class="grow" /><button class="btn primary" onClick={save}>Save fields</button></div>
    </div>
  );
}

function Access({ space, onSaved }: { space: Space; onSaved: () => void }) {
  const [members, setMembers] = useState<any[] | null>(null);
  const [def, setDef] = useState(space.default_level);
  const load = () => api(`/api/spaces/${space.id}/members`).then(r => setMembers(r.members)).catch(fail);
  useEffect(() => { load(); }, []);
  return (
    <div class="form wide">
      <label class="field"><span>Everyone on the team can</span>
        <select value={def} onChange={async e => { const v = e.currentTarget.value; try { await patch(`/api/spaces/${space.id}`, { default_level: v }); setDef(v); onSaved(); toast('Saved'); } catch (err) { fail(err); } }}>
          <option value="edit">View and edit</option><option value="view">View only</option><option value="none">Not see this space</option>
        </select></label>
      <p class="muted small">Owners and admins can always manage every space. Viewers can never edit. Set a person below to override the team default.</p>
      {!members ? <div class="skeleton-rows"><i /><i /></div> : (
        <table class="table compact">
          <thead><tr><th>Person</th><th>Role</th><th>Access to this space</th></tr></thead>
          <tbody>{members.map(m => (
            <tr key={m.id}><td>{m.name}<div class="muted small">{m.email}</div></td><td>{m.role}</td>
              <td>{m.role === 'owner' || m.role === 'admin' ? <span class="muted small">Manages everything</span> : (
                <select aria-label={`Access for ${m.name}`} value={m.level ?? ''} onChange={async e => {
                  const v = e.currentTarget.value || null;
                  try { await put(`/api/spaces/${space.id}/members`, { user_id: m.id, level: v }); load(); toast('Access updated'); } catch (err) { fail(err); }
                }}>
                  <option value="">Team default</option><option value="none">No access</option><option value="view">View</option><option value="edit">Edit</option><option value="manage">Manage (settings, delete)</option>
                </select>)}</td></tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}
