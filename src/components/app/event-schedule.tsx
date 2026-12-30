import { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, Search, Star } from 'lucide-react';
import { api, del, post } from '@/lib/api';
import { fail, ok, type Me } from '@/lib/app';
import { plural } from '@/lib/format';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Input } from '@/components/ui/input';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';

// The public agenda: sessions by day with filters, places and waitlists, My Schedule, calendar feeds, session ratings,
// speakers, sponsors and exhibitors, and the call for proposals (feature repository: events.public-site, participant, cfp).

type S = { id: string; title: string; description: string; starts_at: string; ends_at: string; venue_id: string | null; type: string; track: string; rsvp: number; status: string; people: string[]; going: number; left: number | null; limit: number | null };
type P = { id: string; kind: string; name: string; title: string; company: string; bio: string; url: string; booth: string; photo: string; featured: number; level: number | null };
type Level = { name: string; size: 's' | 'm' | 'l' | 'xl' };
type View = 'simple' | 'expanded' | 'grid' | 'venue';
type Data = { sessions: S[]; people: P[]; venues: { id: string; name: string }[]; mine: { session_id: string; status: string; rated: number | null }[]; has_ticket: boolean; now: string; timezone: string;
  feedback_open: boolean; cfp: { open: boolean; deadline: string | null; guidelines: string }; proposals: { id: string; title: string; status: string }[]; ical: string; my_ical: string;
  view: View; waitlist_message: string; sponsor_levels: Level[]; self_checkin: boolean; place_labels?: { limited: string; filling: string; full: string } };
const hm = (s: string) => s.slice(11, 16);
const dayLabel = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
// 'India Standard Time' reads better than 'Asia/Kolkata'; falls back to the zone id where the browser has no name for it.
const zoneLabel = (z: string) => { try { return 'in ' + (new Intl.DateTimeFormat('en-IN', { timeZone: z, timeZoneName: 'long' }).formatToParts().find(p => p.type === 'timeZoneName')?.value ?? z); } catch { return `in ${z}`; } };
const initials = (n: string) => n.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const GROUPS: [string, string][] = [['speaker', 'Speakers'], ['moderator', 'Moderators'], ['artist', 'Artists'], ['sponsor', 'Sponsors'], ['partner', 'Partners'], ['exhibitor', 'Exhibitors']];
const PSTATUS: Record<string, string> = { submitted: 'Under review', accepted: 'Accepted', waitlisted: 'Waitlisted', declined: 'Not selected' };
const VIEWS: [View, string][] = [['simple', 'Simple'], ['expanded', 'Expanded'], ['grid', 'Grid'], ['venue', 'By venue']];
const LOGO: Record<Level['size'], string> = { s: 'size-10', m: 'size-14', l: 'size-20', xl: 'size-28' };
const mins = (t: string) => Date.parse(t + ':00Z') / 60_000;
/** Places on a session that takes reservations: Limited, Filling once three quarters are taken, then Full (S:16.6.1, S:17.5.3). */
export const placeLabel = (s: { rsvp: number; limit: number | null; left: number | null }) =>
  !s.rsvp || s.limit == null || s.left == null ? null : s.left === 0 ? 'Full' : (s.limit - s.left) / s.limit >= 0.75 ? 'Filling' : 'Limited';
/** Side-by-side lanes for sessions that overlap in one room: each session gets the first lane free at its start (S:17.4.2). */
export function lanes<T extends { starts_at: string; ends_at: string }>(list: T[]) {
  const ends: string[] = [], lane = new Map<T, number>();
  for (const s of [...list].sort((a, b) => a.starts_at.localeCompare(b.starts_at))) {
    let i = ends.findIndex(e => e <= s.starts_at);
    if (i < 0) { i = ends.length; ends.push(''); }
    ends[i] = s.ends_at; lane.set(s, i);
  }
  return { lane, count: Math.max(1, ends.length) };
}

/** Which part to show: the whole page, or one tab of it (the sessions with the call for proposals, the speakers, or the sponsors). */
export type ScheduleSection = 'all' | 'schedule' | 'speakers' | 'sponsors';
const SPEAKER_KINDS = ['speaker', 'moderator', 'artist'];
export function PublicSchedule({ eventId, me, section = 'all' }: { eventId: string; me: Me | null; section?: ScheduleSection }) {
  const [d, setD] = useState<Data | null>(null);
  const [q, setQ] = useState('');
  const [track, setTrack] = useState('all');
  const [view, setView] = useState('all');
  const [rate, setRate] = useState<S | null>(null);
  const [layout, setLayout] = useState<View | null>(null);
  const [open, setOpen] = useState<S | null>(null);
  const [propose, setPropose] = useState(false);
  const load = () => api<Data>(`/api/public/event/${eventId}/schedule`).then(setD).catch(() => setD(null));
  useEffect(() => { load(); }, [eventId, me?.id]);
  // Links such as /e/:id#schedule arrive before the section exists; scroll once it renders.
  useEffect(() => { if (d && /^#(schedule|proposals)$/.test(location.hash)) document.querySelector(location.hash)?.scrollIntoView();
    // A session link (/e/:id#session-<id>, from the Session links report) opens that session's details.
    const sid = d && location.hash.startsWith('#session-') ? location.hash.slice(9) : ''; const hit = sid && d!.sessions.find(s => s.id === sid);
    if (hit) { document.querySelector('#schedule')?.scrollIntoView(); setOpen(hit); } }, [!!d]);
  const shown = useMemo(() => {
    if (!d) return [];
    const mine = new Set(d.mine.map(m => m.session_id)), term = q.trim().toLowerCase(), who = new Map(d.people.map(p => [p.id, p.name.toLowerCase()]));
    return d.sessions.filter(s => (view === 'all' || mine.has(s.id)) && (track === 'all' || s.track === track || s.type === track)
      && (!term || s.title.toLowerCase().includes(term) || s.description.toLowerCase().includes(term) || s.people.some(p => who.get(p)?.includes(term))));
  }, [d, q, track, view]);
  if (!d) return null;
  const status = new Map(d.mine.map(m => [m.session_id, m]));
  const room = new Map(d.venues.map(v => [v.id, v.name]));
  const person = new Map(d.people.map(p => [p.id, p]));
  const labels = [...new Set(d.sessions.flatMap(s => [s.track, s.type]).filter(Boolean))];
  const days = [...new Set(shown.map(s => s.starts_at.slice(0, 10)))];
  const reserve = (s: S) => post(`/api/portal/sessions/${s.id}/rsvp`).then(r => { ok(r.status === 'waitlist' ? d.waitlist_message || 'The session is full. You are on the waitlist and will be told if a place opens.' : 'Place reserved'); load(); }).catch(fail);
  const v: View = layout ?? d.view ?? 'simple';
  const who = (s: S) => s.people.map(p => person.get(p)?.name).filter(Boolean).join(', ');
  const words = d.place_labels ?? { limited: 'Limited', filling: 'Filling', full: 'Full' };
  const label = (s: S) => { const l = placeLabel(s); return l && !(s.starts_at <= d.now) ? <Badge variant={l === 'Full' ? 'secondary' : 'outline'} className="font-normal">{l === 'Full' ? words.full : l === 'Filling' ? words.filling : words.limited}</Badge> : null; };
  // What an attendee can do with a session: reserve, join the waitlist, release, or rate it afterwards.
  const actions = (s: S) => {
    const m = status.get(s.id), past = s.starts_at <= d.now;
    if (s.status === 'cancelled') return null;
    return <>
      {!!s.rsvp && !past ? !me ? <Button variant="outline" size="sm" asChild><a href={`/login?next=/e/${eventId}%23schedule`}>Sign in to reserve</a></Button>
        : m ? <><Badge variant="outline" className="font-normal">{m.status === 'waitlist' ? 'Waitlisted' : m.status === 'checked_in' ? 'Checked in' : 'Reserved'}</Badge>
          {m.status !== 'checked_in' && <Button variant="ghost" size="sm" onClick={() => leave(s)}>{m.status === 'waitlist' ? 'Leave waitlist' : 'Release place'}</Button>}</>
        : d.has_ticket ? <Button variant="outline" size="sm" onClick={() => reserve(s)}>{s.left === 0 ? 'Join waitlist' : 'Reserve a place'}</Button>
        : <span className="text-xs text-muted-foreground">Register to reserve</span> : null}
      {!!s.rsvp && !past && s.left != null && s.left > 0 && <span className="text-xs text-muted-foreground">{plural(s.left, 'place')} left</span>}
      {past && me && d.feedback_open && d.has_ticket && <Button variant="ghost" size="sm" onClick={() => setRate(s)}>{m?.rated ? `Rated ${m.rated} of 5` : 'Rate session'}</Button>}
    </>;
  };
  const row = (s: S, opts: { day?: boolean; room?: boolean; full?: boolean }) => {
    const cancelled = s.status === 'cancelled';
    return (
      <Item key={s.id} variant="outline" size="sm" className={cancelled ? 'opacity-60' : ''}>
        <ItemMedia className="w-14 flex-col items-start text-sm tabular-nums">{opts.day && <span className="text-xs text-muted-foreground">{new Date(s.starts_at.slice(0, 10) + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>}<span className="font-medium">{hm(s.starts_at)}</span>{opts.full && <span className="text-muted-foreground">{hm(s.ends_at)}</span>}</ItemMedia>
        <ItemContent>
          <ItemTitle className="flex flex-wrap gap-1.5"><button type="button" className="text-start hover:underline" onClick={() => setOpen(s)}>{s.title}</button>{cancelled && <Badge variant="outline" className="font-normal">Cancelled</Badge>}{s.type && <Badge variant="secondary" className="font-normal">{s.type}</Badge>}{label(s)}</ItemTitle>
          <ItemDescription>{(opts.full ? [opts.room && s.venue_id && room.get(s.venue_id), s.track, who(s), s.limit != null && `${plural(s.limit, 'seat')}`] : [opts.room && s.venue_id && room.get(s.venue_id)]).filter(Boolean).join(' · ')}</ItemDescription>
          {opts.full && s.description && <p className="line-clamp-3 text-sm text-muted-foreground">{s.description}</p>}
        </ItemContent>
        <ItemActions className="flex-col items-end">{actions(s)}</ItemActions>
      </Item>
    );
  };
  const leave = (s: S) => del(`/api/portal/sessions/${s.id}/rsvp`).then(() => { ok('Place released'); load(); }).catch(fail);
  const withdraw = (id: string) => del(`/api/portal/proposals/${id}`).then(() => { ok('Proposal withdrawn'); load(); }).catch(fail);
  return (
    <>
      {(section === 'all' || section === 'schedule') && d.sessions.length > 0 && <section id="schedule" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="me-auto text-base font-semibold">Schedule</h2>
          <Button variant="ghost" size="sm" asChild><a href={view === 'mine' && d.my_ical ? d.my_ical : d.ical}><CalendarPlus /> {view === 'mine' ? 'Add my schedule to calendar' : 'Add to calendar'}</a></Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <InputGroup className="w-full sm:w-64"><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput aria-label="Search sessions" placeholder="Search sessions or speakers" value={q} onChange={x => setQ(x.target.value)} /></InputGroup>
          {labels.length > 0 && <Select value={track} onValueChange={setTrack}><SelectTrigger aria-label="Track or type" className="w-full sm:w-44"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">All tracks</SelectItem>{labels.map(l => <SelectItem key={l} value={l}>{l}</SelectItem>)}</SelectContent></Select>}
          {me && <ToggleGroup type="single" variant="outline" size="sm" value={view} onValueChange={v => v && setView(v)} aria-label="Show">
            <ToggleGroupItem value="all">All sessions</ToggleGroupItem><ToggleGroupItem value="mine">My schedule ({d.mine.length})</ToggleGroupItem></ToggleGroup>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup type="single" variant="outline" size="sm" value={v} onValueChange={x => x && setLayout(x as View)} aria-label="Layout">
            {VIEWS.map(([k, l]) => <ToggleGroupItem key={k} value={k}>{l}</ToggleGroupItem>)}</ToggleGroup>
          <p className="text-xs text-muted-foreground">Times are {zoneLabel(d.timezone)}.</p>
        </div>
        {!shown.length && <p className="text-sm text-muted-foreground">{view === 'mine' ? 'You have not reserved any sessions yet.' : 'No sessions match.'}</p>}
        {v === 'venue' ? [...new Set(shown.map(x => x.venue_id ?? ''))].sort((a, b) => d.venues.findIndex(x => x.id === a) - d.venues.findIndex(x => x.id === b)).map(r => (
          <div key={r || 'none'} className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold">{room.get(r) ?? 'Other sessions'}</h3>
            <ItemGroup className="gap-1.5">{shown.filter(x => (x.venue_id ?? '') === r).map(x => row(x, { day: days.length > 1, full: true }))}</ItemGroup>
          </div>
        )) : days.map(day => (
          <div key={day} className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold">{dayLabel(day)}</h3>
            {v === 'grid' ? <ScheduleGrid sessions={shown.filter(x => x.starts_at.startsWith(day))} venues={d.venues} label={label} onOpen={setOpen} />
              : <ItemGroup className="gap-1.5">{shown.filter(x => x.starts_at.startsWith(day)).map(x => row(x, { room: true, full: v === 'expanded' }))}</ItemGroup>}
          </div>
        ))}
      </section>}
      {section !== 'schedule' && section !== 'sponsors' && d.people.some(p => p.featured) && <PeopleGroup title="Featured" list={d.people.filter(p => p.featured)} />}
      {(section === 'all' || section === 'sponsors') && d.people.some(p => p.kind === 'sponsor') && [...d.sponsor_levels.map((l, i) => [l, i + 1] as const), [{ name: 'Sponsors', size: 'm' } as Level, null] as const].map(([l, n]) => {
        const list = d.people.filter(p => p.kind === 'sponsor' && (p.level ?? null) === n);
        return list.length ? <PeopleGroup key={l.name + n} title={n == null && d.people.some(p => p.kind === 'sponsor' && p.level) ? 'Other sponsors' : l.name} list={list} logo={LOGO[l.size]} /> : null;
      })}
      {GROUPS.map(([k, label]) => {
        if (k === 'sponsor') return null;
        const list = d.people.filter(p => p.kind === k && !p.featured);
        if (!list.length || (section === 'schedule') || (section === 'speakers' && !SPEAKER_KINDS.includes(k)) || (section === 'sponsors' && SPEAKER_KINDS.includes(k))) return null;
        return <PeopleGroup key={k} title={label} list={list} logo={k === 'partner' || k === 'exhibitor' ? LOGO.s : undefined} />;
      })}
      {(section === 'all' || section === 'schedule') && (d.cfp.open || d.proposals.length > 0) && <Card id="proposals">
        <CardHeader><CardTitle>Call for proposals</CardTitle>
          <CardDescription>{d.cfp.open ? `Submit a talk, panel or workshop${d.cfp.deadline ? ` by ${new Date(d.cfp.deadline + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}.` : 'The call is closed.'}</CardDescription></CardHeader>
        {(d.cfp.guidelines || d.proposals.length > 0) && <CardContent className="flex flex-col gap-3">
          {d.cfp.guidelines && <p className="text-sm whitespace-pre-line">{d.cfp.guidelines}</p>}
          {d.proposals.map(p => <div key={p.id} className="flex items-center gap-2 text-sm"><span className="me-auto">{p.title}</span><Badge variant="outline" className="font-normal">{PSTATUS[p.status] ?? p.status}</Badge>
            {(p.status === 'submitted' || p.status === 'waitlisted') && <Button variant="ghost" size="sm" onClick={() => withdraw(p.id)}>Withdraw</Button>}</div>)}
        </CardContent>}
        {d.cfp.open && <CardFooter>{me ? <Button onClick={() => setPropose(true)}>Submit a proposal</Button> : <Button asChild><a href={`/login?next=/e/${eventId}%23proposals`}>Sign in to submit</a></Button>}</CardFooter>}
      </Card>}
      {open && <ResponsiveDialog open onOpenChange={() => setOpen(null)} title={open.title}
        description={[`${dayLabel(open.starts_at.slice(0, 10))}, ${hm(open.starts_at)} to ${hm(open.ends_at)}`, open.venue_id && room.get(open.venue_id)].filter(Boolean).join(' · ')}
        footer={<div className="flex flex-wrap items-center justify-end gap-2">{actions(open)}</div>}>
        <div className="flex flex-col gap-3 text-sm">
          <div className="flex flex-wrap gap-1.5">{open.type && <Badge variant="secondary" className="font-normal">{open.type}</Badge>}{open.track && <Badge variant="outline" className="font-normal">{open.track}</Badge>}{label(open)}</div>
          {open.description && <p className="whitespace-pre-line">{open.description}</p>}
          {open.people.length > 0 && <ItemGroup className="gap-1.5">{open.people.map(id => person.get(id)).filter(Boolean).map(p => <PersonItem key={p!.id} p={p!} />)}</ItemGroup>}
        </div>
      </ResponsiveDialog>}
      {rate && <RateDialog s={rate} current={status.get(rate.id)?.rated ?? 0} onClose={() => setRate(null)} onDone={() => { setRate(null); load(); }} />}
      {propose && me && <ProposalForm eventId={eventId} me={me} tracks={[...new Set(d.sessions.map(s => s.track).filter(Boolean))]} onClose={() => setPropose(false)} onDone={() => { setPropose(false); load(); }} />}
    </>
  );
}

const initialsBox = (p: P, cls: string, org: boolean) => (
  <Avatar className={`${cls} ${org ? 'rounded-md' : ''}`}>{p.photo && <img src={p.photo} alt={org ? `${p.name} logo` : ''} className={`size-full ${org ? 'object-contain' : 'object-cover'}`} />}<AvatarFallback className={org ? 'rounded-md' : ''}>{initials(p.name)}</AvatarFallback></Avatar>
);
function PersonItem({ p, logo }: { p: P; logo?: string }) {
  const org = !!logo;
  return (
    <Item variant="outline" size="sm" className="items-start">
      <ItemMedia>{initialsBox(p, logo ?? 'size-10', org)}</ItemMedia>
      <ItemContent>
        <ItemTitle>{p.url ? <a href={p.url} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">{p.name}</a> : p.name}</ItemTitle>
        <ItemDescription>{[p.title, p.company, p.booth && `Booth ${p.booth}`].filter(Boolean).join(', ')}</ItemDescription>
        {p.bio && <p className="line-clamp-4 text-sm text-muted-foreground">{p.bio}</p>}
      </ItemContent>
    </Item>
  );
}
/** One group of people on the public page; sponsors pass the logo size of their level. */
function PeopleGroup({ title, list, logo }: { title: string; list: P[]; logo?: string }) {
  return (
    <section className="flex flex-col gap-2"><h2 className="text-base font-semibold">{title}</h2>
      <div className="grid gap-2 sm:grid-cols-2">{list.map(p => <PersonItem key={p.id} p={p} logo={logo} />)}</div>
    </section>
  );
}

const PX_PER_MIN = 1.4;
/** A day as a timetable: one column per room, each session as tall as it is long, overlapping sessions side by side (S:17.4). */
function ScheduleGrid({ sessions, venues, label, onOpen }: { sessions: S[]; venues: { id: string; name: string }[]; label: (s: S) => React.ReactNode; onOpen: (s: S) => void }) {
  if (!sessions.length) return null;
  const cols = [...venues.filter(v => sessions.some(s => s.venue_id === v.id)), ...(sessions.some(s => !s.venue_id || !venues.some(v => v.id === s.venue_id)) ? [{ id: '', name: 'Other' }] : [])];
  const top = Math.floor(Math.min(...sessions.map(s => mins(s.starts_at))) / 60) * 60, bottom = Math.ceil(Math.max(...sessions.map(s => mins(s.ends_at))) / 60) * 60;
  const hours = Array.from({ length: (bottom - top) / 60 }, (_, i) => top + i * 60);
  const at = (m: number) => new Date(m * 60_000).toISOString().slice(11, 16);
  return (
    <div className="overflow-x-auto rounded-lg border">
      <div className="grid min-w-fit" style={{ gridTemplateColumns: `3.5rem repeat(${cols.length}, minmax(10rem, 1fr))` }}>
        <div className="sticky left-0 z-10 border-b bg-background" />
        {cols.map(c => <div key={c.id || 'other'} className="truncate border-b border-s px-2 py-1.5 text-sm font-medium">{c.name}</div>)}
        <div className="sticky left-0 z-10 bg-background" style={{ height: (bottom - top) * PX_PER_MIN }}>
          {hours.map(h => <div key={h} className="absolute w-14 pe-2 text-end text-xs tabular-nums text-muted-foreground" style={{ top: (h - top) * PX_PER_MIN }}>{at(h)}</div>)}
        </div>
        {cols.map(c => {
          const list = sessions.filter(s => c.id ? s.venue_id === c.id : !s.venue_id || !venues.some(v => v.id === s.venue_id)), { lane, count } = lanes(list);
          return (
            <div key={c.id || 'other'} className="relative border-s" style={{ height: (bottom - top) * PX_PER_MIN }}>
              {hours.map(h => <div key={h} className="absolute inset-x-0 border-t border-dashed" style={{ top: (h - top) * PX_PER_MIN }} />)}
              {list.map(s => {
                const y = (mins(s.starts_at) - top) * PX_PER_MIN, h = Math.max(24, (mins(s.ends_at) - mins(s.starts_at)) * PX_PER_MIN - 2), w = 100 / count;
                return (
                  <button key={s.id} type="button" onClick={() => onOpen(s)} title={`${s.title}, ${hm(s.starts_at)} to ${hm(s.ends_at)}`}
                    className={`absolute overflow-hidden rounded-md border bg-card p-1.5 text-start text-xs shadow-xs hover:bg-muted ${s.status === 'cancelled' ? 'opacity-60 line-through' : ''}`}
                    style={{ top: y + 1, height: h, left: `calc(${lane.get(s)! * w}% + 2px)`, width: `calc(${w}% - 4px)` }}>
                    <span className="block tabular-nums text-muted-foreground">{hm(s.starts_at)} to {hm(s.ends_at)}</span>
                    <span className="line-clamp-3 font-medium">{s.title}</span>
                    {h > 64 && <span className="mt-0.5 flex flex-wrap gap-1">{label(s)}</span>}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RateDialog({ s, current, onClose, onDone }: { s: S; current: number; onClose: () => void; onDone: () => void }) {
  const [rating, setRating] = useState(current);
  const [comment, setComment] = useState('');
  const save = () => post(`/api/portal/sessions/${s.id}/feedback`, { rating, comment }).then(() => { ok('Thank you for the rating'); onDone(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={`Rate ${s.title}`} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!rating}>Send</Button></>}>
      <FieldGroup>
        <div className="flex gap-1" role="radiogroup" aria-label="Rating">{[1, 2, 3, 4, 5].map(n => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} of 5`} onClick={() => setRating(n)} className="rounded p-1 hover:bg-muted">
            <Star className={`size-6 ${n <= rating ? 'fill-foreground' : 'text-muted-foreground'}`} /></button>
        ))}</div>
        <Field><FieldLabel htmlFor="rt-c">Comment (optional, shared with the organisers)</FieldLabel><Textarea id="rt-c" rows={3} maxLength={2000} value={comment} onChange={x => setComment(x.target.value)} /></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

function ProposalForm({ eventId, me, tracks, onClose, onDone }: { eventId: string; me: Me; tracks: string[]; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ title: '', abstract: '', format: 'Talk', track: '', speaker_name: me.name, speaker_email: me.email, speaker_bio: '', company: '' });
  const send = (x: React.FormEvent) => { x.preventDefault(); post(`/api/portal/events/${eventId}/proposals`, v).then(() => { ok('Proposal submitted. You will hear back by email.'); onDone(); }).catch(fail); };
  const f = (k: keyof typeof v, label: string, max = 200, type = 'text') => <Field><FieldLabel htmlFor={`pf-${k}`}>{label}</FieldLabel><Input id={`pf-${k}`} type={type} required={k !== 'company'} maxLength={max} value={v[k]} onChange={x => setV({ ...v, [k]: x.target.value })} /></Field>;
  return (
    <ResponsiveDialog open onOpenChange={onClose} title="Submit a proposal" className="sm:max-w-xl"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="proposal-form">Submit</Button></>}>
      <form id="proposal-form" onSubmit={send}><FieldGroup>
        {f('title', 'Title')}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="pf-format">Format</FieldLabel>
            <Select value={v.format} onValueChange={format => setV({ ...v, format })}><SelectTrigger id="pf-format" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{['Talk', 'Panel', 'Workshop', 'Lightning talk', 'Demo', 'Fireside chat'].map(x => <SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent></Select></Field>
          <Field><FieldLabel htmlFor="pf-track">Track</FieldLabel><Input id="pf-track" list="pf-tracks" maxLength={60} value={v.track} onChange={x => setV({ ...v, track: x.target.value })} />
            <datalist id="pf-tracks">{tracks.map(t => <option key={t} value={t} />)}</datalist></Field>
        </div>
        <Field><FieldLabel htmlFor="pf-a">Abstract</FieldLabel><Textarea id="pf-a" required rows={5} maxLength={6000} value={v.abstract} onChange={x => setV({ ...v, abstract: x.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">{f('speaker_name', 'Speaker name', 120)}{f('speaker_email', 'Speaker email', 200, 'email')}</div>
        {f('company', 'Organisation')}
        <Field><FieldLabel htmlFor="pf-b">Speaker bio</FieldLabel><Textarea id="pf-b" rows={3} maxLength={3000} value={v.speaker_bio} onChange={x => setV({ ...v, speaker_bio: x.target.value })} /></Field>
      </FieldGroup></form>
    </ResponsiveDialog>
  );
}
