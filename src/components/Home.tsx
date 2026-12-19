import { useEffect, useState } from 'preact/hooks';
import { api, patch, post } from '../api';
import { CalendarDays, Check, Plus, Search } from '../icons';
import { openPalette } from './Sidebar';
import { cx, dateTime, fail, fullDate, isOverdue, linkClick, recordPath, shortDate, toast } from '../lib';
import { useApp } from '../main';

type Row = { id: string; title: string; due_date: string | null; space_id: string; stage_name: string; priority?: string };

/** "My work": the person's own tasks and follow-ups first, then what is coming up and what the team changed. */
export function Home() {
  const { me, boot } = useApp();
  const [d, setD] = useState<any>(null);
  const load = () => api('/api/home').then(setD).catch(fail);
  useEffect(() => { load(); }, []);
  const h = new Date().getHours();
  const space = (id: string) => boot.spaces.find(s => s.id === id);
  const programOf = (id: string) => boot.programs.find(p => p.id === space(id)?.program_id);

  const done = async (r: Row) => {
    try {
      const s = await api(`/api/items/${r.id}`);
      const last = [...s.stages].reverse().find((g: any) => g.kind === 'done');
      if (!last) return;
      await patch(`/api/items/${r.id}`, { stage_id: last.id });
      setD({ ...d, tasks: d.tasks.filter((t: Row) => t.id !== r.id) }); toast('Task done');
    } catch (e) { fail(e); }
  };

  const Rows = ({ rows, empty, task }: { rows: Row[] | undefined; empty: string; task?: boolean }) => !rows ? <div class="skeleton-rows"><i /><i /><i /></div>
    : !rows.length ? <p class="muted small">{empty}</p> : (
      <ul class="rows">{rows.map(r => {
        const to = recordPath(space(r.space_id), r.id, r.space_id), p = programOf(r.space_id);
        return (
          <li key={r.id} class="row-with-action">
            {task && <button class="tick" aria-label={`Mark ${r.title} done`} title="Mark done" onClick={() => done(r)}><Check size={12} /></button>}
            <a href={to} onClick={e => linkClick(e, to)} class="row-link">
              <span class="truncate grow">{r.title}</span>
              {r.priority === 'High' && <span class="chip strong">High</span>}
              {!task && <span class="muted small">{space(r.space_id)?.name}</span>}
              {p && <span class="muted small">{p.short}</span>}
              {r.due_date && <span class={cx('chip', isOverdue(r.due_date) && 'danger')}><CalendarDays size={11} />{shortDate(r.due_date)}</span>}
            </a>
          </li>
        );
      })}</ul>
    );

  return (
    <div class="home page-pad">
      <header class="home-hero">
        <h1>{h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}, {me.name.split(' ')[0]}.</h1>
        <button class="hero-search" onClick={openPalette}><Search size={16} /><span>Search startups, corporates, records and pages</span><kbd>⌘K</kbd></button>
      </header>

      <QuickTask onAdded={load} />

      <div class="home-grid">
        <section class="panel"><h2>My tasks</h2><Rows rows={d?.tasks} task empty="No open tasks assigned to you. Add one above." /></section>
        <section class="panel"><h2>My follow-ups this week</h2><Rows rows={d?.due} empty="Nothing due. Set a follow-up date on any record you own and it shows here." /></section>
      </div>
      <div class="home-grid">
        <section class="panel"><h2>Upcoming events</h2>
          {!d ? <div class="skeleton-rows"><i /><i /></div> : !d.events.length ? <p class="muted small">No upcoming events.</p> :
            <ul class="rows">{d.events.map((e: any) => <li key={e.id}><a class="row-link" href={`/events/${e.id}`} onClick={x => linkClick(x, `/events/${e.id}`)}>
              <span class="grow truncate">{e.title}</span><span class="muted small nowrap">{dateTime(e.starts_at)}</span><span class="num small">{e.registered} registered</span></a></li>)}</ul>}
        </section>
        <section class="panel"><h2>Team activity</h2>
          {!d ? <div class="skeleton-rows"><i /><i /></div> : !d.activity.length ? <p class="muted small">No changes in the last two weeks.</p> :
            <ul class="rows">{d.activity.map((a: any, i: number) => { const to = recordPath(space(a.space_id), a.id, a.space_id);
              return <li key={i}><a class="row-link" href={to} onClick={x => linkClick(x, to)}>
                <span class="small"><b>{a.user_name || 'Someone'}</b> {a.field === 'created' ? 'added' : a.field === 'applied' ? 'received an application from' : 'updated'}</span>
                <span class="grow truncate">{a.title}</span><span class="muted small nowrap">{fullDate(a.at).split(',')[0]}</span></a></li>; })}</ul>}
        </section>
      </div>
    </div>
  );
}

/** One line to capture a task without leaving Home. */
function QuickTask({ onAdded }: { onAdded: () => void }) {
  const { boot, me } = useApp();
  const boards = boot.spaces.filter(s => s.role === 'tasks');
  const [title, setTitle] = useState('');
  const [board, setBoard] = useState(() => localStorage.getItem('task-board') || boards[0]?.id || '');
  const [due, setDue] = useState('');
  if (!boards.length) return null;
  const add = async (e: Event) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      await post(`/api/spaces/${board}/items`, { title: title.trim(), owner_id: me.id, due_date: due || null });
      localStorage.setItem('task-board', board); setTitle(''); setDue(''); toast('Task added'); onAdded();
    } catch (err) { fail(err); }
  };
  return (
    <form class="quick-task" onSubmit={add}>
      <Plus size={16} />
      <input aria-label="New task" placeholder="Add a task for yourself" value={title} maxLength={300} onInput={e => setTitle(e.currentTarget.value)} />
      <select aria-label="Program" value={board} onChange={e => setBoard(e.currentTarget.value)}>
        {boards.map(b => <option key={b.id} value={b.id}>{boot.programs.find(p => p.id === b.program_id)?.short ?? b.name}</option>)}
      </select>
      <input type="date" aria-label="Due date" value={due} onInput={e => setDue(e.currentTarget.value)} />
      <button class="btn primary" disabled={!title.trim()}>Add</button>
    </form>
  );
}
