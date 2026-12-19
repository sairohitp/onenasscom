import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { ExternalLink, Pencil } from '../icons';
import { fail, linkClick, recordPath, shortDate, Space, useLocation } from '../lib';
import { useApp } from '../main';
import { Value } from './Fields';
import { Inspector } from './Inspector';

const HEAD_KEYS = ['sector', 'sub_sector', 'city', 'state', 'country', 'global_hq', 'india_hq', 'funding_stage', 'employees', 'founded_year'];

/** A startup or corporate: facts first, then everything the organisation touched across programs, grouped and dated. */
export function Profile({ space, id }: { space: Space; id: string }) {
  const { boot } = useApp();
  const { path } = useLocation();
  const [d, setD] = useState<any>(null);
  const [editing, setEditing] = useState(false);
  const load = () => api(`/api/items/${id}`).then(setD).catch(fail);
  useEffect(() => { setD(null); load(); }, [id]);
  const base = path.split('/')[1];
  if (!d) return <div class="page-pad"><div class="skeleton-title" /><div class="skeleton-rows"><i /><i /><i /><i /></div></div>;

  const { item, fields } = d;
  const val = (k: string) => item.data[k];
  const facts = fields.filter((f: any) => !['website', 'linkedin', 'description', 'notes'].includes(f.key) && val(f.key) != null && val(f.key) !== '' && !(Array.isArray(val(f.key)) && !val(f.key).length));
  const empty = fields.filter((f: any) => !facts.includes(f) && !['website', 'linkedin', 'description'].includes(f.key)).length;
  const head = HEAD_KEYS.map(k => val(k)).filter(Boolean).map(String);

  // Linked records, grouped by tracker and labelled with the program that owns it.
  const groups = new Map<string, any[]>();
  for (const b of d.backlinks) { const g = groups.get(b.space_id) || []; g.push(b); groups.set(b.space_id, g); }
  const people = [...groups.entries()].filter(([sid]) => boot.spaces.find(s => s.id === sid)?.role === 'contacts');
  const activity = [...groups.entries()].filter(([sid]) => boot.spaces.find(s => s.id === sid)?.role !== 'contacts');

  return (
    <div class="profile page-pad">
      <div class="crumb"><a href={`/${base}`} onClick={e => linkClick(e, `/${base}`)}>{space.name}</a></div>
      <header class="profile-head">
        <div class="logo-tile" aria-hidden="true">{item.title.slice(0, 1).toUpperCase()}</div>
        <div class="grow">
          <h1>{item.title}</h1>
          {head.length > 0 && <p class="muted">{head.join(', ')}</p>}
          <div class="row-links">
            {val('website') && <a href={val('website')} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> {String(val('website')).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>}
            {val('linkedin') && <a href={val('linkedin')} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> LinkedIn</a>}
          </div>
        </div>
        {(d.level === 'edit' || d.level === 'manage') && <button class="btn" onClick={() => setEditing(true)}><Pencil size={14} /> Edit details</button>}
      </header>

      <div class="stat-row">
        {activity.map(([sid, list]) => { const s = boot.spaces.find(x => x.id === sid); const p = boot.programs.find(x => x.id === s?.program_id);
          return <a key={sid} class="stat" href={`#g-${sid}`}><span class="muted small">{p ? `${p.short}: ` : ''}{s?.name}</span><b class="num">{list.length}</b></a>; })}
        {people.length > 0 && <a class="stat" href="#people"><span class="muted small">People</span><b class="num">{people.reduce((a, [, l]) => a + l.length, 0)}</b></a>}
      </div>

      <div class="profile-grid">
        <section class="block">
          <h2>Overview</h2>
          {val('description') && <p class="pre">{val('description')}</p>}
          <dl class="facts">{facts.map((f: any) => <div key={f.id}><dt>{f.label}</dt><dd><Value f={f} v={val(f.key)} refs={d.refs} users={boot.users} /></dd></div>)}</dl>
          {empty > 0 && <p class="muted small">{empty} more details are blank. Use Edit details to fill them in.</p>}
          {val('notes') && <><h3>Notes</h3><p class="pre">{val('notes')}</p></>}
        </section>
        <div>
          {people.length > 0 && <section class="block" id="people"><h2>People</h2>
            <ul class="rows">{people.flatMap(([, l]) => l).map(b => { const to = recordPath(boot.spaces.find(s => s.id === b.space_id), b.id, b.space_id);
              return <li key={b.id}><a class="row-link" href={to} onClick={e => linkClick(e, to)}><span class="grow truncate">{b.title}</span></a></li>; })}</ul></section>}
          {!activity.length && !people.length && <section class="block"><h2>Activity</h2><p class="muted small">Nothing links to {item.title} yet. Engagements, deliverables and applications that mention it will show here.</p></section>}
          {activity.map(([sid, list]) => {
            const s = boot.spaces.find(x => x.id === sid), p = boot.programs.find(x => x.id === s?.program_id);
            return (
              <section class="block" id={`g-${sid}`} key={sid}>
                <h2>{s?.name}{p && <span class="muted"> {p.short}</span>}</h2>
                <div class="table-wrap"><table class="table compact">
                  <thead><tr><th>Record</th><th>Status</th><th>Date</th></tr></thead>
                  <tbody>{list.slice(0, 100).map(b => { const to = recordPath(s, b.id, sid);
                    return <tr key={b.id}><td class="title-cell"><a href={to} onClick={e => linkClick(e, to)}>{b.title}</a></td><td>{s?.settings.hideStages ? '' : b.stage_name}</td><td class="nowrap muted">{b.date ? shortDate(b.date) : shortDate(new Date(b.updated_at).toISOString())}</td></tr>; })}</tbody>
                </table></div>
                {list.length > 100 && <p class="muted small">Showing 100 of {list.length}.</p>}
              </section>
            );
          })}
        </div>
      </div>
      {editing && <Inspector id={id} space={space} stages={d.stages} fields={fields} version={0} hideStages onClose={() => { setEditing(false); load(); }} />}
    </div>
  );
}
