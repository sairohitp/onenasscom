import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, BookOpen, CalendarClock, ExternalLink, FileText, Folder, FolderPlus, GraduationCap, Link2, MoreHorizontal, Pencil, Plus, Search, Star, Trash2, Upload } from 'lucide-react';
import { api, del, patch, post, upload } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { AUDIENCE, ago, date, dateTime, fileSize, num, plural } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, NotFound, useConfirm } from '@/components/app/states';
import { duration, fileHref, MODE, PHASE } from '@/components/app/portal-learning';

const COURSE_STATUS: Record<string, string> = { draft: 'Draft', published: 'Published', archived: 'Archived' };

type Session = {
  id: string; title: string; description: string; mode: string; starts_at: string; duration_min: number; venue: string; host: string; capacity: number | null; audience: string;
  program_id: string | null; cancelled: number; updated_at: number; registered: number; attended: number; phase: string; pinned?: boolean; created_by_name?: string;
};
type Attendee = { user_id: string; name: string; email: string; registered_at: number; attended: number | null; marked_at: number | null; marked_by_name: string | null };
type Course = { id: string; title: string; description: string; status: string; audience: string; program_id: string | null; updated_at: number; lessons: number; learners: number; completed: number; pinned?: boolean };
type Lesson = { id?: string; title: string; body: string; url: string; file_id: string | null; file_name?: string | null; file_size?: number | null; minutes: number | null };
type Learner = { user_id: string; name: string; email: string; done: number; started_at: number; last_at: number };
type LibFolder = { id: string; name: string; items: number };
type LibItem = { id: string; folder_id: string | null; kind: string; title: string; description: string; url: string; file_id: string | null; file_name: string | null; file_size: number | null; audience: string; created_by_name: string | null; at: number; updated_at: number; pinned?: boolean };
type Pin = { kind: string; ref_id: string; title: string; starts_at?: string; phase?: string; status?: string; item_kind?: string; url?: string; file_id?: string };

export default function Learning({ path }: { path: string }) {
  const [, , section, id] = path.split('/');
  if (section === 'sessions') return id ? <SessionPage key={id} id={id} /> : <Sessions />;
  if (section === 'courses') return id ? <CoursePage key={id} id={id} /> : <Courses />;
  if (section === 'library') return <Library />;
  return <Hub />;
}

const go = (to: string) => (e: React.MouseEvent) => linkClick(e as any, to);
const PhaseBadge = ({ p }: { p: string }) => <Badge variant={p === 'ongoing' || p === 'upcoming' ? 'secondary' : 'outline'} className={p === 'cancelled' ? 'font-normal text-muted-foreground' : 'font-normal'}>{PHASE[p] ?? p}</Badge>;
const CourseBadge = ({ s }: { s: string }) => <Badge variant={s === 'published' ? 'secondary' : 'outline'} className="font-normal">{COURSE_STATUS[s] ?? s}</Badge>;

function PinButton({ kind, id, pinned, onChange }: { kind: string; id: string; pinned?: boolean; onChange: () => void }) {
  const toggle = () => api('/api/learning/pins', { method: 'PUT', body: { kind, ref_id: id, pinned: !pinned } }).then(onChange).then(() => ok(pinned ? 'Unpinned' : 'Pinned to Learning')).catch(fail);
  return <Button variant="ghost" size="icon" className="size-7" aria-pressed={!!pinned} aria-label={pinned ? 'Unpin' : 'Pin to Learning'} title={pinned ? 'Unpin' : 'Pin to Learning'} onClick={toggle}>
    <Star className={pinned ? 'fill-foreground' : ''} /></Button>;
}

// ---------------------------------------------------------------------------------------------- hub

function Hub() {
  const { me } = useApp();
  const [d, setD] = useState<{ upcoming: number; ongoing: number; courses: number; published: number; items: number; folders: number; pins: Pin[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState<null | 'session' | 'course' | 'folder' | 'file'>(null);
  const admin = isAdmin(me);
  useCrumbs([{ label: 'Work' }, { label: 'Learning' }]);
  const load = () => api<NonNullable<typeof d>>('/api/learning').then(setD).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (err) return <Page><LoadError message={err} retry={load} /></Page>;
  const pinTo = (p: Pin) => p.kind === 'session' ? `/learning/sessions/${p.ref_id}` : p.kind === 'course' ? `/learning/courses/${p.ref_id}` : '/learning/library';
  const cards: { title: string; hint: string; icon: typeof CalendarClock; stat: string; view: string; actions: [string, () => void][] }[] = d ? [
    { title: 'Sessions', hint: 'Held at a fixed time, with registration and attendance.', icon: CalendarClock, stat: `${plural(d.upcoming, 'upcoming session')}${d.ongoing ? `, ${num(d.ongoing)} on now` : ''}`, view: '/learning/sessions', actions: [['Add session', () => setAdding('session')]] },
    { title: 'Courses', hint: 'Lessons people complete at their own pace, with progress.', icon: GraduationCap, stat: `${plural(d.courses, 'course')}, ${num(d.published)} published`, view: '/learning/courses', actions: [['Add course', () => setAdding('course')]] },
    { title: 'Library', hint: 'Files and links to consult as needed, in folders.', icon: BookOpen, stat: `${plural(d.items, 'item')} in ${plural(d.folders, 'folder')}`, view: '/learning/library', actions: [['Add folder', () => setAdding('folder')], ['Add file or link', () => setAdding('file')]] },
  ] : [];
  return (
    <Page>
      <PageHeader title="Learning" description="Sessions, courses and reference material for participants and the team. Users find what is shared with them in their portal." />
      {!d ? <div className="grid gap-4 md:grid-cols-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-40" />)}</div> : <>
        <section aria-labelledby="pin-h" className="flex flex-col gap-2">
          <h2 id="pin-h" className="text-sm font-medium text-muted-foreground">Pinned</h2>
          {!d.pins.length ? <p className="text-sm text-muted-foreground">Nothing pinned. Use the star on a session, course or library item to keep it here.</p> : (
            <ItemGroup className="gap-2">{d.pins.map(p => (
              <Item key={p.kind + p.ref_id} variant="outline" size="sm" asChild><a href={pinTo(p)} onClick={go(pinTo(p))}>
                <ItemMedia variant="icon">{p.kind === 'session' ? <CalendarClock /> : p.kind === 'course' ? <GraduationCap /> : p.item_kind === 'link' ? <Link2 /> : <FileText />}</ItemMedia>
                <ItemContent><ItemTitle>{p.title}</ItemTitle><ItemDescription>{p.kind === 'session' ? `${dateTime(p.starts_at)}, ${PHASE[p.phase!]}` : p.kind === 'course' ? COURSE_STATUS[p.status!] : 'Library'}</ItemDescription></ItemContent>
              </a></Item>
            ))}</ItemGroup>
          )}
        </section>
        <div className="grid gap-4 md:grid-cols-3">{cards.map(c => (
          <Card key={c.title} className="gap-3">
            <CardHeader><CardTitle className="flex items-center gap-2"><c.icon className="size-4" /> {c.title}</CardTitle><CardDescription>{c.hint}</CardDescription></CardHeader>
            <CardFooter className="flex-col items-start gap-3">
              <p className="text-base font-semibold tabular-nums">{c.stat}</p>
              <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" asChild><a href={c.view} onClick={go(c.view)}>View all</a></Button>
                {admin && c.actions.map(([l, f]) => <Button key={l} variant="outline" size="sm" onClick={f}><Plus /> {l}</Button>)}</div>
            </CardFooter>
          </Card>
        ))}</div>
      </>}
      {adding === 'session' && <SessionDialog onClose={() => setAdding(null)} onSaved={id => navigate(`/learning/sessions/${id}`)} />}
      {adding === 'course' && <CourseDialog onClose={() => setAdding(null)} onSaved={id => navigate(`/learning/courses/${id}`)} />}
      {adding === 'folder' && <FolderDialog onClose={() => setAdding(null)} onSaved={() => { setAdding(null); load(); }} />}
      {adding === 'file' && <ItemDialogLoader onClose={() => setAdding(null)} onSaved={() => { setAdding(null); load(); }} />}
    </Page>
  );
}

// ---------------------------------------------------------------------------------------------- sessions

function Sessions() {
  const { me } = useApp();
  const { query } = useLocation();
  const [rows, setRows] = useState<Session[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const dq = useDebounced(q, 150).toLowerCase();
  const f = query.get('phase') || 'all';
  useCrumbs([{ label: 'Learning', to: '/learning' }, { label: 'Sessions' }]);
  const load = () => api<{ sessions: Session[] }>('/api/learning/sessions').then(r => setRows(r.sessions)).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  const all = rows ?? [];
  // Upcoming and ongoing read soonest first; the rest newest first.
  const list = all.filter(s => (f === 'all' || s.phase === f) && (!dq || `${s.title} ${s.host}`.toLowerCase().includes(dq)))
    .sort((a, b) => (f === 'upcoming' || f === 'ongoing' ? a.starts_at.localeCompare(b.starts_at) : b.starts_at.localeCompare(a.starts_at)));
  return (
    <Page>
      <PageHeader title="Sessions" description="Workshops, masterclasses and clinics held at a fixed time. Register people, then mark who attended."
        actions={isAdmin(me) && <Button onClick={() => setAdding(true)}><Plus /> Add session</Button>} />
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={f} onValueChange={v => v && setQuery({ phase: v === 'all' ? null : v })} aria-label="Status">
          <ToggleGroupItem value="all">All {rows ? num(all.length) : ''}</ToggleGroupItem>
          {Object.entries(PHASE).map(([k, l]) => <ToggleGroupItem key={k} value={k}>{l} {rows ? num(all.filter(s => s.phase === k).length) : ''}</ToggleGroupItem>)}
        </ToggleGroup>
        <InputGroup className="h-8 w-full sm:w-64"><InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${plural(all.length, 'session')}`} aria-label="Search sessions" /></InputGroup>
      </div>
      {err ? <LoadError message={err} retry={load} /> : !rows ? <Skeleton className="h-64 w-full" /> : !list.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><CalendarClock /></EmptyMedia><EmptyTitle>{all.length ? 'No sessions match' : 'No sessions yet'}</EmptyTitle>
          <EmptyDescription>{all.length ? 'Clear the search or pick another status.' : 'Add a session; people register from their portal or you add them.'}</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader className="bg-muted/50"><TableRow>
              <TableHead className="ps-4">Session</TableHead><TableHead>When</TableHead><TableHead className="hidden md:table-cell">Mode</TableHead><TableHead className="hidden lg:table-cell">Duration</TableHead>
              <TableHead className="text-end">Registered</TableHead><TableHead className="hidden text-end sm:table-cell">Attended</TableHead><TableHead>Status</TableHead><TableHead className="w-10 pe-4"><span className="sr-only">Pin</span></TableHead>
            </TableRow></TableHeader>
            <TableBody>{list.map(s => (
              <TableRow key={s.id}>
                <TableCell className="ps-4"><a className="font-medium hover:underline" href={`/learning/sessions/${s.id}`} onClick={go(`/learning/sessions/${s.id}`)}>{s.title}</a>
                  {(s.host || s.audience !== 'users') && <div className="text-muted-foreground">{[s.host, s.audience !== 'users' ? AUDIENCE[s.audience] : ''].filter(Boolean).join(', ')}</div>}</TableCell>
                <TableCell className="whitespace-nowrap tabular-nums">{dateTime(s.starts_at)}</TableCell>
                <TableCell className="hidden md:table-cell">{MODE[s.mode]}</TableCell>
                <TableCell className="hidden lg:table-cell">{duration(s.duration_min)}</TableCell>
                <TableCell className="text-end tabular-nums">{num(s.registered)}{s.capacity ? ` of ${num(s.capacity)}` : ''}</TableCell>
                <TableCell className="hidden text-end tabular-nums sm:table-cell">{s.phase === 'upcoming' || s.phase === 'cancelled' ? '' : num(s.attended)}</TableCell>
                <TableCell><PhaseBadge p={s.phase} /></TableCell>
                <TableCell className="pe-4"><PinButton kind="session" id={s.id} pinned={s.pinned} onChange={load} /></TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
      {adding && <SessionDialog onClose={() => setAdding(false)} onSaved={id => navigate(`/learning/sessions/${id}`)} />}
    </Page>
  );
}

function SessionPage({ id }: { id: string }) {
  const { me } = useApp();
  const [d, setD] = useState<{ session: Session; attendees: Attendee[] } | null>(null);
  const [err, setErr] = useState<{ status?: number; message: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [email, setEmail] = useState('');
  const [q, setQ] = useState('');
  const [confirm, confirmDialog] = useConfirm();
  const admin = isAdmin(me);
  useCrumbs([{ label: 'Learning', to: '/learning' }, { label: 'Sessions', to: '/learning/sessions' }, { label: d?.session.title ?? 'Session' }]);
  const load = () => api<NonNullable<typeof d>>(`/api/learning/sessions/${id}`).then(r => { setD(r); setPicked(new Set()); }).catch(e => setErr(e));
  useEffect(() => { load(); }, [id]);
  if (err) return <Page>{err.status === 404 ? <NotFound /> : <LoadError message={err.message} retry={load} />}</Page>;
  if (!d) return <Page><Skeleton className="h-10 w-80" /><Skeleton className="h-64" /></Page>;
  const s = d.session, open = s.phase === 'ongoing' || s.phase === 'completed';
  const marked = d.attendees.filter(a => a.attended != null).length, present = d.attendees.filter(a => a.attended === 1).length;
  const list = d.attendees.filter(a => !q || `${a.name} ${a.email}`.toLowerCase().includes(q.toLowerCase()));
  const mark = (ids: string[], attended: 0 | 1 | null) => patch(`/api/learning/sessions/${id}/attendance`, { user_ids: ids, attended }).then(load).then(() => ok(attended === 1 ? 'Marked present' : attended === 0 ? 'Marked absent' : 'Mark cleared')).catch(fail);
  const add = (e: React.FormEvent) => { e.preventDefault(); if (!email.trim()) return; post(`/api/learning/sessions/${id}/attendees`, { email }).then(() => { setEmail(''); ok('Added'); load(); }).catch(fail); };
  const remove = async (a: Attendee) => { if (await confirm({ title: `Remove ${a.name}?`, action: 'Remove' })) del(`/api/learning/sessions/${id}/attendees/${a.user_id}`).then(load).then(() => ok('Removed')).catch(fail); };
  const cancel = async (c: boolean) => {
    if (c && !await confirm({ title: `Cancel ${s.title}?`, description: d.attendees.length ? `${plural(d.attendees.length, 'registered person', 'registered people')} get a notification.` : undefined, action: 'Cancel session', destructive: true })) return;
    post(`/api/learning/sessions/${id}/cancel`, { cancelled: c }).then(load).then(() => ok(c ? 'Session cancelled' : 'Session restored')).catch(fail);
  };
  const remove_ = async () => {
    if (!await confirm({ title: `Delete ${s.title}?`, description: 'Sessions with registrations cannot be deleted; cancel them instead.', action: 'Delete session', destructive: true })) return;
    del(`/api/learning/sessions/${id}`).then(() => { ok('Session deleted'); navigate('/learning/sessions'); }).catch(fail);
  };
  const allPicked = list.length > 0 && list.every(a => picked.has(a.user_id));
  return (
    <Page>
      <PageHeader title={s.title}
        description={<span className="flex flex-wrap gap-x-4 gap-y-1"><span>{dateTime(s.starts_at)} IST, {duration(s.duration_min)}</span><span>{MODE[s.mode]}{s.venue ? `, ${s.venue}` : ''}</span>{s.host && <span>Host: {s.host}</span>}<span>{AUDIENCE[s.audience]}</span></span>}
        actions={<>
          <PhaseBadge p={s.phase} />
          <PinButton kind="session" id={id} pinned={s.pinned} onChange={load} />
          {admin && !s.cancelled && <Button variant="outline" onClick={() => setEditing(true)}><Pencil /> Edit</Button>}
          {admin && <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="More actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {s.phase !== 'completed' && (s.cancelled ? <DropdownMenuItem onSelect={() => cancel(false)}>Restore session</DropdownMenuItem> : <DropdownMenuItem onSelect={() => cancel(true)}>Cancel session</DropdownMenuItem>)}
              <DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={remove_}><Trash2 /> Delete</DropdownMenuItem>
            </DropdownMenuContent></DropdownMenu>}
        </>} />
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {([['Registered', `${num(d.attendees.length)}${s.capacity ? ` of ${num(s.capacity)}` : ''}`], ['Present', open ? num(present) : ''], ['Absent', open ? num(marked - present) : ''], ['Not marked', open ? num(d.attendees.length - marked) : '']] as const).map(([k, v]) => (
          <div key={k} className="rounded-lg border px-3 py-2"><dt className="text-muted-foreground">{k}</dt><dd className="text-lg font-semibold tabular-nums">{v || <span className="text-muted-foreground">Not started</span>}</dd></div>
        ))}
      </dl>
      {s.description && <p className="max-w-3xl whitespace-pre-line">{s.description}</p>}
      <section aria-labelledby="att-h" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="att-h" className="me-auto text-base font-semibold">Attendees</h2>
          {d.attendees.length > 8 && <InputGroup className="h-8 w-full sm:w-56"><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder="Search attendees" aria-label="Search attendees" /></InputGroup>}
          {!s.cancelled && <form onSubmit={add} className="flex gap-2"><Input type="email" className="h-8 w-56" placeholder="Add by email" aria-label="Add a person by email" value={email} onChange={e => setEmail(e.target.value)} /><Button type="submit" variant="outline" size="sm">Add</Button></form>}
        </div>
        {open && picked.size > 0 && !s.cancelled && <div className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2">
          <span className="me-auto">{plural(picked.size, 'person', 'people')} selected</span>
          <Button size="sm" onClick={() => mark([...picked], 1)}>Mark present</Button><Button size="sm" variant="outline" onClick={() => mark([...picked], 0)}>Mark absent</Button>
          <Button size="sm" variant="ghost" onClick={() => mark([...picked], null)}>Clear mark</Button></div>}
        {!open && !s.cancelled && d.attendees.length > 0 && <p className="text-muted-foreground">Attendance opens when the session starts.</p>}
        {!d.attendees.length ? <Empty className="border"><EmptyHeader><EmptyTitle>Nobody registered yet</EmptyTitle><EmptyDescription>People register from their portal, or add them by email.</EmptyDescription></EmptyHeader></Empty> : (
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader className="bg-muted/50"><TableRow>
                {open && !s.cancelled && <TableHead className="w-10 ps-4"><Checkbox aria-label="Select all" checked={allPicked} onCheckedChange={c => setPicked(c ? new Set(list.map(a => a.user_id)) : new Set())} /></TableHead>}
                <TableHead className={open && !s.cancelled ? '' : 'ps-4'}>Name</TableHead><TableHead className="hidden md:table-cell">Email</TableHead><TableHead className="hidden lg:table-cell">Registered</TableHead>
                <TableHead>Attendance</TableHead><TableHead className="pe-4 text-end"><span className="sr-only">Actions</span></TableHead>
              </TableRow></TableHeader>
              <TableBody>{list.map(a => (
                <TableRow key={a.user_id}>
                  {open && !s.cancelled && <TableCell className="ps-4"><Checkbox aria-label={`Select ${a.name}`} checked={picked.has(a.user_id)} onCheckedChange={c => { const n = new Set(picked); c ? n.add(a.user_id) : n.delete(a.user_id); setPicked(n); }} /></TableCell>}
                  <TableCell className={`font-medium ${open && !s.cancelled ? '' : 'ps-4'}`}>{a.name || a.email}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{a.email}</TableCell>
                  <TableCell className="hidden lg:table-cell">{ago(a.registered_at)}</TableCell>
                  <TableCell>{a.attended == null ? <span className="text-muted-foreground">{open ? 'Not marked' : 'Registered'}</span> : <span title={a.marked_by_name ? `Marked by ${a.marked_by_name}` : undefined}>{a.attended ? 'Present' : 'Absent'}</span>}</TableCell>
                  <TableCell className="pe-4 text-end">
                    {open && !s.cancelled ? <div className="flex justify-end gap-1">
                      <Button size="sm" variant={a.attended === 1 ? 'secondary' : 'ghost'} aria-pressed={a.attended === 1} onClick={() => mark([a.user_id], a.attended === 1 ? null : 1)}>Present</Button>
                      <Button size="sm" variant={a.attended === 0 ? 'secondary' : 'ghost'} aria-pressed={a.attended === 0} onClick={() => mark([a.user_id], a.attended === 0 ? null : 0)}>Absent</Button></div>
                      : a.attended == null && <Button size="sm" variant="ghost" onClick={() => remove(a)}>Remove</Button>}
                  </TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        )}
      </section>
      {editing && <SessionDialog session={s} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load(); }} />}
      {confirmDialog}
    </Page>
  );
}

function SessionDialog({ session, onClose, onSaved }: { session?: Session; onClose: () => void; onSaved: (id: string) => void }) {
  const { boot } = useApp();
  const [v, setV] = useState<Partial<Session>>(session ?? { mode: 'online', duration_min: 60, audience: 'users' });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Session>) => setV({ ...v, ...p });
  const save = async () => {
    setBusy(true);
    try {
      const b = { ...v, capacity: v.capacity ?? '', program_id: v.program_id ?? '' };
      if (session) { await patch(`/api/learning/sessions/${session.id}`, b, session.updated_at); ok('Saved'); onSaved(session.id); }
      else { const r = await post('/api/learning/sessions', b); onSaved(r.id); }
    } catch (e) { fail(e); }
    setBusy(false);
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={session ? 'Edit session' : 'New session'} description={session ? 'Moving the time notifies everyone registered.' : 'Times are in IST.'} className="sm:max-w-xl"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy || !v.title?.trim() || !v.starts_at}>{session ? 'Save' : 'Create session'}</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="ls-title">Title</FieldLabel><Input id="ls-title" maxLength={200} value={v.title ?? ''} onChange={e => set({ title: e.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field className="sm:col-span-2"><FieldLabel htmlFor="ls-start">Starts</FieldLabel><Input id="ls-start" type="datetime-local" value={v.starts_at ?? ''} onChange={e => set({ starts_at: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="ls-dur">Minutes</FieldLabel><Input id="ls-dur" type="number" min={5} max={1440} step={5} value={v.duration_min ?? ''} onChange={e => set({ duration_min: Number(e.target.value) })} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="ls-mode">Mode</FieldLabel>
            <Select value={v.mode} onValueChange={mode => set({ mode })}><SelectTrigger id="ls-mode" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(MODE).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
          <Field><FieldLabel htmlFor="ls-cap">Seats</FieldLabel><Input id="ls-cap" type="number" min={1} placeholder="No limit" value={v.capacity ?? ''} onChange={e => set({ capacity: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
        </div>
        <Field><FieldLabel htmlFor="ls-venue">{v.mode === 'online' ? 'Meeting link' : 'Venue'}</FieldLabel><Input id="ls-venue" maxLength={500} placeholder={v.mode === 'online' ? 'https://...' : ''} value={v.venue ?? ''} onChange={e => set({ venue: e.target.value })} />
          {v.mode === 'online' && <FieldDescription>Shown only to people who registered.</FieldDescription>}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="ls-host">Host or speaker</FieldLabel><Input id="ls-host" maxLength={200} value={v.host ?? ''} onChange={e => set({ host: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="ls-aud">Shown to</FieldLabel>
            <Select value={v.audience} onValueChange={audience => set({ audience })}><SelectTrigger id="ls-aud" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(AUDIENCE).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
        </div>
        <Field><FieldLabel htmlFor="ls-prog">Program</FieldLabel>
          <Select value={v.program_id || 'none'} onValueChange={p => set({ program_id: p === 'none' ? null : p })}><SelectTrigger id="ls-prog" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="none">None</SelectItem>{boot.programs.map(p => <SelectItem key={p.id} value={p.id}>{p.short}</SelectItem>)}</SelectContent></Select></Field>
        <Field><FieldLabel htmlFor="ls-desc">About the session</FieldLabel><Textarea id="ls-desc" rows={4} maxLength={8000} value={v.description ?? ''} onChange={e => set({ description: e.target.value })} /></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- courses

function Courses() {
  const { me } = useApp();
  const { query } = useLocation();
  const [rows, setRows] = useState<Course[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const dq = useDebounced(q, 150).toLowerCase();
  const f = query.get('status') || 'current';
  useCrumbs([{ label: 'Learning', to: '/learning' }, { label: 'Courses' }]);
  const load = () => api<{ courses: Course[] }>('/api/learning/courses').then(r => setRows(r.courses)).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  const all = rows ?? [];
  const list = all.filter(c => (f === 'current' ? c.status !== 'archived' : c.status === f) && (!dq || c.title.toLowerCase().includes(dq)));
  return (
    <Page>
      <PageHeader title="Courses" description="Self-paced lessons with notes, links and files. Learners mark lessons done in their portal; progress shows here."
        actions={isAdmin(me) && <Button onClick={() => setAdding(true)}><Plus /> Add course</Button>} />
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={f} onValueChange={v => v && setQuery({ status: v === 'current' ? null : v })} aria-label="Status">
          <ToggleGroupItem value="current">Current {rows ? num(all.filter(c => c.status !== 'archived').length) : ''}</ToggleGroupItem>
          {Object.entries(COURSE_STATUS).map(([k, l]) => <ToggleGroupItem key={k} value={k}>{l} {rows ? num(all.filter(c => c.status === k).length) : ''}</ToggleGroupItem>)}
        </ToggleGroup>
        <InputGroup className="h-8 w-full sm:w-64"><InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${plural(all.length, 'course')}`} aria-label="Search courses" /></InputGroup>
      </div>
      {err ? <LoadError message={err} retry={load} /> : !rows ? <Skeleton className="h-64 w-full" /> : !list.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><GraduationCap /></EmptyMedia><EmptyTitle>{all.length ? 'No courses here' : 'No courses yet'}</EmptyTitle>
          <EmptyDescription>{all.length ? 'Clear the search or pick another status.' : 'Add a course, write its lessons, then publish it.'}</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader className="bg-muted/50"><TableRow>
              <TableHead className="ps-4">Course</TableHead><TableHead>Status</TableHead><TableHead className="text-end">Lessons</TableHead><TableHead className="text-end">Learners</TableHead>
              <TableHead className="hidden text-end sm:table-cell">Completed</TableHead><TableHead className="hidden md:table-cell">Updated</TableHead><TableHead className="w-10 pe-4"><span className="sr-only">Pin</span></TableHead>
            </TableRow></TableHeader>
            <TableBody>{list.map(c => (
              <TableRow key={c.id}>
                <TableCell className="ps-4"><a className="font-medium hover:underline" href={`/learning/courses/${c.id}`} onClick={go(`/learning/courses/${c.id}`)}>{c.title}</a>
                  {c.audience !== 'users' && <div className="text-muted-foreground">{AUDIENCE[c.audience]}</div>}</TableCell>
                <TableCell><CourseBadge s={c.status} /></TableCell>
                <TableCell className="text-end tabular-nums">{num(c.lessons)}</TableCell>
                <TableCell className="text-end tabular-nums">{num(c.learners)}</TableCell>
                <TableCell className="hidden text-end tabular-nums sm:table-cell">{num(c.completed)}</TableCell>
                <TableCell className="hidden md:table-cell">{ago(c.updated_at)}</TableCell>
                <TableCell className="pe-4"><PinButton kind="course" id={c.id} pinned={c.pinned} onChange={load} /></TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
      {adding && <CourseDialog onClose={() => setAdding(false)} onSaved={id => navigate(`/learning/courses/${id}`)} />}
    </Page>
  );
}

function CoursePage({ id }: { id: string }) {
  const { me } = useApp();
  const { query } = useLocation();
  const [d, setD] = useState<{ course: Course; lessons: Lesson[]; learners: Learner[] } | null>(null);
  const [err, setErr] = useState<{ status?: number; message: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const admin = isAdmin(me), tab = query.get('tab') || 'lessons';
  useCrumbs([{ label: 'Learning', to: '/learning' }, { label: 'Courses', to: '/learning/courses' }, { label: d?.course.title ?? 'Course' }]);
  const load = () => api<NonNullable<typeof d>>(`/api/learning/courses/${id}`).then(setD).catch(e => setErr(e));
  useEffect(() => { load(); }, [id]);
  if (err) return <Page>{err.status === 404 ? <NotFound /> : <LoadError message={err.message} retry={load} />}</Page>;
  if (!d) return <Page><Skeleton className="h-10 w-80" /><Skeleton className="h-64" /></Page>;
  const c = d.course, total = d.lessons.length;
  const setStatus = (status: string) => patch(`/api/learning/courses/${id}`, { status }, c.updated_at).then(load).then(() => ok(COURSE_STATUS[status]!)).catch(fail);
  const remove = async () => {
    if (!await confirm({ title: `Delete ${c.title}?`, description: 'Its lessons and their files are deleted too.', action: 'Delete course', destructive: true })) return;
    del(`/api/learning/courses/${id}`).then(() => { ok('Course deleted'); navigate('/learning/courses'); }).catch(fail);
  };
  return (
    <Page>
      <PageHeader title={c.title} description={<span className="flex flex-wrap gap-x-4"><span>{plural(total, 'lesson')}</span><span>{plural(c.learners, 'learner')}, {num(c.completed)} completed</span><span>{AUDIENCE[c.audience]}</span></span>}
        actions={<>
          <CourseBadge s={c.status} />
          <PinButton kind="course" id={id} pinned={c.pinned} onChange={load} />
          {admin && c.status !== 'published' && <Button onClick={() => setStatus('published')} disabled={!total} title={total ? undefined : 'Add a lesson first'}>{c.status === 'archived' ? 'Republish' : 'Publish'}</Button>}
          {admin && <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="More actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setEditing(true)}><Pencil /> Edit details</DropdownMenuItem>
              {c.status === 'published' && <DropdownMenuItem onSelect={() => setStatus('archived')}>Archive</DropdownMenuItem>}
              {c.status === 'published' && !c.learners && <DropdownMenuItem onSelect={() => setStatus('draft')}>Move back to draft</DropdownMenuItem>}
              {c.status === 'draft' && !c.learners && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={remove}><Trash2 /> Delete</DropdownMenuItem></>}
            </DropdownMenuContent></DropdownMenu>}
        </>} />
      {c.description && <p className="max-w-3xl whitespace-pre-line">{c.description}</p>}
      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'lessons' ? null : v })} className="gap-3">
        <TabsList><TabsTrigger value="lessons">Lessons</TabsTrigger><TabsTrigger value="learners">Learners {d.learners.length ? num(d.learners.length) : ''}</TabsTrigger></TabsList>
        <TabsContent value="lessons"><Lessons key={c.updated_at} course={c} initial={d.lessons} admin={admin} onSaved={load} /></TabsContent>
        <TabsContent value="learners">
          {!d.learners.length ? <Empty className="border"><EmptyHeader><EmptyTitle>Nobody has started yet</EmptyTitle><EmptyDescription>{c.status === 'published' ? 'Learners appear here once they mark a lesson done.' : 'Publish the course so users can find it in their portal.'}</EmptyDescription></EmptyHeader></Empty> : (
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader className="bg-muted/50"><TableRow><TableHead className="ps-4">Learner</TableHead><TableHead className="hidden md:table-cell">Email</TableHead><TableHead className="w-48">Progress</TableHead><TableHead className="hidden sm:table-cell">Started</TableHead><TableHead className="pe-4">Last activity</TableHead></TableRow></TableHeader>
                <TableBody>{d.learners.map(l => {
                  const pct = total ? Math.min(100, Math.round(Math.min(l.done, total) / total * 100)) : 0;
                  return (
                    <TableRow key={l.user_id}>
                      <TableCell className="ps-4 font-medium">{l.name || l.email}</TableCell><TableCell className="hidden text-muted-foreground md:table-cell">{l.email}</TableCell>
                      <TableCell><div className="flex items-center gap-2"><Progress value={pct} className="h-1.5 flex-1" aria-label={`${l.name}: ${pct}% complete`} /><span className="w-16 text-end tabular-nums">{num(Math.min(l.done, total))} of {num(total)}</span></div></TableCell>
                      <TableCell className="hidden sm:table-cell">{date(l.started_at)}</TableCell><TableCell className="pe-4">{ago(l.last_at)}</TableCell>
                    </TableRow>
                  );
                })}</TableBody>
              </Table>
            </div>
          )}
        </TabsContent>
      </Tabs>
      {editing && <CourseDialog course={c} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load(); }} />}
      {confirmDialog}
    </Page>
  );
}

function Lessons({ course, initial, admin, onSaved }: { course: Course; initial: Lesson[]; admin: boolean; onSaved: () => void }) {
  const [list, setList] = useState<Lesson[]>(initial);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const dirty = JSON.stringify(list) !== JSON.stringify(initial);
  const set = (i: number, p: Partial<Lesson>) => setList(list.map((l, j) => j === i ? { ...l, ...p } : l));
  const move = (i: number, by: number) => { const n = [...list]; [n[i], n[i + by]] = [n[i + by]!, n[i]!]; setList(n); };
  const save = async () => {
    const removed = initial.filter(o => !list.some(l => l.id === o.id)).length;
    if (removed && course.learners && !await confirm({ title: `Remove ${plural(removed, 'lesson')}?`, description: "Learners' progress on removed lessons is cleared.", action: 'Save lessons', destructive: true })) return;
    setBusy(true);
    try { await api(`/api/learning/courses/${course.id}/lessons`, { method: 'PUT', body: { lessons: list }, ifMatch: course.updated_at }); ok('Lessons saved'); onSaved(); } catch (e) { fail(e); }
    setBusy(false);
  };
  const attach = async (i: number, f?: File) => {
    if (!f) return;
    try { const r = await upload(f, 'library', course.id); set(i, { file_id: r.id, file_name: r.name, file_size: r.size }); ok('File attached. Save to keep it.'); } catch (e) { fail(e); }
  };
  if (!admin && !list.length) return <Empty className="border"><EmptyHeader><EmptyTitle>No lessons yet</EmptyTitle></EmptyHeader></Empty>;
  return (
    <div className="flex max-w-3xl flex-col gap-3">
      {!list.length && <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><GraduationCap /></EmptyMedia><EmptyTitle>No lessons yet</EmptyTitle><EmptyDescription>Each lesson has notes, and optionally a link (a video, an article) or a file.</EmptyDescription></EmptyHeader></Empty>}
      {list.map((l, i) => (
        <Card key={l.id ?? `new-${i}`} className="gap-3 py-4">
          <CardHeader className="px-4">
            <CardTitle className="flex items-center gap-2"><span className="text-muted-foreground tabular-nums">{i + 1}.</span>
              <Input aria-label={`Lesson ${i + 1} title`} value={l.title} maxLength={200} disabled={!admin} placeholder="Lesson title" onChange={e => set(i, { title: e.target.value })} className="font-medium" /></CardTitle>
            {admin && <CardAction className="flex gap-1">
              <Button variant="ghost" size="icon" className="size-7" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
              <Button variant="ghost" size="icon" className="size-7" aria-label="Move down" disabled={i === list.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
              <Button variant="ghost" size="icon" className="size-7" aria-label={`Remove lesson ${i + 1}`} onClick={() => setList(list.filter((_, j) => j !== i))}><Trash2 /></Button>
            </CardAction>}
          </CardHeader>
          <div className="flex flex-col gap-3 px-4">
            <Textarea aria-label={`Lesson ${i + 1} notes`} rows={3} maxLength={20000} disabled={!admin} placeholder="Notes for the learner" value={l.body} onChange={e => set(i, { body: e.target.value })} />
            <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
              <Input aria-label={`Lesson ${i + 1} link`} maxLength={500} disabled={!admin} placeholder="Link, https://..." value={l.url} onChange={e => set(i, { url: e.target.value })} />
              <Input aria-label={`Lesson ${i + 1} minutes`} type="number" min={1} disabled={!admin} placeholder="Minutes" value={l.minutes ?? ''} onChange={e => set(i, { minutes: e.target.value === '' ? null : Number(e.target.value) })} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {l.file_id ? <><a className="inline-flex items-center gap-1.5 underline-offset-4 hover:underline" href={fileHref(l.file_id)}><FileText className="size-4" /> {l.file_name ?? 'File'}{l.file_size ? `, ${fileSize(l.file_size)}` : ''}</a>
                {admin && <Button variant="ghost" size="sm" onClick={() => set(i, { file_id: null, file_name: null, file_size: null })}>Remove file</Button>}</>
                : admin && <Button variant="outline" size="sm" asChild><label className="cursor-pointer"><Upload /> Attach a file<input type="file" className="sr-only" onChange={e => { attach(i, e.target.files?.[0]); e.target.value = ''; }} /></label></Button>}
            </div>
          </div>
        </Card>
      ))}
      {admin && <div className="flex gap-2">
        <Button variant="outline" onClick={() => setList([...list, { title: '', body: '', url: '', file_id: null, minutes: null }])}><Plus /> Add lesson</Button>
        <Button className="ms-auto" onClick={save} disabled={busy || !dirty || list.some(l => !l.title.trim())}>Save lessons</Button>
      </div>}
      {confirmDialog}
    </div>
  );
}

function CourseDialog({ course, onClose, onSaved }: { course?: Course; onClose: () => void; onSaved: (id: string) => void }) {
  const [v, setV] = useState({ title: course?.title ?? '', description: course?.description ?? '', audience: course?.audience ?? 'users' });
  const save = async () => {
    try {
      if (course) { await patch(`/api/learning/courses/${course.id}`, v, course.updated_at); ok('Saved'); onSaved(course.id); }
      else { const r = await post('/api/learning/courses', v); onSaved(r.id); }
    } catch (e) { fail(e); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={course ? 'Edit course' : 'New course'} description={course ? undefined : 'It stays a draft until you publish it.'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!v.title.trim()}>{course ? 'Save' : 'Create course'}</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="lc-title">Title</FieldLabel><Input id="lc-title" maxLength={200} value={v.title} onChange={e => setV({ ...v, title: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="lc-aud">Shown to</FieldLabel>
          <Select value={v.audience} onValueChange={audience => setV({ ...v, audience })}><SelectTrigger id="lc-aud" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(AUDIENCE).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
        <Field><FieldLabel htmlFor="lc-desc">What learners get from it</FieldLabel><Textarea id="lc-desc" rows={4} maxLength={8000} value={v.description} onChange={e => setV({ ...v, description: e.target.value })} /></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- library

function Library() {
  const { me } = useApp();
  const { query } = useLocation();
  const [d, setD] = useState<{ folders: LibFolder[]; items: LibItem[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [dialog, setDialog] = useState<null | { folder?: LibFolder | true; item?: LibItem | 'file' | 'link' }>(null);
  const [confirm, confirmDialog] = useConfirm();
  const dq = useDebounced(q, 150).toLowerCase();
  const admin = isAdmin(me), folder = query.get('folder');
  useCrumbs([{ label: 'Learning', to: '/learning' }, { label: 'Library' }]);
  const load = () => api<NonNullable<typeof d>>('/api/learning/library').then(setD).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  const folders = d?.folders ?? [], items = d?.items ?? [];
  const names = useMemo(() => new Map(folders.map(f => [f.id, f.name])), [folders]);
  const list = items.filter(i => (!folder || (folder === 'top' ? !i.folder_id : i.folder_id === folder)) && (!dq || `${i.title} ${i.description} ${i.file_name ?? ''}`.toLowerCase().includes(dq)));
  const current = folders.find(f => f.id === folder);
  const removeItem = async (i: LibItem) => { if (await confirm({ title: `Delete ${i.title}?`, description: i.kind === 'file' ? 'The file is deleted from storage.' : undefined, action: 'Delete', destructive: true })) del(`/api/learning/library/items/${i.id}`).then(load).then(() => ok('Deleted')).catch(fail); };
  const removeFolder = async (f: LibFolder) => { if (await confirm({ title: `Delete the folder ${f.name}?`, description: 'Only empty folders can be deleted.', action: 'Delete folder', destructive: true })) del(`/api/learning/library/folders/${f.id}`).then(() => { setQuery({ folder: null }); load(); ok('Folder deleted'); }).catch(fail); };
  const open = (i: LibItem) => i.kind === 'link' ? i.url : fileHref(i.file_id!);
  return (
    <Page>
      <PageHeader title="Library" description="Reference material in folders: files and links, each shared with everyone, staff only or portal users only."
        actions={admin && <>
          <Button variant="outline" onClick={() => setDialog({ folder: true })}><FolderPlus /> New folder</Button>
          <DropdownMenu><DropdownMenuTrigger asChild><Button><Plus /> Add</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end"><DropdownMenuItem onSelect={() => setDialog({ item: 'file' })}><Upload /> Upload a file</DropdownMenuItem><DropdownMenuItem onSelect={() => setDialog({ item: 'link' })}><Link2 /> Add a link</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
        </>} />
      {err ? <LoadError message={err} retry={load} /> : !d ? <Skeleton className="h-64 w-full" /> : (
        <div className="grid gap-4 md:grid-cols-[14rem_1fr]">
          <nav aria-label="Folders" className="flex flex-col gap-0.5">
            {([[null, 'All items', items.length], ['top', 'Not in a folder', items.filter(i => !i.folder_id).length]] as const).map(([k, l, n]) => (
              <Button key={l} variant={folder === k ? 'secondary' : 'ghost'} size="sm" className="justify-between" onClick={() => setQuery({ folder: k })}><span>{l}</span><span className="tabular-nums text-muted-foreground">{num(n)}</span></Button>
            ))}
            {folders.map(f => (
              <Button key={f.id} variant={folder === f.id ? 'secondary' : 'ghost'} size="sm" className="justify-between" onClick={() => setQuery({ folder: f.id })}>
                <span className="flex min-w-0 items-center gap-1.5"><Folder className="size-4 shrink-0" /><span className="truncate">{f.name}</span></span><span className="tabular-nums text-muted-foreground">{num(f.items)}</span></Button>
            ))}
          </nav>
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <InputGroup className="h-8 w-full sm:w-64"><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${plural(items.length, 'item')}`} aria-label="Search the library" /></InputGroup>
              {current && admin && <div className="ms-auto flex gap-1"><Button variant="ghost" size="sm" onClick={() => setDialog({ folder: current })}><Pencil /> Rename folder</Button><Button variant="ghost" size="sm" onClick={() => removeFolder(current)}><Trash2 /> Delete folder</Button></div>}
            </div>
            {!list.length ? <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><BookOpen /></EmptyMedia><EmptyTitle>{items.length ? 'Nothing here' : 'The library is empty'}</EmptyTitle>
              <EmptyDescription>{items.length ? 'Pick another folder or clear the search.' : 'Upload files or add links: guides, templates, recordings, policies.'}</EmptyDescription></EmptyHeader></Empty> : (
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader className="bg-muted/50"><TableRow><TableHead className="ps-4">Item</TableHead><TableHead className="hidden md:table-cell">Folder</TableHead><TableHead className="hidden lg:table-cell">Shown to</TableHead><TableHead className="hidden sm:table-cell">Added</TableHead><TableHead className="w-20 pe-4"><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
                  <TableBody>{list.map(i => (
                    <TableRow key={i.id}>
                      <TableCell className="ps-4"><a className="inline-flex items-center gap-1.5 font-medium hover:underline" href={open(i)} {...(i.kind === 'link' && /^https:/.test(i.url) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                        {i.kind === 'link' ? <Link2 className="size-4 shrink-0" /> : <FileText className="size-4 shrink-0" />}{i.title}{i.kind === 'link' && /^https:/.test(i.url) && <ExternalLink className="size-3 text-muted-foreground" />}</a>
                        <div className="text-muted-foreground">{[i.description, i.kind === 'file' && i.file_size ? fileSize(i.file_size) : ''].filter(Boolean).join(', ')}</div></TableCell>
                      <TableCell className="hidden md:table-cell">{i.folder_id ? names.get(i.folder_id) : ''}</TableCell>
                      <TableCell className="hidden lg:table-cell">{AUDIENCE[i.audience]}</TableCell>
                      <TableCell className="hidden sm:table-cell" title={i.created_by_name ?? undefined}>{date(i.at)}</TableCell>
                      <TableCell className="pe-4"><div className="flex justify-end gap-1"><PinButton kind="library" id={i.id} pinned={i.pinned} onChange={load} />
                        {admin && <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-7" aria-label={`Actions for ${i.title}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end"><DropdownMenuItem onSelect={() => setDialog({ item: i })}><Pencil /> Edit</DropdownMenuItem><DropdownMenuItem variant="destructive" onSelect={() => removeItem(i)}><Trash2 /> Delete</DropdownMenuItem></DropdownMenuContent></DropdownMenu>}</div></TableCell>
                    </TableRow>
                  ))}</TableBody>
                </Table>
              </div>
            )}
          </div>
        </div>
      )}
      {dialog?.folder && <FolderDialog folder={dialog.folder === true ? undefined : dialog.folder} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); load(); }} />}
      {dialog?.item && <ItemDialog folders={folders} item={typeof dialog.item === 'string' ? undefined : dialog.item} kind={typeof dialog.item === 'string' ? dialog.item : dialog.item.kind}
        folderId={folder && folder !== 'top' ? folder : null} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); load(); }} />}
      {confirmDialog}
    </Page>
  );
}

function FolderDialog({ folder, onClose, onSaved }: { folder?: LibFolder; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(folder?.name ?? '');
  const save = () => (folder ? patch(`/api/learning/library/folders/${folder.id}`, { name }) : post('/api/learning/library/folders', { name })).then(() => { ok(folder ? 'Folder renamed' : 'Folder created'); onSaved(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={folder ? 'Rename folder' : 'New folder'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!name.trim()}>{folder ? 'Rename' : 'Create folder'}</Button></>}>
      <Field><FieldLabel htmlFor="lf-name">Name</FieldLabel><Input id="lf-name" autoFocus maxLength={120} value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && name.trim() && save()} /></Field>
    </ResponsiveDialog>
  );
}

/** The hub's "Add file or link" needs the folder list first. */
function ItemDialogLoader({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [folders, setFolders] = useState<LibFolder[] | null>(null);
  useEffect(() => { api<{ folders: LibFolder[] }>('/api/learning/library').then(r => setFolders(r.folders)).catch(e => { fail(e); onClose(); }); }, []);
  return folders ? <ItemDialog folders={folders} kind="file" chooseKind folderId={null} onClose={onClose} onSaved={onSaved} /> : null;
}

function ItemDialog({ folders, item, kind: k, chooseKind, folderId, onClose, onSaved }: { folders: LibFolder[]; item?: LibItem; kind: string; chooseKind?: boolean; folderId: string | null; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ kind: item?.kind ?? k, title: item?.title ?? '', description: item?.description ?? '', url: item?.url ?? '', file_id: item?.file_id ?? null as string | null,
    file_name: item?.file_name ?? '', folder_id: item?.folder_id ?? folderId, audience: item?.audience ?? 'users' });
  const [busy, setBusy] = useState(false);
  const pick = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try { const r = await upload(f, 'library'); setV(x => ({ ...x, file_id: r.id, file_name: r.name, title: x.title || r.name.replace(/\.[^.]+$/, '') })); } catch (e) { fail(e); }
    setBusy(false);
  };
  const save = () => (item ? patch(`/api/learning/library/items/${item.id}`, v, item.updated_at) : post('/api/learning/library/items', v)).then(() => { ok(item ? 'Saved' : 'Added to the library'); onSaved(); }).catch(fail);
  const ready = v.title.trim() && (v.kind === 'link' ? v.url.trim() : v.file_id);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={item ? 'Edit library item' : v.kind === 'link' ? 'Add a link' : 'Upload a file'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy || !ready}>{item ? 'Save' : 'Add to library'}</Button></>}>
      <FieldGroup>
        {chooseKind && <ToggleGroup type="single" variant="outline" size="sm" value={v.kind} onValueChange={kind => kind && setV({ ...v, kind })} aria-label="Type">
          <ToggleGroupItem value="file"><Upload /> File</ToggleGroupItem><ToggleGroupItem value="link"><Link2 /> Link</ToggleGroupItem></ToggleGroup>}
        {v.kind === 'file' ? <Field><FieldLabel htmlFor="li-file">File</FieldLabel>
          <Input id="li-file" type="file" disabled={busy} onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          <FieldDescription>{v.file_id ? `Attached: ${v.file_name}` : 'Up to 10 MB.'}</FieldDescription></Field>
          : <Field><FieldLabel htmlFor="li-url">Link</FieldLabel><Input id="li-url" maxLength={500} placeholder="https://..." value={v.url} onChange={e => setV({ ...v, url: e.target.value })} /></Field>}
        <Field><FieldLabel htmlFor="li-title">Title</FieldLabel><Input id="li-title" maxLength={200} value={v.title} onChange={e => setV({ ...v, title: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="li-desc">Description</FieldLabel><Input id="li-desc" maxLength={2000} value={v.description} onChange={e => setV({ ...v, description: e.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="li-folder">Folder</FieldLabel>
            <Select value={v.folder_id ?? 'none'} onValueChange={f => setV({ ...v, folder_id: f === 'none' ? null : f })}><SelectTrigger id="li-folder" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="none">Not in a folder</SelectItem>{folders.map(f => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent></Select></Field>
          <Field><FieldLabel htmlFor="li-aud">Shown to</FieldLabel>
            <Select value={v.audience} onValueChange={audience => setV({ ...v, audience })}><SelectTrigger id="li-aud" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(AUDIENCE).map(([key, l]) => <SelectItem key={key} value={key}>{l}</SelectItem>)}</SelectContent></Select></Field>
        </div>
      </FieldGroup>
    </ResponsiveDialog>
  );
}
