import { useEffect, useMemo, useState } from 'preact/hooks';
import { api, patch, post } from '../api';
import { ArrowDown, ArrowUp, Copy, Download, Plus, Search, Settings, Upload } from '../icons';
import { cx, fail, Field, fullDate, Item, linkClick, navigate, plural, setQuery, Space, Stage, toast, useLocation } from '../lib';
import { useApp } from '../main';
import { Refs } from './Fields';
import { Inspector } from './Inspector';
import { CampaignTable } from './Programs';

export function CampaignList() {
  const { boot } = useApp();
  const [q, setQ] = useState('');
  const [prog, setProg] = useState('');
  const [status, setStatus] = useState('');
  const list = boot.spaces.filter(s => s.role === 'campaign'
    && (!prog || s.program_id === prog) && (!status || (status === 'open') === !!s.settings.open)
    && (!q || s.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <div class="page-pad">
      <header class="page-head">
        <div><h1>Campaigns</h1><p class="muted">Every challenge, cohort and call for applications, across programs. Create one from its program.</p></div>
      </header>
      <div class="subbar flat">
        <label class="filter"><Search size={14} /><input placeholder="Find a campaign" value={q} onInput={e => setQ(e.currentTarget.value)} aria-label="Find a campaign" /></label>
        <select aria-label="Program" value={prog} onChange={e => setProg(e.currentTarget.value)}><option value="">All programs</option>{boot.programs.map(p => <option key={p.id} value={p.id}>{p.short}</option>)}</select>
        <select aria-label="Status" value={status} onChange={e => setStatus(e.currentTarget.value)}><option value="">Any status</option><option value="open">Accepting applications</option><option value="closed">Closed</option></select>
      </div>
      <CampaignTable list={list} />
    </div>
  );
}

type Data = { space: Space; level: string; stages: Stage[]; fields: Field[]; items: Item[]; refs: Refs };
const pick = (fields: Field[], ...keys: string[]) => fields.find(f => keys.includes(f.key));

/** A campaign: rounds across the top, then the applications table with each applicant's journey through the rounds. */
export function CampaignPage({ space }: { space: Space }) {
  const { boot, me, reload } = useApp();
  const { query } = useLocation();
  const [d, setD] = useState<Data | null>(null);
  const [forms, setForms] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ k: string; dir: 1 | -1 }>({ k: 'applied', dir: -1 });
  const [n, setN] = useState(100);
  const tab = query.get('tab') || 'applications';
  const round = query.get('round');
  const openId = query.get('item');
  const load = () => api<Data>(`/api/spaces/${space.id}`).then(setD).catch(fail);
  useEffect(() => { load(); api('/api/forms').then(r => setForms(r.forms.filter((f: any) => f.space_id === space.id))).catch(() => {}); }, [space.id]);

  const program = boot.programs.find(p => p.id === space.program_id);
  const admin = me.role !== 'applicant';
  const f = d && {
    applicant: pick(d.fields, 'founder_name', 'name', 'applicant_name', 'contact_name'), email: pick(d.fields, 'email', 'application_email'),
    status: pick(d.fields, 'round_status'), problem: pick(d.fields, 'problem_statement_addressed', 'problem_statement'), startup: pick(d.fields, 'startup'), submitted: pick(d.fields, 'submitted_on', 'applied_on'),
  };
  // Imported applications carry their original submission time; fall back to when the record was created.
  const applied = (i: Item) => (f?.submitted && i.data[f.submitted.key]) ? Date.parse(i.data[f.submitted.key]) || i.created_at : i.created_at;
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    d?.items.forEach(i => m.set(i.stage_id ?? '', (m.get(i.stage_id ?? '') ?? 0) + 1));
    return m;
  }, [d]);
  const rows = useMemo(() => {
    if (!d || !f) return [];
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const pos = (i: Item) => d.stages.find(s => s.id === i.stage_id)?.position ?? 0;
    const val = (i: Item): any => sort.k === 'title' ? i.title.toLowerCase() : sort.k === 'round' ? pos(i) : sort.k === 'score' ? i.score?.avg ?? -1
      : sort.k === 'status' ? String(i.data[f.status?.key ?? ''] ?? '') : applied(i);
    return d.items
      .filter(i => !round || i.stage_id === round)
      .filter(i => !words.length || words.every(w => `${i.title} ${JSON.stringify(i.data)}`.toLowerCase().includes(w)))
      .sort((a, b) => { const x = val(a), y = val(b); return (x > y ? 1 : x < y ? -1 : 0) * sort.dir; });
  }, [d, q, round, sort]);

  const toggleOpen = () => patch(`/api/spaces/${space.id}`, { settings: { open: !space.settings.open } }).then(reload).then(() => toast(space.settings.open ? 'Applications closed' : 'Applications open')).catch(fail);
  const appForm = forms.find(x => x.type === 'application');
  const copyLink = () => navigator.clipboard.writeText(appForm ? `${location.origin}/f/${appForm.id}` : `${location.origin}/apply/${space.key}`).then(() => toast('Application link copied'));
  const duplicate = async () => {
    const name = prompt('Name for the new campaign', space.name.replace(/20\d\d/, y => String(+y + 1)));
    if (!name) return;
    try { const r = await post(`/api/spaces/${space.id}/duplicate`, { name }); await reload(); navigate(`/campaigns/${r.id}`); toast('Campaign created with the same rounds and fields'); } catch (e) { fail(e); }
  };
  const Th = ({ k, children, cls }: { k: string; children: any; cls?: string }) => (
    <th class={cls} aria-sort={sort.k === k ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
      <button onClick={() => setSort({ k, dir: sort.k === k ? (-sort.dir as 1 | -1) : 1 })}>{children}{sort.k === k && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button>
    </th>
  );

  return (
    <div class="campaign">
      <header class="page-head pad-x">
        <div>
          <div class="crumb"><a href="/campaigns" onClick={e => linkClick(e, '/campaigns')}>Campaigns</a>{program && <> / <a href={`/programs/${program.id}`} onClick={e => linkClick(e, `/programs/${program.id}`)}>{program.short}</a></>}</div>
          <h1>{space.name}</h1>
        </div>
        <div class="toolbar">
          {admin && <label class="check-row"><input type="checkbox" class="switch" checked={!!space.settings.open} onChange={toggleOpen} /> Accepting applications</label>}
          <button class="btn" onClick={copyLink}><Copy size={14} /> Application link</button>
          {admin && <button class="btn" onClick={duplicate}><Copy size={14} /> Duplicate</button>}
          <a class="btn icon" href={`/s/${space.id}/settings`} aria-label="Rounds and fields" title="Rounds and fields" onClick={e => linkClick(e, `/s/${space.id}/settings`)}><Settings size={15} /></a>
        </div>
      </header>

      <ol class="rounds pad-x" aria-label="Rounds">
        <li><button aria-pressed={!round} onClick={() => setQuery('round', null)}><span class="muted small">All applications</span><b class="num">{(d?.items.length ?? 0).toLocaleString('en-IN')}</b></button></li>
        {d?.stages.map(s => <li key={s.id}><button aria-pressed={round === s.id} onClick={() => setQuery('round', round === s.id ? null : s.id)}>
          <span class="muted small truncate">{s.name}</span><b class="num">{(counts.get(s.id) ?? 0).toLocaleString('en-IN')}</b></button></li>)}
      </ol>

      <div class="tabs page-tabs pad-x" role="tablist">
        {[['applications', 'Applications'], ['evaluations', 'Evaluations'], ['forms', 'Forms']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setQuery('tab', k)}>{l}</button>)}
      </div>

      {!d || !f ? <div class="page-pad"><div class="skeleton-rows"><i /><i /><i /><i /><i /></div></div> : tab === 'forms' ? (
        <CampaignForms space={space} forms={forms} onChanged={() => api('/api/forms').then(r => setForms(r.forms.filter((x: any) => x.space_id === space.id)))} />
      ) : (
        <div class="page-pad">
          <div class="subbar flat">
            <label class="filter"><Search size={14} /><input placeholder={`Search ${plural(rows.length, 'application')}`} value={q} onInput={e => setQ(e.currentTarget.value)} aria-label="Search applications" /></label>
            <span class="grow" />
            <a class="btn" href={`/s/${space.id}/import`} onClick={e => linkClick(e, `/s/${space.id}/import`)}><Upload size={14} /> Import</a>
            <a class="btn" href={`/api/spaces/${space.id}/export`} download><Download size={14} /> Export</a>
          </div>
          {!d.items.length ? <div class="empty-page"><h2>No applications yet</h2><p class="muted">Open applications and share the link, or import last year's sheet.</p></div> : (
            <div class="table-wrap"><table class="table">
              <thead><tr>
                <Th k="title">Startup</Th>
                {tab === 'applications' ? <>{f.applicant && <th>Applicant</th>}{f.email && <th>Email</th>}{f.problem && <th>Problem statement</th>}<Th k="round">Journey</Th>{f.status && <Th k="status">Round status</Th>}<Th k="applied">Applied on</Th></>
                  : <><Th k="round">Round</Th><Th k="score" cls="num">Average score</Th><th class="num">Evaluators</th></>}
              </tr></thead>
              <tbody>{rows.slice(0, n).map(i => {
                const cur = d.stages.find(s => s.id === i.stage_id);
                return (
                  <tr key={i.id} class={cx(i.id === openId && 'active')} onClick={() => setQuery('item', i.id)}>
                    <td class="title-cell"><button class="link-btn" onClick={() => setQuery('item', i.id)}>{i.title}</button></td>
                    {tab === 'applications' ? <>
                      {f.applicant && <td>{i.data[f.applicant.key]}</td>}
                      {f.email && <td class="muted">{i.data[f.email.key]}</td>}
                      {f.problem && <td class="clip" title={i.data[f.problem.key]}>{i.data[f.problem.key]}</td>}
                      <td><Journey stages={d.stages} current={cur} /></td>
                      {f.status && <td>{i.data[f.status.key] && <span class={cx('chip', /reject|not/i.test(i.data[f.status.key]) && 'faint')}>{i.data[f.status.key]}</span>}</td>}
                      <td class="muted nowrap">{fullDate(applied(i)).split(',')[0]}</td>
                    </> : <><td>{cur?.name}</td><td class="num">{i.score?.avg ?? ''}</td><td class="num">{i.score?.n ?? 0}</td></>}
                  </tr>
                );
              })}</tbody>
            </table></div>
          )}
          {rows.length > n && <button class="btn ghost more" onClick={() => setN(n + 200)}>Show more ({(rows.length - n).toLocaleString('en-IN')} left)</button>}
          {tab === 'evaluations' && !space.settings.criteria?.length && <p class="muted small pad">No scoring criteria yet. Create an evaluation form under Forms; its score questions become the criteria.</p>}
        </div>
      )}
      {openId && d && <Inspector key={openId} id={openId} space={space} stages={d.stages} fields={d.fields} version={0} onClose={() => { setQuery('item', null); load(); }} />}
    </div>
  );
}

/** Rounds passed so far, as a row of steps. */
function Journey({ stages, current }: { stages: Stage[]; current?: Stage }) {
  const open = stages.filter(s => s.kind !== 'closed');
  const out = current?.kind === 'closed';
  const at = out ? -1 : open.findIndex(s => s.id === current?.id);
  return (
    <span class="journey" title={current?.name}>
      {open.map((s, i) => <i key={s.id} class={cx(i <= at && 'on', i === at && 'now')} />)}
      <small>{current?.name}</small>
    </span>
  );
}

function CampaignForms({ space, forms, onChanged }: { space: Space; forms: any[]; onChanged: () => void }) {
  const create = async (type: string) => {
    try {
      const r = await post('/api/forms', { type, space_id: space.id, program_id: space.program_id, title: `${space.name}: ${type === 'application' ? 'Application' : 'Evaluation'}` });
      navigate(`/forms/${r.id}`);
    } catch (e) { fail(e); }
  };
  return (
    <div class="page-pad">
      <div class="subbar flat">
        <span class="muted">Application forms create a record here for each submission. Evaluation forms give the jury their scoring sheet.</span><span class="grow" />
        <button class="btn" onClick={() => create('evaluation')}><Plus size={14} /> Evaluation form</button>
        <button class="btn primary" onClick={() => create('application')}><Plus size={14} /> Application form</button>
      </div>
      {!forms.length ? <p class="muted small pad">No forms for this campaign yet.</p> : (
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Form</th><th>Type</th><th>Status</th><th class="num">Responses</th></tr></thead>
          <tbody>{forms.map(x => <tr key={x.id} onClick={() => navigate(`/forms/${x.id}`)}><td class="title-cell"><a href={`/forms/${x.id}`} onClick={e => linkClick(e, `/forms/${x.id}`)}>{x.title}</a></td>
            <td class="cap">{x.type}</td><td class="cap">{x.status}</td><td class="num">{x.responses}</td></tr>)}</tbody>
        </table></div>
      )}
    </div>
  );
}
