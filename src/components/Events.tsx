import { useEffect, useState } from 'preact/hooks';
import { api, ApiError, del, patch, post, put, setCsrf } from '../api';
import { Clock, Download, MapPin, Plus, Search, Ticket, Trash2 } from '../icons';
import { cx, dateTime, fail, fullDate, linkClick, Me, money, navigate, plural, setQuery, toast, useLocation } from '../lib';
import { useApp } from '../main';
import { Dialog } from './Programs';
import { Frame } from './Portal';

const MODE: Record<string, string> = { in_person: 'In person', online: 'Online', hybrid: 'Hybrid' };
const STATUS: Record<string, string> = { draft: 'Draft', published: 'Registrations open', closed: 'Closed' };
const REG: Record<string, string> = { pending: 'Awaiting payment', confirmed: 'Confirmed', cancelled: 'Cancelled', checked_in: 'Checked in' };

export function EventList() {
  const { boot, me } = useApp();
  const [d, setD] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  useEffect(() => { api('/api/events').then(setD).catch(fail); }, []);
  const today = new Date().toISOString().slice(0, 10);
  const list = (d?.events || []).filter((e: any) => !q || e.title.toLowerCase().includes(q.toLowerCase()));
  const upcoming = list.filter((e: any) => !e.starts_at || e.starts_at.slice(0, 10) >= today), past = list.filter((e: any) => e.starts_at && e.starts_at.slice(0, 10) < today);
  const table = (rows: any[]) => (
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Event</th><th>When</th><th>Program</th><th>Status</th><th class="num">Registered</th><th class="num">Checked in</th></tr></thead>
      <tbody>{rows.map(e => (
        <tr key={e.id} onClick={() => navigate(`/events/${e.id}`)}>
          <td class="title-cell"><a href={`/events/${e.id}`} onClick={x => linkClick(x, `/events/${e.id}`)}>{e.title}</a></td>
          <td class="nowrap">{dateTime(e.starts_at)}</td><td>{boot.programs.find(p => p.id === e.program_id)?.short ?? <span class="muted">None</span>}</td>
          <td><span class={cx('chip', e.status === 'published' && 'strong')}>{STATUS[e.status]}</span></td>
          <td class="num">{e.registered}</td><td class="num">{e.checked_in}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
  return (
    <div class="page-pad">
      <header class="page-head">
        <div><h1>Events</h1><p class="muted">Roundtables, pitch days and conferences: registrations, tickets and check-in.</p></div>
        {me.role !== 'applicant' && <button class="btn primary" onClick={() => setAdding(true)}><Plus size={15} /> New event</button>}
      </header>
      <div class="subbar flat"><label class="filter"><Search size={14} /><input placeholder="Find an event" value={q} onInput={e => setQ(e.currentTarget.value)} aria-label="Find an event" /></label></div>
      {!d ? <div class="skeleton-rows"><i /><i /><i /></div> : !list.length ? <p class="muted pad">No events yet.</p> : <>
        <h3>Upcoming</h3>{upcoming.length ? table(upcoming) : <p class="muted small">Nothing scheduled.</p>}
        {past.length > 0 && <><h3>Past</h3>{table(past)}</>}
      </>}
      {adding && <Dialog title="New event" onClose={() => setAdding(false)}><EventForm onSaved={id => navigate(`/events/${id}`)} /></Dialog>}
    </div>
  );
}

function EventForm({ event, onSaved }: { event?: any; onSaved: (id: string) => void }) {
  const { boot } = useApp();
  const [v, setV] = useState({ title: event?.title || '', program_id: event?.program_id || '', starts_at: event?.starts_at || '', ends_at: event?.ends_at || '', venue: event?.venue || '', mode: event?.mode || 'in_person', description: event?.description || '' });
  const set = (k: string, x: string) => setV({ ...v, [k]: x });
  return (
    <form class="form" onSubmit={async e => { e.preventDefault(); try { if (event) { await patch(`/api/events/${event.id}`, v); toast('Saved'); onSaved(event.id); } else { const r = await post('/api/events', v); onSaved(r.id); } } catch (err) { fail(err); } }}>
      <label class="field"><span>Title</span><input required maxLength={200} value={v.title} onInput={e => set('title', e.currentTarget.value)} /></label>
      <div class="two-col">
        <label class="field"><span>Starts</span><input type="datetime-local" value={v.starts_at} onInput={e => set('starts_at', e.currentTarget.value)} /></label>
        <label class="field"><span>Ends</span><input type="datetime-local" value={v.ends_at} onInput={e => set('ends_at', e.currentTarget.value)} /></label>
      </div>
      <div class="two-col">
        <label class="field"><span>Format</span><select value={v.mode} onChange={e => set('mode', e.currentTarget.value)}>{Object.entries(MODE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label class="field"><span>Program</span><select value={v.program_id} onChange={e => set('program_id', e.currentTarget.value)}><option value="">None</option>{boot.programs.map(p => <option key={p.id} value={p.id}>{p.short}</option>)}</select></label>
      </div>
      <label class="field"><span>Venue or meeting link</span><input maxLength={300} value={v.venue} onInput={e => set('venue', e.currentTarget.value)} /></label>
      <label class="field"><span>About the event</span><textarea rows={5} maxLength={8000} value={v.description} onInput={e => set('description', e.currentTarget.value)} /></label>
      <div class="row-actions"><button class="btn primary">{event ? 'Save' : 'Create event'}</button></div>
    </form>
  );
}

export function EventPage({ id }: { id: string }) {
  const { query } = useLocation();
  const [d, setD] = useState<any>(null);
  const tab = query.get('tab') || 'registrations';
  const load = () => api(`/api/events/${id}`).then(setD).catch(fail);
  useEffect(() => { load(); }, [id]);
  if (!d) return <div class="page-pad"><div class="skeleton-rows"><i /><i /><i /></div></div>;
  const e = d.event;
  const setStatus = (status: string) => patch(`/api/events/${id}`, { status }).then(load).then(() => toast(STATUS[status])).catch(fail);
  const confirmed = d.registrations.filter((r: any) => r.status === 'confirmed' || r.status === 'checked_in');
  const revenue = confirmed.reduce((a: number, r: any) => a + r.amount, 0);
  return (
    <div class="scroll">
      <header class="page-head pad-x">
        <div>
          <div class="crumb"><a href="/events" onClick={x => linkClick(x, '/events')}>Events</a></div>
          <h1>{e.title}</h1>
          <p class="muted small"><Clock size={12} /> {dateTime(e.starts_at)} <MapPin size={12} /> {e.venue || MODE[e.mode]}</p>
        </div>
        <div class="toolbar">
          <span class={cx('chip', e.status === 'published' && 'strong')}>{STATUS[e.status]}</span>
          {e.status !== 'draft' && <button class="btn" onClick={() => navigator.clipboard.writeText(`${location.origin}/e/${id}`).then(() => toast('Event link copied'))}>Copy public link</button>}
          {e.status === 'draft' && <button class="btn primary" onClick={() => setStatus('published')}>Open registrations</button>}
          {e.status === 'published' && <button class="btn" onClick={() => setStatus('closed')}>Close registrations</button>}
          {e.status === 'closed' && <button class="btn" onClick={() => setStatus('published')}>Reopen</button>}
        </div>
      </header>
      <div class="stat-row pad-x">
        <div class="stat"><span class="muted small">Registered</span><b class="num">{confirmed.length}</b></div>
        <div class="stat"><span class="muted small">Checked in</span><b class="num">{d.registrations.filter((r: any) => r.status === 'checked_in').length}</b></div>
        <div class="stat"><span class="muted small">Awaiting payment</span><b class="num">{d.registrations.filter((r: any) => r.status === 'pending').length}</b></div>
        <div class="stat"><span class="muted small">Collected</span><b class="num">{revenue ? money(revenue) : '₹0'}</b></div>
      </div>
      <div class="tabs page-tabs pad-x" role="tablist">
        {[['registrations', 'Registrations'], ['checkin', 'Check-in'], ['tickets', 'Tickets'], ['details', 'Details']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setQuery('tab', k)}>{l}</button>)}
      </div>
      <div class="page-pad">
        {tab === 'registrations' && <Registrations d={d} onChanged={load} />}
        {tab === 'checkin' && <CheckIn id={id} onChanged={load} />}
        {tab === 'tickets' && <Tickets d={d} onSaved={load} />}
        {tab === 'details' && <div class="narrow"><EventForm event={e} onSaved={load} />
          <h3>Delete</h3><button class="btn danger" onClick={async () => { if (confirm('Delete this event and its registrations?')) { try { await del(`/api/events/${id}`); navigate('/events'); } catch (err) { fail(err); } } }}><Trash2 size={14} /> Delete event</button></div>}
      </div>
    </div>
  );
}

function Registrations({ d, onChanged }: { d: any; onChanged: () => void }) {
  const [q, setQ] = useState('');
  const tickets = new Map<string, string>(d.tickets.map((t: any) => [t.id, t.name]));
  const list = d.registrations.filter((r: any) => !q || `${r.name} ${r.email} ${r.organization} ${r.code}`.toLowerCase().includes(q.toLowerCase()));
  const csv = () => {
    const cell = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
    const rows = [['Name', 'Email', 'Phone', 'Organisation', 'Ticket', 'Status', 'Amount (INR)', 'Code', 'Registered'],
      ...d.registrations.map((r: any) => [r.name, r.email, r.phone, r.organization, tickets.get(r.ticket_type_id), REG[r.status], r.amount / 100, r.code, new Date(r.created_at).toISOString()])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
    a.download = `${d.event.title.replace(/[^\w]+/g, '-')}-registrations.csv`; a.click();
  };
  const set = (id: string, status: string) => patch(`/api/registrations/${id}`, { status }).then(onChanged).catch(fail);
  return <>
    <div class="subbar flat"><label class="filter"><Search size={14} /><input placeholder={`Search ${plural(d.registrations.length, 'registration')}`} value={q} onInput={e => setQ(e.currentTarget.value)} aria-label="Search registrations" /></label>
      <span class="grow" />{d.registrations.length > 0 && <button class="btn" onClick={csv}><Download size={14} /> Download CSV</button>}</div>
    {!list.length ? <p class="muted">No registrations yet.</p> : <div class="table-wrap"><table class="table">
      <thead><tr><th>Name</th><th>Email</th><th>Organisation</th><th>Ticket</th><th>Status</th><th class="num">Paid</th><th>Code</th><th /></tr></thead>
      <tbody>{list.map((r: any) => <tr key={r.id}>
        <td>{r.name}</td><td class="muted">{r.email}</td><td>{r.organization}</td><td>{tickets.get(r.ticket_type_id)}</td>
        <td><span class={cx('chip', r.status === 'checked_in' && 'strong', r.status === 'cancelled' && 'faint')}>{REG[r.status]}</span></td>
        <td class="num">{r.amount ? money(r.amount) : ''}</td><td class="mono-code">{r.code}</td>
        <td class="right nowrap">{r.status === 'confirmed' && <button class="btn ghost" onClick={() => set(r.id, 'checked_in')}>Check in</button>}
          {r.status !== 'cancelled' && r.status !== 'checked_in' && <button class="btn ghost" onClick={() => confirm(`Cancel ${r.name}'s registration?${r.amount ? ' Refund the payment in Razorpay separately.' : ''}`) && set(r.id, 'cancelled')}>Cancel</button>}</td>
      </tr>)}</tbody>
    </table></div>}
  </>;
}

function CheckIn({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [code, setCode] = useState('');
  const [last, setLast] = useState<any>(null);
  const go = async (e: Event) => {
    e.preventDefault();
    try { const r = await post(`/api/events/${id}/checkin`, { code }); setLast({ ...r.registration, already: r.already }); setCode(''); onChanged(); }
    catch (err) { setLast({ error: (err as Error).message }); }
  };
  return (
    <div class="narrow">
      <form class="checkin" onSubmit={go}>
        <label class="field"><span>Ticket code</span><input autoFocus value={code} maxLength={12} autocomplete="off" placeholder="For example K7M2Q9XA" onInput={e => setCode(e.currentTarget.value.toUpperCase())} /></label>
        <button class="btn primary">Check in</button>
      </form>
      {last && <div class={cx('notice', last.error && 'bad')} role="status">{last.error ? last.error : <><b>{last.name}</b> {last.already ? 'was already checked in.' : 'is checked in.'} <span class="muted">{last.organization}</span></>}</div>}
      <p class="muted small">Attendees see their code on their ticket. Type it here, or use a barcode scanner that types into this box.</p>
    </div>
  );
}

function Tickets({ d, onSaved }: { d: any; onSaved: () => void }) {
  const [list, setList] = useState(d.tickets.map((t: any) => ({ id: t.id, name: t.name, price_rupees: t.price / 100, capacity: t.capacity ?? '', active: !!t.active, taken: t.taken })));
  const set = (i: number, k: string, v: any) => setList(list.map((t: any, j: number) => j === i ? { ...t, [k]: v } : t));
  const paid = list.some((t: any) => Number(t.price_rupees) > 0);
  return (
    <div>
      {paid && !d.payments && <p class="notice">Paid tickets need the Razorpay keys set up by the superadmin. Until then, people can only take free tickets.</p>}
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Ticket</th><th class="num">Price (₹)</th><th class="num">Seats</th><th class="num">Taken</th><th>On sale</th><th /></tr></thead>
        <tbody>{list.map((t: any, i: number) => <tr key={t.id || i}>
          <td><input aria-label="Ticket name" value={t.name} maxLength={80} onInput={e => set(i, 'name', e.currentTarget.value)} /></td>
          <td class="num"><input aria-label="Price in rupees" type="number" min={0} step={1} value={t.price_rupees} onInput={e => set(i, 'price_rupees', e.currentTarget.value)} /></td>
          <td class="num"><input aria-label="Seats" type="number" min={0} placeholder="No limit" value={t.capacity} onInput={e => set(i, 'capacity', e.currentTarget.value)} /></td>
          <td class="num">{t.taken ?? 0}</td>
          <td><input type="checkbox" class="switch" aria-label="On sale" checked={t.active} onChange={e => set(i, 'active', e.currentTarget.checked)} /></td>
          <td>{!t.taken && list.length > 1 && <button class="icon-btn" aria-label="Remove ticket" onClick={() => setList(list.filter((_: any, j: number) => j !== i))}><Trash2 size={14} /></button>}</td>
        </tr>)}</tbody>
      </table></div>
      <div class="row-actions">
        <button class="btn" onClick={() => setList([...list, { name: 'New ticket', price_rupees: 0, capacity: '', active: true }])}><Plus size={14} /> Add ticket type</button>
        <span class="grow" /><button class="btn primary" onClick={() => put(`/api/events/${d.event.id}/tickets`, { tickets: list }).then(onSaved).then(() => toast('Tickets saved')).catch(fail)}>Save tickets</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- public event page

export function PublicEvent({ id, me }: { id: string; me: Me | null }) {
  const { query } = useLocation();
  const [e, setE] = useState<any>(null);
  const [error, setError] = useState('');
  const [mine, setMine] = useState<any>(null);
  const [v, setV] = useState({ ticket_type_id: '', phone: '', organization: '' });
  const [busy, setBusy] = useState(false);
  const loadMine = () => me && api('/api/portal/registrations').then(r => setMine(r.registrations.find((x: any) => x.event_id === id && x.status !== 'pending') || null)).catch(() => {});
  useEffect(() => {
    api(`/api/public/event/${id}`).then(r => { setE(r); setV(x => ({ ...x, ticket_type_id: r.tickets.find((t: any) => t.left !== 0)?.id || '' })); }).catch(x => setError(x.message));
    if (me) { api('/api/me').then(r => setCsrf(r.csrf)).catch(() => {}); loadMine(); }
  }, [id]);
  const register = async (x: Event) => {
    x.preventDefault(); setBusy(true);
    try {
      const r = await post(`/api/portal/events/${id}/register`, v);
      if (r.pay_url) { location.assign(r.pay_url); return; }
      toast('You are registered'); await loadMine();
    } catch (err) { if ((err as ApiError).status === 409) await loadMine(); fail(err); }
    setBusy(false);
  };
  let body;
  if (error) body = <div class="portal-card"><h1>Event not available</h1><p class="muted">{error}</p></div>;
  else if (!e) body = <div class="portal-card" aria-busy="true"><div class="skeleton-rows"><i /><i /><i /></div></div>;
  else body = (
    <div class="portal-card">
      {query.get('payment') === 'pending' && <p class="notice">We have not received the payment confirmation yet. If money left your account, it will show here within a few minutes.</p>}
      <h1>{e.title}</h1>
      <p class="muted"><Clock size={13} /> {dateTime(e.starts_at)}{e.ends_at ? ` to ${dateTime(e.ends_at)}` : ''}<br /><MapPin size={13} /> {e.venue || MODE[e.mode]}</p>
      {e.description && <p class="pre">{e.description}</p>}
      {mine ? <div class="ticket">
        <Ticket size={18} /><div><b>You are registered</b><span class="muted small">{mine.ticket}{mine.amount ? `, paid ${money(mine.amount)}` : ''}</span></div>
        <div class="code"><span class="muted small">Ticket code</span><b>{mine.code}</b></div>
      </div> : !e.open ? <p class="muted">Registrations are closed.</p> : !me ? <a class="btn primary" href={`/login?next=/e/${id}`}>Sign in to register</a> : (
        <form class="form" onSubmit={register}>
          <fieldset class="field"><legend>Ticket</legend>
            {e.tickets.map((t: any) => <label key={t.id} class={cx('check-row ticket-option', t.left === 0 && 'muted')}>
              <input type="radio" name="ticket" required disabled={t.left === 0 || (t.price > 0 && !e.payments)} checked={v.ticket_type_id === t.id} onChange={() => setV({ ...v, ticket_type_id: t.id })} />
              <span class="grow">{t.name}</span><b>{money(t.price)}</b><small class="muted">{t.left === 0 ? 'Sold out' : t.left != null ? `${t.left} left` : ''}{t.price > 0 && !e.payments ? 'Online payment coming soon' : ''}</small>
            </label>)}
          </fieldset>
          <label class="field"><span>Organisation</span><input maxLength={200} value={v.organization} onInput={x => setV({ ...v, organization: x.currentTarget.value })} autocomplete="organization" /></label>
          <label class="field"><span>Phone</span><input type="tel" maxLength={30} value={v.phone} onInput={x => setV({ ...v, phone: x.currentTarget.value })} autocomplete="tel" /></label>
          <p class="muted small">Registering as {me.name} ({me.email}).</p>
          <button class="btn primary" disabled={busy || !v.ticket_type_id}>{busy ? 'Please wait…' : (e.tickets.find((t: any) => t.id === v.ticket_type_id)?.price ?? 0) > 0 ? 'Continue to payment' : 'Register'}</button>
        </form>
      )}
    </div>
  );
  return <Frame me={me}><div class="portal-body">{body}</div></Frame>;
}
