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

type S = { id: string; title: string; description: string; starts_at: string; ends_at: string; venue_id: string | null; type: string; track: string; rsvp: number; status: string; people: string[]; going: number; left: number | null };
type P = { id: string; kind: string; name: string; title: string; company: string; bio: string; url: string; booth: string; photo: string };
type Data = { sessions: S[]; people: P[]; venues: { id: string; name: string }[]; mine: { session_id: string; status: string; rated: number | null }[]; has_ticket: boolean; now: string; timezone: string;
  feedback_open: boolean; cfp: { open: boolean; deadline: string | null; guidelines: string }; proposals: { id: string; title: string; status: string }[]; ical: string; my_ical: string };
const hm = (s: string) => s.slice(11, 16);
const dayLabel = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
// 'India Standard Time' reads better than 'Asia/Kolkata'; falls back to the zone id where the browser has no name for it.
const zoneLabel = (z: string) => { try { return 'in ' + (new Intl.DateTimeFormat('en-IN', { timeZone: z, timeZoneName: 'long' }).formatToParts().find(p => p.type === 'timeZoneName')?.value ?? z); } catch { return `in ${z}`; } };
const initials = (n: string) => n.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const GROUPS: [string, string][] = [['speaker', 'Speakers'], ['moderator', 'Moderators'], ['artist', 'Artists'], ['sponsor', 'Sponsors'], ['partner', 'Partners'], ['exhibitor', 'Exhibitors']];
const PSTATUS: Record<string, string> = { submitted: 'Under review', accepted: 'Accepted', waitlisted: 'Waitlisted', declined: 'Not selected' };

/** Which part to show: the whole page, or one tab of it (the sessions with the call for proposals, the speakers, or the sponsors). */
export type ScheduleSection = 'all' | 'schedule' | 'speakers' | 'sponsors';
const SPEAKER_KINDS = ['speaker', 'moderator', 'artist'];
export function PublicSchedule({ eventId, me, section = 'all' }: { eventId: string; me: Me | null; section?: ScheduleSection }) {
  const [d, setD] = useState<Data | null>(null);
  const [q, setQ] = useState('');
  const [track, setTrack] = useState('all');
  const [view, setView] = useState('all');
  const [rate, setRate] = useState<S | null>(null);
  const [propose, setPropose] = useState(false);
  const load = () => api<Data>(`/api/public/event/${eventId}/schedule`).then(setD).catch(() => setD(null));
  useEffect(() => { load(); }, [eventId, me?.id]);
  // Links such as /e/:id#schedule arrive before the section exists; scroll once it renders.
  useEffect(() => { if (d && /^#(schedule|proposals)$/.test(location.hash)) document.querySelector(location.hash)?.scrollIntoView(); }, [!!d]);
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
  const reserve = (s: S) => post(`/api/portal/sessions/${s.id}/rsvp`).then(r => { ok(r.status === 'waitlist' ? 'The session is full. You are on the waitlist and will be told if a place opens.' : 'Place reserved'); load(); }).catch(fail);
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
        <p className="text-xs text-muted-foreground">Times are {zoneLabel(d.timezone)}.</p>
        {!shown.length && <p className="text-sm text-muted-foreground">{view === 'mine' ? 'You have not reserved any sessions yet.' : 'No sessions match.'}</p>}
        {days.map(day => (
          <div key={day} className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold">{dayLabel(day)}</h3>
            <ItemGroup className="gap-1.5">{shown.filter(s => s.starts_at.startsWith(day)).map(s => {
              const m = status.get(s.id), past = s.starts_at <= d.now, cancelled = s.status === 'cancelled';
              return (
                <Item key={s.id} variant="outline" size="sm" className={cancelled ? 'opacity-60' : ''}>
                  <ItemMedia className="w-14 flex-col items-start text-sm tabular-nums"><span className="font-medium">{hm(s.starts_at)}</span><span className="text-muted-foreground">{hm(s.ends_at)}</span></ItemMedia>
                  <ItemContent>
                    <ItemTitle className="flex flex-wrap gap-1.5">{s.title}{cancelled && <Badge variant="outline" className="font-normal">Cancelled</Badge>}{s.type && <Badge variant="secondary" className="font-normal">{s.type}</Badge>}</ItemTitle>
                    <ItemDescription>{[s.venue_id && room.get(s.venue_id), s.track, s.people.map(p => person.get(p)?.name).filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</ItemDescription>
                    {s.description && <p className="line-clamp-3 text-sm text-muted-foreground">{s.description}</p>}
                  </ItemContent>
                  {!cancelled && <ItemActions className="flex-col items-end">
                    {!!s.rsvp && !past ? !me ? <Button variant="outline" size="sm" asChild><a href={`/login?next=/e/${eventId}%23schedule`}>Sign in to reserve</a></Button>
                      : m ? <><Badge variant="outline" className="font-normal">{m.status === 'waitlist' ? 'Waitlisted' : m.status === 'checked_in' ? 'Checked in' : 'Reserved'}</Badge>
                        {m.status !== 'checked_in' && <Button variant="ghost" size="sm" onClick={() => leave(s)}>{m.status === 'waitlist' ? 'Leave waitlist' : 'Release place'}</Button>}</>
                      : d.has_ticket ? <Button variant="outline" size="sm" onClick={() => reserve(s)}>{s.left === 0 ? 'Join waitlist' : 'Reserve a place'}</Button>
                      : <span className="text-xs text-muted-foreground">Register to reserve</span> : null}
                    {!!s.rsvp && !past && s.left != null && <span className="text-xs text-muted-foreground">{s.left ? `${plural(s.left, 'place')} left` : 'Full'}</span>}
                    {past && me && d.feedback_open && d.has_ticket && <Button variant="ghost" size="sm" onClick={() => setRate(s)}>{m?.rated ? `Rated ${m.rated} of 5` : 'Rate session'}</Button>}
                  </ItemActions>}
                </Item>
              );
            })}</ItemGroup>
          </div>
        ))}
      </section>}
      {GROUPS.map(([k, label]) => {
        const list = d.people.filter(p => p.kind === k);
        if (!list.length || (section === 'schedule') || (section === 'speakers' && !SPEAKER_KINDS.includes(k)) || (section === 'sponsors' && SPEAKER_KINDS.includes(k))) return null;
        const org = k === 'sponsor' || k === 'partner' || k === 'exhibitor';
        return (
          <section key={k} className="flex flex-col gap-2"><h2 className="text-base font-semibold">{label}</h2>
            <div className="grid gap-2 sm:grid-cols-2">{list.map(p => (
              <Item key={p.id} variant="outline" size="sm" className="items-start">
                <ItemMedia><Avatar className={`size-10 ${org ? 'rounded-md' : ''}`}>{p.photo && <img src={p.photo} alt="" className="size-full object-cover" />}<AvatarFallback className={org ? 'rounded-md' : ''}>{initials(p.name)}</AvatarFallback></Avatar></ItemMedia>
                <ItemContent>
                  <ItemTitle>{p.url ? <a href={p.url} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">{p.name}</a> : p.name}</ItemTitle>
                  <ItemDescription>{[p.title, p.company, p.booth && `Booth ${p.booth}`].filter(Boolean).join(', ')}</ItemDescription>
                  {p.bio && <p className="line-clamp-4 text-sm text-muted-foreground">{p.bio}</p>}
                </ItemContent>
              </Item>
            ))}</div>
          </section>
        );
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
      {rate && <RateDialog s={rate} current={status.get(rate.id)?.rated ?? 0} onClose={() => setRate(null)} onDone={() => { setRate(null); load(); }} />}
      {propose && me && <ProposalForm eventId={eventId} me={me} tracks={[...new Set(d.sessions.map(s => s.track).filter(Boolean))]} onClose={() => setPropose(false)} onDone={() => { setPropose(false); load(); }} />}
    </>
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
