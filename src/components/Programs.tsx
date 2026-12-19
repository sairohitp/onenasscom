import { useEffect, useState } from 'preact/hooks';
import { api, patch, post, put } from '../api';
import { Plus, Settings, X } from '../icons';
import { cx, fail, linkClick, navigate, Program, shortDate, Space, toast, useLocation } from '../lib';
import { useApp } from '../main';
import { SpaceView } from './SpaceView';

const ROLE_ORDER = ['engagements', 'deliverables', 'partnerships', 'tracker', 'tasks'];
const ROLE_TAB: Record<string, string> = { engagements: 'Engagements', deliverables: 'Deliverables', partnerships: 'Partnerships', tasks: 'Team tasks', tracker: '' };

export function ProgramList() {
  const { boot, me, reload } = useApp();
  const [adding, setAdding] = useState(false);
  const admin = me.role !== 'applicant';
  const count = (p: Program, role?: string) => boot.spaces.filter(s => s.program_id === p.id && (!role || s.role === role));
  return (
    <div class="page-pad">
      <header class="page-head">
        <div><h1>Programs</h1><p class="muted">Each program is a team that runs its own campaigns and trackers.</p></div>
        {admin && <button class="btn primary" onClick={() => setAdding(true)}><Plus size={15} /> New program</button>}
      </header>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Program</th><th class="num">Campaigns</th><th class="num">Trackers</th><th class="num">Records</th><th>Lead</th></tr></thead>
          <tbody>{boot.programs.map(p => {
            const lead = boot.users.find(u => u.id === p.lead_id);
            return (
              <tr key={p.id} onClick={() => navigate(`/programs/${p.id}`)}>
                <td class="title-cell"><a href={`/programs/${p.id}`} onClick={e => linkClick(e, `/programs/${p.id}`)}><b>{p.short}</b></a>{p.short !== p.name && <span class="muted"> {p.name}</span>}</td>
                <td class="num">{count(p, 'campaign').length}</td>
                <td class="num">{count(p).filter(s => s.role !== 'campaign').length}</td>
                <td class="num">{count(p).reduce((a, s) => a + (s.total ?? 0), 0).toLocaleString('en-IN')}</td>
                <td>{lead?.name ?? <span class="muted">Not set</span>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      {adding && <NewProgram onClose={() => setAdding(false)} onCreated={async id => { await reload(); navigate(`/programs/${id}`); }} />}
    </div>
  );
}

function NewProgram({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [v, setV] = useState({ name: '', short: '', description: '' });
  return (
    <Dialog title="New program" onClose={onClose}>
      <form onSubmit={async e => { e.preventDefault(); try { const r = await post('/api/programs', v); onCreated(r.id); } catch (err) { fail(err); } }}>
        <label class="field"><span>Name</span><input autoFocus required maxLength={80} value={v.name} onInput={e => setV({ ...v, name: e.currentTarget.value })} placeholder="Nasscom Innovation Partnership Program" /></label>
        <label class="field"><span>Short name</span><input maxLength={30} value={v.short} onInput={e => setV({ ...v, short: e.currentTarget.value })} placeholder="NIPP" /></label>
        <label class="field"><span>What it does</span><textarea rows={2} maxLength={500} value={v.description} onInput={e => setV({ ...v, description: e.currentTarget.value })} /></label>
        <p class="muted small">A team task board is created with it. Add campaigns and trackers from the program page.</p>
        <div class="row-actions"><button type="button" class="btn" onClick={onClose}>Cancel</button><button class="btn primary">Create program</button></div>
      </form>
    </Dialog>
  );
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: any; wide?: boolean }) {
  return (
    <div class="modal" role="dialog" aria-modal="true" aria-label={title} onKeyDown={e => e.key === 'Escape' && onClose()}>
      <div class="scrim" onClick={onClose} />
      <div class={cx('dialog-card', wide && 'wide')}>
        <header><h2>{title}</h2><button class="icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button></header>
        {children}
      </div>
    </div>
  );
}

/** One program: a dropdown to switch programs, then a tab per tracker it owns, plus campaigns, people and settings. */
export function ProgramPage({ id }: { id: string }) {
  const { boot, me, reload } = useApp();
  const { query } = useLocation();
  const program = boot.programs.find(p => p.id === id);
  const [detail, setDetail] = useState<any>(null);
  const [adding, setAdding] = useState<string | null>(null);
  useEffect(() => { setDetail(null); api(`/api/programs/${id}`).then(setDetail).catch(fail); }, [id]);
  if (!program) return <div class="empty-page"><h1>Program not found</h1></div>;

  const spaces = boot.spaces.filter(s => s.program_id === id);
  const trackers = spaces.filter(s => s.role !== 'campaign').sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
  const campaigns = spaces.filter(s => s.role === 'campaign');
  const tab = query.get('tab') || 'overview';
  const space = trackers.find(s => s.id === tab);
  const admin = me.role !== 'applicant';
  const tabs: [string, string][] = [['overview', 'Overview'], ...trackers.map(s => [s.id, ROLE_TAB[s.role] || s.name] as [string, string]), ['campaigns', 'Campaigns'], ['people', 'People'], ...(admin ? [['settings', 'Settings'] as [string, string]] : [])];

  return (
    <div class="program">
      <header class="page-head pad-x">
        <div class="switcher">
          <select aria-label="Program" value={id} onChange={e => navigate(`/programs/${e.currentTarget.value}${tab === 'overview' || tab === 'campaigns' || tab === 'people' || tab === 'settings' ? `?tab=${tab}` : ''}`)}>
            {boot.programs.map(p => <option key={p.id} value={p.id}>{p.short}</option>)}
          </select>
          <span class="muted">{program.name !== program.short ? program.name : program.description}</span>
        </div>
        {admin && <div class="toolbar">
          <button class="btn" onClick={() => setAdding('tracker')}><Plus size={14} /> Tracker</button>
          <button class="btn primary" onClick={() => setAdding('campaign')}><Plus size={14} /> Campaign</button>
        </div>}
      </header>
      <div class="tabs page-tabs pad-x" role="tablist">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => navigate(`/programs/${id}?tab=${k}`, true)}>{l}</button>)}
      </div>

      {space ? <SpaceView key={space.id} space={space} embedded />
        : tab === 'campaigns' ? <div class="page-pad"><CampaignTable list={campaigns} /></div>
        : tab === 'people' ? <div class="page-pad"><Members id={id} initial={detail?.members} lead={program.lead_id} /></div>
        : tab === 'settings' ? <div class="page-pad"><ProgramSettings program={program} spaces={spaces} onSaved={reload} /></div>
        : <div class="page-pad"><Overview program={program} trackers={trackers} campaigns={campaigns} detail={detail} /></div>}

      {adding && <NewSpace programId={id} role={adding} onClose={() => setAdding(null)} onCreated={async sid => { await reload(); setAdding(null); navigate(adding === 'campaign' ? `/campaigns/${sid}` : `/programs/${id}?tab=${sid}`); }} />}
    </div>
  );
}

function Overview({ program, trackers, campaigns, detail }: { program: Program; trackers: Space[]; campaigns: Space[]; detail: any }) {
  const tasks = trackers.find(s => s.role === 'tasks');
  return (
    <div class="overview">
      {program.description && <p class="lede">{program.description}</p>}
      <div class="stat-row">
        {trackers.map(s => (
          <a key={s.id} class="stat" href={`/programs/${program.id}?tab=${s.id}`} onClick={e => linkClick(e, `/programs/${program.id}?tab=${s.id}`)}>
            <span class="muted small">{ROLE_TAB[s.role] || s.name}</span><b class="num">{(s.total ?? 0).toLocaleString('en-IN')}</b>
            {s.role === 'tasks' && <span class="muted small">{(s.total ?? 0) - (s.finished ?? 0)} open</span>}
          </a>
        ))}
      </div>
      <section class="block"><h2>Campaigns</h2><CampaignTable list={campaigns} compact /></section>
      <div class="two-col">
        <section class="block"><h2>Forms</h2>
          {!detail ? <div class="skeleton-rows"><i /><i /></div> : !detail.forms.length ? <p class="muted small">No forms yet.</p> :
            <ul class="rows">{detail.forms.map((f: any) => <li key={f.id}><a class="row-link" href={`/forms/${f.id}`} onClick={e => linkClick(e, `/forms/${f.id}`)}><span class="grow truncate">{f.title}</span><span class="muted small">{f.type}</span><span class="num small">{f.responses}</span></a></li>)}</ul>}
        </section>
        <section class="block"><h2>Events</h2>
          {!detail ? <div class="skeleton-rows"><i /><i /></div> : !detail.events.length ? <p class="muted small">No events yet.</p> :
            <ul class="rows">{detail.events.map((e: any) => <li key={e.id}><a class="row-link" href={`/events/${e.id}`} onClick={x => linkClick(x, `/events/${e.id}`)}><span class="grow truncate">{e.title}</span><span class="muted small">{e.starts_at ? shortDate(e.starts_at.slice(0, 10)) : 'No date'}</span></a></li>)}</ul>}
        </section>
      </div>
      {!tasks && <p class="muted small">This program has no task board yet.</p>}
    </div>
  );
}

export function CampaignTable({ list, compact }: { list: Space[]; compact?: boolean }) {
  const { boot } = useApp();
  if (!list.length) return <p class="muted small">No campaigns yet.</p>;
  return (
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>Campaign</th>{!compact && <th>Program</th>}<th>Status</th><th class="num">Applications</th></tr></thead>
        <tbody>{list.map(s => {
          const p = boot.programs.find(x => x.id === s.program_id);
          return (
            <tr key={s.id} onClick={() => navigate(`/campaigns/${s.id}`)}>
              <td class="title-cell"><a href={`/campaigns/${s.id}`} onClick={e => linkClick(e, `/campaigns/${s.id}`)}>{s.name}</a></td>
              {!compact && <td>{p?.short ?? <span class="muted">None</span>}</td>}
              <td><span class={cx('chip', s.settings.open && 'strong')}>{s.settings.open ? 'Accepting applications' : 'Closed'}</span></td>
              <td class="num">{(s.total ?? 0).toLocaleString('en-IN')}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

function NewSpace({ programId, role, onClose, onCreated }: { programId: string; role: string; onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState(role === 'campaign' ? 'campaign' : 'tracker');
  return (
    <Dialog title={role === 'campaign' ? 'New campaign' : 'New tracker'} onClose={onClose}>
      <form onSubmit={async e => { e.preventDefault(); try { const r = await post(`/api/programs/${programId}/spaces`, { name, role: kind }); toast('Created'); onCreated(r.id); } catch (err) { fail(err); } }}>
        <label class="field"><span>Name</span><input autoFocus required maxLength={80} value={name} onInput={e => setName(e.currentTarget.value)}
          placeholder={role === 'campaign' ? 'Mobility Innovation Challenge 2027' : 'Engagements'} /></label>
        {role !== 'campaign' && <label class="field"><span>Kind</span><select value={kind} onChange={e => setKind(e.currentTarget.value)}>
          <option value="tracker">General tracker</option><option value="engagements">Engagements</option><option value="deliverables">Deliverables</option><option value="partnerships">Partnerships</option><option value="tasks">Task board</option>
        </select></label>}
        {role === 'campaign' && <p class="muted small">Starts with rounds (Submitted, Screening, Round 1, Jury round, Winners), application fields and scoring criteria. Change any of them in the campaign settings.</p>}
        <div class="row-actions"><button type="button" class="btn" onClick={onClose}>Cancel</button><button class="btn primary">Create</button></div>
      </form>
    </Dialog>
  );
}

function Members({ id, initial, lead }: { id: string; initial?: any[]; lead: string | null }) {
  const { boot, me } = useApp();
  const [list, setList] = useState<any[] | null>(null);
  useEffect(() => { if (initial) setList(initial); }, [initial]);
  if (!list) return <div class="skeleton-rows"><i /><i /><i /></div>;
  const admin = me.role !== 'applicant';
  const save = (next: any[]) => put(`/api/programs/${id}/members`, { members: next }).then(() => { setList(next); toast('Saved'); }).catch(fail);
  const others = boot.users.filter(u => !list.some(m => m.user_id === u.id));
  return (
    <div class="narrow">
      <p class="muted">People who run this program. Everyone on the Nasscom team can still see its records.</p>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th>{admin && <th />}</tr></thead>
        <tbody>{list.map(m => (
          <tr key={m.user_id}><td>{m.name}{m.user_id === lead && <span class="chip">Program lead</span>}</td><td class="muted">{m.email}</td>
            <td>{admin ? <select value={m.role} onChange={e => save(list.map(x => x.user_id === m.user_id ? { ...x, role: e.currentTarget.value } : x))}><option value="member">Member</option><option value="lead">Lead</option></select> : m.role}</td>
            {admin && <td><button class="btn ghost" onClick={() => save(list.filter(x => x.user_id !== m.user_id))}>Remove</button></td>}</tr>
        ))}</tbody>
      </table></div>
      {admin && others.length > 0 && <label class="field inline"><span>Add a team member</span>
        <select value="" onChange={e => { const u = boot.users.find(x => x.id === e.currentTarget.value); if (u) save([...list, { user_id: u.id, role: 'member', name: u.name, email: u.email }]); }}>
          <option value="">Choose…</option>{others.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select></label>}
    </div>
  );
}

function ProgramSettings({ program, spaces, onSaved }: { program: Program; spaces: Space[]; onSaved: () => Promise<void> }) {
  const { boot, me } = useApp();
  const [v, setV] = useState({ name: program.name, short: program.short, description: program.description, lead_id: program.lead_id || '' });
  const save = (body: any) => patch(`/api/programs/${program.id}`, body).then(onSaved).then(() => toast('Saved')).catch(fail);
  return (
    <div class="narrow">
      <form class="form" onSubmit={e => { e.preventDefault(); save(v); }}>
        <label class="field"><span>Name</span><input required maxLength={80} value={v.name} onInput={e => setV({ ...v, name: e.currentTarget.value })} /></label>
        <label class="field"><span>Short name</span><input maxLength={30} value={v.short} onInput={e => setV({ ...v, short: e.currentTarget.value })} /></label>
        <label class="field"><span>Description</span><textarea rows={2} maxLength={500} value={v.description} onInput={e => setV({ ...v, description: e.currentTarget.value })} /></label>
        <label class="field"><span>Program lead</span><select value={v.lead_id} onChange={e => setV({ ...v, lead_id: e.currentTarget.value })}><option value="">Not set</option>{boot.users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <div class="row-actions"><button class="btn primary">Save</button></div>
      </form>
      <h3>Trackers and campaigns</h3>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Name</th><th>Kind</th><th class="num">Records</th><th /></tr></thead>
        <tbody>{spaces.map(s => <tr key={s.id}><td>{s.name}</td><td class="muted">{s.role === 'campaign' ? 'Campaign' : ROLE_TAB[s.role] || 'Tracker'}</td><td class="num">{(s.total ?? 0).toLocaleString('en-IN')}</td>
          <td class="right"><a class="btn ghost" href={`/s/${s.id}/settings`} onClick={e => linkClick(e, `/s/${s.id}/settings`)}><Settings size={14} /> Fields and stages</a></td></tr>)}</tbody>
      </table></div>
      {me.role === 'owner' && <><h3>Archive</h3><p class="muted small">Hides the program. Its trackers and records stay in the database.</p>
        <button class="btn danger" onClick={() => confirm(`Archive ${program.short}?`) && save({ archived: true }).then(() => navigate('/programs'))}>Archive program</button></>}
    </div>
  );
}

