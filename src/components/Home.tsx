import { useEffect, useState } from 'preact/hooks';
import { api, post } from '../api';
import { CalendarDays, CircleAlert, Layers, Search, Timer } from '../icons';
import { openPalette } from './Sidebar';
import { SpaceIcon } from '../icons';
import { cx, fail, isOverdue, linkClick, shortDate, toast } from '../lib';
import { useApp } from '../main';

type Row = { id: string; title: string; ref: string; due_date: string | null; space_id: string; stage_name: string; stage_color: string };

function Rows({ rows, empty }: { rows: Row[] | null; empty: string }) {
  const { boot } = useApp();
  if (!rows) return <div class="skeleton-rows" aria-busy="true"><i /><i /><i /></div>;
  if (!rows.length) return <p class="muted small">{empty}</p>;
  return (
    <ul class="rows">
      {rows.map(r => {
        const s = boot.spaces.find(x => x.id === r.space_id);
        const to = `/s/${r.space_id}?item=${r.id}`;
        return (
          <li key={r.id}><a href={to} onClick={e => linkClick(e, to)} class="row-link">
            <span class="ref">{r.ref}</span><span class="truncate grow">{r.title}</span>
            <span class={`chip dot c-${r.stage_color}`}>{r.stage_name}</span>
            {r.due_date && <span class={cx('chip', isOverdue(r.due_date) && 'danger')}><CalendarDays size={12} />{shortDate(r.due_date)}</span>}
            {s && <SpaceIcon icon={s.icon} color={s.color} size={11} />}
          </a></li>
        );
      })}
    </ul>
  );
}

const QUICK: [string, string, string, (n: string) => string][] = [
  ['tracker', 'Update a tracker', '', n => `Open ${n} and move records between stages.`],
  ['directory', 'Import a spreadsheet', '/import', n => `Bring an Excel or CSV file into ${n}.`],
  ['crm', 'Send a mailing', '/campaigns', n => `Write one message and send it to ${n}.`],
  ['program', 'Review applications', '', n => `Score and move applicants in ${n}.`],
];

export function Home() {
  const { me, boot, reload } = useApp();
  const [data, setData] = useState<{ overdue: Row[]; soon: Row[]; mine: Row[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/api/home').then(setData).catch(fail); }, []);
  const h = new Date().getHours();
  const admin = me.role === 'owner' || me.role === 'admin';

  const starter = async () => {
    setBusy(true);
    try { await post('/api/spaces/starter'); await reload(); toast('Spaces created. Import your sheets from each space.'); } catch (e) { fail(e); }
    setBusy(false);
  };

  return (
    <div class="home">
      <header class="home-hero">
        <h1>{h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}, {me.name.split(' ')[0]}. What are we working on?</h1>
        <button class="hero-search" onClick={openPalette}><Search size={16} /><span>Search records, spaces and actions</span><kbd>⌘K</kbd></button>
      </header>

      {!!boot.spaces.length && (
        <div class="quick">
          {QUICK.map(([kind, verb, path, text]) => {
            const s = boot.spaces.find(x => x.kind === kind);
            if (!s) return null;
            const to = `/s/${s.id}${path}`;
            return (
              <a key={kind + path} href={to} onClick={e => linkClick(e, to)} class="quick-card">
                <SpaceIcon icon={s.icon} color={s.color} size={16} />
                <b>{verb}</b><span class="muted small">{text(s.name)}</span>
              </a>
            );
          })}
        </div>
      )}

      {!boot.spaces.length ? (
        <section class="panel onboarding">
          <h2>Set up your workspace</h2>
          {admin ? <>
            <p>Create the spaces that match your current sheets: Startups, Corporates, Contacts, Enterprise Connects, Partner Deliverables, Partnerships, a Mailing List and a sample program. Each starts empty; use Import in each space to bring your Excel data across.</p>
            <button class="btn primary" disabled={busy} onClick={starter}>{busy ? 'Creating…' : 'Create the starter spaces'}</button>
          </> : <p>No spaces have been shared with you yet. Ask an administrator for access.</p>}
        </section>
      ) : <>
        <div class="home-grid">
          <section class="panel"><h2><CircleAlert size={16} /> Overdue</h2><Rows rows={data?.overdue ?? null} empty="Nothing overdue." /></section>
          <section class="panel"><h2><CalendarDays size={16} /> Due this week</h2><Rows rows={data?.soon ?? null} empty="Nothing due in the next 7 days." /></section>
        </div>
        <section class="panel"><h2><Timer size={16} /> In progress, owned by you</h2><Rows rows={data?.mine ?? null} empty="Records you own in an active stage show up here." /></section>
        <section class="panel">
          <h2><Layers size={16} /> Spaces</h2>
          <div class="space-cards">
            {boot.spaces.map(s => {
              const pct = s.total ? Math.round(((s.finished ?? 0) / s.total) * 100) : 0;
              return (
                <a key={s.id} href={`/s/${s.id}`} onClick={e => linkClick(e, `/s/${s.id}`)} class="space-card">
                  <div class="space-card-head"><SpaceIcon icon={s.icon} color={s.color} size={14} /><b class="truncate">{s.name}</b><span class="ref">{s.key}</span></div>
                  <div class={`bar c-${s.color}`}><i style={{ width: `${pct}%` }} /></div>
                  <div class="space-card-foot muted small"><span>{(s.total ?? 0).toLocaleString('en-IN')} records</span><span>{pct}% closed</span></div>
                </a>
              );
            })}
          </div>
        </section>
      </>}
    </div>
  );
}
