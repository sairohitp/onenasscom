import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Plus, X } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, isAdmin, ok, recordPath, useApp, type Space } from '@/lib/app';
import { date, dateTime, dayName, dayOf, isoDay, isOverdue, time } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { useRows } from '@/hooks/use-rows';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { CellSelect } from '@/components/app/cell-select';
import { DataTable, useCursor } from '@/components/app/data-table';
import { DatePicker } from '@/components/app/fields';
import { activeFilters, clearFilters, FilterBuilder, type FilterField } from '@/components/app/filters';
import { PersonField, StartupField } from '@/components/app/picker';
import { DialogActions, ResponsiveDialog } from '@/components/app/responsive-dialog';
import { RowsTable, type Cols } from '@/components/app/rows-table';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { NotFound, useConfirm } from '@/components/app/states';

// ------------------------------------------------------------------------------------------- tasks

export type Task = { id: string; title: string; description: string; item_id: string | null; item_title: string | null; space_id: string | null; space_name: string | null;
  assignee_id: string | null; assignee_name: string | null; created_by: string; creator_name: string | null; due_on: string | null; status: 'todo' | 'doing' | 'done';
  priority: 'low' | 'medium' | 'high'; checklist: { text: string; done: boolean }[]; created_at: number };
const TASK_STATUS: Record<string, string> = { todo: 'To do', doing: 'In progress', done: 'Done' };
const PRIORITY: Record<string, string> = { high: 'High', medium: 'Medium', low: 'Low' };
const plusDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d); };
const ticked = (t: Pick<Task, 'checklist'>) => t.checklist.filter(c => c.done).length;

function Choice({ id, value, names, onChange }: { id: string; value: string; names: Record<string, string>; onChange: (v: string) => void }) {
  return <Select value={value} onValueChange={onChange}><SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(names).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>;
}

/** New or edited task (Accubate FIG. 22). In a startup pipeline the task is about one of its startups and can go to the founder. */
export function TaskDialog({ task, space, onClose, onSaved }: { task?: Task; space?: Space; onClose: () => void; onSaved: () => void }) {
  const { me } = useApp();
  const [t, setT] = useState<Partial<Task>>(task ?? { title: '', description: '', due_on: plusDays(7), status: 'todo', priority: 'low', checklist: [], ...(!space && { assignee_id: me.id, assignee_name: me.name }) });
  const [founder, setFounder] = useState<{ id: string; name: string } | null>(null);
  const [line, setLine] = useState('');
  const [busy, setBusy] = useState(false);
  const list = t.checklist ?? [];
  const add = () => { if (line.trim()) { setT({ ...t, checklist: [...list, { text: line.trim(), done: false }] }); setLine(''); } };
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    const v = line.trim() ? { ...t, checklist: [...list, { text: line.trim(), done: false }] } : t;
    try { if (task) await patch(`/api/me/tasks/${task.id}`, v); else await post('/api/me/tasks', v); ok(task ? 'Task saved' : 'Task added'); onSaved(); } catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={task ? 'Edit task' : 'New task'} className="sm:max-w-lg">
      <form onSubmit={save}>
        <FieldGroup className="gap-4">
          {space && <Field><FieldLabel htmlFor="tk-item">Startup</FieldLabel><StartupField id="tk-item" space={space} required value={t.item_id ? { id: t.item_id, title: t.item_title ?? '' } : null}
            onChange={i => { setT({ ...t, item_id: i.id, item_title: i.title }); setFounder(i.applicant_id ? { id: i.applicant_id, name: String(i.data.founder_name || 'Founder') } : null); }} /></Field>}
          <Field><FieldLabel htmlFor="tk-title">Title</FieldLabel><Input id="tk-title" required autoFocus={!space} maxLength={200} value={t.title ?? ''} onChange={e => setT({ ...t, title: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="tk-desc">Description</FieldLabel><Textarea id="tk-desc" rows={3} maxLength={5000} value={t.description ?? ''} onChange={e => setT({ ...t, description: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="tk-who">Assigned to</FieldLabel>
            <PersonField id="tk-who" required value={t.assignee_id ?? null} label={t.assignee_name ?? null} onChange={(id, name) => setT({ ...t, assignee_id: id, assignee_name: name })} />
            {founder && founder.id !== t.assignee_id && <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setT({ ...t, assignee_id: founder.id, assignee_name: founder.name })}>Assign to startup founder</Button>}
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field><FieldLabel htmlFor="tk-due">Due by</FieldLabel><DatePicker id="tk-due" required value={t.due_on} onChange={v => setT({ ...t, due_on: v })} /></Field>
            <Field><FieldLabel htmlFor="tk-status">Status</FieldLabel><Choice id="tk-status" value={t.status!} names={TASK_STATUS} onChange={v => setT({ ...t, status: v as Task['status'] })} /></Field>
            <Field><FieldLabel htmlFor="tk-priority">Priority</FieldLabel><Choice id="tk-priority" value={t.priority!} names={PRIORITY} onChange={v => setT({ ...t, priority: v as Task['priority'] })} /></Field>
          </div>
          <Field><FieldLabel htmlFor="tk-check">Checklist</FieldLabel>
            {list.length > 0 && <ul className="rounded-md border">{list.map((c, i) => (
              <li key={i} className="flex items-center gap-2 border-b px-2 py-1 last:border-b-0">
                <Checkbox checked={c.done} aria-label={c.text} onCheckedChange={v => setT({ ...t, checklist: list.map((x, j) => j === i ? { ...x, done: !!v } : x) })} />
                <span className={cn('min-w-0 flex-1 break-words', c.done && 'text-muted-foreground line-through')}>{c.text}</span>
                <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${c.text}`} onClick={() => setT({ ...t, checklist: list.filter((_, j) => j !== i) })}><X /></Button>
              </li>
            ))}</ul>}
            <div className="flex gap-2"><Input id="tk-check" placeholder="Add a step" maxLength={200} value={line} onChange={e => setLine(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
              <Button type="button" variant="outline" disabled={!line.trim()} onClick={add}>Add</Button></div>
          </Field>
          <DialogActions><Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !t.title?.trim() || !t.due_on || !t.assignee_id || (!!space && !t.item_id)}>{busy && <Spinner over />} {task ? 'Save' : 'Add task'}</Button></DialogActions>
        </FieldGroup>
      </form>
    </ResponsiveDialog>
  );
}

/** Tasks on the shared list. The page loads them, open ones first by due date, so its tabs can count them; ?task= opens one. */
export function TaskList({ id = 'tasks', scope, rows, error, reload, space, actions, empty }: {
  id?: string; scope?: string; rows: Task[] | null; error: string | null; reload: () => void; space?: Space; actions?: React.ReactNode; empty?: { title: string; action?: React.ReactNode };
}) {
  const { me, boot } = useApp();
  const { query } = useLocation();
  const [confirm, dialog] = useConfirm();
  const open = rows?.find(t => t.id === query.get('task'));
  const setStatus = (t: Task, status: string) => patch(`/api/me/tasks/${t.id}`, { status }).then(reload).catch(fail);
  const remove = async (t: Task) => {
    if (await confirm({ title: `Delete “${t.title}”?`, action: 'Delete task', destructive: true })) del(`/api/me/tasks/${t.id}`).then(() => { ok('Task deleted'); reload(); }).catch(fail);
  };
  const about = (t: Task) => t.item_id && recordPath({ id: t.item_id, space_id: t.space_id ?? undefined }, boot.spaces);
  const cols = useMemo<Cols<Task>>(() => [
    { id: 'title', label: 'Task', value: t => t.title, cell: t => <span className="flex min-w-0 items-center gap-2">
      <Checkbox checked={t.status === 'done'} aria-label={`Mark ${t.title} done`} onClick={e => e.stopPropagation()} onCheckedChange={v => setStatus(t, v ? 'done' : 'todo')} />
      <span className={cn('truncate', t.status === 'done' && 'text-muted-foreground line-through')}>{t.title}</span></span> },
    { id: 'record', label: space ? 'Startup' : 'Record', value: t => t.item_title, cell: t => { const to = about(t); return to ? <a href={to} className="hover:underline" onClick={e => { e.stopPropagation(); linkClick(e, to); }}>{t.item_title}</a> : t.item_title; } },
    { id: 'due', label: 'Due', kind: 'date', priority: true, value: t => t.due_on, cell: t => <span className={cn('tabular-nums', t.status !== 'done' && isOverdue(t.due_on) && 'font-medium text-destructive')}>{date(t.due_on)}</span> },
    { id: 'status', label: 'Status', kind: 'choice', names: TASK_STATUS, size: 130, value: t => t.status, cell: t => <CellSelect label={`Status of ${t.title}`} value={t.status} names={TASK_STATUS} onChange={v => setStatus(t, v)} /> },
    { id: 'priority', label: 'Priority', kind: 'choice', names: PRIORITY, size: 100, value: t => t.priority },
    { id: 'assignee', label: 'Assigned to', kind: 'choice', value: t => t.assignee_name },
    { id: 'from', label: 'Assigned by', kind: 'choice', value: t => t.creator_name },
    !space && { id: 'pipeline', label: 'Pipeline', kind: 'choice', value: t => t.space_name },
    { id: 'checklist', label: 'Checklist', end: true, size: 100, filter: false, value: t => t.checklist.length ? ticked(t) / t.checklist.length : null, cell: t => t.checklist.length ? <span className="tabular-nums">{ticked(t)} of {t.checklist.length}</span> : null },
    { id: 'added', label: 'Added', kind: 'moment', hidden: true, value: t => t.created_at },
  ], [space, boot.spaces]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    <RowsTable<Task> id={id} scope={scope} rows={rows} cols={cols} noun={['task', 'tasks']} error={error} reload={reload} sort="" text={t => t.description} actions={actions} empty={empty}
      onOpen={t => setQuery({ task: t.id })} activeId={open?.id}
      rowActions={t => [
        { label: t.status === 'done' ? 'Reopen' : 'Mark done', run: () => setStatus(t, t.status === 'done' ? 'todo' : 'done') }, { label: 'Edit', run: () => setQuery({ task: t.id }) },
        !!about(t) && { label: space ? 'Open startup' : 'Open record', run: () => navigate(about(t) as string) },
        (isAdmin(me) || t.created_by === me.id) && { label: 'Delete', run: () => remove(t), destructive: true },
      ]} />
    {open && <TaskDialog key={open.id} task={open} space={space} onClose={() => setQuery({ task: null })} onSaved={() => { setQuery({ task: null }); reload(); }} />}
    {dialog}
  </>;
}

export function Tasks() {
  const { me } = useApp();
  const { query } = useLocation();
  useCrumbs([{ label: 'Tasks' }]);
  const { rows, error, reload } = useRows<Task>('/api/me/tasks');
  const lists: Record<string, Task[] | null> = useMemo(() => ({ all: rows, assigned: rows && rows.filter(t => t.assignee_id === me.id), created: rows && rows.filter(t => t.created_by === me.id) }), [rows, me.id]);
  const tab = lists[query.get('tab') ?? ''] !== undefined ? query.get('tab')! : 'all';
  const add = me.role !== 'applicant' && <Button onClick={() => setQuery({ new: '1' })}><Plus /> New task</Button>;
  return (
    <Page>
      <PageHeader title="Tasks" actions={add} tabs={{ value: tab, onChange: v => setQuery({ tab: v === 'all' ? null : v }), items: [['all', 'All', rows?.length], ['assigned', 'Assigned to me', lists.assigned?.length], ['created', 'Assigned by me', lists.created?.length]] }} />
      <TaskList rows={lists[tab]!} error={error} reload={reload} empty={{ title: 'No tasks', action: add }} />
      {query.get('new') === '1' && <TaskDialog onClose={() => setQuery({ new: null })} onSaved={() => { setQuery({ new: null }); reload(); }} />}
    </Page>
  );
}

// ------------------------------------------------------------------------------------------- inbox

type Mail = { id: string; subject: string; sender: string; sent_at: number };
const mailCols: ColumnDef<Mail, any>[] = [
  { id: 'subject', header: 'Subject', accessorKey: 'subject', size: 420, enableSorting: false, enableHiding: false, meta: { label: 'Subject', priority: true }, cell: ({ row: { original: m } }) => <a href={`/inbox/${m.id}`} onClick={e => { e.stopPropagation(); linkClick(e, `/inbox/${m.id}`); }} className="font-medium hover:underline">{m.subject}</a> },
  { id: 'sender', header: 'From', accessorKey: 'sender', size: 220, enableSorting: false, meta: { label: 'From' } },
  { id: 'sent_at', header: 'Received', accessorKey: 'sent_at', size: 110, enableSorting: false, meta: { label: 'Received', priority: true }, cell: ({ row: { original: m } }) => <span className="tabular-nums text-muted-foreground" title={dateTime(m.sent_at)}>{time(m.sent_at)}</span> },
];

/** Announcements delivered to the signed-in person, by day (FR-USR-03). */
export function Inbox({ path }: { path: string }) {
  const id = path.split('/')[2];
  return id ? <MailPage key={id} id={id} /> : <MailList />;
}

function MailList() {
  useCrumbs([{ label: 'Inbox' }]);
  const { query } = useLocation();
  const [q, setQ] = useState(query.get('q') ?? '');
  const dq = useDebounced(q);
  useEffect(() => { setQuery({ q: dq || null }); }, [dq]);
  const source = useCursor<Mail>(`/api/me/inbox?q=${encodeURIComponent(dq)}`, { pageSize: 50 });
  return (
    <Page>
      <PageHeader title="Inbox" />
      <DataTable<Mail> id="inbox" columns={mailCols} source={source} noun={['mail', 'mails']} views={false} group={m => dayName(dayOf(m.sent_at))}
        search={{ value: q, onChange: setQ }} onOpen={m => navigate(`/inbox/${m.id}`)} empty={{ title: 'No mail yet' }} />
    </Page>
  );
}

function MailPage({ id }: { id: string }) {
  const [mail, setMail] = useState<{ subject: string; html: string; sender: string; sent_at: number } | null>(null);
  const [missing, setMissing] = useState(false);
  useCrumbs([{ label: 'Inbox', to: '/inbox' }, { label: mail?.subject || 'Mail' }]);
  useEffect(() => { api(`/api/me/inbox/${id}`).then(setMail).catch(e => e.status === 404 ? setMissing(true) : fail(e)); }, [id]);
  if (missing) return <NotFound what="mail" />;
  return (
    <Page>
      {!mail ? <><Skeleton className="h-8 w-80 max-w-full" /><Skeleton className="h-96 w-full" /></> : <>
        <PageHeader title={mail.subject} meta={[mail.sender && `From ${mail.sender}`, dateTime(mail.sent_at)].filter(Boolean).join(', ')} />
        <iframe title={mail.subject} sandbox="" className="h-[max(24rem,calc(100dvh-9rem))] w-full rounded-lg border bg-white" srcDoc={`<!doctype html><meta charset="utf-8"><body style="margin:0">${mail.html}</body>`} />
      </>}
    </Page>
  );
}

// ------------------------------------------------------------------------------------------- notifications

type Note = { id: string; kind: string; category: string; title: string; body: string; link: string; at: number; read_at: number | null };
export const NOTE_KINDS: [string, string][] = [['applications', 'Applications'], ['startups', 'Startups'], ['events', 'Events'], ['meetings', 'Meetings'], ['mentoring', 'Mentoring'], ['funding', 'Funding'], ['learning', 'Learning'], ['tasks', 'Tasks'], ['tickets', 'Tickets'], ['directory', 'Directory'], ['account', 'Account']];
const NOTE_LABEL = Object.fromEntries(NOTE_KINDS);
const noteFields: FilterField[] = [{ param: 'kind', label: 'Type', kind: 'choice', options: NOTE_KINDS.map(([value, label]) => ({ value, label })) }];
const noteCols: ColumnDef<Note, any>[] = [
  { id: 'title', header: 'Notification', accessorKey: 'title', size: 420, enableSorting: false, enableHiding: false, meta: { label: 'Notification', priority: true }, cell: ({ row: { original: n } }) => <span className={cn(!n.read_at && 'font-semibold')}>{!n.read_at && <span className="sr-only">Unread: </span>}{n.title}</span> },
  { id: 'body', header: 'Details', accessorKey: 'body', size: 420, enableSorting: false, meta: { label: 'Details' } },
  { id: 'kind', header: 'Type', accessorKey: 'category', size: 130, enableSorting: false, meta: { label: 'Type' }, cell: ({ row: { original: n } }) => NOTE_LABEL[n.category] ?? '' },
  { id: 'at', header: 'Time', accessorKey: 'at', size: 90, enableSorting: false, meta: { label: 'Time', priority: true }, cell: ({ row: { original: n } }) => <span className="tabular-nums text-muted-foreground" title={dateTime(n.at)}>{time(n.at)}</span> },
];

/** What happened, by day, newest first (FR-USR-01). Unread ones stand out until opened. */
export function Notifications() {
  useCrumbs([{ label: 'Notifications' }]);
  const { query } = useLocation();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [unread, setUnread] = useState(0);
  const only = query.get('tab') === 'unread', kinds = query.getAll('kind').map(k => `&kind=${encodeURIComponent(k)}`).join('');
  const source = useCursor<Note>(`/api/me/notifications?q=${encodeURIComponent(dq)}${only ? '&unread=1' : ''}${kinds}`, { pageSize: 50, onPage: p => setUnread((p as unknown as { unread: number }).unread) });
  const changed = () => dispatchEvent(new CustomEvent('notifications'));
  const readAll = async () => { try { await post('/api/me/notifications/read', { all: true }); source.reload(); changed(); } catch (e) { fail(e); } };
  const open = (n: Note) => {
    if (!n.read_at) { post('/api/me/notifications/read', { ids: [n.id] }).then(changed).catch(() => {}); source.update(n.id, { read_at: Date.now() }); setUnread(x => Math.max(0, x - 1)); }
    if (n.link) navigate(n.link);
  };
  return (
    <Page>
      <PageHeader title="Notifications" tabs={{ value: only ? 'unread' : 'all', onChange: v => setQuery({ tab: v === 'all' ? null : v }), items: [['all', 'All'], ['unread', 'Unread', unread]] }}
        actions={<><Button variant="outline" onClick={() => navigate('/account?tab=notifications')}>Settings</Button><Button variant="outline" disabled={!unread} onClick={readAll}>Mark all as read</Button></>} />
      <DataTable<Note> id="notifications" columns={noteCols} source={source} noun={['notification', 'notifications']} views={false} group={n => dayName(dayOf(n.at))}
        search={{ value: q, onChange: setQ }} filters={<FilterBuilder fields={noteFields} query={query} />} filterCount={activeFilters(noteFields, query)} onClearAll={() => setQuery(clearFilters(noteFields))}
        onOpen={open} empty={{ title: only ? 'Nothing unread' : 'No notifications yet' }} />
    </Page>
  );
}
