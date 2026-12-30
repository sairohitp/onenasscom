import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Copy, Download, MapPin, Plus, Search, Ticket, Trash2 } from 'lucide-react';
import { api, del, patch, post, put, upload } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { download, toCsv } from '@/lib/csv';
import { dateTime, isoDay, money, num, plural, toDate } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSeparator, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { FacetFilter, ResetFilters } from '@/components/app/filters';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, useConfirm } from '@/components/app/states';
import { DateTile } from '@/components/app/date-tile';
import { EventAgenda, EventFeedback, EventMessages, EventPeople, EventProposals } from './event-agenda';
import { EventBadges } from '@/components/app/event-badges';
import { EventReports } from './event-reports';
import { EventAppearance, EventCredits, EventPreview, EventPromotion, EventTeam } from './event-studio';
import { EventAccess, EventActivity, EventAttendees, EventDiscounts, EventOrders, EventOverview, EventQuestions, type Reg } from './event-commerce';

const MODE: Record<string, string> = { in_person: 'In person', online: 'Online', hybrid: 'Hybrid' };
const STATUS: Record<string, string> = { draft: 'Draft', published: 'Registrations open', closed: 'Closed' };
const REG: Record<string, string> = { pending: 'Awaiting payment', awaiting_approval: 'Awaiting approval', confirmed: 'Confirmed', cancelled: 'Cancelled', checked_in: 'Checked in' };
type Ev = {
  id: string; title: string; program_id: string | null; starts_at: string | null; ends_at: string | null; venue: string; mode: string; description: string; status: string; registered: number; checked_in: number;
  category: string; subcategory: string; banner_file: string | null; listed: number; attendee_limit: number | null; show_address: number; agenda: string; speakers: string; details: string;
  organiser_name: string; organiser_email: string; organiser_phone: string; timezone: string; registration: string; external_url: string; requires_approval: number; awaiting?: number;
  event_type: string; visibility: string; view_password?: string; has_password?: boolean; unique_attendee: number; unique_buyer: number; allowed_emails: string; offline_payment: number; offline_instructions: string; attendee_form_id: string | null;
  seo_title: string; seo_description: string; seo_keywords: string; videos: string; max_per_order: number; gst_number: string; pan: string; visits: number;
  mail?: boolean; schedule_public: number; allow_overlap: number; schedule_frozen: number; cfp_open: number; cfp_deadline: string | null; cfp_guidelines: string; feedback_open: number; badge_layout: string;
  theme: string; header_file: string | null; footer_file: string | null; custom_css: string; show_speakers: number; page_tabs: string; landing_tab: string; chat_on: number; directory_on: number;
  tags: string; credit_label: string; credit_rule: string; credit_rate: number; certificate_on: number; signatory: string; mine?: number;
};
export const EVENT_CATEGORIES = ['Conference', 'Roundtable', 'Workshop', 'Webinar', 'Pitch day', 'Demo day', 'Networking', 'Masterclass', 'Hackathon', 'Other'];
// Browsers list India under its legacy name (Asia/Calcutta); the app stores the current one, Asia/Kolkata.
export const ZONES: string[] = (() => { try { return ['Asia/Kolkata', ...(Intl as any).supportedValuesOf('timeZone').filter((z: string) => z !== 'Asia/Calcutta' && z !== 'Asia/Kolkata')]; } catch { return ['Asia/Kolkata', 'UTC', 'Asia/Singapore', 'Asia/Dubai', 'Europe/London', 'America/New_York']; } })();
/** Event privacy, Sched S:16.4 (FIG. 147): four levels. */
const PRIVACY: [string, string, string][] = [
  ['public', 'Public event with open sign-up', 'Anyone can read the event, register and build a schedule.'],
  ['public_invite', 'Public event with invite-only login', 'Anyone can read the event. Only invited people register and build a schedule.'],
  ['private', 'Private event with invite-only login', 'Invited people sign in to read the event and build a schedule.'],
  ['password', 'Private event with password wall', 'Attendees give the event password to read the event and build a schedule.'],
];
const EDITABLE = ['title', 'program_id', 'starts_at', 'ends_at', 'venue', 'mode', 'description', 'category', 'subcategory', 'banner_file', 'listed', 'attendee_limit', 'show_address', 'agenda',
  'speakers', 'details', 'organiser_name', 'organiser_email', 'organiser_phone', 'timezone', 'registration', 'external_url', 'requires_approval', 'event_type', 'visibility', 'unique_attendee',
  'unique_buyer', 'allowed_emails', 'offline_payment', 'offline_instructions', 'attendee_form_id', 'seo_title', 'seo_description', 'seo_keywords', 'videos', 'max_per_order', 'gst_number', 'pan', 'view_password'] as const;
const editable = (v: Partial<Ev>) => Object.fromEntries(EDITABLE.map(k => [k, v[k] ?? (k === 'attendee_limit' ? null : k === 'program_id' ? '' : (v as any)[k])]));
type TicketType = { id: string; name: string; price: number; capacity: number | null; active: number; taken: number; left: number | null; kind: string; category: string; description: string;
  sale_starts: string | null; sale_ends: string | null; paused: number };
type Detail = { event: Ev; tickets: TicketType[]; registrations: Reg[]; payments: boolean; can_manage: boolean };

export default function Events({ path }: { path: string }) {
  const id = path.match(/^\/events\/([^/]+)/)?.[1];
  return id ? <EventPage key={id} id={id} /> : <EventList />;
}

const StatusBadge = ({ s }: { s: string }) => <Badge variant={s === 'published' ? 'secondary' : 'outline'} className="font-normal">{STATUS[s] ?? s}</Badge>;

// ---------------------------------------------------------------------------------------------- list

function EventList() {
  const { boot, me } = useApp();
  const { query } = useLocation();
  const [events, setEvents] = useState<Ev[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [day, setDay] = useState<Date | undefined>();
  const dq = useDebounced(q, 150).toLowerCase();
  const view = query.get('view') === 'calendar' ? 'calendar' : 'list', prog = query.get('program'), status = query.get('status');
  useCrumbs([{ label: 'Work' }, { label: 'Events' }]);
  const load = () => api('/api/events').then(r => setEvents(r.events)).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);

  const all = events ?? [];
  const list = all.filter(e => (!prog || e.program_id === prog) && (!status || e.status === status) && (!dq || `${e.title} ${e.venue}`.toLowerCase().includes(dq)));
  const today = isoDay();
  const upcoming = list.filter(e => !e.starts_at || e.starts_at.slice(0, 10) >= today).reverse(), past = list.filter(e => e.starts_at && e.starts_at.slice(0, 10) < today);
  const eventDays = list.filter(e => e.starts_at).map(e => toDate(e.starts_at!.slice(0, 10)));
  const onDay = day ? list.filter(e => e.starts_at?.slice(0, 10) === isoDay(day)) : upcoming.filter(e => e.starts_at).slice(0, 5);

  const table = (rows: Ev[]) => (
    <div className="overflow-hidden rounded-lg border">
      <Table>
        <TableHeader className="bg-muted/50"><TableRow>
          <TableHead className="ps-4">Event</TableHead><TableHead>When</TableHead><TableHead className="hidden md:table-cell">Program</TableHead>
          <TableHead>Status</TableHead><TableHead className="text-end">Registered</TableHead><TableHead className="hidden pe-4 text-end sm:table-cell">Checked in</TableHead>
        </TableRow></TableHeader>
        <TableBody>{rows.map(e => (
          <TableRow key={e.id}>
            <TableCell className="ps-4"><a className="font-medium hover:underline" href={`/events/${e.id}`} onClick={x => linkClick(x as any, `/events/${e.id}`)}>{e.title}</a>
              {(e.category || e.requires_approval > 0 || e.registration === 'external') && <div className="text-xs text-muted-foreground">{[e.category, e.registration === 'external' ? 'External registration' : e.requires_approval ? `Approval, ${num(e.awaiting ?? 0)} waiting` : ''].filter(Boolean).join(', ')}</div>}</TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">{e.starts_at ? dateTime(e.starts_at) : <span className="text-muted-foreground">To be announced</span>}</TableCell>
            <TableCell className="hidden md:table-cell">{boot.programs.find(p => p.id === e.program_id)?.short ?? ''}</TableCell>
            <TableCell><StatusBadge s={e.status} /></TableCell>
            <TableCell className="text-end tabular-nums">{num(e.registered)}</TableCell>
            <TableCell className="hidden pe-4 text-end tabular-nums sm:table-cell">{num(e.checked_in)}</TableCell>
          </TableRow>
        ))}</TableBody>
      </Table>
    </div>
  );

  return (
    <Page>
      <PageHeader title="Events" description="Roundtables, pitch days and conferences: registrations, tickets and check-in."
        actions={isAdmin(me) && <Button onClick={() => setAdding(true)}><Plus /> New event</Button>} />
      <div className="flex flex-wrap items-center gap-2">
        <InputGroup className="h-8 w-full sm:w-72">
          <InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${plural(all.length, 'event')}`} aria-label="Search events" />
        </InputGroup>
        <FacetFilter title="Program" value={prog} onChange={v => setQuery({ program: v })} options={boot.programs.map(p => ({ value: p.id, label: p.short, count: all.filter(e => e.program_id === p.id).length }))} />
        <FacetFilter title="Status" value={status} onChange={v => setQuery({ status: v })} options={Object.entries(STATUS).map(([value, label]) => ({ value, label, count: all.filter(e => e.status === value).length }))} />
        <ResetFilters show={!!(prog || status)} onClick={() => setQuery({ program: null, status: null })} />
        <ToggleGroup type="single" variant="outline" size="sm" className="ms-auto" value={view} onValueChange={v => v && setQuery({ view: v === 'list' ? null : v })} aria-label="View">
          <ToggleGroupItem value="list">List</ToggleGroupItem><ToggleGroupItem value="calendar"><CalendarDays /> Calendar</ToggleGroupItem>
        </ToggleGroup>
      </div>
      {err ? <LoadError message={err} retry={load} /> : !events ? <Skeleton className="h-64 w-full" /> : !list.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><CalendarDays /></EmptyMedia><EmptyTitle>{all.length ? 'No events match' : 'No events yet'}</EmptyTitle>
          <EmptyDescription>{all.length ? 'Clear the search or filters.' : 'Create the first event, then add tickets and open registrations.'}</EmptyDescription></EmptyHeader></Empty>
      ) : view === 'calendar' ? (
        <div className="grid gap-6 lg:grid-cols-[auto_1fr]">
          <Card className="w-fit py-2"><CardContent className="px-2">
            <Calendar mode="single" selected={day} onSelect={setDay} defaultMonth={eventDays.find(d => isoDay(d) >= today) ?? new Date()} captionLayout="dropdown"
              modifiers={{ event: eventDays }} modifiersClassNames={{ event: 'font-semibold underline decoration-2 underline-offset-4' }} />
          </CardContent></Card>
          <div className="flex min-w-0 flex-col gap-3">
            <h2 className="text-sm font-medium text-muted-foreground">{day ? `On ${dateTime(isoDay(day))}` : 'Coming up'}</h2>
            {!onDay.length ? <p className="text-sm text-muted-foreground">{day ? 'Nothing on this day. Underlined days have events.' : 'Nothing scheduled.'}</p> : (
              <ItemGroup className="gap-2">{onDay.map(e => (
                <Item key={e.id} variant="outline" asChild><a href={`/events/${e.id}`} onClick={x => linkClick(x as any, `/events/${e.id}`)}>
                  <ItemMedia><DateTile iso={e.starts_at} className="w-12" /></ItemMedia>
                  <ItemContent><ItemTitle>{e.title}</ItemTitle><ItemDescription>{e.venue || MODE[e.mode]}, {plural(e.registered, 'registration')}</ItemDescription></ItemContent>
                </a></Item>
              ))}</ItemGroup>
            )}
          </div>
        </div>
      ) : <>
        <section className="flex flex-col gap-3"><h2 className="text-sm font-medium text-muted-foreground">Upcoming</h2>{upcoming.length ? table(upcoming) : <p className="text-sm text-muted-foreground">Nothing scheduled.</p>}</section>
        {past.length > 0 && <section className="flex flex-col gap-3"><h2 className="text-sm font-medium text-muted-foreground">Past</h2>{table(past)}</section>}
      </>}
      <EventDialog open={adding} onClose={() => setAdding(false)} onSaved={id => navigate(`/events/${id}`)} />
    </Page>
  );
}

function EventFields({ v, set, disabled, full }: { v: Partial<Ev>; set: (p: Partial<Ev>) => void; disabled?: boolean; full?: boolean }) {
  const { boot } = useApp();
  const sw = (k: 'listed' | 'show_address' | 'requires_approval', label: string, hint: string) => (
    <Field orientation="horizontal"><Switch id={`ev-${k}`} checked={!!v[k]} disabled={disabled} onCheckedChange={c => set({ [k]: c ? 1 : 0 })} />
      <FieldContent><FieldLabel htmlFor={`ev-${k}`}>{label}</FieldLabel><FieldDescription>{hint}</FieldDescription></FieldContent></Field>
  );
  return (
    <FieldGroup>
      <Field><FieldLabel htmlFor="ev-title">Title</FieldLabel><Input id="ev-title" maxLength={200} disabled={disabled} value={v.title ?? ''} onChange={e => set({ title: e.target.value })} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field><FieldLabel htmlFor="ev-cat">Category</FieldLabel><Input id="ev-cat" list="ev-cats" maxLength={80} disabled={disabled} value={v.category ?? ''} onChange={e => set({ category: e.target.value })} />
          <datalist id="ev-cats">{(boot.settings?.event_categories ?? EVENT_CATEGORIES).map(c => <option key={c} value={c} />)}</datalist></Field>
        <Field><FieldLabel htmlFor="ev-sub">Sub-category</FieldLabel><Input id="ev-sub" maxLength={80} placeholder="For example, AI or deep tech" disabled={disabled} value={v.subcategory ?? ''} onChange={e => set({ subcategory: e.target.value })} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field><FieldLabel htmlFor="ev-mode">Format</FieldLabel>
          <Select value={v.mode ?? 'in_person'} disabled={disabled} onValueChange={mode => set({ mode })}><SelectTrigger id="ev-mode" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(MODE).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
        <Field><FieldLabel htmlFor="ev-prog">Program</FieldLabel>
          <Select value={v.program_id || 'none'} disabled={disabled} onValueChange={p => set({ program_id: p === 'none' ? null : p })}><SelectTrigger id="ev-prog" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="none">None</SelectItem>{boot.programs.map(p => <SelectItem key={p.id} value={p.id}>{p.short}</SelectItem>)}</SelectContent></Select></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field><FieldLabel htmlFor="ev-start">Starts</FieldLabel><Input id="ev-start" type="datetime-local" disabled={disabled} value={v.starts_at ?? ''} onChange={e => set({ starts_at: e.target.value })} />
          <FieldDescription>Leave empty if not decided yet.</FieldDescription></Field>
        <Field><FieldLabel htmlFor="ev-end">Ends</FieldLabel><Input id="ev-end" type="datetime-local" disabled={disabled} min={v.starts_at ?? undefined} value={v.ends_at ?? ''} onChange={e => set({ ends_at: e.target.value })} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field><FieldLabel htmlFor="ev-tz">Time zone</FieldLabel>
          <Select value={v.timezone || 'Asia/Kolkata'} disabled={disabled} onValueChange={timezone => set({ timezone })}><SelectTrigger id="ev-tz" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72">{(ZONES.includes(v.timezone || 'Asia/Kolkata') ? ZONES : [v.timezone!, ...ZONES]).map(z => <SelectItem key={z} value={z}>{z.replace(/_/g, ' ')}</SelectItem>)}</SelectContent></Select></Field>
        <Field><FieldLabel htmlFor="ev-lim">Attendee limit</FieldLabel><Input id="ev-lim" type="number" min={1} placeholder="No limit" disabled={disabled} value={v.attendee_limit ?? ''}
          onChange={e => set({ attendee_limit: e.target.value === '' ? null : Number(e.target.value) })} /><FieldDescription>Across all ticket types.</FieldDescription></Field>
      </div>
      <Field><FieldLabel htmlFor="ev-venue">{v.mode === 'online' ? 'Meeting link' : 'Venue'}</FieldLabel><Input id="ev-venue" maxLength={300} disabled={disabled} value={v.venue ?? ''} onChange={e => set({ venue: e.target.value })} /></Field>
      {v.mode !== 'online' && sw('show_address', 'Show the address on the public page', 'Off keeps the venue for registered attendees and the team.')}
      <Field><FieldLabel htmlFor="ev-about">About the event</FieldLabel><Textarea id="ev-about" rows={5} maxLength={8000} disabled={disabled} value={v.description ?? ''} onChange={e => set({ description: e.target.value })} />
        <FieldDescription>Shown on the public event page.</FieldDescription></Field>
      {full && <>
        <Field><FieldLabel htmlFor="ev-ban">Banner image</FieldLabel>
          <div className="flex flex-wrap items-center gap-2">
            <Input id="ev-ban" type="file" accept="image/png,image/jpeg,image/webp" className="max-w-xs" disabled={disabled} onChange={async e => {
              const f = e.target.files?.[0]; e.target.value = '';
              if (!f) return;
              if (!f.type.startsWith('image/')) return fail(new Error('Choose a PNG, JPEG or WebP image'));
              try { const r = await upload(f, 'event', v.id ?? ''); set({ banner_file: r.id }); ok('Banner uploaded. Save to keep it.'); } catch (err) { fail(err); }
            }} />
            {v.banner_file && <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => set({ banner_file: null })}><Trash2 /> Remove banner</Button>}
          </div>
          <FieldDescription>{v.banner_file ? 'A banner is set. ' : ''}A wide image, about 1200 by 400 pixels, up to 10 MB. It shows once the event is published.</FieldDescription></Field>
        <FieldSeparator />
        <FieldSet><FieldLegend>Optional sections</FieldLegend><FieldDescription>Each shows on the public page only when filled in.</FieldDescription>
          <Field><FieldLabel htmlFor="ev-ag">Agenda</FieldLabel><Textarea id="ev-ag" rows={4} maxLength={8000} placeholder={'10:00 Welcome\n10:30 Keynote'} disabled={disabled} value={v.agenda ?? ''} onChange={e => set({ agenda: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="ev-sp">Speakers and mentors</FieldLabel><Textarea id="ev-sp" rows={3} maxLength={4000} placeholder="One per line: name, role, organisation" disabled={disabled} value={v.speakers ?? ''} onChange={e => set({ speakers: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="ev-dt">Additional details</FieldLabel><Textarea id="ev-dt" rows={3} maxLength={8000} disabled={disabled} value={v.details ?? ''} onChange={e => set({ details: e.target.value })} /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field><FieldLabel htmlFor="ev-on">Organiser</FieldLabel><Input id="ev-on" maxLength={120} disabled={disabled} value={v.organiser_name ?? ''} onChange={e => set({ organiser_name: e.target.value })} /></Field>
            <Field><FieldLabel htmlFor="ev-oe">Organiser email</FieldLabel><Input id="ev-oe" type="email" maxLength={200} disabled={disabled} value={v.organiser_email ?? ''} onChange={e => set({ organiser_email: e.target.value })} /></Field>
            <Field><FieldLabel htmlFor="ev-op">Organiser phone</FieldLabel><Input id="ev-op" type="tel" maxLength={30} disabled={disabled} value={v.organiser_phone ?? ''} onChange={e => set({ organiser_phone: e.target.value })} /></Field>
          </div>
        </FieldSet>
        <FieldSeparator />
        <FieldSet><FieldLegend>Registration</FieldLegend>
          <RadioGroup value={v.registration || 'platform'} disabled={disabled} onValueChange={registration => set({ registration })}>
            <FieldLabel htmlFor="ev-rp"><Field orientation="horizontal"><RadioGroupItem id="ev-rp" value="platform" />
              <FieldContent><span>Register on onenasscom</span><FieldDescription>People register here with tickets, payments and check-in.</FieldDescription></FieldContent></Field></FieldLabel>
            <FieldLabel htmlFor="ev-rx"><Field orientation="horizontal"><RadioGroupItem id="ev-rx" value="external" />
              <FieldContent><span>External registration link</span><FieldDescription>The event takes registrations on another site, such as Eventbrite or Meetup.</FieldDescription></FieldContent></Field></FieldLabel>
          </RadioGroup>
          {v.registration === 'external'
            ? <Field><FieldLabel htmlFor="ev-xu">Registration link</FieldLabel><Input id="ev-xu" maxLength={500} placeholder="https://..." disabled={disabled} value={v.external_url ?? ''} onChange={e => set({ external_url: e.target.value })} /></Field>
            : sw('requires_approval', 'Approve each registration', 'Registrations wait for the team before they get a ticket code. Free tickets only.')}
        </FieldSet>
        <FieldSeparator />
        {v.registration !== 'external' && <><RulesFields v={v} set={set} disabled={disabled} /><FieldSeparator /></>}
        {sw('listed', 'List on the public site', 'Off keeps the event reachable by its link only.')}
        <FieldSeparator />
        <FieldSet><FieldLegend>Search and sharing</FieldLegend>
          <Field><FieldLabel htmlFor="ev-st">Search title</FieldLabel><Input id="ev-st" maxLength={120} placeholder={v.title} disabled={disabled} value={v.seo_title ?? ''} onChange={e => set({ seo_title: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="ev-sd">Search description</FieldLabel><Textarea id="ev-sd" rows={2} maxLength={300} disabled={disabled} value={v.seo_description ?? ''} onChange={e => set({ seo_description: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="ev-sk">Keywords</FieldLabel><Input id="ev-sk" maxLength={300} placeholder="Comma separated" disabled={disabled} value={v.seo_keywords ?? ''} onChange={e => set({ seo_keywords: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="ev-vd">Videos</FieldLabel><Textarea id="ev-vd" rows={2} maxLength={2000} placeholder="YouTube links, one per line" disabled={disabled} value={v.videos ?? ''} onChange={e => set({ videos: e.target.value })} />
            <FieldDescription>Shown on the public page. Only YouTube links are kept.</FieldDescription></Field>
        </FieldSet>
        <FieldSeparator />
        <FieldSet><FieldLegend>Tax details</FieldLegend><FieldDescription>Printed on receipts for paid tickets.</FieldDescription>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field><FieldLabel htmlFor="ev-gst">GST number</FieldLabel><Input id="ev-gst" maxLength={15} className="uppercase" disabled={disabled} value={v.gst_number ?? ''} onChange={e => set({ gst_number: e.target.value.toUpperCase() })} /></Field>
            <Field><FieldLabel htmlFor="ev-pan">PAN</FieldLabel><Input id="ev-pan" maxLength={10} className="uppercase" disabled={disabled} value={v.pan ?? ''} onChange={e => set({ pan: e.target.value.toUpperCase() })} /></Field>
          </div>
        </FieldSet>
      </>}
    </FieldGroup>
  );
}

/** Who may register, how many tickets an order holds, how people pay and what each attendee is asked. */
function RulesFields({ v, set, disabled }: { v: Partial<Ev>; set: (p: Partial<Ev>) => void; disabled?: boolean }) {
  const [forms, setForms] = useState<{ id: string; title: string; type: string }[]>([]);
  useEffect(() => { api<any>('/api/forms').then(r => setForms(r.forms.filter((f: any) => f.type === 'registration' || f.type === 'general'))).catch(() => {}); }, []);
  const sw = (k: 'unique_attendee' | 'unique_buyer' | 'offline_payment', label: string, hint: string) => (
    <Field orientation="horizontal"><Switch id={`ev-${k}`} checked={!!v[k]} disabled={disabled} onCheckedChange={c => set({ [k]: c ? 1 : 0 })} />
      <FieldContent><FieldLabel htmlFor={`ev-${k}`}>{label}</FieldLabel><FieldDescription>{hint}</FieldDescription></FieldContent></Field>
  );
  return (
    <FieldSet><FieldLegend>Rules and checkout</FieldLegend>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field><FieldLabel htmlFor="ev-type">Event type</FieldLabel>
          <Select value={v.event_type || 'registration'} disabled={disabled} onValueChange={event_type => set({ event_type })}><SelectTrigger id="ev-type" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="registration">Registration (free tickets)</SelectItem><SelectItem value="ticketing">Ticketing (paid tickets)</SelectItem><SelectItem value="rsvp">RSVP (one place each)</SelectItem></SelectContent></Select></Field>
      </div>
      <FieldSet><FieldLegend variant="label">Event privacy</FieldLegend>
        <FieldDescription>Who can read the event and who can build a schedule. Invitations and access requests are under Access.</FieldDescription>
        <RadioGroup value={v.visibility || 'public'} disabled={disabled} onValueChange={visibility => set({ visibility })}>
          {PRIVACY.map(([value, label, text]) => (
            <FieldLabel key={value} htmlFor={`ev-vis-${value}`}><Field orientation="horizontal"><RadioGroupItem id={`ev-vis-${value}`} value={value} />
              <FieldContent><span>{label}</span><FieldDescription>{text}</FieldDescription></FieldContent></Field></FieldLabel>
          ))}
        </RadioGroup>
        {v.visibility === 'password' && <Field><FieldLabel htmlFor="ev-pw">Event password</FieldLabel>
          <Input id="ev-pw" type="password" autoComplete="new-password" minLength={6} maxLength={100} disabled={disabled} placeholder={v.has_password ? 'Set. Type a new one to change it.' : 'At least 6 characters'}
            value={v.view_password ?? ''} onChange={x => set({ view_password: x.target.value })} />
          <FieldDescription>One password for everyone. Changing it asks everyone who opened the event to enter the new one.</FieldDescription></Field>}
      </FieldSet>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field><FieldLabel htmlFor="ev-mpo">Tickets per order</FieldLabel><Input id="ev-mpo" type="number" min={1} max={50} disabled={disabled || v.event_type === 'rsvp'} value={v.event_type === 'rsvp' ? 1 : v.max_per_order ?? 10}
          onChange={e => set({ max_per_order: Number(e.target.value) })} /></Field>
        <Field><FieldLabel htmlFor="ev-af">Attendee questions</FieldLabel>
          <Select value={v.attendee_form_id || 'none'} disabled={disabled} onValueChange={f => set({ attendee_form_id: f === 'none' ? null : f })}><SelectTrigger id="ev-af" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="none">Name, email, phone and organisation only</SelectItem>{forms.map(f => <SelectItem key={f.id} value={f.id}>{f.title}</SelectItem>)}</SelectContent></Select>
          <FieldDescription>A registration form from Forms, asked once per ticket.</FieldDescription></Field>
      </div>
      {sw('unique_attendee', 'One ticket per attendee email', 'Stops the same person holding two tickets.')}
      {sw('unique_buyer', 'One order per buyer', 'A buyer who has ordered cannot order again.')}
      <Field><FieldLabel htmlFor="ev-allow">Allowed email addresses</FieldLabel><Textarea id="ev-allow" rows={3} placeholder={'@nasscom.in\npartner@example.com'} disabled={disabled} value={v.allowed_emails ?? ''} onChange={e => set({ allowed_emails: e.target.value })} />
        <FieldDescription>One per line. Start with @ to allow a whole domain. Leave empty to allow everyone.</FieldDescription></Field>
      {v.event_type === 'ticketing' && <>
        {sw('offline_payment', 'Accept offline payment', 'Cheque or bank transfer. Seats are held until the team confirms the payment under Orders.')}
        {!!v.offline_payment && <Field><FieldLabel htmlFor="ev-oi">Payment instructions</FieldLabel><Textarea id="ev-oi" rows={3} maxLength={2000} disabled={disabled} value={v.offline_instructions ?? ''} onChange={e => set({ offline_instructions: e.target.value })} />
          <FieldDescription>Bank details or where to send the cheque. Shown at checkout and in the email.</FieldDescription></Field>}
      </>}
    </FieldSet>
  );
}

function EventDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (id: string) => void }) {
  const [v, setV] = useState<Partial<Ev>>({ mode: 'in_person', timezone: 'Asia/Kolkata', show_address: 1, listed: 1 });
  const create = async () => { if (!v.title?.trim()) return; try { const r = await post('/api/events', { ...v, program_id: v.program_id ?? '' }); onSaved(r.id); } catch (e) { fail(e); } };
  return (
    <ResponsiveDialog open={open} onOpenChange={o => !o && onClose()} title="New event" description="It stays a draft until you open registrations." className="sm:max-w-xl"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={create} disabled={!v.title?.trim()}>Create event</Button></>}>
      <EventFields v={v} set={p => setV({ ...v, ...p })} />
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- one event

// The workspace menu, grouped in the order organisers work: set up, sell, run the day, follow up.
const WORKSPACE: [string, [string, string][]][] = [
  ['Plan', [['overview', 'Overview'], ['details', 'Details'], ['appearance', 'Appearance'], ['agenda', 'Agenda'], ['people', 'Speakers and sponsors'], ['proposals', 'Proposals'], ['team', 'Team'], ['preview', 'Preview']]],
  ['Sell', [['tickets', 'Tickets'], ['discounts', 'Discounts'], ['access', 'Access'], ['promotion', 'Promotion'], ['orders', 'Orders']]],
  ['Run', [['attendees', 'Attendees'], ['checkin', 'Check-in'], ['badges', 'Badges'], ['messages', 'Messages'], ['questions', 'Questions']]],
  ['Review', [['feedback', 'Feedback'], ['reports', 'Reports'], ['credits', 'Credits'], ['activity', 'Activity']]],
];

function EventPage({ id }: { id: string }) {
  const { me } = useApp();
  const { query } = useLocation();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const tab = query.get('tab') || 'overview';
  // Site admins, and the admins of this event, manage it; other staff can look.
  const admin = !!d?.can_manage || isAdmin(me);
  useCrumbs([{ label: 'Events', to: '/events' }, { label: d?.event.title ?? 'Event' }]);
  const load = () => api<Detail>(`/api/events/${id}`).then(setD).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [id]);
  if (err) return <Page><LoadError message={err} retry={load} /></Page>;
  if (!d) return <Page><Skeleton className="h-10 w-80" /><div className="grid gap-4 sm:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div><Skeleton className="h-64" /></Page>;
  const e = d.event;
  const setStatus = (status: string) => patch(`/api/events/${id}`, { status }).then(load).then(() => ok(STATUS[status]!)).catch(fail);
  const go = (v: string) => setQuery({ tab: v === 'overview' ? null : v });
  // Reports carry attendees' personal data, so only the event's admins see them.
  const menu = WORKSPACE.map(([g, items]) => [g, items.filter(([k]) => k !== 'reports' || admin)] as [string, [string, string][]]);
  return (
    <Page>
      <PageHeader title={e.title}
        description={<span className="flex flex-wrap items-center gap-x-4 gap-y-1"><span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4" /> {e.starts_at ? dateTime(e.starts_at) : 'Date to be announced'}</span>
          <span className="inline-flex items-center gap-1.5"><MapPin className="size-4" /> {e.venue || MODE[e.mode]}</span></span>}
        actions={<>
          <StatusBadge s={e.status} />
          {e.status !== 'draft' && <Button variant="outline" onClick={() => navigator.clipboard.writeText(`${location.origin}/e/${id}`).then(() => ok('Event link copied'))}><Copy /> Public link</Button>}
          {admin && e.status === 'draft' && <Button onClick={() => setStatus('published')}>Open registrations</Button>}
          {admin && e.status === 'published' && <Button variant="outline" onClick={() => setStatus('closed')}>Close registrations</Button>}
          {admin && e.status === 'closed' && <Button variant="outline" onClick={() => setStatus('published')}>Reopen</Button>}
        </>} />
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <Select value={tab} onValueChange={go}><SelectTrigger aria-label="Section" className="w-full lg:hidden"><SelectValue /></SelectTrigger>
          <SelectContent>{menu.map(([g, items]) => <SelectGroup key={g}><SelectLabel>{g}</SelectLabel>{items.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectGroup>)}</SelectContent></Select>
        <nav aria-label="Event sections" className="hidden w-48 shrink-0 flex-col gap-3 lg:sticky lg:top-16 lg:flex">
          {menu.map(([g, items]) => (
            <div key={g} className="flex flex-col gap-0.5"><p className="px-2 pb-1 text-xs text-muted-foreground">{g}</p>
              {items.map(([k, l]) => <Button key={k} variant="ghost" size="sm" aria-current={tab === k ? 'page' : undefined} className={`justify-start ${tab === k ? 'bg-muted font-medium' : 'font-normal'}`} onClick={() => go(k)}>{l}</Button>)}</div>
          ))}
        </nav>
        <div className="min-w-0 flex-1">
          {tab === 'overview' && <EventOverview key={d.registrations.length} id={id} go={go} />}
          {tab === 'orders' && <EventOrders event={e} admin={admin} onChanged={load} />}
          {tab === 'attendees' && <EventAttendees event={e} tickets={d.tickets} registrations={d.registrations} admin={admin} onChanged={load} />}
          {tab === 'checkin' && <CheckIn id={id} onChanged={load} />}
          {tab === 'tickets' && <Tickets key={d.tickets.map(t => t.id).join()} d={d} admin={admin} onSaved={load} />}
          {tab === 'discounts' && <EventDiscounts id={id} admin={admin} />}
          {tab === 'questions' && <EventQuestions id={id} admin={admin} onRefund={load} />}
          {tab === 'access' && <EventAccess event={e} admin={admin} />}
          {tab === 'details' && <Details key={e.id + e.status} e={e} admin={admin} onSaved={load} />}
          {tab === 'activity' && <EventActivity key={String(d.registrations.length) + e.status} id={id} />}
          {tab === 'agenda' && <EventAgenda e={e} admin={admin} onChanged={load} />}
          {tab === 'people' && <EventPeople e={e} admin={admin} onChanged={load} />}
          {tab === 'proposals' && <EventProposals e={e} admin={admin} onChanged={load} />}
          {tab === 'feedback' && <EventFeedback e={e} admin={admin} onChanged={load} />}
          {tab === 'badges' && <EventBadges e={e} admin={admin} onChanged={load} tickets={d.tickets} />}
          {tab === 'messages' && <EventMessages e={e} admin={admin} tickets={d.tickets} />}
          {tab === 'appearance' && <EventAppearance key={e.id + e.page_tabs} e={e} admin={admin} onSaved={load} />}
          {tab === 'promotion' && <EventPromotion e={e} admin={admin} />}
          {tab === 'preview' && <EventPreview e={e} />}
          {tab === 'team' && <EventTeam e={e} onSaved={load} />}
          {tab === 'reports' && admin && <EventReports id={id} go={go} />}
          {tab === 'credits' && <EventCredits key={e.credit_label + e.credit_rule + e.credit_rate} e={e} admin={admin} onSaved={load} />}
        </div>
      </div>
    </Page>
  );
}

function CheckIn({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [code, setCode] = useState('');
  const [last, setLast] = useState<{ name?: string; organization?: string; already?: boolean; error?: string } | null>(null);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    try { const r = await post(`/api/events/${id}/checkin`, { code }); setLast({ ...r.registration, already: r.already }); setCode(''); onChanged(); }
    catch (err) { setLast({ error: (err as Error).message }); }
  };
  return (
    <Card className="max-w-lg">
      <CardHeader><CardTitle>Check people in</CardTitle><CardDescription>Type the code on their ticket, or use a barcode scanner that types into this box.</CardDescription></CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form onSubmit={go} className="flex gap-2">
          <Input autoFocus aria-label="Ticket code" value={code} maxLength={12} autoComplete="off" placeholder="For example K7M2Q9XA" className="font-mono uppercase" onChange={e => setCode(e.target.value.toUpperCase())} />
          <Button type="submit">Check in</Button>
        </form>
        {last && <Alert variant={last.error ? 'destructive' : 'default'} role="status">
          <AlertTitle>{last.error ? 'Not checked in' : last.already ? `${last.name} was already checked in` : `${last.name} is checked in`}</AlertTitle>
          <AlertDescription>{last.error ?? last.organization ?? ''}</AlertDescription></Alert>}
      </CardContent>
    </Card>
  );
}

function Tickets({ d, admin, onSaved }: { d: Detail; admin: boolean; onSaved: () => void }) {
  type Row = { id?: string; name: string; price_rupees: string; capacity: string; active: boolean; taken: number; kind: string; category: string; description: string; sale_starts: string; sale_ends: string; paused: boolean };
  const [list, setList] = useState<Row[]>(() => d.tickets.map(t => ({ id: t.id, name: t.name, price_rupees: String(t.price / 100), capacity: t.capacity == null ? '' : String(t.capacity), active: !!t.active, taken: t.taken,
    kind: t.kind || 'standard', category: t.category || '', description: t.description || '', sale_starts: t.sale_starts || '', sale_ends: t.sale_ends || '', paused: !!t.paused })));
  const set = (i: number, p: Partial<Row>) => setList(list.map((t, j) => j === i ? { ...t, ...p } : t));
  const paid = list.some(t => Number(t.price_rupees) > 0 || t.kind === 'donation');
  const save = () => put(`/api/events/${d.event.id}/tickets`, { tickets: list.map(t => ({ ...t, price_rupees: Number(t.price_rupees) || 0, capacity: t.capacity === '' ? null : Number(t.capacity), sale_starts: t.sale_starts || null, sale_ends: t.sale_ends || null })) })
    .then(onSaved).then(() => ok('Tickets saved')).catch(fail);
  return (
    <div className="flex flex-col gap-4">
      {paid && d.event.event_type !== 'ticketing' && <Alert><AlertTitle>Paid tickets need the Ticketing event type</AlertTitle><AlertDescription>Set the event type to Ticketing under Details, or make every ticket free.</AlertDescription></Alert>}
      {paid && !d.payments && <Alert><AlertTitle>Online payment is not set up</AlertTitle><AlertDescription>Paid tickets need the Razorpay keys, which the superadmin adds. Until then, people can take free tickets only.</AlertDescription></Alert>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {list.map((t, i) => {
          const cap = t.capacity === '' ? null : Number(t.capacity);
          return (
            <Card key={t.id ?? i}>
              <CardHeader><Field><FieldLabel htmlFor={`tk-${i}`} className="sr-only">Ticket name</FieldLabel><Input id={`tk-${i}`} value={t.name} maxLength={80} disabled={!admin} onChange={e => set(i, { name: e.target.value })} className="font-medium" /></Field></CardHeader>
              <CardContent className="flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-3">
                  <Field><FieldLabel htmlFor={`tkind-${i}`}>Kind</FieldLabel>
                    <Select value={t.kind} disabled={!admin} onValueChange={kind => set(i, { kind })}><SelectTrigger id={`tkind-${i}`} className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="standard">Ticket</SelectItem><SelectItem value="donation">Donation</SelectItem></SelectContent></Select></Field>
                  <Field><FieldLabel htmlFor={`tcat-${i}`}>Category</FieldLabel><Input id={`tcat-${i}`} maxLength={60} placeholder="For example, Students" disabled={!admin} value={t.category} onChange={e => set(i, { category: e.target.value })} /></Field>
                </div>
                <Field><FieldLabel htmlFor={`tdesc-${i}`}>Description</FieldLabel><Input id={`tdesc-${i}`} maxLength={300} disabled={!admin} value={t.description} onChange={e => set(i, { description: e.target.value })} /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field><FieldLabel htmlFor={`tp-${i}`}>{t.kind === 'donation' ? 'Smallest amount (₹)' : 'Price (₹)'}</FieldLabel><Input id={`tp-${i}`} type="number" min={0} step={1} disabled={!admin} value={t.price_rupees} onChange={e => set(i, { price_rupees: e.target.value })} /></Field>
                  <Field><FieldLabel htmlFor={`tc-${i}`}>Seats</FieldLabel><Input id={`tc-${i}`} type="number" min={0} placeholder="No limit" disabled={!admin} value={t.capacity} onChange={e => set(i, { capacity: e.target.value })} /></Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field><FieldLabel htmlFor={`tss-${i}`}>Sale starts</FieldLabel><Input id={`tss-${i}`} type="datetime-local" disabled={!admin} value={t.sale_starts} onChange={e => set(i, { sale_starts: e.target.value })} /></Field>
                  <Field><FieldLabel htmlFor={`tse-${i}`}>Sale ends</FieldLabel><Input id={`tse-${i}`} type="datetime-local" disabled={!admin} min={t.sale_starts || undefined} value={t.sale_ends} onChange={e => set(i, { sale_ends: e.target.value })} /></Field>
                </div>
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-sm"><span className="text-muted-foreground">Taken</span><span className="tabular-nums">{num(t.taken)}{cap != null ? ` of ${num(cap)}` : ''}</span></div>
                  {cap != null && cap > 0 && <Progress value={Math.min(100, (t.taken / cap) * 100)} aria-label={`${t.name}: ${t.taken} of ${cap} seats taken`} />}
                </div>
              </CardContent>
              <CardFooter className="justify-between gap-2">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-2"><Switch id={`ta-${i}`} checked={t.active} disabled={!admin} onCheckedChange={active => set(i, { active })} /><FieldLabel htmlFor={`ta-${i}`}>Offered</FieldLabel></div>
                  {t.active && <div className="flex items-center gap-2"><Switch id={`tpz-${i}`} checked={t.paused} disabled={!admin} onCheckedChange={paused => set(i, { paused })} /><FieldLabel htmlFor={`tpz-${i}`}>Pause sale</FieldLabel></div>}
                </div>
                {admin && !t.taken && list.length > 1 && <Button variant="ghost" size="sm" onClick={() => setList(list.filter((_, j) => j !== i))}><Trash2 /> Remove</Button>}
              </CardFooter>
            </Card>
          );
        })}
      </div>
      {admin && <div className="flex gap-2">
        <Button variant="outline" onClick={() => setList([...list, { name: 'New ticket', price_rupees: '0', capacity: '', active: true, taken: 0, kind: 'standard', category: '', description: '', sale_starts: '', sale_ends: '', paused: false }])}><Plus /> Add ticket type</Button>
        <Button className="ms-auto" onClick={save}>Save tickets</Button>
      </div>}
    </div>
  );
}

function Details({ e, admin, onSaved }: { e: Ev; admin: boolean; onSaved: () => void }) {
  const [v, setV] = useState<Partial<Ev>>(e);
  const [confirm, confirmDialog] = useConfirm();
  const save = () => patch(`/api/events/${e.id}`, { ...editable(v), starts_at: v.starts_at ?? '', ends_at: v.ends_at ?? '' }).then(onSaved).then(() => ok('Saved')).catch(fail);
  const remove = async () => {
    if (!await confirm({ title: `Delete ${e.title}?`, description: 'Its tickets and registrations are deleted too. Events with paid registrations cannot be deleted.', action: 'Delete event', destructive: true })) return;
    try { await del(`/api/events/${e.id}`); ok('Event deleted'); navigate('/events'); } catch (err) { fail(err); }
  };
  return (
    <Card className="max-w-2xl">
      <CardHeader><CardTitle>Details</CardTitle><CardDescription>What the public event page shows.</CardDescription></CardHeader>
      <CardContent><EventFields v={v} set={p => setV({ ...v, ...p })} disabled={!admin} full /></CardContent>
      {admin && <CardFooter className="justify-between gap-2"><Button variant="ghost" className="text-destructive" onClick={remove}><Trash2 /> Delete event</Button><Button onClick={save}>Save</Button></CardFooter>}
      {confirmDialog}
    </Card>
  );
}
