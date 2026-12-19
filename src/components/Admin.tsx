import { useEffect, useState } from 'preact/hooks';
import { api, patch, post } from '../api';
import { cx, fail, fullDate, toast } from '../lib';
import { useApp } from '../main';

const ROLES: Record<string, string> = { owner: 'Owner: everything, including admins', admin: 'Admin: all spaces, people and audit log', member: 'Member: spaces shared with the team', viewer: 'Viewer: read only', applicant: 'Applicant: own applications only' };

export function People() {
  const { me, reload } = useApp();
  const [users, setUsers] = useState<any[] | null>(null);
  const [show, setShow] = useState<'team' | 'applicants'>('team');
  const [inv, setInv] = useState({ email: '', name: '', role: 'member' });
  const load = () => api('/api/users').then(r => setUsers(r.users)).catch(fail);
  useEffect(() => { load(); }, []);
  const update = async (id: string, body: any) => { try { await patch(`/api/users/${id}`, body); await load(); reload(); toast('Updated'); } catch (e) { fail(e); } };
  const invite = async (e: Event) => {
    e.preventDefault();
    try { await post('/api/users', inv); setInv({ email: '', name: '', role: 'member' }); await load(); reload(); toast('Added. They can now sign in with Microsoft or Google.'); } catch (err) { fail(err); }
  };
  const owner = me.role === 'owner';
  const rows = users?.filter(u => (u.role === 'applicant') === (show === 'applicants')) || [];

  return (
    <div class="settings-page">
      <header class="bar-head"><div class="crumb big"><h1>People and access</h1></div></header>
      <div class="settings-body">
        <form class="panel inline-row" onSubmit={invite}>
          <label class="field grow"><span>Email</span><input type="email" required value={inv.email} onInput={e => setInv({ ...inv, email: e.currentTarget.value })} placeholder="name@nasscom.in" /></label>
          <label class="field"><span>Name</span><input value={inv.name} onInput={e => setInv({ ...inv, name: e.currentTarget.value })} /></label>
          <label class="field"><span>Role</span><select value={inv.role} onChange={e => setInv({ ...inv, role: e.currentTarget.value })}>
            {['member', 'viewer', ...(owner ? ['admin', 'owner'] : [])].map(r => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}</select></label>
          <button class="btn primary">Add person</button>
        </form>
        <p class="muted small">Anyone with an email at the staff domains can already sign in as a member. Add people here to give them a different role, or to let in someone outside those domains. Changing a role signs that person out everywhere.</p>
        <div class="seg" role="group"><button aria-pressed={show === 'team'} onClick={() => setShow('team')}>Team</button><button aria-pressed={show === 'applicants'} onClick={() => setShow('applicants')}>Applicants</button></div>
        {!users ? <div class="skeleton-rows"><i /><i /></div> : (
          <table class="table">
            <thead><tr><th>Person</th><th>Role</th><th>Last sign-in</th><th>Access</th></tr></thead>
            <tbody>{rows.map(u => {
              const locked = u.id === me.id || (!owner && (u.role === 'owner' || u.role === 'admin'));
              return (
                <tr key={u.id} class={cx(u.disabled && 'muted')}>
                  <td>{u.name}<div class="muted small">{u.email}</div></td>
                  <td><select aria-label={`Role for ${u.name}`} value={u.role} disabled={locked} title={ROLES[u.role]} onChange={e => update(u.id, { role: e.currentTarget.value })}>
                    {Object.keys(ROLES).filter(r => owner || !['owner', 'admin'].includes(r) || r === u.role).map(r => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}</select></td>
                  <td class="small">{u.last_login ? fullDate(u.last_login) : <span class="muted">Never</span>}</td>
                  <td><button class={cx('btn ghost', !u.disabled && 'danger')} disabled={locked} onClick={() => update(u.id, { disabled: !u.disabled })}>{u.disabled ? 'Turn on' : 'Turn off'}</button></td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
        <dl class="legend small">{Object.entries(ROLES).map(([k, v]) => <div key={k}><dt>{k}</dt><dd class="muted">{v.split(': ')[1]}</dd></div>)}</dl>
      </div>
    </div>
  );
}

export function AuditLog() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [more, setMore] = useState(true);
  const load = async (before?: number) => {
    try {
      const r = await api(`/api/audit${before ? `?before=${before}` : ''}`);
      setRows(x => [...(before ? x || [] : []), ...r.entries]); setMore(r.entries.length === 100);
    } catch (e) { fail(e); }
  };
  useEffect(() => { load(); }, []);
  return (
    <div class="settings-page">
      <header class="bar-head"><div class="crumb big"><h1>Audit log</h1></div></header>
      <div class="settings-body">
        <p class="muted small">Sign-ins, access changes, imports, exports, deletions and email sends. Entries cannot be edited from the app.</p>
        {!rows ? <div class="skeleton-rows"><i /><i /></div> : (
          <table class="table compact">
            <thead><tr><th>When</th><th>Who</th><th>What</th><th>Target</th><th>Detail</th><th>IP</th></tr></thead>
            <tbody>{rows.map(r => <tr key={r.id}><td class="nowrap small">{fullDate(r.at)}</td><td>{r.user_name || <span class="muted">system</span>}</td><td><code>{r.action}</code></td><td class="small">{r.target}</td><td class="small muted truncate-cell">{r.detail}</td><td class="small muted">{r.ip}</td></tr>)}</tbody>
          </table>
        )}
        {more && rows?.length ? <button class="btn ghost more" onClick={() => load(rows[rows.length - 1].at)}>Load older entries</button> : null}
      </div>
    </div>
  );
}
