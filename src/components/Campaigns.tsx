import { useEffect, useRef, useState } from 'preact/hooks';
import { api, post } from '../api';
import { Plus, Send, SpaceIcon, X } from '../icons';
import { fail, Field, fullDate, linkClick, plural, Space, Stage, toast, homeOf } from '../lib';

type Campaign = { id: string; subject: string; body: string; filter: any; status: string; author: string; created_at: number; total: number; sent: number; failed: number };

export function Campaigns({ space }: { space: Space }) {
  const [list, setList] = useState<Campaign[] | null>(null);
  const [mail, setMail] = useState(false);
  const [meta, setMeta] = useState<{ fields: Field[]; stages: Stage[] } | null>(null);
  const [editing, setEditing] = useState<Partial<Campaign> | null>(null);
  const load = () => api(`/api/spaces/${space.id}/campaigns`).then(r => { setList(r.campaigns); setMail(r.mail); }).catch(fail);
  useEffect(() => { load(); api(`/api/spaces/${space.id}?archived=1`).then(r => setMeta({ fields: r.fields, stages: r.stages })).catch(fail); }, []);
  useEffect(() => { if (list?.some(c => c.status === 'sending')) { const t = setTimeout(load, 15000); return () => clearTimeout(t); } }, [list]);
  const can = space.level !== 'view';

  return (
    <div class="settings-page">
      <header class="bar-head"><div class="crumb big">
        <a href={homeOf(space)} onClick={e => linkClick(e, homeOf(space))}><h1>{space.name}</h1></a><span class="muted">/ Campaigns</span></div>
        {can && !editing && <div class="toolbar"><button class="btn primary" onClick={() => setEditing({ subject: '', body: 'Dear {{name}},\n\n', filter: {} })}><Plus size={15} /> New email</button></div>}
      
        <a class="btn icon" href={homeOf(space)} aria-label="Close" title="Close" onClick={e => linkClick(e, homeOf(space))}><X size={16} /></a></header>
      <div class="settings-body">
        {!mail && <p class="notice">Sending is switched off until the mail sender is approved and connected. You can write, preview and save emails now; they can be sent once it is on.</p>}
        {editing && meta ? <Composer space={space} meta={meta} initial={editing} mail={mail} onDone={() => { setEditing(null); load(); }} />
          : !list ? <div class="skeleton-rows"><i /><i /></div>
          : !list.length ? <div class="empty-page"><h2>No emails yet</h2><p class="muted">Write one email and send it to everyone in {space.name}, or to one tag or stage. {'{{name}}'} and the other fields fill in for each person.</p></div>
          : (
            <table class="table">
              <thead><tr><th>Subject</th><th>Status</th><th class="num">Recipients</th><th class="num">Sent</th><th class="num">Failed</th><th>Created</th></tr></thead>
              <tbody>{list.map(c => (
                <tr key={c.id} onClick={() => c.status === 'draft' && can && setEditing(c)} class={c.status === 'draft' ? 'clickable' : ''}>
                  <td>{c.subject || <span class="muted">No subject</span>}</td><td><span class="chip">{c.status}</span></td>
                  <td class="num">{c.total || ''}</td><td class="num">{c.sent || ''}</td><td class="num">{c.failed || ''}</td>
                  <td class="small muted">{fullDate(c.created_at)} by {c.author}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
      </div>
    </div>
  );
}

function Composer({ space, meta, initial, mail, onDone }: { space: Space; meta: { fields: Field[]; stages: Stage[] }; initial: Partial<Campaign>; mail: boolean; onDone: () => void }) {
  const [c, setC] = useState({ id: initial.id, subject: initial.subject || '', body: initial.body || '', filter: initial.filter || {} });
  const [preview, setPreview] = useState<{ count: number; sample: any } | null>(null);
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const tags: string[] = [...new Set(meta.fields.filter(f => f.key === 'tags' || f.key === 'groups').flatMap(f => f.options?.choices || []))];

  const save = async () => { const r = await post(`/api/spaces/${space.id}/campaigns`, c); setC(x => ({ ...x, id: r.id })); return r.id as string; };
  const refresh = async () => { if (!c.subject.trim()) return; try { const id = await save(); setPreview(await post(`/api/campaigns/${id}/preview`)); } catch (e) { fail(e); } };
  useEffect(() => { const t = setTimeout(refresh, 600); return () => clearTimeout(t); }, [c.subject, c.body, JSON.stringify(c.filter)]);

  const insert = (key: string) => {
    const el = area.current!, tag = `{{${key}}}`;
    const s = el.selectionStart, e = el.selectionEnd;
    setC({ ...c, body: c.body.slice(0, s) + tag + c.body.slice(e) });
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = s + tag.length; });
  };
  const act = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e) { fail(e); } setBusy(false); };

  return (
    <div class="composer">
      <div class="form">
        <label class="field"><span>Send to</span>
          <select value={c.filter.tag ? `t:${c.filter.tag}` : c.filter.stage_id ? `s:${c.filter.stage_id}` : ''} onChange={e => {
            const v = e.currentTarget.value;
            setC({ ...c, filter: v.startsWith('t:') ? { tag: v.slice(2) } : v.startsWith('s:') ? { stage_id: v.slice(2) } : {} });
          }}>
            <option value="">Everyone in {space.name}</option>
            {tags.map(t => <option key={t} value={`t:${t}`}>Tagged {t}</option>)}
            {meta.stages.length > 1 && meta.stages.map(s => <option key={s.id} value={`s:${s.id}`}>Stage: {s.name}</option>)}
          </select></label>
        <label class="field"><span>Subject</span><input value={c.subject} maxLength={300} onInput={e => setC({ ...c, subject: e.currentTarget.value })} /></label>
        <div class="field"><label for="body">Message</label>
          <div class="merge-tags" aria-label="Insert a field">
            <span class="muted small">Insert:</span>
            <button type="button" class="chip" onClick={() => insert('name')}>{space.settings.titleLabel || 'Name'}</button>
            {meta.fields.filter(f => ['text', 'email', 'select', 'phone'].includes(f.type)).map(f => <button type="button" key={f.key} class="chip" onClick={() => insert(f.key)}>{f.label}</button>)}
          </div>
          <textarea id="body" ref={area} rows={14} value={c.body} onInput={e => setC({ ...c, body: e.currentTarget.value })} />
          <span class="muted small">Plain text. An unsubscribe link is added at the end of every email.</span>
        </div>
        <div class="row-actions">
          <button class="btn" onClick={onDone}>Back</button>
          <button class="btn" disabled={busy} onClick={() => act(async () => { await save(); toast('Draft saved'); onDone(); })}>Save draft</button>
          <span class="grow" />
          <button class="btn" disabled={busy || !mail} onClick={() => act(async () => { const id = await save(); await post(`/api/campaigns/${id}/test`); toast('Test sent to your inbox'); })}>Send me a test</button>
          <button class="btn primary" disabled={busy || !mail || !preview?.count} onClick={() => act(async () => {
            if (!confirm(`Send "${c.subject}" to ${plural(preview!.count, 'person', 'people')}? This cannot be undone.`)) return;
            const id = await save();
            await post(`/api/campaigns/${id}/send`, { count: preview!.count });
            toast(`Sending to ${plural(preview!.count, 'person', 'people')}`); onDone();
          })}><Send size={14} /> Send to {preview ? plural(preview.count, 'person', 'people') : '…'}</button>
        </div>
      </div>
      <aside class="panel preview" aria-label="Preview">
        <h3>Preview</h3>
        {!preview ? <p class="muted small">Add a subject to see who will receive this and how it reads.</p> : !preview.sample ? <p class="muted small">No one matches. Import contacts with an email address first.</p> : <>
          <p class="small"><span class="muted">To</span> {preview.sample.to} <span class="muted">and {plural(preview.count - 1, 'other')}</span></p>
          <p><b>{preview.sample.subject || 'No subject'}</b></p>
          <div class="pre small">{preview.sample.body}</div>
        </>}
      </aside>
    </div>
  );
}
