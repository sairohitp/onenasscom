import { useEffect, useState } from 'preact/hooks';
import { api, ApiError, del, patch, post, setCsrf } from '../api';
import { ArrowDown, ArrowUp, Copy, Download, Eye, Plus, Search, Trash2 } from '../icons';
import { cx, fail, Field, fullDate, linkClick, Me, navigate, plural, setQuery, toast, useLocation } from '../lib';
import { useApp } from '../main';
import { Dialog } from './Programs';
import { Frame } from './Portal';

export const FORM_TYPE: Record<string, string> = { application: 'Application', evaluation: 'Evaluation', survey: 'Survey', registration: 'Registration', feedback: 'Feedback', general: 'General' };
const Q_TYPE: Record<string, string> = {
  section: 'Section heading', short: 'Short answer', long: 'Paragraph', number: 'Number', email: 'Email', phone: 'Phone', url: 'Web link', date: 'Date',
  single: 'One choice (radio)', multi: 'Several choices (checkboxes)', dropdown: 'Dropdown', yesno: 'Yes or no', rating: 'Rating 1 to 5', score: 'Score (jury)',
};
type Q = { id: string; type: string; label: string; help?: string; required?: boolean; options?: string[]; max?: number; map?: string };

export function FormList() {
  const { boot, me } = useApp();
  const [forms, setForms] = useState<any[] | null>(null);
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [adding, setAdding] = useState(false);
  useEffect(() => { api('/api/forms').then(r => setForms(r.forms)).catch(fail); }, []);
  const list = (forms || []).filter(f => (!type || f.type === type) && (!q || f.title.toLowerCase().includes(q.toLowerCase())));
  return (
    <div class="page-pad">
      <header class="page-head">
        <div><h1>Forms</h1><p class="muted">Applications, jury evaluations, surveys, registrations and feedback.</p></div>
        {me.role !== 'applicant' && <button class="btn primary" onClick={() => setAdding(true)}><Plus size={15} /> New form</button>}
      </header>
      <div class="subbar flat">
        <label class="filter"><Search size={14} /><input placeholder="Find a form" value={q} onInput={e => setQ(e.currentTarget.value)} aria-label="Find a form" /></label>
        <select aria-label="Type" value={type} onChange={e => setType(e.currentTarget.value)}><option value="">All types</option>{Object.entries(FORM_TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      {!forms ? <div class="skeleton-rows"><i /><i /><i /></div> : !list.length ? <p class="muted pad">No forms yet.</p> : (
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Form</th><th>Type</th><th>Program</th><th>Linked to</th><th>Status</th><th class="num">Responses</th><th>Updated</th></tr></thead>
          <tbody>{list.map(f => (
            <tr key={f.id} onClick={() => navigate(`/forms/${f.id}`)}>
              <td class="title-cell"><a href={`/forms/${f.id}`} onClick={e => linkClick(e, `/forms/${f.id}`)}>{f.title}</a></td>
              <td>{FORM_TYPE[f.type]}</td><td>{boot.programs.find(p => p.id === f.program_id)?.short ?? <span class="muted">None</span>}</td>
              <td class="muted">{boot.spaces.find(s => s.id === f.space_id)?.name ?? ''}</td>
              <td><span class={cx('chip', f.status === 'open' && 'strong')}>{f.status === 'open' ? 'Open' : f.status === 'closed' ? 'Closed' : 'Draft'}</span></td>
              <td class="num">{f.responses}</td><td class="muted nowrap">{fullDate(f.updated_at).split(',')[0]}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {adding && <NewForm onClose={() => setAdding(false)} />}
    </div>
  );
}

function NewForm({ onClose }: { onClose: () => void }) {
  const { boot } = useApp();
  const [v, setV] = useState({ title: '', type: 'survey', program_id: '', space_id: '' });
  const campaigns = boot.spaces.filter(s => s.role === 'campaign' && (!v.program_id || s.program_id === v.program_id));
  return (
    <Dialog title="New form" onClose={onClose}>
      <form onSubmit={async e => { e.preventDefault(); try { const r = await post('/api/forms', v); navigate(`/forms/${r.id}`); } catch (err) { fail(err); } }}>
        <label class="field"><span>Title</span><input autoFocus required maxLength={200} value={v.title} onInput={e => setV({ ...v, title: e.currentTarget.value })} /></label>
        <label class="field"><span>Type</span><select value={v.type} onChange={e => setV({ ...v, type: e.currentTarget.value })}>{Object.entries(FORM_TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label class="field"><span>Program</span><select value={v.program_id} onChange={e => setV({ ...v, program_id: e.currentTarget.value })}><option value="">None</option>{boot.programs.map(p => <option key={p.id} value={p.id}>{p.short}</option>)}</select></label>
        {(v.type === 'application' || v.type === 'evaluation') && <label class="field"><span>Campaign</span><select value={v.space_id} onChange={e => setV({ ...v, space_id: e.currentTarget.value })}><option value="">Choose…</option>{campaigns.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        <div class="row-actions"><button type="button" class="btn" onClick={onClose}>Cancel</button><button class="btn primary">Create form</button></div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------- builder

export function FormPage({ id }: { id: string }) {
  const { boot } = useApp();
  const { query } = useLocation();
  const [f, setF] = useState<any>(null);
  const [dirty, setDirty] = useState(false);
  const [fields, setFields] = useState<Field[]>([]);
  const tab = query.get('tab') || 'build';
  useEffect(() => { api(`/api/forms/${id}`).then(r => setF(r.form)).catch(fail); }, [id]);
  useEffect(() => { if (f?.space_id) api(`/api/spaces/${f.space_id}?archived=1`).then(r => setFields(r.fields)).catch(() => setFields([])); }, [f?.space_id]);
  if (!f) return <div class="page-pad"><div class="skeleton-rows"><i /><i /><i /></div></div>;

  const set = (patchObj: any) => { setF({ ...f, ...patchObj }); setDirty(true); };
  const save = async (extra: any = {}) => {
    try { await patch(`/api/forms/${id}`, { title: f.title, type: f.type, description: f.description, questions: f.questions, settings: f.settings, program_id: f.program_id, space_id: f.space_id, ...extra }); setDirty(false); const r = await api(`/api/forms/${id}`); setF(r.form); toast('Saved'); } catch (e) { fail(e); }
  };
  const setQ = (i: number, q: Partial<Q>) => set({ questions: f.questions.map((x: Q, j: number) => j === i ? { ...x, ...q } : x) });
  const move = (i: number, d: number) => { const a = [...f.questions]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; set({ questions: a }); };
  const addQ = (type: string) => set({ questions: [...f.questions, { id: `q${Date.now().toString(36)}`, type, label: '', required: false, ...(type === 'score' ? { max: 10 } : {}), ...(['single', 'multi', 'dropdown'].includes(type) ? { options: ['Option 1', 'Option 2'] } : {}) }] });
  const link = `${location.origin}/f/${id}`;
  const space = boot.spaces.find(s => s.id === f.space_id);

  return (
    <div class="form-page">
      <header class="page-head pad-x">
        <div>
          <div class="crumb"><a href="/forms" onClick={e => linkClick(e, '/forms')}>Forms</a>{space && <> / <a href={`/campaigns/${space.id}`} onClick={e => linkClick(e, `/campaigns/${space.id}`)}>{space.name}</a></>}</div>
          <input class="title-input" aria-label="Form title" value={f.title} maxLength={200} onInput={e => set({ title: e.currentTarget.value })} />
        </div>
        <div class="toolbar">
          <span class={cx('chip', f.status === 'open' && 'strong')}>{f.status === 'open' ? 'Open' : f.status === 'closed' ? 'Closed' : 'Draft'}</span>
          <a class="btn" href={`/f/${id}`} target="_blank" rel="noopener"><Eye size={14} /> Preview</a>
          {f.status === 'open' && <button class="btn" onClick={() => navigator.clipboard.writeText(link).then(() => toast('Link copied'))}><Copy size={14} /> Copy link</button>}
          {f.status !== 'open' ? <button class="btn primary" onClick={() => save({ status: 'open' })}>{dirty ? 'Save and open' : 'Open for responses'}</button>
            : <button class="btn" onClick={() => save({ status: 'closed' })}>Close form</button>}
          {dirty && <button class="btn primary" onClick={() => save()}>Save</button>}
        </div>
      </header>
      <div class="tabs page-tabs pad-x" role="tablist">
        {[['build', 'Questions'], ['settings', 'Settings'], ['responses', 'Responses']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setQuery('tab', k)}>{l}</button>)}
      </div>

      {tab === 'build' && <div class="page-pad builder">
        <label class="field"><span>Introduction shown above the questions</span><textarea rows={3} maxLength={4000} value={f.description} onInput={e => set({ description: e.currentTarget.value })} /></label>
        <ol class="questions">
          {f.questions.map((q: Q, i: number) => (
            <li key={q.id} class={cx('question', q.type === 'section' && 'is-section')}>
              <div class="q-head">
                <select aria-label="Question type" value={q.type} onChange={e => setQ(i, { type: e.currentTarget.value, ...(['single', 'multi', 'dropdown'].includes(e.currentTarget.value) && !q.options ? { options: ['Option 1'] } : {}) })}>
                  {Object.entries(Q_TYPE).filter(([k]) => k !== 'score' || f.type === 'evaluation').map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
                <span class="grow" />
                {q.type !== 'section' && <label class="check-row small"><input type="checkbox" class="switch" checked={!!q.required} onChange={e => setQ(i, { required: e.currentTarget.checked })} /> Required</label>}
                <button class="icon-btn" aria-label="Move up" onClick={() => move(i, -1)}><ArrowUp size={14} /></button>
                <button class="icon-btn" aria-label="Move down" onClick={() => move(i, 1)}><ArrowDown size={14} /></button>
                <button class="icon-btn" aria-label="Remove question" onClick={() => set({ questions: f.questions.filter((_: Q, j: number) => j !== i) })}><Trash2 size={14} /></button>
              </div>
              <input class="q-label" placeholder={q.type === 'section' ? 'Section title' : 'Question'} value={q.label} maxLength={300} onInput={e => setQ(i, { label: e.currentTarget.value })} aria-label="Question text" />
              <input class="q-help" placeholder="Help text (optional)" value={q.help || ''} maxLength={600} onInput={e => setQ(i, { help: e.currentTarget.value })} aria-label="Help text" />
              {['single', 'multi', 'dropdown'].includes(q.type) && <label class="field"><span>Options, one per line</span>
                <textarea rows={Math.min(8, (q.options?.length || 1) + 1)} value={(q.options || []).join('\n')} onInput={e => setQ(i, { options: e.currentTarget.value.split('\n') })} onBlur={() => setQ(i, { options: (q.options || []).map(o => o.trim()).filter(Boolean) })} /></label>}
              {q.type === 'score' && <label class="field inline"><span>Maximum score</span><input type="number" min={1} max={100} value={q.max || 10} onInput={e => setQ(i, { max: Number(e.currentTarget.value) })} /></label>}
              {f.type === 'application' && space && q.type !== 'section' && <label class="field inline"><span>Saves into campaign field</span>
                <select value={q.map || ''} onChange={e => setQ(i, { map: e.currentTarget.value || undefined })}><option value="">Response only</option>
                  {fields.filter(x => x.type !== 'link' && x.type !== 'user').map(x => <option key={x.id} value={x.key}>{x.label}</option>)}</select></label>}
            </li>
          ))}
        </ol>
        <div class="add-q">
          <span class="muted small">Add</span>
          {['short', 'long', 'single', 'multi', 'dropdown', 'email', 'phone', 'url', 'number', 'date', 'yesno', 'rating', ...(f.type === 'evaluation' ? ['score'] : []), 'section'].map(t =>
            <button key={t} class="btn ghost small" onClick={() => addQ(t)}><Plus size={12} /> {Q_TYPE[t].replace(/ \(.*\)/, '')}</button>)}
        </div>
      </div>}

      {tab === 'settings' && <div class="page-pad narrow">
        <form class="form" onSubmit={e => { e.preventDefault(); save(); }}>
          <label class="field"><span>Type</span><select value={f.type} onChange={e => set({ type: e.currentTarget.value })}>{Object.entries(FORM_TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label class="field"><span>Program</span><select value={f.program_id || ''} onChange={e => set({ program_id: e.currentTarget.value || null })}><option value="">None</option>{boot.programs.map(p => <option key={p.id} value={p.id}>{p.short}</option>)}</select></label>
          {(f.type === 'application' || f.type === 'evaluation') && <label class="field"><span>Campaign</span>
            <select value={f.space_id || ''} onChange={e => set({ space_id: e.currentTarget.value || null })}><option value="">None</option>{boot.spaces.filter(s => s.role === 'campaign').map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
          <label class="check-row"><input type="checkbox" class="switch" checked={!!f.settings.login_required} disabled={f.type === 'application' || f.type === 'evaluation'} onChange={e => set({ settings: { ...f.settings, login_required: e.currentTarget.checked } })} /> People must sign in to respond</label>
          <label class="check-row"><input type="checkbox" class="switch" checked={!!f.settings.one_response} onChange={e => set({ settings: { ...f.settings, one_response: e.currentTarget.checked } })} /> One response per person (needs sign-in)</label>
          <div class="two-col">
            <label class="field"><span>Opens on</span><input type="date" value={f.settings.opens_at || ''} onChange={e => set({ settings: { ...f.settings, opens_at: e.currentTarget.value || null } })} /></label>
            <label class="field"><span>Closes after</span><input type="date" value={f.settings.closes_at || ''} onChange={e => set({ settings: { ...f.settings, closes_at: e.currentTarget.value || null } })} /></label>
          </div>
          <label class="field"><span>Maximum responses</span><input type="number" min={0} placeholder="No limit" value={f.settings.limit || ''} onInput={e => set({ settings: { ...f.settings, limit: Number(e.currentTarget.value) || null } })} /></label>
          <label class="field"><span>Message after submitting</span><textarea rows={2} maxLength={1000} value={f.settings.confirmation || ''} onInput={e => set({ settings: { ...f.settings, confirmation: e.currentTarget.value } })} /></label>
          <div class="row-actions">
            <button type="button" class="btn" onClick={async () => { try { const r = await post(`/api/forms/${id}/duplicate`); navigate(`/forms/${r.id}`); } catch (e) { fail(e); } }}><Copy size={14} /> Duplicate</button>
            <button type="button" class="btn danger" onClick={async () => { if (confirm('Delete this form and all its responses?')) { try { await del(`/api/forms/${id}`); navigate('/forms'); } catch (e) { fail(e); } } }}><Trash2 size={14} /> Delete</button>
            <span class="grow" /><button class="btn primary" disabled={!dirty}>Save</button>
          </div>
        </form>
      </div>}

      {tab === 'responses' && <Responses form={f} />}
    </div>
  );
}

function Responses({ form }: { form: any }) {
  const [list, setList] = useState<any[] | null>(null);
  useEffect(() => { api(`/api/forms/${form.id}/responses`).then(r => setList(r.responses)).catch(fail); }, [form.id]);
  const qs: Q[] = form.questions.filter((q: Q) => q.type !== 'section');
  const show = (v: any) => Array.isArray(v) ? v.join(', ') : v === true ? 'Yes' : v === false ? 'No' : v ?? '';
  const csv = () => {
    const cell = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
    const rows = [['Submitted', 'Email', ...qs.map(q => q.label)], ...(list || []).map(r => [new Date(r.created_at).toISOString(), r.email || '', ...qs.map(q => show(r.data[q.id]))])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
    a.download = `${form.title.replace(/[^\w]+/g, '-')}.csv`; a.click();
  };
  if (!list) return <div class="page-pad"><div class="skeleton-rows"><i /><i /><i /></div></div>;
  return (
    <div class="page-pad">
      <div class="subbar flat"><b>{plural(list.length, 'response')}</b><span class="grow" />{list.length > 0 && <button class="btn" onClick={csv}><Download size={14} /> Download CSV</button>}</div>
      {!list.length ? <p class="muted">No responses yet.</p> : (
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Submitted</th><th>From</th>{qs.slice(0, 8).map(q => <th key={q.id}>{q.label}</th>)}</tr></thead>
          <tbody>{list.map(r => <tr key={r.id}><td class="nowrap muted">{fullDate(r.created_at)}</td><td>{r.user_name || r.email || 'Anonymous'}</td>{qs.slice(0, 8).map(q => <td key={q.id} class="clip">{show(r.data[q.id])}</td>)}</tr>)}</tbody>
        </table></div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- public form

export function PublicForm({ id, me }: { id: string; me: Me | null }) {
  const [f, setF] = useState<any>(null);
  const [error, setError] = useState('');
  const [a, setA] = useState<Record<string, any>>({});
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api(`/api/public/form/${id}`).then(setF).catch(e => setError(e.message));
    if (me) api('/api/me').then(r => setCsrf(r.csrf)).catch(() => {});
  }, [id]);
  const submit = async (e: Event) => {
    e.preventDefault(); setBusy(true);
    try { const r = await post(`/api/public/form/${id}/submit`, { answers: a }); setDone(r.confirmation); }
    catch (err) { if ((err as ApiError).status === 401) location.assign(`/login?next=/f/${id}`); else fail(err); }
    setBusy(false);
  };
  const set = (k: string, v: any) => setA({ ...a, [k]: v });
  let body;
  if (error) body = <div class="portal-card"><h1>Form not available</h1><p class="muted">{error}</p></div>;
  else if (!f) body = <div class="portal-card" aria-busy="true"><div class="skeleton-rows"><i /><i /><i /></div></div>;
  else if (done) body = <div class="portal-card"><h1>{f.title}</h1><p>{done}</p></div>;
  else if (f.closed && !f.preview) body = <div class="portal-card"><h1>{f.title}</h1><p class="muted">{f.closed}</p></div>;
  else if (f.submitted && f.settings.one_response) body = <div class="portal-card"><h1>{f.title}</h1><p>You responded on {fullDate(f.submitted)}. Thank you.</p></div>;
  else if (f.settings.login_required && !me) body = <div class="portal-card"><h1>{f.title}</h1>{f.description && <p class="pre">{f.description}</p>}
    <p>Please sign in to continue. It takes a minute and lets you follow your submission.</p><a class="btn primary" href={`/login?next=/f/${id}`}>Sign in to fill in this form</a></div>;
  else body = (
    <form class="portal-card public-form" onSubmit={submit}>
      {f.preview && <p class="notice">Preview. This form is a draft, so submissions are turned off.</p>}
      <h1>{f.title}</h1>
      {f.description && <p class="pre muted">{f.description}</p>}
      {f.questions.map((q: Q) => q.type === 'section' ? <h2 key={q.id} class="form-section">{q.label}{q.help && <small class="muted">{q.help}</small>}</h2> : (
        <div class="field" key={q.id}>
          <label for={`a-${q.id}`}>{q.label}{q.required && <span class="req" aria-hidden="true"> *</span>}</label>
          {q.help && <small class="muted">{q.help}</small>}
          <Answer q={q} v={a[q.id]} onChange={v => set(q.id, v)} />
        </div>
      ))}
      <div class="row-actions"><button class="btn primary" disabled={busy || f.preview}>{busy ? 'Submitting…' : 'Submit'}</button></div>
    </form>
  );
  return <Frame me={me}><div class="portal-body">{body}</div></Frame>;
}

function Answer({ q, v, onChange }: { q: Q; v: any; onChange: (v: any) => void }) {
  const id = `a-${q.id}`, req = !!q.required;
  switch (q.type) {
    case 'long': return <textarea id={id} rows={5} required={req} maxLength={10000} value={v ?? ''} onInput={e => onChange(e.currentTarget.value)} />;
    case 'number': return <input id={id} type="number" required={req} value={v ?? ''} onInput={e => onChange(e.currentTarget.value)} />;
    case 'email': return <input id={id} type="email" required={req} value={v ?? ''} onInput={e => onChange(e.currentTarget.value)} autocomplete="email" />;
    case 'phone': return <input id={id} type="tel" required={req} value={v ?? ''} onInput={e => onChange(e.currentTarget.value)} autocomplete="tel" />;
    case 'url': return <input id={id} type="url" required={req} placeholder="https://" value={v ?? ''} onInput={e => onChange(e.currentTarget.value)} />;
    case 'date': return <input id={id} type="date" required={req} value={v ?? ''} onInput={e => onChange(e.currentTarget.value)} />;
    case 'dropdown': return <select id={id} required={req} value={v ?? ''} onChange={e => onChange(e.currentTarget.value)}><option value="">Choose…</option>{q.options?.map(o => <option key={o} value={o}>{o}</option>)}</select>;
    case 'single': return <div class="choices" role="radiogroup" id={id}>{q.options?.map(o => <label key={o} class="check-row"><input type="radio" name={q.id} required={req} checked={v === o} onChange={() => onChange(o)} /> {o}</label>)}</div>;
    case 'multi': return <div class="choices" id={id}>{q.options?.map(o => <label key={o} class="check-row"><input type="checkbox" checked={(v || []).includes(o)} onChange={e => onChange(e.currentTarget.checked ? [...(v || []), o] : (v || []).filter((x: string) => x !== o))} /> {o}</label>)}</div>;
    case 'yesno': return <div class="choices row" role="radiogroup" id={id}>{['Yes', 'No'].map(o => <label key={o} class="check-row"><input type="radio" name={q.id} required={req} checked={v === (o === 'Yes')} onChange={() => onChange(o === 'Yes')} /> {o}</label>)}</div>;
    case 'rating': return <div class="rating" role="radiogroup" id={id}>{[1, 2, 3, 4, 5].map(n => <label key={n} class={cx(v === n && 'on')}><input type="radio" name={q.id} required={req} checked={v === n} onChange={() => onChange(n)} />{n}</label>)}</div>;
    case 'score': return <input id={id} type="number" min={0} max={q.max} step={0.5} required={req} value={v ?? ''} onInput={e => onChange(e.currentTarget.value)} />;
    default: return <input id={id} type="text" required={req} maxLength={1000} value={v ?? ''} onInput={e => onChange(e.currentTarget.value)} />;
  }
}
