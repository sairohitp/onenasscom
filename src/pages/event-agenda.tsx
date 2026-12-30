import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, Mail, Mic, Plus, Printer, Star, Users } from 'lucide-react';
import { api, del, patch, post, upload } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { ago, dateTime, num, plural } from '@/lib/format';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { LoadError, useConfirm } from '@/components/app/states';
import { Barcode } from '@/components/app/barcode';
import { QrCode } from '@/components/app/qr';

// Organisers' agenda: sessions, rooms, people, proposals, feedback, badges and messages (feature repository: events.agenda,
// venues, people, capacity, checkin, cfp, feedback, badges, messages).

type Session = { id: string; title: string; description: string; starts_at: string; ends_at: string; venue_id: string | null; type: string; track: string; capacity: number | null; rsvp: number; status: string;
  people: string[]; going: number; waitlist: number; checked_in: number; rating: number | null; ratings: number };
type Venue = { id: string; name: string; address: string; capacity: number | null; position: number; sessions: number };
type Person = { id: string; kind: string; name: string; title: string; company: string; bio: string; email: string; url: string; photo_file: string | null; booth: string; public: number; position: number; sessions: number; featured: number; level: number | null };
type Level = { name: string; size: 's' | 'm' | 'l' | 'xl' };
const STANDARD_LEVELS: Level[] = [['Platinum', 'xl'], ['Gold', 'l'], ['Silver', 'm'], ['Bronze', 'm'], ['Supporting', 's'], ['Community', 's'], ['Media', 's'], ['In kind', 's']].map(([name, size]) => ({ name, size }) as Level);
const levelsOf = (raw?: string): Level[] => { let l: Partial<Level>[] = []; try { l = JSON.parse(raw || '[]'); } catch { /* standard names */ } return STANDARD_LEVELS.map((d, i) => ({ name: l[i]?.name || d.name, size: (l[i]?.size as Level['size']) || d.size })); };
const SIZE_LABEL: Record<Level['size'], string> = { s: 'Small logo', m: 'Medium logo', l: 'Large logo', xl: 'Extra large logo' };
type Agenda = { sessions: Session[]; venues: Venue[]; people: Person[]; conflicts: { a: string; b: string; a_title: string; b_title: string; kind: string }[] };
export type AgendaEvent = { id: string; title: string; starts_at: string | null; timezone: string; schedule_public?: number; allow_overlap?: number; schedule_frozen?: number;
  cfp_open?: number; cfp_deadline?: string | null; cfp_guidelines?: string; feedback_open?: number; badge_layout?: string;
  waitlist_message?: string; schedule_view?: string; self_checkin?: number; sponsor_levels?: string; place_labels?: string };
const KIND: Record<string, string> = { speaker: 'Speaker', moderator: 'Moderator', sponsor: 'Sponsor', exhibitor: 'Exhibitor', partner: 'Partner', artist: 'Artist' };
const hm = (s: string) => s.slice(11, 16);
const dayLabel = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const initials = (n: string) => n.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const Loading = () => <div className="flex flex-col gap-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div>;

function useAgenda(id: string) {
  const [a, setA] = useState<Agenda | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api<Agenda>(`/api/events/${id}/agenda`).then(r => { setA(r); setErr(null); }).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [id]);
  return { a, err, load };
}
const setting = (id: string, v: Record<string, unknown>, done: () => void) => patch(`/api/events/${id}/agenda-settings`, v).then(done).catch(fail);

// ---------------------------------------------------------------------------------------------- agenda

export function EventAgenda({ e, admin, onChanged }: { e: AgendaEvent; admin: boolean; onChanged: () => void }) {
  const { a, err, load } = useAgenda(e.id);
  const [edit, setEdit] = useState<Partial<Session> | null>(null);
  const [rooms, setRooms] = useState(false);
  const [publicPage, setPublicPage] = useState(false);
  const [codes, setCodes] = useState(false);
  const [door, setDoor] = useState<Session | null>(null);
  const [view, setView] = useState('time');
  if (err) return <LoadError message={err} retry={load} />;
  if (!a) return <Loading />;
  const room = new Map(a.venues.map(v => [v.id, v.name]));
  const who = new Map(a.people.map(p => [p.id, p.name]));
  const days = [...new Set(a.sessions.map(s => s.starts_at.slice(0, 10)))];
  const bad = new Set(a.conflicts.flatMap(c => [c.a, c.b]));
  const fresh = () => { load(); onChanged(); };
  const blank = (): Partial<Session> => {
    const last = a.sessions[a.sessions.length - 1];
    const start = last ? last.ends_at : `${(e.starts_at ?? new Date().toISOString()).slice(0, 10)}T${e.starts_at?.slice(11, 16) || '09:00'}`;
    const end = new Date(Date.parse(start + ':00Z') + 15 * 60_000).toISOString().slice(0, 16);
    return { starts_at: start, ends_at: end, people: [], rsvp: 0, status: 'published', venue_id: a.venues[0]?.id ?? null };
  };
  const byRoom = view === 'room';
  return (
    <div className="flex flex-col gap-4">
      {a.conflicts.length > 0 && <Alert variant="destructive"><AlertTriangle /><AlertTitle>{plural(a.conflicts.length, 'clash', 'clashes')} in the agenda</AlertTitle>
        <AlertDescription><ul className="list-disc ps-4">{a.conflicts.slice(0, 8).map(c => <li key={c.a + c.b}>{c.a_title} and {c.b_title} share a {c.kind === 'room' ? 'room' : 'speaker'} at the same time</li>)}</ul></AlertDescription></Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={view} onValueChange={v => v && setView(v)} aria-label="Group sessions by">
          <ToggleGroupItem value="time">By time</ToggleGroupItem><ToggleGroupItem value="room">By room</ToggleGroupItem>
        </ToggleGroup>
        {e.schedule_frozen ? <Badge variant="outline" className="font-normal">Schedule frozen</Badge> : null}
        {admin && <div className="ms-auto flex flex-wrap gap-2">
          <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" size="sm">Settings</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72 p-2">
              {([['schedule_public', 'Show the agenda on the public page'], ['allow_overlap', 'Allow room and speaker overlaps'], ['schedule_frozen', 'Freeze the schedule'], ['self_checkin', 'Let attendees check in by scanning the room code']] as const).map(([k, l]) => (
                <Field key={k} orientation="horizontal" className="p-1.5"><Switch id={`as-${k}`} checked={!!e[k]} onCheckedChange={c => setting(e.id, { [k]: c }, onChanged)} /><FieldLabel htmlFor={`as-${k}`} className="font-normal">{l}</FieldLabel></Field>
              ))}
              <DropdownMenuItem onSelect={() => setPublicPage(true)}>Public schedule layout and waitlist message</DropdownMenuItem>
            </DropdownMenuContent></DropdownMenu>
          <Button variant="outline" size="sm" onClick={() => setRooms(true)}>Rooms ({a.venues.length})</Button>
          {a.venues.length > 0 && <Button variant="outline" size="sm" onClick={() => setCodes(true)}><Printer /> Check-in codes</Button>}
          {!e.schedule_frozen && <Button size="sm" onClick={() => setEdit(blank())}><Plus /> Add session</Button>}
        </div>}
      </div>
      {!a.sessions.length ? <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><CalendarClock /></EmptyMedia><EmptyTitle>No sessions yet</EmptyTitle>
        <EmptyDescription>Add rooms, then sessions with their speakers. Attendees can reserve places and add them to their calendar.</EmptyDescription></EmptyHeader></Empty>
        : days.map(d => {
          const list = a.sessions.filter(s => s.starts_at.startsWith(d));
          const groups: [string, Session[]][] = byRoom ? [...new Set(list.map(s => s.venue_id ?? ''))].map(v => [room.get(v) ?? 'No room', list.filter(s => (s.venue_id ?? '') === v)]) : [['', list]];
          return (
            <section key={d} className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{dayLabel(d)}</h3>
              {groups.map(([g, rows]) => (
                <div key={g} className="flex flex-col gap-1.5">
                  {g && <p className="text-xs text-muted-foreground">{g}</p>}
                  <ItemGroup className="gap-1.5">{rows.map(s => (
                    <Item key={s.id} variant="outline" size="sm" className={s.status === 'cancelled' ? 'opacity-60' : ''}>
                      <ItemMedia className="w-24 flex-col items-start text-sm tabular-nums"><span className="font-medium">{hm(s.starts_at)}</span><span className="text-muted-foreground">{hm(s.ends_at)}</span></ItemMedia>
                      <ItemContent>
                        <ItemTitle className="flex flex-wrap gap-1.5">{s.title}
                          {s.status !== 'published' && <Badge variant="outline" className="font-normal">{s.status === 'draft' ? 'Secret' : 'Cancelled'}</Badge>}
                          {bad.has(s.id) && <Badge variant="destructive" className="font-normal">Clash</Badge>}
                          {s.type && <Badge variant="secondary" className="font-normal">{s.type}</Badge>}</ItemTitle>
                        <ItemDescription>{[!byRoom && s.venue_id && room.get(s.venue_id), s.track, s.people.map(p => who.get(p)).filter(Boolean).join(', '),
                          s.rsvp ? `${num(s.going)} going${s.waitlist ? `, ${s.waitlist} waiting` : ''}` : '', s.checked_in ? `${s.checked_in} checked in` : '', s.rating ? `${s.rating} of 5 from ${s.ratings}` : ''].filter(Boolean).join(' · ')}</ItemDescription>
                      </ItemContent>
                      <ItemActions>
                        <Button variant="ghost" size="sm" onClick={() => setDoor(s)}>Attendance</Button>
                        {admin && !e.schedule_frozen && <Button variant="ghost" size="sm" onClick={() => setEdit(s)}>Edit</Button>}
                      </ItemActions>
                    </Item>
                  ))}</ItemGroup>
                </div>
              ))}
            </section>
          );
        })}
      {edit && <SessionDialog e={e} s={edit} a={a} onClose={() => setEdit(null)} onDone={() => { setEdit(null); fresh(); }} />}
      {rooms && <RoomsDialog e={e} venues={a.venues} onClose={() => setRooms(false)} onChanged={load} />}
      {publicPage && <PublicScheduleSettings e={e} onClose={() => setPublicPage(false)} onDone={() => { setPublicPage(false); onChanged(); }} />}
      {codes && <CheckinCodes e={e} onClose={() => setCodes(false)} onChanged={onChanged} />}
      {door && <SessionDoor s={door} onClose={() => { setDoor(null); load(); }} />}
    </div>
  );
}

function SessionDialog({ e, s, a, onClose, onDone }: { e: AgendaEvent; s: Partial<Session>; a: Agenda; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState<Partial<Session>>(s);
  const [confirm, confirmDialog] = useConfirm();
  const speakers = a.people.filter(p => ['speaker', 'moderator', 'artist'].includes(p.kind));
  const types = [...new Set(a.sessions.map(x => x.type).filter(Boolean))], tracks = [...new Set(a.sessions.map(x => x.track).filter(Boolean))];
  const save = () => {
    const payload = { ...v, capacity: v.capacity ?? null, venue_id: v.venue_id ?? '', people: v.people ?? [] };
    (s.id ? patch(`/api/sessions/${s.id}`, payload) : post(`/api/events/${e.id}/sessions`, payload)).then(() => { ok('Session saved'); onDone(); }).catch(fail);
  };
  const remove = async () => { if (await confirm({ title: `Delete ${s.title}?`, action: 'Delete', destructive: true })) del(`/api/sessions/${s.id}`).then(() => { ok('Session deleted'); onDone(); }).catch(fail); };
  const pick = (id: string, on: boolean) => setV({ ...v, people: on ? [...(v.people ?? []), id] : (v.people ?? []).filter(x => x !== id) });
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={s.id ? 'Edit session' : 'New session'} className="sm:max-w-xl"
      footer={<>{s.id && <Button variant="ghost" className="me-auto text-destructive" onClick={remove}>Delete</Button>}<Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!v.title?.trim()}>Save</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="ss-t">Title</FieldLabel><Input id="ss-t" maxLength={200} value={v.title ?? ''} onChange={x => setV({ ...v, title: x.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="ss-s">Starts</FieldLabel><Input id="ss-s" type="datetime-local" value={v.starts_at ?? ''} onChange={x => {
            // A new session ends 15 minutes after the start entered (S:11.4.2); a saved one keeps its length.
            const len = s.id && v.starts_at && v.ends_at ? Date.parse(v.ends_at + ':00Z') - Date.parse(v.starts_at + ':00Z') : 15 * 60_000;
            setV({ ...v, starts_at: x.target.value, ends_at: x.target.value ? new Date(Date.parse(x.target.value + ':00Z') + len).toISOString().slice(0, 16) : v.ends_at });
          }} /></Field>
          <Field><FieldLabel htmlFor="ss-e">Ends</FieldLabel><Input id="ss-e" type="datetime-local" min={v.starts_at} value={v.ends_at ?? ''} onChange={x => setV({ ...v, ends_at: x.target.value })} /></Field>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">Times are in {e.timezone.replace(/_/g, ' ')}, the event's time zone.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="ss-r">Room</FieldLabel>
            <Select value={v.venue_id || 'none'} onValueChange={r => setV({ ...v, venue_id: r === 'none' ? null : r })}><SelectTrigger id="ss-r" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="none">No room</SelectItem>{a.venues.map(r => <SelectItem key={r.id} value={r.id}>{r.name}{r.capacity ? `, ${r.capacity} seats` : ''}</SelectItem>)}</SelectContent></Select></Field>
          <Field><FieldLabel htmlFor="ss-st">Status</FieldLabel>
            <Select value={v.status ?? 'published'} onValueChange={status => setV({ ...v, status })}><SelectTrigger id="ss-st" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="published">Published</SelectItem><SelectItem value="draft">Secret (hidden from the public schedule)</SelectItem>{s.id && <SelectItem value="cancelled">Cancelled</SelectItem>}</SelectContent></Select></Field>
          <Field><FieldLabel htmlFor="ss-ty">Type</FieldLabel><Input id="ss-ty" list="ss-types" maxLength={60} placeholder="Keynote, panel, workshop" value={v.type ?? ''} onChange={x => setV({ ...v, type: x.target.value })} />
            <datalist id="ss-types">{types.map(t => <option key={t} value={t} />)}</datalist></Field>
          <Field><FieldLabel htmlFor="ss-tr">Track</FieldLabel><Input id="ss-tr" list="ss-tracks" maxLength={60} value={v.track ?? ''} onChange={x => setV({ ...v, track: x.target.value })} />
            <datalist id="ss-tracks">{tracks.map(t => <option key={t} value={t} />)}</datalist></Field>
        </div>
        <Field><FieldLabel htmlFor="ss-d">Description</FieldLabel><Textarea id="ss-d" rows={3} maxLength={8000} value={v.description ?? ''} onChange={x => setV({ ...v, description: x.target.value })} /></Field>
        <Field orientation="horizontal"><Switch id="ss-rsvp" checked={!!v.rsvp} onCheckedChange={c => setV({ ...v, rsvp: c ? 1 : 0 })} />
          <FieldContent><FieldLabel htmlFor="ss-rsvp">Attendees reserve a place</FieldLabel><FieldDescription>When full, people join a waitlist and move up as places free.</FieldDescription></FieldContent></Field>
        {!!v.rsvp && <Field><FieldLabel htmlFor="ss-c">Places</FieldLabel><Input id="ss-c" type="number" min={1} placeholder="The room's seats, or no limit" value={v.capacity ?? ''} onChange={x => setV({ ...v, capacity: x.target.value ? Number(x.target.value) : null })} /></Field>}
        <FieldSet><FieldLegend variant="label">Speakers</FieldLegend>
          {!speakers.length ? <FieldDescription>Add speakers under People first.</FieldDescription> : <div className="grid gap-2 sm:grid-cols-2">{speakers.map(p => (
            <Field key={p.id} orientation="horizontal"><Checkbox id={`sp-${p.id}`} checked={!!v.people?.includes(p.id)} onCheckedChange={c => pick(p.id, !!c)} /><FieldLabel htmlFor={`sp-${p.id}`} className="font-normal">{p.name}</FieldLabel></Field>
          ))}</div>}
        </FieldSet>
      </FieldGroup>
      {confirmDialog}
    </ResponsiveDialog>
  );
}

function RoomsDialog({ e, venues, onClose, onChanged }: { e: AgendaEvent; venues: Venue[]; onClose: () => void; onChanged: () => void }) {
  const [v, setV] = useState({ name: '', address: '', capacity: '' });
  const add = () => post(`/api/events/${e.id}/venues`, { ...v, position: venues.length }).then(() => { setV({ name: '', address: '', capacity: '' }); onChanged(); }).catch(fail);
  const save = (r: Venue, p: Partial<Venue>) => patch(`/api/venues/${r.id}`, p).then(onChanged).catch(fail);
  const remove = (r: Venue) => del(`/api/venues/${r.id}`).then(onChanged).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title="Rooms" description="Rooms hold sessions. A room's seats are the default limit for sessions that take reservations." className="sm:max-w-xl">
      <div className="flex flex-col gap-3">
        {venues.map(r => (
          <div key={r.id} className="grid grid-cols-[1fr_6rem_auto] items-end gap-2">
            <Field><FieldLabel htmlFor={`rn-${r.id}`} className="sr-only">Name</FieldLabel><Input id={`rn-${r.id}`} defaultValue={r.name} onBlur={x => x.target.value !== r.name && save(r, { name: x.target.value })} /></Field>
            <Field><FieldLabel htmlFor={`rc-${r.id}`} className="sr-only">Seats</FieldLabel><Input id={`rc-${r.id}`} type="number" min={1} placeholder="Seats" defaultValue={r.capacity ?? ''} onBlur={x => save(r, { capacity: x.target.value ? Number(x.target.value) : null })} /></Field>
            <Button variant="ghost" size="sm" disabled={r.sessions > 0} title={r.sessions ? 'Sessions use this room' : undefined} onClick={() => remove(r)}>Remove</Button>
          </div>
        ))}
        <FieldSet><FieldLegend variant="label">Add a room</FieldLegend>
          <div className="grid grid-cols-[1fr_6rem_auto] gap-2">
            <Input aria-label="Room name" placeholder="Main hall" value={v.name} onChange={x => setV({ ...v, name: x.target.value })} />
            <Input aria-label="Seats" type="number" min={1} placeholder="Seats" value={v.capacity} onChange={x => setV({ ...v, capacity: x.target.value })} />
            <Button onClick={add} disabled={!v.name.trim()}>Add</Button>
          </div>
          <Input aria-label="Address or floor" placeholder="Address or floor (optional)" value={v.address} onChange={x => setV({ ...v, address: x.target.value })} />
        </FieldSet>
      </div>
    </ResponsiveDialog>
  );
}

const VIEWS: [string, string, string][] = [['simple', 'Simple', 'Time, title and room'], ['expanded', 'Expanded', 'Adds people, seats and the description'], ['grid', 'Grid', 'A timetable with one column per room'], ['venue', 'By venue', 'Sessions grouped under each room']];
/** How the public schedule opens, and what an attendee placed on a waitlist is told (S:17.2.1, S:16.5.2). */
function PublicScheduleSettings({ e, onClose, onDone }: { e: AgendaEvent; onClose: () => void; onDone: () => void }) {
  const saved = (() => { try { return JSON.parse(e.place_labels || '{}'); } catch { return {}; } })();
  const [v, setV] = useState({ schedule_view: e.schedule_view || 'simple', waitlist_message: e.waitlist_message ?? '', place_labels: { limited: saved.limited ?? 'Limited', filling: saved.filling ?? 'Filling', full: saved.full ?? 'Full' } });
  return (
    <ResponsiveDialog open onOpenChange={onClose} title="Public schedule" description="Visitors can switch layouts; this is the one the schedule opens in."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={() => setting(e.id, v, () => { ok('Saved'); onDone(); })}>Save</Button></>}>
      <FieldGroup>
        <FieldSet><FieldLegend variant="label">Opens in</FieldLegend>
          <div className="grid gap-2 sm:grid-cols-2">{VIEWS.map(([k, l, d]) => (
            <button key={k} type="button" aria-pressed={v.schedule_view === k} onClick={() => setV({ ...v, schedule_view: k })}
              className={`rounded-lg border p-3 text-start text-sm ${v.schedule_view === k ? 'border-foreground' : 'hover:bg-muted'}`}><span className="block font-medium">{l}</span><span className="text-muted-foreground">{d}</span></button>
          ))}</div></FieldSet>
        <Field><FieldLabel htmlFor="ps-w">Waitlist message</FieldLabel>
          <Textarea id="ps-w" rows={3} maxLength={500} placeholder="The session is full. You are on the waitlist and will be told if a place opens." value={v.waitlist_message} onChange={x => setV({ ...v, waitlist_message: x.target.value })} />
          <FieldDescription>Shown to an attendee who is placed on a full session's waitlist. {v.waitlist_message.length} of 500.</FieldDescription></Field>
        <FieldSet><FieldLegend variant="label">Place labels</FieldLegend>
          <FieldDescription>Shown on sessions that take reservations: while places remain, once three quarters are taken, and when none are left.</FieldDescription>
          <div className="grid gap-2 sm:grid-cols-3">{(['limited', 'filling', 'full'] as const).map(k => (
            <Input key={k} aria-label={`${k} label`} maxLength={30} placeholder={k === 'limited' ? 'Limited' : k === 'filling' ? 'Filling' : 'Full'} value={v.place_labels[k]} onChange={x => setV({ ...v, place_labels: { ...v.place_labels, [k]: x.target.value } })} />
          ))}</div></FieldSet>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

/** One code per room, printed for its door: scanning it checks the attendee in to the session running there (S:11.12.1). */
function CheckinCodes({ e, onClose, onChanged }: { e: AgendaEvent; onClose: () => void; onChanged: () => void }) {
  const [d, setD] = useState<{ enabled: boolean; codes: { venue_id: string; name: string; address: string; url: string }[] } | null>(null);
  useEffect(() => { api<any>(`/api/events/${e.id}/checkin-codes`).then(setD).catch(fail); }, [e.id]);
  const print = () => {
    const w = window.open('', '_blank', 'noopener=no,width=900,height=700');
    const sheet = document.getElementById('checkin-sheet');
    if (!w || !sheet) return;
    w.document.title = `${e.title} check-in codes`;
    w.document.body.innerHTML = `<style>body{font-family:Inter,system-ui,sans-serif;margin:0}.p{page-break-after:always;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;gap:16px;text-align:center}.p svg{width:70mm;height:70mm}h1{font-size:28px;margin:0}p{margin:0;font-size:16px;color:#444}</style>`
      + [...sheet.querySelectorAll('[data-code]')].map(n => `<div class="p"><h1>${n.getAttribute('data-name')}</h1>${n.querySelector('svg')?.outerHTML ?? ''}<p>Scan to check in to the session in this room</p><p>${e.title}</p></div>`).join('');
    w.focus(); w.print();
  };
  return (
    <ResponsiveDialog open onOpenChange={onClose} title="Self check-in codes" className="sm:max-w-2xl"
      description="Print one code for each room's door. An attendee with a ticket scans it on their phone while a session is running there, or in the 15 minutes before it starts."
      footer={<><Button variant="outline" onClick={onClose}>Close</Button><Button onClick={print} disabled={!d?.codes.length}><Printer /> Print</Button></>}>
      {!d ? <Loading /> : <div className="flex flex-col gap-3">
        {!d.enabled && <Alert><AlertTitle>Self check-in is off</AlertTitle><AlertDescription>The codes work once it is turned on.
          <Button variant="link" className="h-auto p-0" onClick={() => setting(e.id, { self_checkin: true }, () => { ok('Self check-in is on'); setD({ ...d, enabled: true }); onChanged(); })}>Turn it on</Button></AlertDescription></Alert>}
        <div id="checkin-sheet" className="grid gap-3 sm:grid-cols-3">{d.codes.map(c => (
          <div key={c.venue_id} data-code data-name={c.name} className="flex flex-col items-center gap-1.5 rounded-lg border p-3 text-center">
            <QrCode text={c.url} label={`Check-in code for ${c.name}`} className="size-32" />
            <span className="text-sm font-medium">{c.name}</span>{c.address && <span className="text-xs text-muted-foreground">{c.address}</span>}
          </div>
        ))}</div>
      </div>}
    </ResponsiveDialog>
  );
}

function SessionDoor({ s, onClose }: { s: Session; onClose: () => void }) {
  const [rows, setRows] = useState<{ name: string; email: string; status: string; at: number }[] | null>(null);
  const [code, setCode] = useState('');
  const [last, setLast] = useState<{ text: string; bad?: boolean } | null>(null);
  const load = () => api<any>(`/api/sessions/${s.id}/attendees`).then(r => setRows(r.attendees)).catch(fail);
  useEffect(() => { load(); }, [s.id]);
  const go = async (x: React.FormEvent) => {
    x.preventDefault();
    try { const r = await post(`/api/sessions/${s.id}/checkin`, { code }); setLast({ text: r.already ? `${r.name} was already checked in` : `${r.name} is checked in` }); setCode(''); load(); }
    catch (err) { setLast({ text: (err as Error).message, bad: true }); }
  };
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={s.title} description={`${hm(s.starts_at)} to ${hm(s.ends_at)}. Scan or type a ticket code to check someone in to this session.`} className="sm:max-w-xl">
      <div className="flex flex-col gap-3">
        <form onSubmit={go} className="flex gap-2"><Input autoFocus aria-label="Ticket code" className="font-mono uppercase" maxLength={12} value={code} onChange={x => setCode(x.target.value.toUpperCase())} /><Button type="submit">Check in</Button></form>
        {last && <Alert variant={last.bad ? 'destructive' : 'default'} role="status"><AlertTitle>{last.text}</AlertTitle></Alert>}
        {!rows ? <Loading /> : !rows.length ? <p className="text-sm text-muted-foreground">Nobody has checked in yet. Record attendance in two ways: scan or type each ticket code above, or turn on self check-in under Settings and print the room's code for attendees to scan.</p> : (
          <div className="max-h-80 overflow-auto rounded-lg border"><Table>
            <TableHeader><TableRow><TableHead className="ps-3">Name</TableHead><TableHead>Status</TableHead><TableHead className="pe-3 text-end">Since</TableHead></TableRow></TableHeader>
            <TableBody>{rows.map(r => <TableRow key={r.email + r.at}><TableCell className="ps-3">{r.name}<span className="block text-xs text-muted-foreground">{r.email}</span></TableCell>
              <TableCell>{r.status === 'checked_in' ? 'Checked in' : r.status === 'going' ? 'Reserved' : 'Waitlist'}</TableCell><TableCell className="pe-3 text-end text-muted-foreground">{ago(r.at)}</TableCell></TableRow>)}</TableBody>
          </Table></div>
        )}
      </div>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- people

export function EventPeople({ e, admin, onChanged }: { e: AgendaEvent; admin: boolean; onChanged?: () => void }) {
  const { a, err, load } = useAgenda(e.id);
  const [edit, setEdit] = useState<Partial<Person> | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [levelsOpen, setLevelsOpen] = useState(false);
  if (err) return <LoadError message={err} retry={load} />;
  if (!a) return <Loading />;
  const levels = levelsOf(e.sponsor_levels);
  const kinds = Object.keys(KIND).filter(k => a.people.some(p => p.kind === k));
  const move = (level: number) => post(`/api/events/${e.id}/people/level`, { ids: [...picked], level }).then(r => { ok(`${plural(r.moved, 'sponsor')} moved to ${levels[level - 1].name}`); setPicked(new Set()); load(); }).catch(fail);
  const item = (p: Person) => (
    <Item key={p.id} variant="outline" size="sm">
      {admin && p.kind === 'sponsor' && <Checkbox aria-label={`Select ${p.name}`} checked={picked.has(p.id)} onCheckedChange={c => { const n = new Set(picked); c ? n.add(p.id) : n.delete(p.id); setPicked(n); }} />}
      <ItemMedia><Avatar className={`size-9 ${p.kind === 'sponsor' ? 'rounded-md' : ''}`}>{p.photo_file && <img src={`/api/files/${p.photo_file}`} alt="" className="size-full object-cover" />}<AvatarFallback>{initials(p.name)}</AvatarFallback></Avatar></ItemMedia>
      <ItemContent><ItemTitle>{p.name}{!!p.featured && <Badge variant="secondary" className="font-normal">Featured</Badge>}{!p.public && <Badge variant="outline" className="font-normal">Hidden</Badge>}</ItemTitle>
        <ItemDescription>{[p.title, p.company, p.booth && `booth ${p.booth}`, p.sessions ? plural(p.sessions, 'session') : ''].filter(Boolean).join(', ')}</ItemDescription></ItemContent>
      {admin && <ItemActions><Button variant="ghost" size="sm" onClick={() => setEdit(p)}>Edit</Button></ItemActions>}
    </Item>
  );
  const sponsors = a.people.filter(p => p.kind === 'sponsor');
  return (
    <div className="flex flex-col gap-4">
      {admin && <div className="flex flex-wrap gap-2">{Object.entries(KIND).map(([k, l]) => <Button key={k} variant="outline" size="sm" onClick={() => setEdit({ kind: k, public: 1 })}><Plus /> {l}</Button>)}
        <Button variant="ghost" size="sm" className="ms-auto" onClick={() => setLevelsOpen(true)}>Sponsor levels</Button></div>}
      {!a.people.length ? <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Mic /></EmptyMedia><EmptyTitle>No speakers or sponsors yet</EmptyTitle>
        <EmptyDescription>People added here appear on sessions, the public page and badges.</EmptyDescription></EmptyHeader></Empty> : <>
        {a.people.some(p => p.featured) && <section className="flex flex-col gap-2"><h3 className="text-sm font-semibold">Featured</h3><ItemGroup className="gap-1.5">{a.people.filter(p => p.featured).map(item)}</ItemGroup></section>}
        {kinds.filter(k => k !== 'sponsor').map(k => {
          const list = a.people.filter(p => p.kind === k && !p.featured);
          return list.length ? <section key={k} className="flex flex-col gap-2"><h3 className="text-sm font-semibold">{KIND[k]}s</h3><ItemGroup className="gap-1.5">{list.map(item)}</ItemGroup></section> : null;
        })}
        {sponsors.length > 0 && <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2"><h3 className="me-auto text-sm font-semibold">Sponsors</h3>
            {admin && picked.size > 0 && <><span className="text-sm text-muted-foreground">{plural(picked.size, 'sponsor')} selected</span>
              <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" size="sm">Move to level</Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">{levels.map((l, i) => <DropdownMenuItem key={i} onSelect={() => move(i + 1)}>{l.name}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu>
              <Button variant="ghost" size="sm" onClick={() => setPicked(new Set())}>Clear</Button></>}</div>
          {[...levels.map((l, i) => [l.name, i + 1] as const), ['No level', null] as const].map(([name, n]) => {
            const list = sponsors.filter(p => (p.level ?? null) === n);
            return list.length ? <div key={name} className="flex flex-col gap-1.5"><h4 className="text-xs font-medium text-muted-foreground">{name}</h4><ItemGroup className="gap-1.5">{list.map(item)}</ItemGroup></div> : null;
          })}
        </section>}
      </>}
      {edit && <PersonDialog e={e} p={edit} levels={levels} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(); }} />}
      {levelsOpen && <SponsorLevels e={e} levels={levels} onClose={() => setLevelsOpen(false)} onDone={() => { setLevelsOpen(false); onChanged?.(); load(); }} />}
    </div>
  );
}

/** The eight sponsor levels: the organiser's own names and the logo size each is drawn at (S:9.3.1, S:9.3.4). */
function SponsorLevels({ e, levels, onClose, onDone }: { e: AgendaEvent; levels: Level[]; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState(levels);
  const set = (i: number, p: Partial<Level>) => setV(v.map((l, j) => j === i ? { ...l, ...p } : l));
  return (
    <ResponsiveDialog open onOpenChange={onClose} title="Sponsor levels" description="Rename the eight levels and choose how large each level's logos appear on the public page." className="sm:max-w-lg"
      footer={<><Button variant="ghost" className="me-auto" onClick={() => setV(STANDARD_LEVELS)}>Standard names</Button><Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button disabled={v.some(l => !l.name.trim())} onClick={() => setting(e.id, { sponsor_levels: v }, () => { ok('Levels saved'); onDone(); })}>Save</Button></>}>
      <div className="flex flex-col gap-2">{v.map((l, i) => (
        <div key={i} className="grid grid-cols-[1.5rem_1fr_10rem] items-center gap-2">
          <span className="text-sm tabular-nums text-muted-foreground">{i + 1}</span>
          <Input aria-label={`Level ${i + 1} name`} maxLength={40} value={l.name} aria-invalid={!l.name.trim()} onChange={x => set(i, { name: x.target.value })} />
          <Select value={l.size} onValueChange={size => set(i, { size: size as Level['size'] })}><SelectTrigger aria-label={`Level ${i + 1} logo size`} className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{(Object.keys(SIZE_LABEL) as Level['size'][]).map(k => <SelectItem key={k} value={k}>{SIZE_LABEL[k]}</SelectItem>)}</SelectContent></Select>
        </div>
      ))}</div>
    </ResponsiveDialog>
  );
}

function PersonDialog({ e, p, levels, onClose, onDone }: { e: AgendaEvent; p: Partial<Person>; levels: Level[]; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState<Partial<Person>>(p);
  const [confirm, confirmDialog] = useConfirm();
  const f = (k: 'name' | 'title' | 'company' | 'email' | 'url' | 'booth', label: string, max = 200, type = 'text') =>
    <Field><FieldLabel htmlFor={`pp-${k}`}>{label}</FieldLabel><Input id={`pp-${k}`} type={type} maxLength={max} value={v[k] ?? ''} onChange={x => setV({ ...v, [k]: x.target.value })} /></Field>;
  const save = () => (p.id ? patch(`/api/event-people/${p.id}`, v) : post(`/api/events/${e.id}/people`, v)).then(() => { ok('Saved'); onDone(); }).catch(fail);
  const remove = async () => { if (await confirm({ title: `Remove ${p.name}?`, description: 'They are taken off any sessions too.', action: 'Remove', destructive: true })) del(`/api/event-people/${p.id}`).then(() => { ok('Removed'); onDone(); }).catch(fail); };
  const org = v.kind === 'sponsor' || v.kind === 'exhibitor' || v.kind === 'partner';
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={`${p.id ? 'Edit' : 'Add'} ${(KIND[v.kind ?? 'speaker'] ?? '').toLowerCase()}`}
      footer={<>{p.id && <Button variant="ghost" className="me-auto text-destructive" onClick={remove}>Remove</Button>}<Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!v.name?.trim()}>Save</Button></>}>
      <FieldGroup>
        {f('name', org ? 'Organisation' : 'Name', 120)}
        {v.kind === 'sponsor' && <Field><FieldLabel htmlFor="pp-lv">Level</FieldLabel>
          <Select value={v.level ? String(v.level) : 'none'} onValueChange={x => setV({ ...v, level: x === 'none' ? null : Number(x) })}><SelectTrigger id="pp-lv" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="none">No level</SelectItem>{levels.map((l, i) => <SelectItem key={i} value={String(i + 1)}>{l.name}</SelectItem>)}</SelectContent></Select></Field>}
        <div className="grid gap-4 sm:grid-cols-2">{org ? f('title', v.kind === 'sponsor' ? 'Label under the logo' : 'Tier or level', 120) : f('title', 'Role', 120)}{!org && f('company', 'Organisation')}{v.kind === 'exhibitor' && f('booth', 'Booth', 40)}</div>
        <Field><FieldLabel htmlFor="pp-bio">{org ? 'About' : 'Bio'}</FieldLabel><Textarea id="pp-bio" rows={3} maxLength={4000} value={v.bio ?? ''} onChange={x => setV({ ...v, bio: x.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">{f('email', 'Email (not shown publicly)', 200, 'email')}{f('url', 'Website', 500, 'url')}</div>
        <Field><FieldLabel htmlFor="pp-ph">{org ? 'Logo' : 'Photo'}</FieldLabel>
          <Input id="pp-ph" type="file" accept="image/png,image/jpeg,image/webp" onChange={async x => {
            const file = x.target.files?.[0]; x.target.value = '';
            if (!file) return;
            try { const r = await upload(file, 'event', e.id); setV({ ...v, photo_file: r.id }); ok('Uploaded. Save to keep it.'); } catch (err) { fail(err); }
          }} />{v.photo_file && <FieldDescription>An image is set.</FieldDescription>}</Field>
        {['speaker', 'moderator', 'artist'].includes(v.kind ?? '') && <Field orientation="horizontal"><Switch id="pp-ft" checked={!!v.featured} onCheckedChange={c => setV({ ...v, featured: c ? 1 : 0 })} />
          <FieldContent><FieldLabel htmlFor="pp-ft">Featured</FieldLabel><FieldDescription>Shown in a group of its own at the top of the speakers.</FieldDescription></FieldContent></Field>}
        <Field orientation="horizontal"><Switch id="pp-pub" checked={v.public !== 0} onCheckedChange={c => setV({ ...v, public: c ? 1 : 0 })} /><FieldLabel htmlFor="pp-pub">Show on the public page</FieldLabel></Field>
      </FieldGroup>
      {confirmDialog}
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- proposals

type Proposal = { id: string; title: string; abstract: string; format: string; track: string; speaker_name: string; speaker_email: string; speaker_bio: string; company: string; status: string;
  created_at: number; score: number | null; reviews: number; my_score: number | null; my_note: string | null; session_id: string | null };
const PSTATUS: Record<string, string> = { submitted: 'Under review', accepted: 'Accepted', waitlisted: 'Waitlisted', declined: 'Declined' };

export function EventProposals({ e, admin, onChanged }: { e: AgendaEvent; admin: boolean; onChanged: () => void }) {
  const [list, setList] = useState<Proposal[] | null>(null);
  const [open, setOpen] = useState<Proposal | null>(null);
  const [cfg, setCfg] = useState(false);
  const load = () => api<any>(`/api/events/${e.id}/proposals`).then(r => setList(r.proposals)).catch(fail);
  useEffect(() => { load(); }, [e.id]);
  if (!list) return <Loading />;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={e.cfp_open ? 'secondary' : 'outline'} className="font-normal">{e.cfp_open ? `Call open${e.cfp_deadline ? ` until ${e.cfp_deadline}` : ''}` : 'Call closed'}</Badge>
        {admin && <Button variant="outline" size="sm" className="ms-auto" onClick={() => setCfg(true)}>Call settings</Button>}
      </div>
      {!list.length ? <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Mic /></EmptyMedia><EmptyTitle>No proposals yet</EmptyTitle>
        <EmptyDescription>Open the call and share the event page; signed-in visitors can submit talks there.</EmptyDescription></EmptyHeader></Empty> : (
        <div className="overflow-hidden rounded-lg border"><Table>
          <TableHeader className="bg-muted/50"><TableRow><TableHead className="ps-4">Proposal</TableHead><TableHead className="hidden md:table-cell">Speaker</TableHead><TableHead>Status</TableHead><TableHead className="text-end">Score</TableHead><TableHead className="w-10 pe-4"><span className="sr-only">Open</span></TableHead></TableRow></TableHeader>
          <TableBody>{list.map(p => (
            <TableRow key={p.id}>
              <TableCell className="ps-4"><span className="font-medium">{p.title}</span><span className="block text-xs text-muted-foreground">{[p.format, p.track].filter(Boolean).join(', ')}</span></TableCell>
              <TableCell className="hidden md:table-cell">{p.speaker_name}<span className="block text-xs text-muted-foreground">{p.company}</span></TableCell>
              <TableCell><Badge variant={p.status === 'accepted' ? 'secondary' : 'outline'} className="font-normal">{PSTATUS[p.status] ?? p.status}</Badge></TableCell>
              <TableCell className="text-end tabular-nums">{p.score ?? ''}{p.reviews ? <span className="block text-xs text-muted-foreground">{plural(p.reviews, 'review')}</span> : null}</TableCell>
              <TableCell className="pe-4 text-end"><Button variant="ghost" size="sm" onClick={() => setOpen(p)}>Review</Button></TableCell>
            </TableRow>
          ))}</TableBody>
        </Table></div>
      )}
      {open && <ProposalDialog p={open} admin={admin} onClose={() => setOpen(null)} onDone={() => { setOpen(null); load(); onChanged(); }} />}
      {cfg && <CfpSettings e={e} onClose={() => setCfg(false)} onDone={() => { setCfg(false); onChanged(); }} />}
    </div>
  );
}

function Stars({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return <div className="flex gap-0.5" role="radiogroup" aria-label={label}>{[1, 2, 3, 4, 5].map(n => (
    <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of 5`} onClick={() => onChange(n)} className="rounded p-0.5 hover:bg-muted">
      <Star className={`size-5 ${n <= value ? 'fill-foreground' : 'text-muted-foreground'}`} /></button>
  ))}</div>;
}

function ProposalDialog({ p, admin, onClose, onDone }: { p: Proposal; admin: boolean; onClose: () => void; onDone: () => void }) {
  const [score, setScore] = useState(p.my_score ?? 0);
  const [note, setNote] = useState(p.my_note ?? '');
  const [message, setMessage] = useState('');
  const rate = () => post(`/api/proposals/${p.id}/score`, { score, note }).then(() => { ok('Score saved'); onDone(); }).catch(fail);
  const decide = (status: string) => post(`/api/proposals/${p.id}/decide`, { status, message }).then(() => { ok(status === 'accepted' ? 'Accepted. A draft session was added to the agenda.' : 'Decision sent'); onDone(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={p.title} description={`${p.speaker_name}${p.company ? `, ${p.company}` : ''} · ${p.speaker_email}`} className="sm:max-w-2xl"
      footer={admin && p.status !== 'accepted' ? <><Button variant="outline" onClick={() => decide('declined')}>Decline</Button><Button variant="outline" onClick={() => decide('waitlisted')}>Waitlist</Button><Button onClick={() => decide('accepted')}>Accept</Button></> : undefined}>
      <FieldGroup>
        <p className="text-sm whitespace-pre-line">{p.abstract}</p>
        {p.speaker_bio && <p className="text-sm text-muted-foreground whitespace-pre-line">{p.speaker_bio}</p>}
        <Field><FieldLabel>Your score</FieldLabel><Stars value={score} onChange={setScore} label="Your score" />
          <Textarea aria-label="Your note" rows={2} maxLength={1000} placeholder="Note for the other reviewers" value={note} onChange={x => setNote(x.target.value)} />
          <Button variant="outline" size="sm" className="self-start" disabled={!score} onClick={rate}>Save score</Button></Field>
        {admin && p.status !== 'accepted' && <Field><FieldLabel htmlFor="pd-m">Message to the speaker (optional)</FieldLabel><Textarea id="pd-m" rows={2} maxLength={2000} value={message} onChange={x => setMessage(x.target.value)} /></Field>}
      </FieldGroup>
    </ResponsiveDialog>
  );
}

function CfpSettings({ e, onClose, onDone }: { e: AgendaEvent; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ cfp_open: !!e.cfp_open, cfp_deadline: e.cfp_deadline ?? '', cfp_guidelines: e.cfp_guidelines ?? '' });
  return (
    <ResponsiveDialog open onOpenChange={onClose} title="Call for proposals" footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={() => setting(e.id, v, () => { ok('Saved'); onDone(); })}>Save</Button></>}>
      <FieldGroup>
        <Field orientation="horizontal"><Switch id="cf-o" checked={v.cfp_open} onCheckedChange={cfp_open => setV({ ...v, cfp_open })} /><FieldLabel htmlFor="cf-o">Take proposals on the public page</FieldLabel></Field>
        <Field><FieldLabel htmlFor="cf-d">Last day</FieldLabel><Input id="cf-d" type="date" value={v.cfp_deadline} onChange={x => setV({ ...v, cfp_deadline: x.target.value })} /></Field>
        <Field><FieldLabel htmlFor="cf-g">Guidelines</FieldLabel><Textarea id="cf-g" rows={5} maxLength={4000} placeholder="Topics, formats, length and how proposals are chosen" value={v.cfp_guidelines} onChange={x => setV({ ...v, cfp_guidelines: x.target.value })} /></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- feedback

export function EventFeedback({ e, admin, onChanged }: { e: AgendaEvent; admin: boolean; onChanged: () => void }) {
  const [rows, setRows] = useState<{ rating: number; comment: string; at: number; session_id: string; title: string }[] | null>(null);
  useEffect(() => { api<any>(`/api/events/${e.id}/feedback`).then(r => setRows(r.feedback)).catch(fail); }, [e.id]);
  const by = useMemo(() => {
    const m = new Map<string, { title: string; n: number; sum: number; comments: string[] }>();
    for (const r of rows ?? []) { const x = m.get(r.session_id) ?? { title: r.title, n: 0, sum: 0, comments: [] }; x.n++; x.sum += r.rating; if (r.comment) x.comments.push(r.comment); m.set(r.session_id, x); }
    return [...m.values()].sort((a, b) => b.sum / b.n - a.sum / a.n);
  }, [rows]);
  if (!rows) return <Loading />;
  return (
    <div className="flex flex-col gap-3">
      {admin && <Field orientation="horizontal"><Switch id="fb-o" checked={!!e.feedback_open} onCheckedChange={c => setting(e.id, { feedback_open: c }, onChanged)} />
        <FieldContent><FieldLabel htmlFor="fb-o">Attendees can rate sessions</FieldLabel><FieldDescription>From the start of each session, on the public page.</FieldDescription></FieldContent></Field>}
      {!by.length ? <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Star /></EmptyMedia><EmptyTitle>No ratings yet</EmptyTitle><EmptyDescription>Ratings and comments appear here as sessions take place.</EmptyDescription></EmptyHeader></Empty>
        : by.map(s => (
          <Card key={s.title} className="gap-2 py-4"><CardHeader className="px-4"><CardTitle className="text-base">{s.title}</CardTitle><CardDescription>{(s.sum / s.n).toFixed(1)} of 5 from {plural(s.n, 'rating')}</CardDescription></CardHeader>
            {s.comments.length > 0 && <CardContent className="px-4"><ul className="flex flex-col gap-1 text-sm">{s.comments.slice(0, 20).map((c, i) => <li key={i} className="border-s-2 ps-3">{c}</li>)}</ul></CardContent>}</Card>
        ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- badges

export function EventBadges({ e, admin, onChanged }: { e: AgendaEvent; admin: boolean; onChanged: () => void }) {
  const [d, setD] = useState<{ attendees: { id: string; name: string; organization: string; code: string; ticket: string }[]; people: { id: string; name: string; organization: string; kind: string }[] } | null>(null);
  const layout = { org: true, ticket: true, barcode: true, ...JSON.parse(e.badge_layout || '{}') };
  useEffect(() => { api<any>(`/api/events/${e.id}/badges`).then(setD).catch(fail); }, [e.id]);
  if (!d) return <Loading />;
  const all = [...d.people.map(p => ({ id: p.id, name: p.name, organization: p.organization, ticket: KIND[p.kind] ?? '', code: '' })), ...d.attendees];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-4 print:hidden">
        {admin && ([['org', 'Organisation'], ['ticket', 'Ticket type'], ['barcode', 'Barcode']] as const).map(([k, l]) => (
          <Field key={k} orientation="horizontal" className="w-auto"><Switch id={`bl-${k}`} checked={!!layout[k]} onCheckedChange={c => setting(e.id, { badge_layout: { ...layout, [k]: c } }, onChanged)} /><FieldLabel htmlFor={`bl-${k}`} className="font-normal">{l}</FieldLabel></Field>
        ))}
        <Button className="ms-auto" onClick={() => print()} disabled={!all.length}><Printer /> Print {plural(all.length, 'badge')}</Button>
      </div>
      <p className="text-sm text-muted-foreground print:hidden">Confirmed attendees and speakers, A4, eight to a page. The barcode is the ticket code; a scanner at Check-in reads it.</p>
      {!all.length ? <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Users /></EmptyMedia><EmptyTitle>No badges yet</EmptyTitle><EmptyDescription>Badges appear for confirmed attendees and speakers.</EmptyDescription></EmptyHeader></Empty> : (
        <div className="badge-sheet grid grid-cols-1 gap-3 sm:grid-cols-2 print:grid-cols-2 print:gap-0">{all.map(b => (
          <div key={b.id} className="flex h-[66mm] flex-col items-center justify-center gap-1 break-inside-avoid rounded-lg border p-4 text-center print:rounded-none">
            <p className="text-xs text-muted-foreground">{e.title}</p>
            <p className="text-2xl font-semibold tracking-tight">{b.name}</p>
            {layout.org && b.organization && <p>{b.organization}</p>}
            {layout.ticket && b.ticket && <Badge variant="outline" className="font-normal">{b.ticket}</Badge>}
            {layout.barcode && b.code && <Barcode value={b.code} className="mt-1 h-10 w-[56mm]" />}
          </div>
        ))}</div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- messages

type Message = { id: string; audience: string; subject: string; body: string; send_at: number; status: string; recipients: number; sent: number; author: string | null };

export function EventMessages({ e, admin, tickets }: { e: AgendaEvent; admin: boolean; tickets: { id: string; name: string }[] }) {
  const [list, setList] = useState<Message[] | null>(null);
  const [sessions, setSessions] = useState<{ id: string; title: string }[]>([]);
  const [compose, setCompose] = useState(false);
  const load = () => api<any>(`/api/events/${e.id}/messages`).then(r => setList(r.messages)).catch(fail);
  useEffect(() => { load(); api<Agenda>(`/api/events/${e.id}/agenda`).then(r => setSessions(r.sessions.filter(s => s.rsvp))).catch(() => {}); }, [e.id]);
  const label = (a: string) => a === 'confirmed' ? 'All attendees' : a === 'checked_in' ? 'Checked in' : a === 'not_checked_in' ? 'Not checked in yet' : a === 'speakers' ? 'Speakers'
    : a.startsWith('ticket:') ? `Ticket: ${tickets.find(t => t.id === a.slice(7))?.name ?? 'removed'}` : `Session: ${sessions.find(s => s.id === a.slice(8))?.title ?? 'session'}`;
  const cancel = (m: Message) => del(`/api/event-messages/${m.id}`).then(() => { ok('Cancelled'); load(); }).catch(fail);
  if (!list) return <Loading />;
  return (
    <div className="flex flex-col gap-3">
      {admin && <Button className="self-start" onClick={() => setCompose(true)}><Mail /> New message</Button>}
      {!list.length ? <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Mail /></EmptyMedia><EmptyTitle>No messages</EmptyTitle><EmptyDescription>Write to attendees, a ticket type, a session or the speakers, now or at a set time.</EmptyDescription></EmptyHeader></Empty> : (
        <ItemGroup className="gap-1.5">{list.map(m => (
          <Item key={m.id} variant="outline" size="sm">
            <ItemContent><ItemTitle>{m.subject}<Badge variant="outline" className="font-normal">{m.status === 'scheduled' ? `Scheduled ${dateTime(new Date(m.send_at).toISOString())}` : m.status === 'sent' ? `Sent to ${m.sent} of ${m.recipients}` : m.status === 'sending' ? 'Sending' : 'Cancelled'}</Badge></ItemTitle>
              <ItemDescription>{label(m.audience)}{m.author ? `, by ${m.author}` : ''}</ItemDescription></ItemContent>
            {admin && m.status === 'scheduled' && <ItemActions><Button variant="ghost" size="sm" onClick={() => cancel(m)}>Cancel</Button></ItemActions>}
          </Item>
        ))}</ItemGroup>
      )}
      {compose && <Compose e={e} tickets={tickets} sessions={sessions} onClose={() => setCompose(false)} onDone={() => { setCompose(false); load(); }} />}
    </div>
  );
}

function Compose({ e, tickets, sessions, onClose, onDone }: { e: AgendaEvent; tickets: { id: string; name: string }[]; sessions: { id: string; title: string }[]; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ audience: 'confirmed', subject: '', body: '', later: false, send_at: '' });
  const go = () => post(`/api/events/${e.id}/messages`, { ...v, send_at: v.later && v.send_at ? new Date(v.send_at).toISOString() : undefined })
    .then(r => { ok(v.later ? `Scheduled for ${plural(r.recipients, 'person', 'people')}` : `Sent to ${plural(r.recipients, 'person', 'people')}`); onDone(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title="New message" description="Sent by email, and as a notification to people who have an account." className="sm:max-w-xl"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={!v.subject.trim() || !v.body.trim() || (v.later && !v.send_at)}>{v.later ? 'Schedule' : 'Send now'}</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="mc-a">To</FieldLabel>
          <Select value={v.audience} onValueChange={audience => setV({ ...v, audience })}><SelectTrigger id="mc-a" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="confirmed">All attendees</SelectItem><SelectItem value="checked_in">Checked in</SelectItem><SelectItem value="not_checked_in">Not checked in yet</SelectItem><SelectItem value="speakers">Speakers and moderators</SelectItem>
              {tickets.map(t => <SelectItem key={t.id} value={`ticket:${t.id}`}>Ticket: {t.name}</SelectItem>)}
              {sessions.map(s => <SelectItem key={s.id} value={`session:${s.id}`}>Session: {s.title}</SelectItem>)}
            </SelectContent></Select></Field>
        <Field><FieldLabel htmlFor="mc-s">Subject</FieldLabel><Input id="mc-s" maxLength={200} value={v.subject} onChange={x => setV({ ...v, subject: x.target.value })} /></Field>
        <Field><FieldLabel htmlFor="mc-b">Message</FieldLabel><Textarea id="mc-b" rows={6} maxLength={8000} value={v.body} onChange={x => setV({ ...v, body: x.target.value })} /><FieldDescription>The event link is added at the end.</FieldDescription></Field>
        <Field orientation="horizontal"><Switch id="mc-l" checked={v.later} onCheckedChange={later => setV({ ...v, later })} /><FieldLabel htmlFor="mc-l">Send later</FieldLabel></Field>
        {v.later && <Field><FieldLabel htmlFor="mc-t">Send at (your time)</FieldLabel><Input id="mc-t" type="datetime-local" value={v.send_at} onChange={x => setV({ ...v, send_at: x.target.value })} /></Field>}
      </FieldGroup>
    </ResponsiveDialog>
  );
}
