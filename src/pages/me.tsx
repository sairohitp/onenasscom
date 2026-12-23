import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Bell, CheckSquare, Inbox as InboxIcon, Plus, Trash2 } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { ago, date, dateTime, isoDay, isOverdue, num, plural } from '@/lib/format';
import { linkClick, navigate } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { LoadMore, useCursor } from '@/components/app/data-table';
import { DatePicker } from '@/components/app/fields';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, useConfirm } from '@/components/app/states';

// ------------------------------------------------------------------------------------------- tasks

export type Task = { id: string; title: string; description: string; item_id: string | null; item_title: string | null; space_id: string | null; space_name: string | null;
  assignee_id: string | null; assignee_name: string | null; created_by: string; creator_name: string | null; due_on: string | null; status: 'todo' | 'doing' | 'done';
  priority: 'low' | 'medium' | 'high'; checklist: { text: string; done: boolean }[] };
export const TASK_STATUS: Record<string, string> = { todo: 'To do', doing: 'In progress', done: 'Done' };
const PRIORITY: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High' };
const plusDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d); };

/** Searches every account (three characters or more), so a task can go to a startup founder as well as to staff. */
export function UserPicker({ value, label, onChange, id }: { value: string | null; label: string | null; onChange: (id: string | null, name: string | null) => void; id?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [hits, setHits] = useState<{ id: string; name: string; email: string }[]>([]);
  useEffect(() => { if (dq.trim().length >= 3) api(`/api/users/search?q=${encodeURIComponent(dq)}`).then(r => setHits(r.rows)).catch(fail); else setHits([]); }, [dq]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button id={id} variant="outline" className="w-full justify-start font-normal">{label || <span className="text-muted-foreground">Search people</span>}</Button></PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Three characters or more" value={q} onValueChange={setQ} />
          <CommandList>
            {dq.trim().length >= 3 && <CommandEmpty>Nobody found.</CommandEmpty>}
            <CommandGroup>
              {value && <CommandItem onSelect={() => { onChange(null, null); setOpen(false); }}>Nobody</CommandItem>}
              {hits.map(h => <CommandItem key={h.id} value={h.id} onSelect={() => { onChange(h.id, h.name); setOpen(false); }}><span className="truncate">{h.name}</span><span className="ms-auto truncate text-xs text-muted-foreground">{h.email}</span></CommandItem>)}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Add New Task (FIG. 22): title and due date required, assignee search, status, priority and a checklist of sub-tasks. */
export function TaskDialog({ task, itemId, founder, onClose, onSaved }: { task?: Task | null; itemId?: string; founder?: { id: string; name: string } | null; onClose: () => void; onSaved: () => void }) {
  const [t, setT] = useState<Partial<Task>>(task ?? { title: '', description: '', due_on: plusDays(7), status: 'todo', priority: 'low', checklist: [], item_id: itemId ?? null });
  const [line, setLine] = useState('');
  const save = async () => {
    try { task ? await patch(`/api/me/tasks/${task.id}`, t) : await post('/api/me/tasks', t); ok(task ? 'Task saved' : 'Task created'); onSaved(); } catch (e) { fail(e); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={task ? 'Edit task' : 'Add new task'} className="sm:max-w-lg"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!t.title?.trim() || !t.due_on}>{task ? 'Save' : 'Create'}</Button></>}>
      <FieldGroup className="gap-4">
        <Field><FieldLabel htmlFor="tk-title">Title</FieldLabel><Input id="tk-title" autoFocus maxLength={200} value={t.title ?? ''} onChange={e => setT({ ...t, title: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="tk-desc">Description</FieldLabel><Textarea id="tk-desc" rows={3} value={t.description ?? ''} onChange={e => setT({ ...t, description: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="tk-who">Assignee</FieldLabel>
          <UserPicker id="tk-who" value={t.assignee_id ?? null} label={t.assignee_name ?? null} onChange={(id, name) => setT({ ...t, assignee_id: id, assignee_name: name })} />
          {founder && <Button variant="link" size="sm" className="self-start px-0" onClick={() => setT({ ...t, assignee_id: founder.id, assignee_name: founder.name })}>Assign to startup founder</Button>}
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field><FieldLabel>Due by</FieldLabel><DatePicker value={t.due_on ?? null} onChange={v => setT({ ...t, due_on: v })} /></Field>
          <Field><FieldLabel>Status</FieldLabel><Select value={t.status} onValueChange={v => setT({ ...t, status: v as Task['status'] })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(TASK_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
          <Field><FieldLabel>Priority</FieldLabel><Select value={t.priority} onValueChange={v => setT({ ...t, priority: v as Task['priority'] })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(PRIORITY).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
        </div>
        <Field><FieldLabel htmlFor="tk-check">Checklist</FieldLabel>
          {(t.checklist ?? []).map((c, i) => (
            <div key={i} className="flex items-center gap-2">
              <Checkbox checked={c.done} aria-label={c.text} onCheckedChange={v => setT({ ...t, checklist: t.checklist!.map((x, j) => j === i ? { ...x, done: !!v } : x) })} />
              <span className={cn('flex-1 text-sm', c.done && 'text-muted-foreground line-through')}>{c.text}</span>
              <Button variant="ghost" size="icon-sm" aria-label="Remove item" onClick={() => setT({ ...t, checklist: t.checklist!.filter((_, j) => j !== i) })}><Trash2 /></Button>
            </div>
          ))}
          <div className="flex gap-2"><Input id="tk-check" placeholder="Add a sub-task" value={line} onChange={e => setLine(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && line.trim()) { e.preventDefault(); setT({ ...t, checklist: [...(t.checklist ?? []), { text: line.trim(), done: false }] }); setLine(''); } }} />
            <Button variant="outline" disabled={!line.trim()} onClick={() => { setT({ ...t, checklist: [...(t.checklist ?? []), { text: line.trim(), done: false }] }); setLine(''); }}>Add</Button></div>
        </Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

/** A list of tasks with status chips; used on the Tasks page and on a startup's Tasks tab. */
export function TaskList({ url, itemId, founder, canAdd }: { url: string; itemId?: string; founder?: { id: string; name: string } | null; canAdd: boolean }) {
  const { me } = useApp();
  const [rows, setRows] = useState<Task[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [status, setStatus] = useState('all');
  const [edit, setEdit] = useState<Task | null | undefined>(undefined);
  const [confirm, confirmDialog] = useConfirm();
  const load = () => api(`${url}${url.includes('?') ? '&' : '?'}status=${status === 'all' ? '' : status}`).then(r => setRows(r.rows)).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [url, status]);
  const setStatusOf = async (t: Task, s: Task['status']) => { try { await patch(`/api/me/tasks/${t.id}`, { status: s }); load(); } catch (e) { fail(e); } };
  const remove = async (t: Task) => {
    if (!await confirm({ title: `Delete “${t.title}”?`, action: 'Delete task', destructive: true })) return;
    try { await del(`/api/me/tasks/${t.id}`); load(); } catch (e) { fail(e); }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={status} onValueChange={v => v && setStatus(v)}>
          <ToggleGroupItem value="all">All</ToggleGroupItem>{Object.entries(TASK_STATUS).map(([k, l]) => <ToggleGroupItem key={k} value={k}>{l}</ToggleGroupItem>)}
        </ToggleGroup>
        {canAdd && <Button size="sm" className="ms-auto" onClick={() => setEdit(null)}><Plus /> Add new task</Button>}
      </div>
      {err ? <LoadError message={err} retry={load} /> : !rows ? <Skeleton className="h-40 w-full" /> : !rows.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><CheckSquare /></EmptyMedia><EmptyTitle>No tasks</EmptyTitle><EmptyDescription>Tasks assigned to or by you show here.</EmptyDescription></EmptyHeader>
          {canAdd && <EmptyContent><Button onClick={() => setEdit(null)}><Plus /> Add new task</Button></EmptyContent>}</Empty>
      ) : (
        <ItemGroup className="gap-2">{rows.map(t => {
          const done = t.checklist.filter(c => c.done).length;
          const mine = isAdmin(me) || t.created_by === me.id;
          return (
            <Item key={t.id} variant="outline" size="sm">
              <Checkbox checked={t.status === 'done'} aria-label={`Mark ${t.title} done`} onCheckedChange={v => setStatusOf(t, v ? 'done' : 'todo')} />
              <ItemContent className="min-w-0 cursor-pointer" onClick={() => setEdit(t)}>
                <ItemTitle className={cn(t.status === 'done' && 'text-muted-foreground line-through')}>{t.title}</ItemTitle>
                <ItemDescription className="flex flex-wrap gap-x-3">
                  <span className={cn(t.status !== 'done' && isOverdue(t.due_on) && 'font-medium text-destructive')}>Due {date(t.due_on)}</span>
                  {t.assignee_name && <span>To {t.assignee_name}</span>}
                  {t.creator_name && t.created_by !== me.id && <span>From {t.creator_name}</span>}
                  {t.item_title && !itemId && <span>{t.item_title}</span>}
                  {t.checklist.length > 0 && <span className="tabular-nums">{done}/{t.checklist.length} done</span>}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Badge variant="outline" className="font-normal">{PRIORITY[t.priority]}</Badge>
                <Select value={t.status} onValueChange={v => setStatusOf(t, v as Task['status'])}><SelectTrigger size="sm" className="w-32" aria-label="Status"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(TASK_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
                {mine && <Button variant="ghost" size="icon-sm" aria-label="Delete task" onClick={() => remove(t)}><Trash2 /></Button>}
              </ItemActions>
            </Item>
          );
        })}</ItemGroup>
      )}
      {edit !== undefined && <TaskDialog task={edit} itemId={itemId} founder={founder} onClose={() => setEdit(undefined)} onSaved={() => { setEdit(undefined); load(); }} />}
      {confirmDialog}
    </div>
  );
}

export function Tasks() {
  const { me } = useApp();
  useCrumbs([{ label: 'Tasks' }]);
  const [scope, setScope] = useState('all');
  return (
    <Page>
      <PageHeader title="Tasks" description="Tasks assigned to you or by you." />
      <ToggleGroup type="single" variant="outline" size="sm" className="self-start" value={scope} onValueChange={v => v && setScope(v)}>
        <ToggleGroupItem value="all">All</ToggleGroupItem><ToggleGroupItem value="assigned">Assigned to me</ToggleGroupItem><ToggleGroupItem value="created">Assigned by me</ToggleGroupItem>
      </ToggleGroup>
      <TaskList url={`/api/me/tasks?scope=${scope}`} canAdd={me.role !== 'applicant'} />
    </Page>
  );
}

// ------------------------------------------------------------------------------------------- inbox

type Mail = { id: string; subject: string; sent_at: number; type: string };

/** Mail delivered to the signed-in person (FR-USR-03). */
export function Inbox({ path }: { path: string }) {
  const id = path.split('/')[2];
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const src = useCursor<Mail>(id ? null : `/api/me/inbox?q=${encodeURIComponent(dq)}`, { pageSize: 50 });
  const [open, setOpen] = useState<{ subject: string; html: string; sender: string; sent_at: number } | null>(null);
  useCrumbs(id ? [{ label: 'Inbox', to: '/inbox' }, { label: open?.subject || 'Mail' }] : [{ label: 'Inbox' }]);
  useEffect(() => { setOpen(null); if (id) api(`/api/me/inbox/${id}`).then(setOpen).catch(fail); }, [id]);
  if (id) return (
    <Page>
      <div><Button variant="ghost" size="sm" onClick={() => navigate('/inbox')}><ArrowLeft /> Inbox</Button></div>
      {!open ? <Skeleton className="h-96 w-full" /> : <>
        <PageHeader title={open.subject} description={`${open.sender ? `From ${open.sender}, ` : ''}${dateTime(open.sent_at)}`} />
        <iframe title={open.subject} sandbox="" className="h-[70vh] w-full rounded-lg border bg-white" srcDoc={`<!doctype html><meta charset="utf-8"><body style="margin:0">${open.html}</body>`} />
      </>}
    </Page>
  );
  return (
    <Page>
      <PageHeader title="Inbox" description="Announcements and mail sent to you from here." />
      <Input className="sm:w-72" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search inbox" />
      {src.error ? <LoadError message={src.error} retry={src.reload} /> : src.loading && !src.rows.length ? <Skeleton className="h-40 w-full" /> : !src.rows.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><InboxIcon /></EmptyMedia><EmptyTitle>No mail yet</EmptyTitle><EmptyDescription>Mail delivered to you from here is listed here.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{plural(src.total, 'mail')}</p>
          <ItemGroup className="gap-2">{src.rows.map(m => (
            <Item key={m.id} variant="outline" size="sm" asChild>
              <a href={`/inbox/${m.id}`} onClick={e => linkClick(e, `/inbox/${m.id}`)}>
                <ItemContent><ItemTitle>{m.subject}</ItemTitle></ItemContent>
                <ItemActions><Badge variant="outline" className="font-normal">{m.type}</Badge><span className="text-sm text-muted-foreground">{dateTime(m.sent_at)}</span></ItemActions>
              </a>
            </Item>
          ))}</ItemGroup>
          <LoadMore source={src} />
        </>
      )}
    </Page>
  );
}

// ------------------------------------------------------------------------------------------- notifications

type Note = { id: string; kind: string; title: string; body: string; link: string; at: number; read_at: number | null };
export const NOTE_KINDS: [string, string][] = [['applications', 'Applications'], ['events', 'Events'], ['meetings', 'Meetings'], ['mentoring', 'Mentoring'], ['funding', 'Funding'], ['learning', 'Learning'], ['tasks', 'Tasks'], ['directory', 'Directory'], ['account', 'Sign-ins']];

/** Day-grouped feed of what happened, newest first, with type chips and search (FR-USR-01). */
export function Notifications() {
  useCrumbs([{ label: 'Notifications' }]);
  const [kind, setKind] = useState('all');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const src = useCursor<Note>(`/api/me/notifications?kind=${kind === 'all' ? '' : kind}&q=${encodeURIComponent(dq)}`, { pageSize: 50 });
  const days = useMemo(() => {
    const m = new Map<string, Note[]>();
    for (const n of src.rows) { const d = date(n.at); m.set(d, [...(m.get(d) || []), n]); }
    return [...m];
  }, [src.rows]);
  const readAll = async () => { try { await post('/api/me/notifications/read', { all: true }); src.reload(); dispatchEvent(new CustomEvent('notifications')); } catch (e) { fail(e); } };
  const open = async (n: Note) => {
    if (!n.read_at) { post('/api/me/notifications/read', { ids: [n.id] }).then(() => dispatchEvent(new CustomEvent('notifications'))).catch(() => {}); src.update(n.id, { read_at: Date.now() }); }
    if (n.link) navigate(n.link);
  };
  return (
    <Page>
      <PageHeader title="Notifications" actions={<div className="flex gap-2"><Button variant="outline" onClick={() => navigate('/account?tab=notifications')}>Settings</Button><Button variant="outline" onClick={readAll}>Mark all as read</Button></div>} />
      <div className="flex flex-wrap items-center gap-2">
        <Input className="h-8 sm:w-64" placeholder="Search notifications" value={q} onChange={e => setQ(e.target.value)} aria-label="Search notifications" />
        <ToggleGroup type="single" variant="outline" size="sm" value={kind} onValueChange={v => v && setKind(v)} className="flex-wrap">
          <ToggleGroupItem value="all">All</ToggleGroupItem>{NOTE_KINDS.map(([k, l]) => <ToggleGroupItem key={k} value={k}>{l}</ToggleGroupItem>)}
        </ToggleGroup>
      </div>
      {src.error ? <LoadError message={src.error} retry={src.reload} /> : src.loading && !src.rows.length ? <Skeleton className="h-40 w-full" /> : !src.rows.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Bell /></EmptyMedia><EmptyTitle>Nothing new</EmptyTitle><EmptyDescription>Assignments, applications and meetings that involve you show here.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">Showing {num(src.rows.length)} of {num(src.total)}</p>
          {days.map(([d, list]) => (
            <section key={d} className="flex flex-col gap-2">
              <h2 className="text-sm font-medium text-muted-foreground">{d}</h2>
              <ItemGroup className="gap-2">{list.map(n => (
                <Item key={n.id} variant="outline" size="sm" className={cn('cursor-pointer', !n.read_at && 'bg-muted/50')} onClick={() => open(n)}>
                  <ItemContent><ItemTitle>{!n.read_at && <span className="sr-only">Unread: </span>}{n.title}</ItemTitle>{n.body && <ItemDescription>{n.body}</ItemDescription>}</ItemContent>
                  <ItemActions><Badge variant="outline" className="font-normal capitalize">{n.kind}</Badge><span className="text-sm text-muted-foreground">{ago(n.at)}</span></ItemActions>
                </Item>
              ))}</ItemGroup>
            </section>
          ))}
          <LoadMore source={src} />
        </div>
      )}
    </Page>
  );
}
