import { useEffect, useState } from 'react';
import { MessageSquare, Pencil, Plus, Star, Trash2, Users } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, ok, useApp, type Item, type Space } from '@/lib/app';
import { ago, date, dateTime, num, plural } from '@/lib/format';
import { linkClick, setQuery, useLocation } from '@/lib/router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { StageChart } from '@/components/app/stage-chart';
import { NotFound, useConfirm } from '@/components/app/states';
import { tabLabel, useCount } from '@/components/app/pipeline';
import { PipelineList, StartupPicker } from '@/pages/startups';

export default function Mentoring({ path }: { path: string }) {
  const id = path.match(/^\/mentoring\/([^/]+)/)?.[1];
  return id ? <MentoringSpace key={id} id={id} /> : <PipelineList kind="mentoring" />;
}

export type Relationship = { id: string; space_id: string; kind: 'anchor' | 'one_time'; status: string; notes: string; mentor_id: string; mentor_name: string; mentor_email: string; mentees: { id: string; title: string }[]; meetings: number; at: number };
export type MentoringMeeting = { id: string; relationship_id: string; title: string; starts_at: number | null; minutes: number; link: string; agenda: string; status: string; requested_by: string | null; requested_by_name?: string | null; mentor_name?: string; mentees?: string[]; kind?: string; my_rating?: number | null; at: number };
export const REL_STATUS: Record<string, string> = { ongoing: 'Ongoing', completed: 'Completed', cancelled: 'Cancelled' };
export const MEET_STATUS: Record<string, string> = { upcoming: 'Upcoming', requested: 'Requested', completed: 'Completed', cancelled: 'Cancelled', not_happened: 'Not happened' };
const KIND: Record<string, string> = { anchor: 'Anchor mentoring', one_time: 'One-time meeting' };

/** datetime-local value <-> epoch ms, in the viewer's time zone. */
const toLocal = (ms: number | null) => { if (!ms) return ''; const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fromLocal = (v: string) => v ? new Date(v).getTime() : null;

const TABS = ['relationships', 'meetings', 'requests', 'mentors', 'mentees', 'feedback', 'analytics'] as const;

/** Mentoring for one startup pipeline (SRS 7, FIG. 28 to 34). */
function MentoringSpace({ id }: { id: string }) {
  const { boot } = useApp();
  const { query } = useLocation();
  const space = boot.spaces.find(s => s.id === id && s.role === 'cohort');
  const [requests, reloadRequests] = useCount(space ? `/api/spaces/${id}/mentoring-meetings?status=requested` : null);
  const tab = (TABS as readonly string[]).includes(query.get('tab') ?? '') ? query.get('tab')! : 'relationships';
  useCrumbs(space ? [{ label: 'Mentoring', to: '/mentoring' }, { label: space.name }] : [{ label: 'Not found' }]);
  if (!space) return <NotFound what="startup pipeline" />;
  const can = space.level !== 'view';
  return (
    <Page>
      <PageHeader title={`${space.name} mentoring`} description="Mentors, the startups they work with, and their sessions. Mentors and founders take part from their portal."
        actions={<Button variant="outline" asChild><a href={`/startups/${space.id}`} onClick={e => linkClick(e, `/startups/${space.id}`)}>Startups</a></Button>} />
      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'relationships' ? null : v })} className="gap-4">
        <ScrollArea className="w-full"><TabsList>
          <TabsTrigger value="relationships">Relationships</TabsTrigger><TabsTrigger value="meetings">Meetings</TabsTrigger>
          <TabsTrigger value="requests">{tabLabel('Requests', requests)}</TabsTrigger><TabsTrigger value="mentors">Mentors</TabsTrigger>
          <TabsTrigger value="mentees">Mentees</TabsTrigger><TabsTrigger value="feedback">Feedbacks</TabsTrigger><TabsTrigger value="analytics">Analytics</TabsTrigger>
        </TabsList><ScrollBar orientation="horizontal" /></ScrollArea>
        <TabsContent value="relationships"><Relationships space={space} can={can} /></TabsContent>
        <TabsContent value="meetings"><Meetings space={space} can={can} /></TabsContent>
        <TabsContent value="requests"><Meetings space={space} can={can} only="requested" onChange={reloadRequests} /></TabsContent>
        <TabsContent value="mentors"><Mentors space={space} can={can} /></TabsContent>
        <TabsContent value="mentees"><Mentees space={space} /></TabsContent>
        <TabsContent value="feedback"><Feedback space={space} can={can} /></TabsContent>
        <TabsContent value="analytics"><Analytics space={space} /></TabsContent>
      </Tabs>
    </Page>
  );
}

function Counts({ items }: { items: [string, number][] }) {
  return <dl className="flex flex-wrap gap-x-6 gap-y-1">{items.map(([k, v]) => <div key={k} className="flex items-baseline gap-1.5"><dd className="text-lg font-semibold tabular-nums">{num(v)}</dd><dt className="text-muted-foreground">{k}</dt></div>)}</dl>;
}

// ------------------------------------------------------------------------------------------- relationships

function Relationships({ space, can }: { space: Space; can: boolean }) {
  const [status, setStatus] = useState('ongoing');
  const [d, setD] = useState<{ rows: Relationship[]; counts: Record<string, number> } | null>(null);
  const [edit, setEdit] = useState<{ kind: 'anchor' | 'one_time'; rel?: Relationship } | null>(null);
  const [wall, setWall] = useState<Relationship | null>(null);
  const [meetings, setMeetings] = useState<Relationship | null>(null);
  const [schedule, setSchedule] = useState<Relationship | null>(null);
  const [confirm, dialog] = useConfirm();
  const load = () => api(`/api/spaces/${space.id}/relationships${status === 'all' ? '' : `?status=${status}`}`).then(setD).catch(fail);
  useEffect(() => { setD(null); load(); }, [space.id, status]);
  const remove = async (r: Relationship) => {
    if (await confirm({ title: `Delete ${r.mentor_name}'s ${KIND[r.kind].toLowerCase()}?`, description: 'Its meetings, wall posts and feedback are deleted too.', action: 'Delete', destructive: true }))
      del(`/api/relationships/${r.id}`).then(() => { ok('Deleted'); load(); }).catch(fail);
  };
  const setRelStatus = (r: Relationship, s: string) => patch(`/api/relationships/${r.id}`, { status: s }).then(load).catch(fail);
  const total = d ? Object.values(d.counts).reduce((a, n) => a + n, 0) : 0;
  return (
    <div className="flex max-w-5xl flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={status} onValueChange={v => v && setStatus(v)} aria-label="Relationship status">
          {Object.entries(REL_STATUS).map(([k, l]) => <ToggleGroupItem key={k} value={k}>{l} {d ? `(${d.counts[k] ?? 0})` : ''}</ToggleGroupItem>)}
          <ToggleGroupItem value="all">All {d ? `(${total})` : ''}</ToggleGroupItem>
        </ToggleGroup>
        {can && <div className="ms-auto flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setEdit({ kind: 'one_time' })}><Plus /> Add a one-time meeting</Button>
          <Button size="sm" onClick={() => setEdit({ kind: 'anchor' })}><Plus /> Add anchor mentoring</Button>
        </div>}
      </div>
      {!d ? <Skeleton className="h-40 w-full" /> : !d.rows.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Users /></EmptyMedia><EmptyTitle>No {status === 'all' ? '' : REL_STATUS[status].toLowerCase()} relationships</EmptyTitle>
          <EmptyDescription>Add mentors on the Mentors tab, then pair them with startups: anchor mentoring runs over many sessions, a one-time meeting is a single session.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="grid gap-2 md:grid-cols-2">{d.rows.map(r => (
          <Card key={r.id} className="gap-2 py-3">
            <CardHeader className="px-3">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1"><CardTitle className="text-base">{r.mentor_name}</CardTitle><p className="text-muted-foreground">{KIND[r.kind]}, since {date(r.at)}</p></div>
                {can ? <Select value={r.status} onValueChange={v => setRelStatus(r, v)}><SelectTrigger size="sm" className="h-7 w-28" aria-label="Relationship status"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(REL_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
                  : <Badge variant="outline" className="font-normal">{REL_STATUS[r.status]}</Badge>}
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 px-3">
              <p>{r.mentees.map(m => m.title).join(', ')}</p>
              {r.notes && <p className="whitespace-pre-line text-muted-foreground">{r.notes}</p>}
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="outline" onClick={() => setMeetings(r)}>Meetings ({r.meetings})</Button>
                <Button size="sm" variant="outline" onClick={() => setWall(r)}><MessageSquare /> Wall</Button>
                {can && r.status === 'ongoing' && <Button size="sm" variant="outline" onClick={() => setSchedule(r)}>Schedule a meeting</Button>}
                {can && <><Button size="icon-sm" variant="ghost" className="ms-auto" aria-label="Edit" onClick={() => setEdit({ kind: r.kind, rel: r })}><Pencil /></Button>
                  <Button size="icon-sm" variant="ghost" aria-label="Delete" onClick={() => remove(r)}><Trash2 /></Button></>}
              </div>
            </CardContent>
          </Card>
        ))}</div>
      )}
      {edit && <RelationshipDialog space={space} kind={edit.kind} rel={edit.rel} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      {wall && <WallDialog rel={wall} onClose={() => setWall(null)} />}
      {meetings && <RelMeetingsDialog rel={meetings} can={can} onClose={() => { setMeetings(null); load(); }} />}
      {schedule && <MeetingDialog relId={schedule.id} onClose={() => setSchedule(null)} onSaved={() => { setSchedule(null); load(); }} />}
      {dialog}
    </div>
  );
}

type Mentor = { id: string; name: string; email: string; expertise: string; archived: number; relations: number; requests: number; meetings: number };
function RelationshipDialog({ space, kind, rel, onClose, onSaved }: { space: Space; kind: 'anchor' | 'one_time'; rel?: Relationship; onClose: () => void; onSaved: () => void }) {
  const [mentors, setMentors] = useState<Mentor[] | null>(null);
  const [mentor, setMentor] = useState(rel?.mentor_id ?? '');
  const [items, setItems] = useState<{ id: string; title: string }[]>(rel?.mentees ?? []);
  const [notes, setNotes] = useState(rel?.notes ?? '');
  const [m, setM] = useState({ title: '', when: '', minutes: '30', link: '', agenda: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ rows: Mentor[] }>(`/api/spaces/${space.id}/mentors`).then(r => setMentors(r.rows)).catch(fail); }, [space.id]);
  const add = (i: Item) => !items.some(x => x.id === i.id) && setItems([...items, { id: i.id, title: i.title }]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    const payload = { mentor_id: mentor, item_ids: items.map(i => i.id), notes };
    try {
      if (rel) await patch(`/api/relationships/${rel.id}`, payload);
      else await post(`/api/spaces/${space.id}/relationships`, { ...payload, kind, meeting: kind === 'one_time' ? { title: m.title, starts_at: fromLocal(m.when), minutes: m.minutes, link: m.link, agenda: m.agenda } : undefined });
      ok('Saved'); onSaved();
    } catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={rel ? 'Edit relationship' : kind === 'anchor' ? 'Add anchor mentoring' : 'Add a one-time meeting'} className="sm:max-w-lg">
      <form onSubmit={save} className="flex flex-col gap-3 pb-4 sm:pb-0">
        <Field><FieldLabel>Mentor</FieldLabel>
          {mentors && !mentors.length ? <p className="text-muted-foreground">No mentors in this pipeline yet. Add them on the Mentors tab.</p> : (
            <Select value={mentor} onValueChange={setMentor}><SelectTrigger aria-label="Mentor"><SelectValue placeholder={mentors ? 'Choose a mentor' : 'Loading'} /></SelectTrigger>
              <SelectContent>{(mentors ?? []).map(x => <SelectItem key={x.id} value={x.id}>{x.name}{x.expertise ? `, ${x.expertise}` : ''}</SelectItem>)}</SelectContent></Select>
          )}
        </Field>
        <Field><FieldLabel>Startups</FieldLabel>
          {!!items.length && <div className="flex flex-wrap gap-1">{items.map(i => <Badge key={i.id} variant="secondary" className="gap-1 font-normal">{i.title}
            <button type="button" aria-label={`Remove ${i.title}`} className="text-muted-foreground hover:text-foreground" onClick={() => setItems(items.filter(x => x.id !== i.id))}>&times;</button></Badge>)}</div>}
          <StartupPicker space={space} value={null} onChange={add} />
        </Field>
        {!rel && kind === 'one_time' && <MeetingFields v={m} set={setM} required />}
        <Field><FieldLabel htmlFor="rl-n">Notes</FieldLabel><Textarea id="rl-n" rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Goals or focus areas" /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !mentor || !items.length || (!rel && kind === 'one_time' && !m.when)}>{busy && <Spinner />} Save</Button></div>
      </form>
    </ResponsiveDialog>
  );
}

type MeetingForm = { title: string; when: string; minutes: string; link: string; agenda: string };
function MeetingFields({ v, set, required }: { v: MeetingForm; set: (v: MeetingForm) => void; required: boolean }) {
  return <>
    <Field><FieldLabel htmlFor="mm-t">Meeting title</FieldLabel><Input id="mm-t" maxLength={200} value={v.title} onChange={e => set({ ...v, title: e.target.value })} placeholder="Mentoring session" /></Field>
    <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
      <Field><FieldLabel htmlFor="mm-w">Date and time{required ? '' : ' (optional for a request)'}</FieldLabel><Input id="mm-w" type="datetime-local" required={required} value={v.when} onChange={e => set({ ...v, when: e.target.value })} /></Field>
      <Field><FieldLabel htmlFor="mm-m">Minutes</FieldLabel><Input id="mm-m" inputMode="numeric" value={v.minutes} onChange={e => set({ ...v, minutes: e.target.value.replace(/\D/g, '') })} /></Field>
    </div>
    <Field><FieldLabel htmlFor="mm-l">Meeting link</FieldLabel><Input id="mm-l" type="url" placeholder="https://" value={v.link} onChange={e => set({ ...v, link: e.target.value })} /></Field>
    <Field><FieldLabel htmlFor="mm-a">Agenda</FieldLabel><Textarea id="mm-a" rows={2} value={v.agenda} onChange={e => set({ ...v, agenda: e.target.value })} /></Field>
  </>;
}

/** Schedule (staff, mentor) or request (founder) a meeting on a relationship; or edit one. */
export function MeetingDialog({ relId, meeting, request, onClose, onSaved }: { relId: string; meeting?: MentoringMeeting; request?: boolean; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<MeetingForm>({ title: meeting?.title ?? '', when: toLocal(meeting?.starts_at ?? null), minutes: String(meeting?.minutes ?? 30), link: meeting?.link ?? '', agenda: meeting?.agenda ?? '' });
  const [busy, setBusy] = useState(false);
  const confirming = meeting?.status === 'requested';
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    const b = { title: v.title, starts_at: fromLocal(v.when), minutes: v.minutes, link: v.link, agenda: v.agenda };
    try {
      if (meeting) await patch(`/api/mentoring-meetings/${meeting.id}`, confirming ? { ...b, status: 'upcoming' } : b);
      else await post(`/api/relationships/${relId}/meetings`, b);
      ok(request ? 'Request sent' : confirming ? 'Meeting confirmed' : 'Saved'); onSaved();
    } catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={request ? 'Request a meeting' : confirming ? 'Confirm the requested meeting' : meeting ? 'Edit meeting' : 'Schedule a meeting'}
      description={request ? 'Your mentor or the program team confirms the time.' : undefined} className="sm:max-w-md">
      <form onSubmit={save} className="flex flex-col gap-3 pb-4 sm:pb-0">
        <MeetingFields v={v} set={setV} required={!request} />
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy && <Spinner />} {request ? 'Send request' : confirming ? 'Confirm' : 'Save'}</Button></div>
      </form>
    </ResponsiveDialog>
  );
}

export function WallDialog({ rel, onClose }: { rel: { id: string; mentor_name: string }; onClose: () => void }) {
  const [rows, setRows] = useState<{ id: string; body: string; user_name: string | null; at: number }[] | null>(null);
  const [text, setText] = useState('');
  const load = () => api<{ rows: NonNullable<typeof rows> }>(`/api/relationships/${rel.id}/wall`).then(r => setRows(r.rows)).catch(fail);
  useEffect(() => { load(); }, [rel.id]);
  const send = async (e: React.FormEvent) => { e.preventDefault(); try { await post(`/api/relationships/${rel.id}/wall`, { body: text }); setText(''); load(); } catch (err) { fail(err); } };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Wall" description={`Notes and updates shared between ${rel.mentor_name} and the startups.`} className="sm:max-w-lg">
      <div className="flex flex-col gap-3 pb-4 sm:pb-0">
        <form onSubmit={send} className="flex flex-col gap-2"><Textarea rows={2} aria-label="Write on the wall" value={text} onChange={e => setText(e.target.value)} placeholder="Share an update" />
          <Button type="submit" size="sm" className="self-end" disabled={!text.trim()}>Post</Button></form>
        {!rows ? <Skeleton className="h-24" /> : !rows.length ? <p className="text-muted-foreground">Nothing posted yet.</p> : (
          <ul className="flex max-h-80 flex-col gap-3 overflow-y-auto">{rows.map(p => <li key={p.id}><p className="font-medium">{p.user_name ?? 'Someone'} <span className="font-normal text-muted-foreground">{ago(p.at)}</span></p><p className="whitespace-pre-line">{p.body}</p></li>)}</ul>
        )}
      </div>
    </ResponsiveDialog>
  );
}

function RelMeetingsDialog({ rel, can, onClose }: { rel: Relationship; can: boolean; onClose: () => void }) {
  const [rows, setRows] = useState<MentoringMeeting[] | null>(null);
  const load = () => api<{ rows: MentoringMeeting[] }>(`/api/spaces/${rel.space_id}/mentoring-meetings`).then(r => setRows(r.rows.filter(m => m.relationship_id === rel.id))).catch(fail);
  useEffect(() => { load(); }, [rel.id]);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`Meetings with ${rel.mentor_name}`} description={rel.mentees.map(m => m.title).join(', ')} className="sm:max-w-2xl">
      <div className="pb-4 sm:pb-0">{!rows ? <Skeleton className="h-24" /> : <MeetingList rows={rows} can={can} onChange={load} />}</div>
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- meetings

function MeetingList({ rows, can, onChange }: { rows: MentoringMeeting[]; can: boolean; onChange: () => void }) {
  const [edit, setEdit] = useState<MentoringMeeting | null>(null);
  const setStatus = (m: MentoringMeeting, status: string) => patch(`/api/mentoring-meetings/${m.id}`, { status }).then(onChange).catch(fail);
  if (!rows.length) return <Empty className="border"><EmptyHeader><EmptyTitle>No meetings found</EmptyTitle></EmptyHeader></Empty>;
  const groups = new Map<string, MentoringMeeting[]>();
  for (const m of rows) { const k = m.starts_at ? date(m.starts_at) : 'Time not set'; groups.set(k, [...(groups.get(k) ?? []), m]); }
  return (
    <div className="flex flex-col gap-3">
      {[...groups].map(([day, list]) => (
        <section key={day} className="flex flex-col gap-1"><h3 className="font-medium text-muted-foreground">{day}</h3>
          <ul className="divide-y rounded-lg border">{list.map(m => (
            <li key={m.id} className="flex flex-wrap items-start gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{m.title}</p>
                <p className="text-muted-foreground">{[m.starts_at ? `${dateTime(m.starts_at)}, ${m.minutes} min` : null, m.mentor_name, m.mentees?.join(', '), m.requested_by_name ? `Requested by ${m.requested_by_name}` : null].filter(Boolean).join('. ')}</p>
                {m.agenda && <p className="whitespace-pre-line">{m.agenda}</p>}
                {m.link && <a className="text-primary underline-offset-4 hover:underline" href={m.link} target="_blank" rel="noreferrer">Join link</a>}
              </div>
              {m.status === 'requested' && can ? <div className="flex gap-1">
                <Button size="sm" variant="outline" onClick={() => setStatus(m, 'cancelled')}>Decline</Button>
                <Button size="sm" onClick={() => setEdit(m)}>Set time and confirm</Button>
              </div> : can ? <div className="flex items-center gap-1">
                <Select value={m.status} onValueChange={v => setStatus(m, v)}><SelectTrigger size="sm" className="h-7 w-32" aria-label="Meeting status"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(MEET_STATUS).filter(([k]) => k !== 'requested').map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
                <Button size="icon-sm" variant="ghost" aria-label="Edit meeting" onClick={() => setEdit(m)}><Pencil /></Button>
              </div> : <Badge variant="outline" className="font-normal">{MEET_STATUS[m.status]}</Badge>}
            </li>
          ))}</ul>
        </section>
      ))}
      {edit && <MeetingDialog relId={edit.relationship_id} meeting={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); onChange(); }} />}
    </div>
  );
}

function Meetings({ space, can, only, onChange }: { space: Space; can: boolean; only?: string; onChange?: () => void }) {
  const [status, setStatus] = useState(only ?? 'upcoming');
  const [d, setD] = useState<{ rows: MentoringMeeting[]; counts: Record<string, number> } | null>(null);
  const load = () => api<NonNullable<typeof d>>(`/api/spaces/${space.id}/mentoring-meetings?status=${status}`).then(r => {
    // Upcoming reads soonest first; the rest newest first, as the API returns them.
    setD(status === 'upcoming' ? { ...r, rows: [...r.rows].reverse() } : r);
  }).catch(fail);
  useEffect(() => { setD(null); load(); }, [space.id, status]);
  return (
    <div className="flex max-w-4xl flex-col gap-3">
      {only ? <p className="text-muted-foreground">Founders ask for meetings from their portal. Set a time to confirm one, or decline it.</p> : (
        <ToggleGroup type="single" variant="outline" size="sm" value={status} onValueChange={v => v && setStatus(v)} aria-label="Meeting status" className="self-start">
          {Object.entries(MEET_STATUS).map(([k, l]) => <ToggleGroupItem key={k} value={k}>{l} {d ? `(${d.counts[k] ?? 0})` : ''}</ToggleGroupItem>)}
        </ToggleGroup>
      )}
      {!d ? <Skeleton className="h-40 w-full" /> : <MeetingList rows={d.rows} can={can} onChange={() => { load(); onChange?.(); }} />}
    </div>
  );
}

// ------------------------------------------------------------------------------------------- mentors and mentees

function Mentors({ space, can }: { space: Space; can: boolean }) {
  const [archived, setArchived] = useState(false);
  const [d, setD] = useState<{ rows: Mentor[]; summary: { archived: number; used: number; relations: number; meetings: number } } | null>(null);
  const [adding, setAdding] = useState(false);
  const load = () => api<NonNullable<typeof d>>(`/api/spaces/${space.id}/mentors${archived ? '?archived=1' : ''}`).then(setD).catch(fail);
  useEffect(() => { load(); }, [space.id, archived]);
  const toggle = (m: Mentor) => patch(`/api/spaces/${space.id}/mentors/${m.id}`, { archived: !m.archived }).then(() => { ok(m.archived ? 'Restored' : 'Archived'); load(); }).catch(fail);
  if (!d) return <Skeleton className="h-40 w-full max-w-5xl" />;
  const active = d.rows.filter(m => !m.archived).length;
  return (
    <div className="flex max-w-5xl flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Counts items={[['mentors', active], ['with relationships', d.summary.used], ['relationships', d.summary.relations], ['meetings', d.summary.meetings]]} />
        {can && <Button size="sm" className="ms-auto" onClick={() => setAdding(true)}><Plus /> Add mentor</Button>}
      </div>
      {!d.rows.length ? <Empty className="border"><EmptyHeader><EmptyTitle>No mentors yet</EmptyTitle><EmptyDescription>Add a mentor by email. They sign in with that email to see their startups and meetings.</EmptyDescription></EmptyHeader></Empty> : (
        <Table>
          <TableHeader><TableRow><TableHead>Mentor</TableHead><TableHead>Expertise</TableHead><TableHead className="text-end">Relationships</TableHead><TableHead className="text-end">Requests</TableHead><TableHead className="text-end">Meetings done</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>{d.rows.map(m => (
            <TableRow key={m.id} className={m.archived ? 'text-muted-foreground' : undefined}>
              <TableCell><p className="font-medium">{m.name}{m.archived ? ' (archived)' : ''}</p><p className="text-muted-foreground">{m.email}</p></TableCell>
              <TableCell>{m.expertise}</TableCell><TableCell className="text-end tabular-nums">{m.relations}</TableCell><TableCell className="text-end tabular-nums">{m.requests}</TableCell><TableCell className="text-end tabular-nums">{m.meetings}</TableCell>
              <TableCell className="text-end">{can && <Button size="sm" variant="ghost" onClick={() => toggle(m)}>{m.archived ? 'Restore' : 'Archive'}</Button>}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
      )}
      {!!d.summary.archived && <Button variant="link" size="sm" className="self-start px-0" onClick={() => setArchived(!archived)}>{archived ? 'Hide archived mentors' : `Show ${plural(d.summary.archived, 'archived mentor')}`}</Button>}
      {adding && <MentorDialog space={space} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
    </div>
  );
}

function MentorDialog({ space, onClose, onSaved }: { space: Space; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ email: '', name: '', expertise: '' });
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); try { await post(`/api/spaces/${space.id}/mentors`, v); ok('Mentor added'); onSaved(); } catch (err) { fail(err); setBusy(false); } };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Add mentor" description="A new email gets a front-facing account; the mentor signs in with it." className="sm:max-w-md">
      <form onSubmit={save} className="flex flex-col gap-3 pb-4 sm:pb-0">
        <Field><FieldLabel htmlFor="mt-e">Email</FieldLabel><Input id="mt-e" type="email" required autoComplete="off" value={v.email} onChange={e => setV({ ...v, email: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="mt-n">Name</FieldLabel><Input id="mt-n" maxLength={120} value={v.name} onChange={e => setV({ ...v, name: e.target.value })} placeholder="Used if they have no account yet" /></Field>
        <Field><FieldLabel htmlFor="mt-x">Expertise</FieldLabel><Input id="mt-x" maxLength={200} value={v.expertise} onChange={e => setV({ ...v, expertise: e.target.value })} placeholder="For example go-to-market, fundraising" /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy && <Spinner />} Add</Button></div>
      </form>
    </ResponsiveDialog>
  );
}

type Mentee = { id: string; title: string; status: string; email: string | null; relations: number; requests: number; meetings: number };
function Mentees({ space }: { space: Space }) {
  const [d, setD] = useState<{ rows: Mentee[]; summary: { benefited: number; relations: number; meetings: number } } | null>(null);
  useEffect(() => { api<NonNullable<typeof d>>(`/api/spaces/${space.id}/mentees`).then(setD).catch(fail); }, [space.id]);
  if (!d) return <Skeleton className="h-40 w-full max-w-5xl" />;
  return (
    <div className="flex max-w-5xl flex-col gap-3">
      <Counts items={[['startups', d.rows.length], ['benefited', d.summary.benefited], ['relationships', d.summary.relations], ['meetings', d.summary.meetings]]} />
      <p className="text-muted-foreground">To pair a startup with a mentor, add a relationship on the Relationships tab.</p>
      {!d.rows.length ? <Empty className="border"><EmptyHeader><EmptyTitle>No startups in this pipeline yet</EmptyTitle></EmptyHeader></Empty> : (
        <Table>
          <TableHeader><TableRow><TableHead>Startup</TableHead><TableHead>Email</TableHead><TableHead className="text-end">Relationships</TableHead><TableHead className="text-end">Requests</TableHead><TableHead className="text-end">Meetings</TableHead></TableRow></TableHeader>
          <TableBody>{d.rows.map(m => (
            <TableRow key={m.id}>
              <TableCell className="font-medium"><a href={`/startups/${space.id}?item=${m.id}`} onClick={e => linkClick(e, `/startups/${space.id}?item=${m.id}`)} className="underline-offset-4 hover:underline">{m.title}</a></TableCell>
              <TableCell className="text-muted-foreground">{m.email}</TableCell><TableCell className="text-end tabular-nums">{m.relations}</TableCell><TableCell className="text-end tabular-nums">{m.requests}</TableCell><TableCell className="text-end tabular-nums">{m.meetings}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------- feedback and analytics

type FeedbackRow = { id: string; meeting: string; starts_at: number | null; mentor_name: string; user_name: string | null; role: string; rating: number; comment: string; at: number };
export const Stars = ({ n }: { n: number }) => <span className="inline-flex items-center gap-0.5" aria-label={`${n} of 5`}>{[1, 2, 3, 4, 5].map(i => <Star key={i} className={`size-3.5 ${i <= n ? 'fill-foreground' : 'text-muted-foreground'}`} aria-hidden />)}</span>;
function Feedback({ space, can }: { space: Space; can: boolean }) {
  const [d, setD] = useState<{ rows: FeedbackRow[]; pending: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api<NonNullable<typeof d>>(`/api/spaces/${space.id}/mentoring-feedback`).then(setD).catch(fail);
  useEffect(() => { load(); }, [space.id]);
  const remind = async () => { setBusy(true); try { const r = await post<{ reminded: number }>(`/api/spaces/${space.id}/feedback-reminder`, {}); ok(r.reminded ? `Reminded ${plural(r.reminded, 'person', 'people')}` : 'Everyone has given feedback'); } catch (e) { fail(e); } setBusy(false); };
  if (!d) return <Skeleton className="h-40 w-full max-w-5xl" />;
  const avg = d.rows.length ? (d.rows.reduce((a, r) => a + r.rating, 0) / d.rows.length).toFixed(1) : '0';
  return (
    <div className="flex max-w-5xl flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Counts items={[['responses', d.rows.length], ['completed meetings without feedback', d.pending]]} /><span className="text-muted-foreground">Average rating {avg}</span>
        {can && <Button size="sm" variant="outline" className="ms-auto" disabled={busy} onClick={remind}>{busy && <Spinner />} Send feedback reminder</Button>}
      </div>
      {!d.rows.length ? <Empty className="border"><EmptyHeader><EmptyTitle>No feedback yet</EmptyTitle><EmptyDescription>Mentors and founders rate a meeting from their portal once it is marked completed.</EmptyDescription></EmptyHeader></Empty> : (
        <Table>
          <TableHeader><TableRow><TableHead>Meeting</TableHead><TableHead>From</TableHead><TableHead>Rating</TableHead><TableHead>Comment</TableHead><TableHead>When</TableHead></TableRow></TableHeader>
          <TableBody>{d.rows.map(f => (
            <TableRow key={f.id}>
              <TableCell><p className="font-medium">{f.meeting}</p><p className="text-muted-foreground">{f.mentor_name}{f.starts_at ? `, ${date(f.starts_at)}` : ''}</p></TableCell>
              <TableCell>{f.user_name}<span className="text-muted-foreground">, {f.role === 'mentor' ? 'mentor' : 'startup'}</span></TableCell>
              <TableCell><Stars n={f.rating} /></TableCell><TableCell className="max-w-xs whitespace-pre-line">{f.comment}</TableCell><TableCell className="tabular-nums">{date(f.at)}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
      )}
    </div>
  );
}

type MentoringAnalytics = { year: number; months: { month: number; upcoming: number; completed: number; cancelled: number }[]; totals: Record<string, { anchor: number; one_time: number }>; summary: { benefited: number; relations: number; meetings: number } };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function Analytics({ space }: { space: Space }) {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [d, setD] = useState<MentoringAnalytics | null>(null);
  useEffect(() => { setD(null); api<MentoringAnalytics>(`/api/spaces/${space.id}/mentoring-analytics?year=${year}`).then(setD).catch(fail); }, [space.id, year]);
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <Select value={String(year)} onValueChange={v => setYear(Number(v))}><SelectTrigger size="sm" className="w-28" aria-label="Year"><SelectValue /></SelectTrigger>
        <SelectContent>{Array.from({ length: 5 }, (_, i) => thisYear + 1 - i).map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent></Select>
      {!d ? <Skeleton className="h-64 w-full" /> : <>
        <Counts items={[['startups benefited', d.summary.benefited], ['relationships', d.summary.relations], ['meetings, all years', d.summary.meetings]]} />
        <div className="grid gap-4 lg:grid-cols-3">
          {(['upcoming', 'completed', 'cancelled'] as const).map(k => (
            <Card key={k}><CardHeader><CardTitle>{k === 'cancelled' ? 'Cancelled or not happened' : MEET_STATUS[k]} in {d.year}</CardTitle>
              <p className="text-muted-foreground">Anchor {d.totals[k].anchor}, one-time {d.totals[k].one_time}</p></CardHeader>
              <CardContent><StageChart label={`${MEET_STATUS[k]} meetings by month`} stages={d.months.map(m => ({ name: MONTHS[m.month - 1], count: m[k] }))} /></CardContent></Card>
          ))}
        </div>
      </>}
    </div>
  );
}
