import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ExternalLink, MapPin, Search, Ticket } from 'lucide-react';
import { api, ApiError, post } from '@/lib/api';
import { fail, ok, type Me } from '@/lib/app';
import { date, dateTime, money, num, plural, time } from '@/lib/format';
import { linkClick, refParam, useLocation } from '@/lib/router';
import { safeUrl } from '@/lib/sanitize';
import { useDebounced } from '@/hooks/use-debounced';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ISSUE } from '@/components/app/tickets';
import { DateTile } from '@/components/app/date-tile';
import { FacetFilter, ResetFilters } from '@/components/app/filters';
import { FormFill, type Question } from '@/components/app/form-fill';
import { MonthGrid, monthLabel, shiftMonth, todayIst, type DayEntry } from '@/components/app/month-grid';
import { loadPublicHome, PublicFrame, showSection, type PublicHome } from '@/components/app/public-frame';
import { PublicSchedule } from '@/components/app/event-schedule';
import { AttendeeDirectory, EventChat, JoinPrompt, ParticipantActions, ShareMenu, useParticipant } from '@/components/app/event-community';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AccessGate, EventLocked, EventActions, EventCheckout, MyEventOrders, type CheckoutEvent } from '@/components/app/event-checkout';

type Props = { page: 'home' | 'catalog' | 'form' | 'event' | 'support' | 'calendar'; me: Me | null; id?: string; catalogKey?: string };

export default function Public({ page, me, id, catalogKey }: Props) {
  if (page === 'catalog') return <Catalog key={catalogKey} catalogKey={catalogKey!} me={me} />;
  if (page === 'form') return <PublicForm key={id} id={id!} me={me} />;
  if (page === 'event') return <PublicEvent key={id} id={id!} me={me} />;
  if (page === 'support') return <Support me={me} />;
  if (page === 'calendar') return <PublicCalendar me={me} />;
  return <Home me={me} />;
}

const Loading = () => <div className="flex flex-col gap-3"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-4 w-full" /><Skeleton className="h-40 w-full" /></div>;
const Unavailable = ({ title, text }: { title: string; text: string }) => (
  <Empty className="border"><EmptyHeader><EmptyTitle>{title}</EmptyTitle><EmptyDescription>{text}</EmptyDescription></EmptyHeader></Empty>
);

// ---------------------------------------------------------------------------------------------- home

const CALL_LABEL: Record<string, string> = { campaigns: 'Challenge', programs: 'Program', forms: 'Survey' };

function Home({ me }: { me: Me | null }) {
  const [d, setD] = useState<PublicHome | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { loadPublicHome().then(setD).catch(e => setError(e.message)); }, []);
  return (
    <PublicFrame me={me}>
      <section className="max-w-3xl space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight text-balance md:text-4xl">Grants, industry use cases and open calls for startups</h1>
        <p className="text-lg text-muted-foreground">Search government schemes, read problem statements from industry, and apply to nasscom programs and challenges.</p>
      </section>
      {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : !d ? <Loading /> : <>
        {showSection(d, 'repositories') && d.repositories.length > 0 && <section className="grid gap-4 md:grid-cols-2">
          {d.repositories.map(r => (
            <Card key={r.key} className="relative transition-colors hover:bg-muted/40">
              <CardHeader><CardTitle><a href={`/r/${r.key}`} onClick={e => linkClick(e as any, `/r/${r.key}`)} className="after:absolute after:inset-0">{r.name}</a></CardTitle>
                <CardDescription className="line-clamp-2">{r.description}</CardDescription></CardHeader>
              <CardFooter className="text-sm text-muted-foreground tabular-nums">{plural(r.count, 'entry', 'entries')}</CardFooter>
            </Card>
          ))}
        </section>}
        {showSection(d, 'events') && d.events.length > 0 && <section id="events" className="flex scroll-mt-20 flex-col gap-3">
          <h2 className="text-lg font-semibold">Upcoming events</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{d.events.map(ev => (
            <Card key={ev.id} className="relative gap-3 overflow-hidden pt-0 transition-colors hover:bg-muted/40">
              {ev.banner_url ? <img src={ev.banner_url} alt="" className="aspect-[3/1] w-full border-b object-cover" referrerPolicy="no-referrer" /> : <div className="aspect-[3/1] w-full border-b bg-muted" />}
              <CardHeader><CardDescription>{[ev.category, MODE[ev.mode]].filter(Boolean).join(', ')}</CardDescription>
                <CardTitle><a href={`/e/${ev.id}`} onClick={x => linkClick(x as any, `/e/${ev.id}`)} className="after:absolute after:inset-0">{ev.title}</a></CardTitle></CardHeader>
              <CardFooter className="flex-col items-start gap-1 text-sm text-muted-foreground">
                <span className="flex items-center gap-1.5"><CalendarDays className="size-4" /> {ev.starts_at ? `${dateTime(ev.starts_at)} (${zoneName(ev.timezone, ev.starts_at)})` : 'Date to be announced'}</span>
                {ev.venue && <span className="flex min-w-0 items-center gap-1.5"><MapPin className="size-4 shrink-0" /> <span className="truncate">{ev.venue}</span></span>}
              </CardFooter>
            </Card>
          ))}</div>
        </section>}
        {showSection(d, 'calls') && <section id="calls" className="flex scroll-mt-20 flex-col gap-3">
          <h2 className="text-lg font-semibold">Open calls</h2>
          {!d.calls.length ? <p className="text-sm text-muted-foreground">No open calls right now. Check back soon.</p> : (
            <ItemGroup className="gap-2">{d.calls.map(c => (
              <Item key={c.key} variant="outline" asChild><a href={`/apply/${c.key}`} onClick={e => linkClick(e as any, `/apply/${c.key}`)}>
                <ItemContent><ItemTitle>{c.name}</ItemTitle>{c.description && <ItemDescription>{c.description}</ItemDescription>}</ItemContent>
                <ItemActions><Badge variant="outline" className="font-normal">{CALL_LABEL[c.section] ?? 'Program'}</Badge><span className="text-sm font-medium text-primary">Apply</span></ItemActions>
              </a></Item>
            ))}</ItemGroup>
          )}
        </section>}
      </>}
    </PublicFrame>
  );
}

// ---------------------------------------------------------------------------------------------- catalogue

type CatField = { key: string; label: string; type: string; options?: { choices?: string[] } };
type Catalog = { name: string; description: string; titleLabel: string; fields: CatField[]; items: { id: number; title: string; status: string; updated_at: number; data: Record<string, unknown> }[] };
const show = (f: CatField, v: unknown) => v == null || v === '' || (Array.isArray(v) && !v.length) ? null
  : Array.isArray(v) ? v.join(', ') : f.type === 'date' ? date(String(v)) : f.type === 'checkbox' ? (v ? 'Yes' : 'No') : f.type === 'number' ? num(Number(v)) : String(v);

/** Grows the visible slice as the reader nears the end: endless scroll over a list already in memory. */
function useReveal(total: number, step = 40) {
  const [n, setN] = useState(step);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { setN(step); }, [total, step]);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) setN(x => Math.min(total, x + step)); }, { rootMargin: '600px' });
    io.observe(el); return () => io.disconnect();
  }, [total, step]);
  return { shown: n, sentinel: <div ref={ref} aria-hidden="true" /> };
}

function Catalog({ catalogKey, me }: { catalogKey: string; me: Me | null }) {
  const [d, setD] = useState<Catalog | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState<Record<string, string | null>>({});
  const dq = useDebounced(q, 150);
  useEffect(() => { api<Catalog>(`/api/public/r/${catalogKey}`).then(setD).catch(e => setError(e.message)); }, [catalogKey]);
  useEffect(() => { if (d) document.title = `${d.name} - onenasscom`; }, [d]);

  const facets = (d?.fields ?? []).filter(f => (f.type === 'select' || f.type === 'multiselect') && f.options?.choices?.length).slice(0, 4);
  const chips = (d?.fields ?? []).filter(f => f.type === 'select' || f.type === 'multiselect' || f.type === 'date').slice(0, 3);
  const rows = useMemo(() => {
    if (!d) return [];
    const words = dq.toLowerCase().split(/\s+/).filter(Boolean);
    return d.items.filter(i => {
      for (const [k, v] of Object.entries(filters)) {
        if (!v) continue;
        const x = k === '_status' ? i.status : i.data[k];
        if (Array.isArray(x) ? !x.includes(v) : x !== v) return false;
      }
      if (!words.length) return true;
      const hay = `${i.title} ${Object.values(i.data).flat().join(' ')}`.toLowerCase();
      return words.every(w => hay.includes(w));
    });
  }, [d, dq, filters]);
  const { shown, sentinel } = useReveal(rows.length);
  const statuses = d ? [...new Set(d.items.map(i => i.status))] : [];
  const count = (k: string, v: string) => (d?.items ?? []).filter(i => { const x = k === '_status' ? i.status : i.data[k]; return Array.isArray(x) ? x.includes(v) : x === v; }).length;

  return (
    <PublicFrame me={me}>
      {error ? <Unavailable title="Not found" text="This page is not published." /> : !d ? <Loading /> : <>
        <section className="max-w-3xl space-y-2"><h1 className="text-3xl font-semibold tracking-tight">{d.name}</h1>{d.description && <p className="text-muted-foreground">{d.description}</p>}</section>
        {d.items.length > 0 && <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <InputGroup className="h-9 w-full md:w-80">
              <InputGroupAddon><Search /></InputGroupAddon>
              <InputGroupInput type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${plural(d.items.length, 'entry', 'entries')}`} aria-label="Search" />
            </InputGroup>
            {statuses.length > 1 && <FacetFilter title="Status" value={filters._status ?? null} onChange={v => setFilters({ ...filters, _status: v })} options={statuses.map(s => ({ value: s, label: s, count: count('_status', s) }))} />}
            {facets.map(f => <FacetFilter key={f.key} title={f.label} value={filters[f.key] ?? null} onChange={v => setFilters({ ...filters, [f.key]: v })}
              options={f.options!.choices!.map(c => ({ value: c, label: c, count: count(f.key, c) }))} />)}
            <ResetFilters show={Object.values(filters).some(Boolean)} onClick={() => setFilters({})} />
          </div>
          <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">{rows.length === d.items.length ? plural(rows.length, 'entry', 'entries') : `${num(rows.length)} of ${plural(d.items.length, 'entry', 'entries')}`}</p>
        </div>}
        {!rows.length ? <Unavailable title={d.items.length ? 'Nothing matches' : 'Nothing published yet'} text={d.items.length ? 'Try fewer words or clear a filter.' : 'Entries appear here once they are published.'} /> : (
          <Accordion type="multiple" className="rounded-lg border">
            {rows.slice(0, shown).map(i => (
              <AccordionItem key={i.id} value={String(i.id)} className="px-4">
                <AccordionTrigger className="items-start gap-4 hover:no-underline">
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="font-medium">{i.title}</span>
                    <span className="flex flex-wrap gap-1.5">{chips.map(f => { const v = show(f, i.data[f.key]); return v && <Badge key={f.key} variant="outline" className="max-w-full font-normal" title={f.label}><span className="truncate">{v}</span></Badge>; })}</span>
                  </span>
                  <Badge variant="secondary" className="shrink-0 font-normal">{i.status}</Badge>
                </AccordionTrigger>
                <AccordionContent>
                  <dl className="grid gap-4 sm:grid-cols-2">
                    {d.fields.map(f => {
                      const v = show(f, i.data[f.key]); if (!v) return null;
                      const href = f.type === 'url' ? safeUrl(i.data[f.key]) : undefined;
                      return <div key={f.key} className={f.type === 'longtext' ? 'sm:col-span-2' : ''}><dt className="text-xs text-muted-foreground">{f.label}</dt>
                        <dd className="text-sm whitespace-pre-line">{href ? <a className="inline-flex items-center gap-1 text-primary hover:underline" href={href} target="_blank" rel="noopener noreferrer nofollow">{v} <ExternalLink className="size-3" /></a> : v}</dd></div>;
                    })}
                    <div><dt className="text-xs text-muted-foreground">Last updated</dt><dd className="text-sm">{date(i.updated_at)}</dd></div>
                  </dl>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        )}
        {sentinel}
      </>}
    </PublicFrame>
  );
}

// ---------------------------------------------------------------------------------------------- form

type PublicFormData = { id: string; title: string; type: string; description: string; questions: Question[]; settings: { login_required: boolean; one_response: boolean; closes_at: string | null }; closed: string; preview: boolean; submitted: number | null };

/** The public support form (FR-GEN-06): anyone can reach the team, signed in or not. */
// ---------------------------------------------------------------------------------------------- public calendar

type PubCal = { month: string; org_name: string; working_days: number[]; holidays: { on_date: string; name: string; kind: string }[]; events: { id: string; title: string; on_date: string; time: string }[] };

function PublicCalendar({ me }: { me: Me | null }) {
  const [month, setMonth] = useState(todayIst().slice(0, 7));
  const [d, setD] = useState<PubCal | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { document.title = 'Calendar - onenasscom'; }, []);
  useEffect(() => { setD(null); api<PubCal>(`/api/public/calendar?month=${month}`).then(r => { setD(r); setErr(null); }).catch(e => setErr(e instanceof ApiError && e.status === 404 ? 'The calendar is not public.' : e.message)); }, [month]);
  const entries = useMemo(() => {
    const out: Record<string, DayEntry[]> = {};
    const add = (day: string, e: DayEntry) => (out[day] ??= []).push(e);
    d?.holidays.forEach((h, i) => add(h.on_date, { key: 'h' + i, muted: h.kind === 'holiday', label: <span className="font-medium">{h.name}{h.kind === 'optional' ? ' (optional)' : ''}</span> }));
    d?.events.forEach(e => add(e.on_date, { key: e.id, label: <a className="hover:underline" href={`/e/${e.id}`} onClick={ev => linkClick(ev, `/e/${e.id}`)}>{e.time} {e.title}</a> }));
    return out;
  }, [d]);
  return (
    <PublicFrame me={me}>
      <div className="flex flex-col gap-1"><h1 className="text-2xl font-semibold tracking-tight">Calendar</h1>
        <p className="text-muted-foreground">Working days, holidays and public events{d ? ` at ${d.org_name}` : ''}.</p></div>
      {err ? <Empty className="border"><EmptyHeader><EmptyTitle>Calendar not available</EmptyTitle><EmptyDescription>{err}</EmptyDescription></EmptyHeader></Empty> : <>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setMonth(shiftMonth(month, -1))}>Previous</Button>
          <Button variant="outline" size="sm" onClick={() => setMonth(todayIst().slice(0, 7))}>This month</Button>
          <Button variant="outline" size="sm" onClick={() => setMonth(shiftMonth(month, 1))}>Next</Button>
          <h2 className="ms-2 text-base font-semibold">{monthLabel(month)}</h2>
        </div>
        {!d ? <Skeleton className="h-[32rem]" /> : <MonthGrid month={month} workingDays={d.working_days} entries={entries} />}
      </>}
    </PublicFrame>
  );
}

function Support({ me }: { me: Me | null }) {
  const [v, setV] = useState({ name: me?.name ?? '', email: me?.email ?? '', issue_type: 'other', subject: '', body: '', website: '' });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [mail, setMail] = useState('');
  useEffect(() => { document.title = 'Support - onenasscom'; loadPublicHome().then(h => setMail(h.site?.support_email ?? '')).catch(() => {}); }, []);
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await post('/api/public/support', v); setSent(true); } catch (err) { fail(err); }
    setBusy(false);
  };
  return (
    <PublicFrame me={me} narrow>
      <div className="flex flex-col gap-1"><h1 className="text-2xl font-semibold tracking-tight">Support</h1>
        <p className="text-muted-foreground">Report a problem, raise a grievance or ask the nasscom team a question. The team replies by email.{mail ? <> You can also write to <a className="text-primary underline-offset-4 hover:underline" href={`mailto:${mail}`}>{mail}</a>.</> : null}</p></div>
      {sent ? (
        <Alert><AlertTitle>Your request is with the team</AlertTitle><AlertDescription>
          A reply will come to {v.email}.{me ? ' You can also follow your requests from the portal.' : ''}
          <Button variant="outline" size="sm" className="mt-2" onClick={() => { setSent(false); setV({ ...v, subject: '', body: '' }); }}>Send another request</Button>
        </AlertDescription></Alert>
      ) : (
        <form onSubmit={send} className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field><FieldLabel htmlFor="sp-n">Your name</FieldLabel><Input id="sp-n" required autoComplete="name" maxLength={120} value={v.name} onChange={e => setV({ ...v, name: e.target.value })} /></Field>
            <Field><FieldLabel htmlFor="sp-e">Email</FieldLabel><Input id="sp-e" required type="email" autoComplete="email" maxLength={200} value={v.email} onChange={e => setV({ ...v, email: e.target.value })} /></Field>
          </div>
          <Field><FieldLabel htmlFor="sp-i">What is it about?</FieldLabel>
            <Select value={v.issue_type} onValueChange={issue_type => setV({ ...v, issue_type })}><SelectTrigger id="sp-i" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(ISSUE).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
          <Field><FieldLabel htmlFor="sp-s">Subject</FieldLabel><Input id="sp-s" required maxLength={200} value={v.subject} onChange={e => setV({ ...v, subject: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="sp-b">Describe the issue</FieldLabel><Textarea id="sp-b" required rows={6} maxLength={5000} value={v.body} onChange={e => setV({ ...v, body: e.target.value })} /></Field>
          <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
            <label htmlFor="sp-w">Leave this empty</label><input id="sp-w" tabIndex={-1} autoComplete="off" value={v.website} onChange={e => setV({ ...v, website: e.target.value })} />
          </div>
          <Button type="submit" className="self-start" disabled={busy || !v.name.trim() || !v.email.trim() || !v.subject.trim() || !v.body.trim()}>{busy && <Spinner />} Send request</Button>
        </form>
      )}
    </PublicFrame>
  );
}

function PublicForm({ id, me }: { id: string; me: Me | null }) {
  const [f, setF] = useState<PublicFormData | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<PublicFormData>(`/api/public/form/${id}${refParam()}`).then(setF).catch(e => setError(e.message)); }, [id]);
  useEffect(() => { if (f) document.title = `${f.title} - onenasscom`; }, [f]);
  const submit = async (answers: Record<string, unknown>) => {
    setBusy(true);
    try { setDone((await post(`/api/public/form/${id}/submit`, { answers })).confirmation); }
    catch (e) { if ((e as ApiError).status === 401) location.assign(`/login?next=/f/${id}`); else fail(e); }
    setBusy(false);
  };
  let body;
  if (error) body = <Unavailable title="Form not available" text={error} />;
  else if (!f) body = <Loading />;
  else if (done) body = <Card><CardHeader><CardTitle>{f.title}</CardTitle><CardDescription className="whitespace-pre-line">{done}</CardDescription></CardHeader></Card>;
  else if (f.closed && !f.preview) body = <Unavailable title={f.title} text={f.closed} />;
  else if (f.submitted && f.settings.one_response) body = <Unavailable title={f.title} text={`You responded on ${date(f.submitted)}. Thank you.`} />;
  else body = <>
    {f.preview && <Alert><AlertTitle>Preview</AlertTitle><AlertDescription>This form is a draft, so it does not accept responses yet.</AlertDescription></Alert>}
    <header className="space-y-2"><h1 className="text-2xl font-semibold tracking-tight">{f.title}</h1>
      {f.description && <p className="whitespace-pre-line text-muted-foreground">{f.description}</p>}
      {f.settings.closes_at && <p className="text-sm text-muted-foreground">Closes after {date(f.settings.closes_at)}.</p>}</header>
    {f.settings.login_required && !me ? (
      <Card><CardHeader><CardTitle>Sign in to continue</CardTitle><CardDescription>It takes a minute, and lets you see what you submitted later.</CardDescription></CardHeader>
        <CardFooter><Button asChild><a href={`/login?next=/f/${id}`}>Sign in</a></Button></CardFooter></Card>
    ) : <Card><CardContent><FormFill questions={f.questions} onSubmit={submit} busy={busy} disabled={f.preview} draftKey={`form:${id}`} /></CardContent></Card>}
  </>;
  return <PublicFrame me={me} narrow>{body}</PublicFrame>;
}

// ---------------------------------------------------------------------------------------------- event

const MODE: Record<string, string> = { in_person: 'In person', online: 'Online', hybrid: 'Hybrid' };
type PublicEventData = CheckoutEvent & { starts_at: string | null; ends_at: string | null; description: string; timezone: string; address_hidden: boolean; category: string; subcategory: string;
  banner_url: string; agenda: string; speakers: string; details: string; organiser: { name: string; email: string; phone: string } | null; registration: string; external_url: string;
  visibility: string; videos: string[]; seo: { title: string; description: string; keywords: string };
  theme: 'default' | 'minimal' | 'split'; header_url: string; footer_url: string; custom_css: string; speakers_on: boolean; tabs: string[]; landing_tab: string;
  pages: { key: string; title: string; body: string }[]; chat_on: boolean; directory_on: boolean; credit_label: string; team: boolean;
  /** Set when the event's privacy level keeps this visitor out; then only id, title, need and access are present. */
  locked?: boolean; need?: 'signin' | 'invite' | 'password' };
const TAB_LABEL: Record<string, string> = { about: 'About', schedule: 'Schedule', speakers: 'Speakers', sponsors: 'Sponsors', people: 'People', chat: 'Chat' };
/** Event times are wall-clock times in the event's own zone; this names the zone (IST, GMT+4 and so on). */
const zoneName = (tz: string, iso: string | null) => { try { return new Intl.DateTimeFormat('en-IN', { timeZone: tz, timeZoneName: 'short' }).formatToParts(iso ? new Date(iso) : new Date()).find(p => p.type === 'timeZoneName')?.value ?? tz; } catch { return tz; } };
const Block = ({ title, text }: { title: string; text: string }) => text ? <section className="space-y-1.5"><h2 className="text-base font-semibold">{title}</h2><p className="whitespace-pre-line">{text}</p></section> : null;

function PublicEvent({ id, me }: { id: string; me: Me | null }) {
  const { query } = useLocation();
  const [e, setE] = useState<PublicEventData | null>(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState('');
  // The affiliate code counts one visit, on the first load only.
  const first = useRef(true);
  const load = () => {
    const ref = first.current ? query.get('ref') : null;
    first.current = false;
    return api<PublicEventData>(`/api/public/event/${id}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`).then(setE).catch(x => setError(x.message));
  };
  useEffect(() => { load(); }, [id]);
  const [participant, reloadParticipant] = useParticipant(id, me, version);
  useEffect(() => {
    if (!e) return;
    if (e.locked) { document.title = `${e.title} - onenasscom`; return; }
    document.title = `${e.seo.title || e.title} - onenasscom`;
    let m = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!m) { m = document.createElement('meta'); m.name = 'description'; document.head.append(m); }
    m.content = e.seo.description || e.description.slice(0, 160);
    // Links to #schedule or #proposals open the Schedule tab; otherwise the organisers' landing tab.
    if (!tab) setTab(/^#(schedule|proposals)$/.test(location.hash) && e.tabs.includes('schedule') ? 'schedule' : e.landing_tab);
  }, [e]);
  const ordered = () => { setVersion(v => v + 1); load(); };
  const changed = () => { setVersion(v => v + 1); load(); reloadParticipant(); };

  let body;
  if (error) body = <Unavailable title="Event not available" text={error} />;
  else if (!e) body = <Loading />;
  else if (e.locked) body = <EventLocked e={e} me={me} onChanged={() => { load(); reloadParticipant(); }} />;
  else {
    const attending = !!participant?.attending;
    const pageOf = new Map(e.pages.map(p => [p.key, p]));
    const label = (k: string) => TAB_LABEL[k] ?? pageOf.get(k)?.title ?? k;
    const about = <>
      {e.description && <p className="whitespace-pre-line">{e.description}</p>}
      <Block title="Agenda" text={e.agenda} />
      <Block title="Speakers and mentors" text={e.speakers} />
      <Block title="Additional details" text={e.details} />
      {e.videos.length > 0 && <section className="space-y-1.5"><h2 className="text-base font-semibold">Videos</h2>
        <ul className="flex flex-col gap-1">{e.videos.map((v, i) => <li key={v}><a className="inline-flex items-center gap-1.5 text-primary underline-offset-4 hover:underline" href={v} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" /> Video {i + 1}</a></li>)}</ul></section>}
      {e.organiser && <section className="space-y-1.5"><h2 className="text-base font-semibold">Contact the organiser</h2>
        <p className="flex flex-wrap gap-x-4 gap-y-1">{e.organiser.name && <span>{e.organiser.name}</span>}
          {e.organiser.email && <a className="text-primary underline-offset-4 hover:underline" href={`mailto:${e.organiser.email}`}>{e.organiser.email}</a>}
          {e.organiser.phone && <a className="text-primary underline-offset-4 hover:underline" href={`tel:${e.organiser.phone.replace(/[^\d+]/g, '')}`}>{e.organiser.phone}</a>}</p></section>}
    </>;
    const content = (k: string) => k === 'about' ? about
      : k === 'schedule' || k === 'speakers' || k === 'sponsors' ? <PublicSchedule eventId={id} me={me} section={k} />
      : k === 'people' ? <AttendeeDirectory eventId={id} me={me} attending={attending || e.team} />
      : k === 'chat' ? <EventChat eventId={id} me={me} attending={attending || e.team} />
      : pageOf.has(k) ? <section className="space-y-1.5"><h2 className="text-base font-semibold">{pageOf.get(k)!.title}</h2><p className="whitespace-pre-line">{pageOf.get(k)!.body}</p></section> : null;
    const split = e.theme === 'split' && !!e.banner_url, minimal = e.theme === 'minimal';
    const title = (
      <header className="flex gap-4">
        {!minimal && <DateTile iso={e.starts_at} />}
        <div className="min-w-0 space-y-1.5">
          {e.category && <p className="text-sm text-muted-foreground">{[e.category, e.subcategory].filter(Boolean).join(', ')}</p>}
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">{e.title}{e.sold_out && <Badge variant="outline" className="font-normal">Sold out</Badge>}{e.ended && <Badge variant="outline" className="font-normal">Ended</Badge>}</h1>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><CalendarDays className="size-4" /> {e.starts_at ? dateTime(e.starts_at) : 'Date to be announced'}{e.ends_at ? ` to ${e.starts_at?.slice(0, 10) === e.ends_at.slice(0, 10) ? time(e.ends_at) : dateTime(e.ends_at)}` : ''}{e.starts_at ? ` (${zoneName(e.timezone, e.starts_at)})` : ''}</p>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><MapPin className="size-4" /> {e.venue || (e.address_hidden ? `${MODE[e.mode]}, venue shared with registered attendees` : MODE[e.mode])}</p>
          {e.credit_label && <p className="text-sm text-muted-foreground">Attendance earns {e.credit_label}</p>}
        </div>
      </header>
    );
    const banner = e.banner_url && !minimal && <img src={e.banner_url} alt="" className={`w-full rounded-lg border object-cover ${split ? 'aspect-[4/3]' : 'aspect-[3/1]'}`} referrerPolicy="no-referrer" onError={x => (x.currentTarget.style.display = 'none')} />;
    body = <div data-event-page data-theme={e.theme} className="flex flex-col gap-8">
      {e.custom_css && <style>{`[data-event-page]{${e.custom_css}}`}</style>}
      {e.header_url && <img src={e.header_url} alt="" className="max-h-40 w-full rounded-lg object-contain" onError={x => (x.currentTarget.style.display = 'none')} />}
      {query.get('payment') === 'pending' && <Alert><AlertTitle>Payment not confirmed yet</AlertTitle><AlertDescription>If money left your account, your ticket shows here within a few minutes.</AlertDescription></Alert>}
      {query.get('payment') === 'ok' && <Alert><AlertTitle>Payment received</AlertTitle><AlertDescription>Your tickets are below.</AlertDescription></Alert>}
      {split ? <div className="grid items-center gap-6 md:grid-cols-2">{title}{banner}</div> : <>{banner}{title}</>}
      <div className="flex flex-wrap items-start gap-2">
        <ShareMenu title={e.title} url={`${location.origin}/e/${id}`} />
        <EventActions e={e} me={me} />
      </div>
      {participant && <ParticipantActions eventId={id} data={participant} onChanged={changed} />}
      {e.tabs.length > 1 ? <Tabs value={tab || e.landing_tab} onValueChange={setTab} className="gap-6">
        <TabsList className={`max-w-full justify-start overflow-x-auto ${minimal ? 'bg-transparent p-0' : ''}`}>{e.tabs.map(k => <TabsTrigger key={k} value={k}>{label(k)}</TabsTrigger>)}</TabsList>
        {e.tabs.map(k => <TabsContent key={k} value={k} className="flex flex-col gap-8">{content(k)}</TabsContent>)}
      </Tabs> : about}
      {!me && <JoinPrompt eventId={id} community={e.chat_on || e.directory_on} />}
      <MyEventOrders eventId={id} me={me} version={version} />
      {e.registration === 'external' ? (!e.open ? <Unavailable title="Registrations are closed" text="This event is not taking registrations." />
        : <Card><CardHeader><CardTitle>Register</CardTitle><CardDescription>This event takes registrations on the organiser's own site.</CardDescription></CardHeader>
          <CardFooter><Button asChild><a href={e.external_url} target="_blank" rel="noopener noreferrer">Register on the organiser's site</a></Button></CardFooter></Card>)
      : !e.open ? <Unavailable title="Registrations are closed" text="This event is not taking registrations." />
      : e.access !== 'open' && e.access !== 'invited' ? <AccessGate e={e} me={me} onChanged={load} />
      : e.sold_out ? <Unavailable title="Sold out" text="Every ticket has gone. Ask the organiser about the waitlist or cancellations." />
      : <EventCheckout key={version} e={e} me={me} onOrdered={ordered} />}
      {e.footer_url && <img src={e.footer_url} alt="" className="max-h-40 w-full rounded-lg object-contain" onError={x => (x.currentTarget.style.display = 'none')} />}
    </div>;
  }
  return <PublicFrame me={me} narrow={e?.theme !== 'split'}>{body}</PublicFrame>;
}
