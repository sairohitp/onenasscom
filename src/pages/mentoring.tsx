import { useEffect, useMemo, useState } from 'react';
import { Plus, Star } from 'lucide-react';
import { del, patch, post } from '@/lib/api';
import { fail, ok, useApp, type Space } from '@/lib/app';
import { ago, date, dateTime, num, plural } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { useRows } from '@/hooks/use-rows';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { CellSelect } from '@/components/app/cell-select';
import { Count } from '@/components/app/data-table';
import { DateTimePicker, LengthSelect } from '@/components/app/fields';
import { Figures } from '@/components/app/figures';
import { ChoiceField, PickerTitle, PipelinePicker, StartupsField } from '@/components/app/picker';
import { comingFirst, JoinLink } from '@/components/app/pipeline';
import { DialogActions, ResponsiveDialog } from '@/components/app/responsive-dialog';
import { RowsTable, type Cols } from '@/components/app/rows-table';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { ChartCard, TimeChart } from '@/components/app/stage-chart';
import { STARTUP_STATUS } from '@/components/app/startups';
import { BlockSkeleton, LoadError, NotFound, useConfirm } from '@/components/app/states';
import { PipelineList } from '@/pages/startups';

export default function Mentoring({ path }: { path: string }) {
  const id = path.match(/^\/mentoring\/([^/]+)/)?.[1];
  return id ? <MentoringSpace key={id} id={id} /> : <PipelineList kind="mentoring" />;
}

export type Relationship = { id: string; space_id: string; kind: 'anchor' | 'one_time'; status: string; notes: string; mentor_id: string; mentor_name: string; mentor_email: string; mentees: { id: string; title: string }[]; meetings: number; at: number };
export type MentoringMeeting = { id: string; relationship_id: string; title: string; starts_at: number | null; minutes: number; link: string; agenda: string; status: string; requested_by: string | null; requested_by_name?: string | null; mentor_name?: string; mentees?: string[]; kind?: string; my_rating?: number | null; at: number };
export const REL_STATUS: Record<string, string> = { ongoing: 'Ongoing', completed: 'Completed', cancelled: 'Cancelled' };
export const MEET_STATUS: Record<string, string> = { upcoming: 'Upcoming', requested: 'Requested', completed: 'Completed', cancelled: 'Cancelled', not_happened: 'Not happened' };
const { requested: _, ...SETTLED } = MEET_STATUS;
const KIND: Record<string, string> = { anchor: 'Anchor mentoring', one_time: 'One-time meeting' };
const names = (r: { mentees: { title: string }[] }) => r.mentees.map(m => m.title).join(', ');

/** A date and time field's value for a moment and back, in the viewer's own time zone. */
const toLocal = (ms: number | null) => { if (!ms) return ''; const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fromLocal = (v: string) => v ? new Date(v).getTime() : null;

type Lists = { relationships: ReturnType<typeof useRows<Relationship>>; meetings: ReturnType<typeof useRows<MentoringMeeting>>; refresh: () => void };

const TABS: [string, string][] = [['relationships', 'Relationships'], ['meetings', 'Meetings'], ['requests', 'Requests'], ['mentors', 'Mentors'], ['mentees', 'Mentees'], ['feedback', 'Feedback'], ['analytics', 'Analytics']];

/** Mentoring for one startup pipeline (SRS 7, FIG. 28 to 34). */
function MentoringSpace({ id }: { id: string }) {
  const { boot } = useApp();
  const { query } = useLocation();
  const space = boot.spaces.find(s => s.id === id && s.role === 'cohort');
  const relationships = useRows<Relationship>(space ? `/api/spaces/${id}/relationships` : null), meetings = useRows<MentoringMeeting>(space ? `/api/spaces/${id}/mentoring-meetings` : null);
  const [picking, setPicking] = useState(false);
  const tab = TABS.some(([k]) => k === query.get('tab')) ? query.get('tab')! : 'relationships';
  useCrumbs(space ? [{ label: 'Mentoring', to: '/mentoring' }, { label: space.name }] : [{ label: 'Not found' }]);
  if (!space) return <NotFound what="startup pipeline" />;
  const can = space.level !== 'view', lists: Lists = { relationships, meetings, refresh: () => { relationships.reload(); meetings.reload(); } };
  const waiting = meetings.rows?.filter(m => m.status === 'requested').length;
  return (
    <Page>
      <PipelinePicker open={picking} onOpenChange={setPicking} currentId={space.id} scope="cohort" only title="Startup pipelines" onPick={r => r && navigate(`/mentoring/${r.id}`)} />
      <PageHeader title={<PickerTitle label="Change startup pipeline" onClick={() => setPicking(true)}>{space.name}</PickerTitle>}
        tabs={{ value: tab, onChange: v => setQuery({ tab: v === 'relationships' ? null : v, relationship: null }), items: TABS.map(([k, l]) => [k, l, k === 'requests' && waiting ? waiting : undefined]) }}
        actions={<Button variant="outline" asChild><a href={`/startups/${space.id}`} onClick={e => linkClick(e, `/startups/${space.id}`)}>Startups</a></Button>} />
      {tab === 'relationships' ? <Relationships space={space} can={can} lists={lists} />
        : tab === 'meetings' ? <MeetingTable id="mentoring-meetings" scope="meetings" rows={meetings.rows} error={meetings.error} reload={lists.refresh} can={can} empty="No meetings yet" />
        : tab === 'requests' ? <MeetingTable id="mentoring-requests" scope="requests" requests rows={meetings.rows && meetings.rows.filter(m => m.status === 'requested')} error={meetings.error} reload={lists.refresh} can={can} empty="No requests waiting" />
        : tab === 'mentors' ? <Mentors space={space} can={can} />
        : tab === 'mentees' ? <Mentees space={space} />
        : tab === 'feedback' ? <Feedback space={space} can={can} />
        : <Analytics space={space} />}
    </Page>
  );
}

// ------------------------------------------------------------------------------------------- relationships

function Relationships({ space, can, lists }: { space: Space; can: boolean; lists: Lists }) {
  const { query } = useLocation();
  const { rows, error } = lists.relationships, reload = lists.refresh;
  const [edit, setEdit] = useState<{ kind: 'anchor' | 'one_time'; rel?: Relationship } | null>(null);
  const [schedule, setSchedule] = useState<Relationship | null>(null);
  const [confirm, dialog] = useConfirm();
  const open = rows?.find(r => r.id === query.get('relationship'));
  const show = (r: Relationship) => setQuery({ relationship: r.id });
  const setStatus = (r: Relationship, status: string) => patch(`/api/relationships/${r.id}`, { status }).then(reload).catch(fail);
  const remove = async (r: Relationship) => {
    if (await confirm({ title: `Delete ${r.mentor_name}'s ${KIND[r.kind].toLowerCase()}?`, description: 'Its meetings, wall posts and feedback are deleted too.', action: 'Delete', destructive: true }))
      del(`/api/relationships/${r.id}`).then(() => { ok('Relationship deleted'); reload(); }).catch(fail);
  };
  const status = (r: Relationship, className?: string) => <CellSelect className={className} disabled={!can} label={`Status of ${r.mentor_name} and ${names(r)}`} value={r.status} names={REL_STATUS} onChange={v => setStatus(r, v)} />;
  const cols = useMemo<Cols<Relationship>>(() => [
    { id: 'mentor', label: 'Mentor', size: 200, value: r => r.mentor_name },
    { id: 'mentees', label: 'Startups', size: 300, value: r => r.mentees.map(m => m.title) },
    { id: 'kind', label: 'Type', kind: 'choice', names: KIND, value: r => r.kind },
    { id: 'status', label: 'Status', kind: 'choice', names: REL_STATUS, size: 130, priority: true, value: r => r.status, cell: r => status(r) },
    { id: 'meetings', label: 'Meetings', kind: 'number', value: r => r.meetings, cell: r => <Count n={r.meetings} label={`${plural(r.meetings, 'meeting')} with ${r.mentor_name}`} onClick={() => show(r)} /> },
    { id: 'since', label: 'Since', kind: 'date', size: 120, value: r => r.at, cell: r => <span className="tabular-nums">{date(r.at)}</span> },
    { id: 'notes', label: 'Notes', value: r => r.notes },
  ], [can]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = can && <>
    <Button size="sm" variant="outline" onClick={() => setEdit({ kind: 'one_time' })}><Plus /> Add one-time meeting</Button>
    <Button size="sm" onClick={() => setEdit({ kind: 'anchor' })}><Plus /> Add anchor mentoring</Button>
  </>;
  const actions = (r: Relationship) => [
    { label: 'Open', run: () => show(r) }, can && { label: 'Schedule a meeting', run: () => setSchedule(r), disabled: r.status !== 'ongoing' }, can && { label: 'Edit', run: () => setEdit({ kind: r.kind, rel: r }) },
    can && { label: 'Delete', run: () => remove(r), destructive: true },
  ];
  return <>
    <RowsTable<Relationship> id="mentoring-relationships" scope="relationships" rows={rows} cols={cols} noun={['relationship', 'relationships']} sort="" error={error} reload={reload} actions={add} empty={{ title: 'No relationships yet', action: add }}
      onOpen={show} activeId={open?.id} rowActions={actions} card={r => <>
        <div className="flex items-center justify-between gap-2"><button type="button" className="min-w-0 truncate text-start font-medium hover:underline" onClick={() => show(r)}>{r.mentor_name}</button>{status(r, '-me-1.5 ms-0 w-auto shrink-0')}</div>
        <p className="text-muted-foreground">{KIND[r.kind]}</p>
        <p className="line-clamp-3">{names(r)}</p>
        <div className="mt-auto flex flex-wrap gap-1.5 *:px-2">
          {can && <Button size="sm" variant="outline" disabled={r.status !== 'ongoing'} aria-label={`Schedule a meeting with ${r.mentor_name}`} onClick={() => setSchedule(r)}>Schedule</Button>}
          <Button size="sm" variant="outline" onClick={() => show(r)}>Meetings <span className="tabular-nums text-muted-foreground">{num(r.meetings)}</span></Button>
          <Button size="sm" variant="outline" onClick={() => setQuery({ relationship: r.id, view: 'wall' })}>Wall</Button>
        </div>
      </>} />
    {open && <RelationshipView key={open.id} rel={open} can={can} lists={lists} onSchedule={() => setSchedule(open)} onEdit={() => setEdit({ kind: open.kind, rel: open })} />}
    {edit && <RelationshipDialog space={space} kind={edit.kind} rel={edit.rel} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    {schedule && <MeetingDialog relId={schedule.id} onClose={() => setSchedule(null)} onSaved={() => { setSchedule(null); reload(); }} />}
    {dialog}
  </>;
}

/** One relationship: who is on it, its meetings and its wall. */
function RelationshipView({ rel, can, lists, onSchedule, onEdit }: { rel: Relationship; can: boolean; lists: Lists; onSchedule: () => void; onEdit: () => void }) {
  const { query } = useLocation();
  const rows = useMemo(() => lists.meetings.rows && lists.meetings.rows.filter(m => m.relationship_id === rel.id), [lists.meetings.rows, rel.id]);
  return (
    <ResponsiveDialog open onOpenChange={o => { if (!o) setQuery({ relationship: null, view: null }); }} title={rel.mentor_name} description={`${KIND[rel.kind]} with ${names(rel)}, ${REL_STATUS[rel.status].toLowerCase()} since ${date(rel.at)}`} className="sm:max-w-3xl"
      footer={can && <><Button variant="outline" onClick={onEdit}>Edit</Button><Button disabled={rel.status !== 'ongoing'} onClick={onSchedule}>Schedule a meeting</Button></>}>
      {rel.notes && <p className="break-words whitespace-pre-line">{rel.notes}</p>}
      <Tabs value={query.get('view') === 'wall' ? 'wall' : 'meetings'} onValueChange={v => setQuery({ view: v === 'wall' ? v : null })}>
        <TabsList><TabsTrigger value="meetings">Meetings <span className="tabular-nums text-muted-foreground">{num(rel.meetings)}</span></TabsTrigger><TabsTrigger value="wall">Wall</TabsTrigger></TabsList>
        <TabsContent value="meetings"><MeetingTable id="relationship-meetings" scope="rel" within rows={rows} error={lists.meetings.error} reload={lists.refresh} can={can} empty="No meetings yet" /></TabsContent>
        <TabsContent value="wall"><Wall id={rel.id} /></TabsContent>
      </Tabs>
    </ResponsiveDialog>
  );
}

type Mentor = { id: string; name: string; email: string; expertise: string; archived: number; at: number; relations: number; requests: number; meetings: number };
function RelationshipDialog({ space, kind, rel, onClose, onSaved }: { space: Space; kind: 'anchor' | 'one_time'; rel?: Relationship; onClose: () => void; onSaved: () => void }) {
  const mentors = useRows<Mentor>(`/api/spaces/${space.id}/mentors`);
  const [mentor, setMentor] = useState(rel?.mentor_id ?? null);
  const [items, setItems] = useState<{ id: string; title: string }[]>(rel?.mentees ?? []);
  const [notes, setNotes] = useState(rel?.notes ?? '');
  const [m, setM] = useState<MeetingForm>({ title: '', when: '', minutes: 30, link: '', agenda: '' });
  const [adding, setAdding] = useState(false), [busy, setBusy] = useState(false);
  const meets = !rel && kind === 'one_time', none = !!mentors.rows && !mentors.rows.length;
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    const payload = { mentor_id: mentor, item_ids: items.map(i => i.id), notes };
    try {
      if (rel) await patch(`/api/relationships/${rel.id}`, payload);
      else await post(`/api/spaces/${space.id}/relationships`, { ...payload, kind, meeting: meets ? { ...m, starts_at: fromLocal(m.when) } : undefined });
      ok(rel ? 'Relationship saved' : meets ? 'Meeting added' : 'Mentoring added'); onSaved();
    } catch (err) { fail(err); setBusy(false); }
  };
  return <>
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={rel ? 'Edit relationship' : kind === 'anchor' ? 'Add anchor mentoring' : 'Add one-time meeting'} className="sm:max-w-lg">
      <form onSubmit={save}><FieldGroup>
        <Field><FieldLabel htmlFor="rl-m">Mentor</FieldLabel><div className="flex gap-2">
          <div className="min-w-0 flex-1"><ChoiceField id="rl-m" required disabled={!mentors.rows?.length} value={mentor} rows={(mentors.rows ?? []).map(x => ({ id: x.id, name: x.name, sub: x.expertise || x.email }))} title="Mentors" noun={['mentor', 'mentors']}
            placeholder={none ? 'No mentors yet' : 'Choose a mentor'} onChange={setMentor} /></div>
          <Button type="button" variant="outline" onClick={() => setAdding(true)}>Add mentor</Button></div></Field>
        <Field><FieldLabel htmlFor="rl-s">Startups</FieldLabel><StartupsField id="rl-s" required space={space} value={items} onChange={setItems} /></Field>
        {meets && <MeetingFields v={m} set={setM} required />}
        <Field><FieldLabel htmlFor="rl-n">Notes</FieldLabel><Textarea id="rl-n" rows={2} maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Goals or focus areas" /></Field>
        <DialogActions><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !mentor || !items.length || (meets && !m.when)}>{busy && <Spinner over />} {rel ? 'Save' : meets ? 'Add meeting' : 'Add mentoring'}</Button></DialogActions>
      </FieldGroup></form>
    </ResponsiveDialog>
    {adding && <MentorDialog space={space} onClose={() => setAdding(false)} onSaved={id => { setAdding(false); mentors.reload().then(() => setMentor(id)); }} />}
  </>;
}

// ------------------------------------------------------------------------------------------- meetings

type MeetingForm = { title: string; when: string; minutes: number; link: string; agenda: string };
function MeetingFields({ v, set, required }: { v: MeetingForm; set: (v: MeetingForm) => void; required: boolean }) {
  return <>
    <Field><FieldLabel htmlFor="mm-t">Meeting title</FieldLabel><Input id="mm-t" maxLength={200} value={v.title} onChange={e => set({ ...v, title: e.target.value })} placeholder="Mentoring session" /></Field>
    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]">
      <Field><FieldLabel htmlFor="mm-w">Date and time</FieldLabel><DateTimePicker id="mm-w" required={required} value={v.when} onChange={when => set({ ...v, when })} /></Field>
      <Field><FieldLabel htmlFor="mm-m">Length</FieldLabel><LengthSelect id="mm-m" value={v.minutes} onChange={minutes => set({ ...v, minutes })} /></Field>
    </div>
    <Field><FieldLabel htmlFor="mm-l">Meeting link</FieldLabel><Input id="mm-l" type="url" placeholder="https://" value={v.link} onChange={e => set({ ...v, link: e.target.value })} /></Field>
    <Field><FieldLabel htmlFor="mm-a">Agenda</FieldLabel><Textarea id="mm-a" rows={3} maxLength={2000} value={v.agenda} onChange={e => set({ ...v, agenda: e.target.value })} /></Field>
  </>;
}

/** Schedule (staff, mentor) or request (founder) a meeting on a relationship; edit one, or give a requested one its time. */
export function MeetingDialog({ relId, meeting, request, onClose, onSaved }: { relId: string; meeting?: MentoringMeeting; request?: boolean; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<MeetingForm>({ title: meeting?.title ?? '', when: toLocal(meeting?.starts_at ?? null), minutes: meeting?.minutes ?? 30, link: meeting?.link ?? '', agenda: meeting?.agenda ?? '' });
  const [busy, setBusy] = useState(false);
  const confirming = meeting?.status === 'requested';
  const run = async (f: () => Promise<unknown>, done: string) => { setBusy(true); try { await f(); ok(done); onSaved(); } catch (err) { fail(err); setBusy(false); } };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const b = { title: v.title, starts_at: fromLocal(v.when), minutes: v.minutes, link: v.link, agenda: v.agenda };
    run(() => meeting ? patch(`/api/mentoring-meetings/${meeting.id}`, confirming ? { ...b, status: 'upcoming' } : b) : post(`/api/relationships/${relId}/meetings`, b), request ? 'Request sent' : confirming ? 'Meeting confirmed' : meeting ? 'Meeting saved' : 'Meeting scheduled');
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={request ? 'Request a meeting' : confirming ? 'Meeting request' : meeting ? 'Edit meeting' : 'Schedule a meeting'}
      description={confirming ? `Asked by ${meeting.requested_by_name ?? 'the startup'}, ${dateTime(meeting.at)}` : undefined} className="sm:max-w-md">
      <form onSubmit={save}><FieldGroup>
        <MeetingFields v={v} set={setV} required={!request} />
        <DialogActions>
          {confirming ? <Button type="button" variant="outline" disabled={busy} onClick={() => run(() => patch(`/api/mentoring-meetings/${meeting.id}`, { status: 'cancelled' }), 'Request declined')}>Decline</Button> : <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>}
          <Button type="submit" disabled={busy || (!request && !v.when)}>{busy && <Spinner over />} {request ? 'Send request' : confirming ? 'Confirm meeting' : meeting ? 'Save' : 'Schedule'}</Button>
        </DialogActions>
      </FieldGroup></form>
    </ResponsiveDialog>
  );
}

/** Meetings by day, what is to come first. Opening one edits it; a request opens with Decline and Confirm. */
function MeetingTable({ id, scope, rows, error, reload, can, requests, within, empty }: {
  id: string; scope: string; rows: MentoringMeeting[] | null; error: string | null; reload: () => void; can: boolean; requests?: boolean; within?: boolean; empty: string;
}) {
  const [edit, setEdit] = useState<MentoringMeeting | null>(null);
  const setStatus = (m: MentoringMeeting, status: string) => patch(`/api/mentoring-meetings/${m.id}`, { status }).then(() => { ok(status === 'cancelled' && m.status === 'requested' ? 'Request declined' : 'Meeting updated'); reload(); }).catch(fail);
  const list = useMemo(() => rows && comingFirst(rows), [rows]);
  const cols = useMemo<Cols<MentoringMeeting>>(() => [
    { id: 'title', label: 'Meeting', size: 220, value: m => m.title },
    !within && { id: 'mentor', label: 'Mentor', kind: 'choice', value: m => m.mentor_name },
    !within && { id: 'mentees', label: 'Startups', size: 240, value: m => m.mentees },
    { id: 'when', label: 'When', kind: 'date', size: 160, priority: true, value: m => m.starts_at },
    { id: 'minutes', label: 'Minutes', kind: 'number', size: 90, value: m => m.minutes },
    !requests && { id: 'status', label: 'Status', kind: 'choice', names: MEET_STATUS, size: 140, value: m => m.status, cell: m => <CellSelect disabled={!can || m.status === 'requested'} label={`Status of ${m.title}`} value={m.status} names={m.status === 'requested' ? MEET_STATUS : SETTLED} onChange={v => setStatus(m, v)} /> },
    !within && { id: 'kind', label: 'Type', kind: 'choice', names: KIND, value: m => m.kind },
    { id: 'by', label: 'Requested by', value: m => m.requested_by_name },
    { id: 'asked', label: 'Requested', kind: 'moment', hidden: !requests, value: m => m.requested_by ? m.at : null },
    { id: 'link', label: 'Link', size: 70, value: m => m.link, cell: m => <JoinLink to={m.link} /> },
    { id: 'agenda', label: 'Agenda', value: m => m.agenda },
  ], [can, requests, within]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    <RowsTable<MentoringMeeting> id={id} scope={scope} rows={list} cols={cols} noun={requests ? ['request', 'requests'] : ['meeting', 'meetings']} sort="" group="when" error={error} reload={reload} empty={{ title: empty }} exportName={within ? false : undefined}
      onOpen={can ? setEdit : undefined} rowActions={m => [
        m.link && { label: 'Join', run: () => { window.open(m.link, '_blank', 'noopener'); } },
        ...(!can ? [] : m.status === 'requested' ? [{ label: 'Review request', run: () => setEdit(m) }, { label: 'Decline', run: () => setStatus(m, 'cancelled') }]
          : [{ label: 'Edit', run: () => setEdit(m) }, m.status === 'upcoming' && { label: 'Mark completed', run: () => setStatus(m, 'completed') }, m.status === 'upcoming' && { label: 'Cancel meeting', run: () => setStatus(m, 'cancelled'), destructive: true }])]} />
    {edit && <MeetingDialog relId={edit.relationship_id} meeting={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
  </>;
}

type Post = { id: string; body: string; user_name: string | null; at: number };
/** Updates shared between a mentor, their startups and the team. */
function Wall({ id }: { id: string }) {
  const { rows, error, reload } = useRows<Post>(`/api/relationships/${id}/wall`);
  const [text, setText] = useState(''), [busy, setBusy] = useState(false);
  const send = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); try { await post(`/api/relationships/${id}/wall`, { body: text }); setText(''); await reload(); } catch (err) { fail(err); } setBusy(false); };
  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={send} className="flex flex-col gap-2"><Textarea rows={2} maxLength={2000} aria-label="Write on the wall" value={text} onChange={e => setText(e.target.value)} placeholder="Share an update" />
        <Button type="submit" size="sm" className="self-end" disabled={busy || !text.trim()}>{busy && <Spinner over />} Post</Button></form>
      {error ? <LoadError message={error} retry={reload} /> : !rows ? <Skeleton className="h-24" /> : !rows.length ? <p className="text-muted-foreground">No posts yet</p> : (
        <ul className="flex flex-col gap-3">{rows.map(p => <li key={p.id}><p className="font-medium">{p.user_name ?? 'Someone'} <span className="font-normal text-muted-foreground" title={dateTime(p.at)}>{ago(p.at)}</span></p><p className="break-words whitespace-pre-line">{p.body}</p></li>)}</ul>
      )}
    </div>
  );
}

export function WallDialog({ rel, onClose }: { rel: { id: string; mentor_name: string }; onClose: () => void }) {
  return <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`Wall, ${rel.mentor_name}`} className="sm:max-w-lg"><Wall id={rel.id} /></ResponsiveDialog>;
}

// ------------------------------------------------------------------------------------------- mentors and mentees

const ACTIVE: Record<string, string> = { active: 'Active', archived: 'Archived' };
function Mentors({ space, can }: { space: Space; can: boolean }) {
  const { data, rows, error, reload } = useRows<Mentor, { rows: Mentor[]; summary: { used: number; relations: number; meetings: number } }>(`/api/spaces/${space.id}/mentors?archived=1`);
  const [edit, setEdit] = useState<Mentor | 'new' | null>(null);
  const toggle = (m: Mentor) => patch(`/api/spaces/${space.id}/mentors/${m.id}`, { archived: !m.archived }).then(() => { ok(m.archived ? 'Mentor restored' : 'Mentor archived'); reload(); }).catch(fail);
  const cols = useMemo<Cols<Mentor>>(() => [
    { id: 'name', label: 'Mentor', size: 200, value: m => m.name },
    { id: 'email', label: 'Email', size: 220, value: m => m.email },
    { id: 'expertise', label: 'Expertise', size: 260, value: m => m.expertise },
    { id: 'relations', label: 'Relationships', kind: 'number', value: m => m.relations, cell: m => <Count n={m.relations} label={`${plural(m.relations, 'relationship')} of ${m.name}`} onClick={() => setQuery({ tab: null, 'relationships.q': m.name })} /> },
    { id: 'requests', label: 'Requests', kind: 'number', value: m => m.requests, cell: m => <Count n={m.requests} label={`${plural(m.requests, 'request')} for ${m.name}`} onClick={() => setQuery({ tab: 'requests', 'requests.q': m.name })} /> },
    { id: 'meetings', label: 'Meetings held', kind: 'number', value: m => m.meetings, cell: m => <Count n={m.meetings} label={`${plural(m.meetings, 'meeting')} held by ${m.name}`} onClick={() => setQuery({ tab: 'meetings', 'meetings.q': m.name, 'meetings.status': 'completed' })} /> },
    { id: 'status', label: 'Status', kind: 'choice', names: ACTIVE, size: 100, value: m => m.archived ? 'archived' : 'active' },
    { id: 'at', label: 'Added', kind: 'moment', value: m => m.at },
  ], []);
  const add = can && <Button size="sm" onClick={() => setEdit('new')}><Plus /> Add mentor</Button>, s = data?.summary;
  return <>
    {!!rows?.length && s && <Figures label="Mentors" items={[['Mentors used', `${num(s.used)} of ${num(rows.length)}`], ['Relationships', s.relations], ['Meetings', s.meetings]]} />}
    <RowsTable<Mentor> id="mentoring-mentors" scope="mentors" rows={rows} cols={cols} noun={['mentor', 'mentors']} sort="" error={error} reload={reload} actions={add} empty={{ title: 'No mentors yet', action: add }} onOpen={can ? setEdit : undefined}
      rowActions={m => [can && { label: 'Edit', run: () => setEdit(m) }, can && { label: m.archived ? 'Restore' : 'Archive', run: () => toggle(m) }]} />
    {edit && <MentorDialog space={space} mentor={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
  </>;
}

function MentorDialog({ space, mentor, onClose, onSaved }: { space: Space; mentor?: Mentor; onClose: () => void; onSaved: (id: string) => void }) {
  const [v, setV] = useState({ email: mentor?.email ?? '', name: mentor?.name ?? '', expertise: mentor?.expertise ?? '' });
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); e.stopPropagation(); setBusy(true);
    try {
      if (mentor) await patch(`/api/spaces/${space.id}/mentors/${mentor.id}`, { expertise: v.expertise });
      const id = mentor?.id ?? (await post<{ id: string }>(`/api/spaces/${space.id}/mentors`, v)).id;
      ok(mentor ? 'Mentor saved' : 'Mentor added'); onSaved(id);
    } catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={mentor ? mentor.name : 'Add mentor'} description={mentor?.email} className="sm:max-w-md">
      <form onSubmit={save}><FieldGroup>
        {!mentor && <Field><FieldLabel htmlFor="mt-e">Email</FieldLabel><Input id="mt-e" type="email" required autoFocus autoComplete="off" value={v.email} onChange={e => setV({ ...v, email: e.target.value })} /></Field>}
        {!mentor && <Field><FieldLabel htmlFor="mt-n">Name</FieldLabel><Input id="mt-n" maxLength={120} value={v.name} onChange={e => setV({ ...v, name: e.target.value })} /></Field>}
        <Field><FieldLabel htmlFor="mt-x">Expertise</FieldLabel><Input id="mt-x" maxLength={200} value={v.expertise} onChange={e => setV({ ...v, expertise: e.target.value })} placeholder="Go-to-market, fundraising" /></Field>
        <DialogActions><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy && <Spinner over />} {mentor ? 'Save' : 'Add mentor'}</Button></DialogActions>
      </FieldGroup></form>
    </ResponsiveDialog>
  );
}

type Mentee = { id: string; title: string; status: string; email: string | null; relations: number; requests: number; meetings: number };
function Mentees({ space }: { space: Space }) {
  const { data, rows, error, reload } = useRows<Mentee, { rows: Mentee[]; summary: { benefited: number; relations: number; meetings: number } }>(`/api/spaces/${space.id}/mentees`);
  const cols = useMemo<Cols<Mentee>>(() => [
    { id: 'title', label: 'Startup', value: m => m.title },
    { id: 'email', label: 'Email', size: 220, value: m => m.email },
    { id: 'status', label: 'Status', kind: 'choice', names: STARTUP_STATUS, size: 120, value: m => m.status },
    { id: 'relations', label: 'Relationships', kind: 'number', value: m => m.relations, cell: m => <Count n={m.relations} label={`${plural(m.relations, 'relationship')} of ${m.title}`} onClick={() => setQuery({ tab: null, 'relationships.q': m.title })} /> },
    { id: 'requests', label: 'Requests', kind: 'number', value: m => m.requests, cell: m => <Count n={m.requests} label={`${plural(m.requests, 'request')} from ${m.title}`} onClick={() => setQuery({ tab: 'requests', 'requests.q': m.title })} /> },
    { id: 'meetings', label: 'Meetings held', kind: 'number', value: m => m.meetings, cell: m => <Count n={m.meetings} label={`${plural(m.meetings, 'meeting')} held with ${m.title}`} onClick={() => setQuery({ tab: 'meetings', 'meetings.q': m.title, 'meetings.status': 'completed' })} /> },
  ], []);
  const s = data?.summary;
  return <>
    {!!rows?.length && s && <Figures label="Mentees" items={[['Startups mentored', `${num(s.benefited)} of ${num(rows.length)}`], ['Relationships', s.relations], ['Meetings', s.meetings]]} />}
    <RowsTable<Mentee> id="mentoring-mentees" scope="mentees" rows={rows} cols={cols} noun={['startup', 'startups']} sort="-relations" error={error} reload={reload} href={m => `/startups/${space.id}?item=${m.id}`} empty={{ title: 'No startups in this pipeline yet' }} />
  </>;
}

// ------------------------------------------------------------------------------------------- feedback and analytics

type FeedbackRow = { id: string; meeting: string; starts_at: number | null; mentor_name: string; user_name: string | null; role: string; rating: number; comment: string; at: number };
export const Stars = ({ n }: { n: number }) => <span role="img" className="inline-flex items-center gap-0.5" aria-label={`${n} of 5`}>{[1, 2, 3, 4, 5].map(i => <Star key={i} className={cn('size-3.5', i <= n ? 'fill-foreground' : 'text-muted-foreground')} aria-hidden />)}</span>;
const FROM: Record<string, string> = { mentor: 'Mentor', mentee: 'Startup' };
function Feedback({ space, can }: { space: Space; can: boolean }) {
  const { data, rows, error, reload } = useRows<FeedbackRow, { rows: FeedbackRow[]; pending: number }>(`/api/spaces/${space.id}/mentoring-feedback`);
  const [busy, setBusy] = useState(false);
  const remind = async () => { setBusy(true); try { const r = await post<{ reminded: number }>(`/api/spaces/${space.id}/feedback-reminder`, {}); ok(r.reminded ? `Reminded ${plural(r.reminded, 'person', 'people')} in the app` : 'Everyone has given feedback'); } catch (e) { fail(e); } setBusy(false); };
  const cols = useMemo<Cols<FeedbackRow>>(() => [
    { id: 'meeting', label: 'Meeting', size: 220, value: f => f.meeting },
    { id: 'mentor', label: 'Mentor', kind: 'choice', value: f => f.mentor_name },
    { id: 'held', label: 'Held', kind: 'date', size: 120, value: f => f.starts_at, cell: f => <span className="tabular-nums">{date(f.starts_at)}</span> },
    { id: 'from', label: 'From', value: f => f.user_name },
    { id: 'role', label: 'Role', kind: 'choice', names: FROM, size: 90, value: f => f.role },
    { id: 'rating', label: 'Rating', kind: 'number', end: false, size: 100, priority: true, value: f => f.rating, cell: f => <Stars n={f.rating} /> },
    { id: 'comment', label: 'Comment', size: 320, value: f => f.comment },
    { id: 'at', label: 'Given', kind: 'moment', value: f => f.at },
  ], []);
  return <>
    {data && (rows!.length > 0 || data.pending > 0) && <Figures label="Feedback" items={[['Responses', rows!.length], !!rows!.length && ['Average rating', `${(rows!.reduce((a, r) => a + r.rating, 0) / rows!.length).toFixed(1)} of 5`], ['Meetings without feedback', data.pending]]} />}
    <RowsTable<FeedbackRow> id="mentoring-feedback" scope="feedback" rows={rows} cols={cols} noun={['response', 'responses']} sort="-at" error={error} reload={reload} empty={{ title: 'No feedback yet' }}
      actions={can && <Button size="sm" variant="outline" disabled={busy || !data?.pending} onClick={remind}>{busy && <Spinner over />} Send reminder</Button>} />
  </>;
}

type MentoringAnalytics = { year: number; months: { month: number; upcoming: number; completed: number; cancelled: number }[]; totals: Record<string, { anchor: number; one_time: number }>; summary: { benefited: number; relations: number; meetings: number } };
const CHARTS = [['completed', 'Completed'], ['cancelled', 'Cancelled or not happened'], ['upcoming', 'Upcoming']] as const;
function Analytics({ space }: { space: Space }) {
  const now = new Date().getFullYear(), { query } = useLocation(), year = Number(query.get('year')) || now;
  const { data: d, error, reload } = useRows<never, MentoringAnalytics>(`/api/spaces/${space.id}/mentoring-analytics?year=${year}`);
  const [last, setLast] = useState<MentoringAnalytics | null>(null);
  useEffect(() => { if (d) setLast(d); }, [d]);
  const s = (d ?? last)?.summary;
  if (error) return <LoadError message={error} retry={reload} />;
  if (!s) return <BlockSkeleton />;
  return (
    <div className="flex flex-col gap-4">
      <Figures label="Mentoring" items={[['Startups mentored', s.benefited], ['Relationships', s.relations], ['Meetings', s.meetings]]} />
      <div className="flex items-center gap-2"><label htmlFor="ma-y">Year</label>
        <Select value={String(year)} onValueChange={v => setQuery({ year: Number(v) === now ? null : v })}><SelectTrigger id="ma-y" size="sm" className="w-24"><SelectValue /></SelectTrigger>
          <SelectContent>{Array.from({ length: 5 }, (_, i) => now + 1 - i).map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent></Select></div>
      {!d ? <BlockSkeleton /> : <div className="grid gap-3 lg:grid-cols-3">{CHARTS.map(([k, label]) => { const t = d.totals[k], n = t.anchor + t.one_time; return (
        <ChartCard key={k} title={<>{label} <span className="font-normal tabular-nums text-muted-foreground">{num(n)}{!!n && !!t.one_time && ` (${num(t.anchor)} anchor, ${num(t.one_time)} one-time)`}</span></>} empty={!n}>
          <TimeChart label={`${label} meetings by month, ${d.year}`} points={d.months.map(m => ({ at: `${d.year}-${String(m.month).padStart(2, '0')}`, count: m[k] }))} /></ChartCard>); })}</div>}
    </div>
  );
}
