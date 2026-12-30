// Setup (SRS 9, 9.6): the hub grouped by lifecycle stage, site settings, the holiday calendar and site usage.
import { useEffect, useMemo, useState } from 'react';
import {
  Building2, CalendarDays, ChartColumn, ClipboardList, Copy, FileText, Gauge, GraduationCap, Handshake, KeyRound, Layers, Mail, Megaphone,
  MoreHorizontal, Pencil, Pin, Plus, Rocket, ScrollText, Search, Settings, Star, Trash2, Trophy, Users, UsersRound, Wallet, Globe, Code, ShieldCheck, PanelsTopLeft,
} from 'lucide-react';
import { SetupDevelopers, SetupDomains, SetupPrivacy, SetupPublicSite } from './setup-platform';
import { api, del, patch, post, put } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { ago, date, dateTime, fileSize, num, plural, ROLE_LABEL } from '@/lib/format';
import { linkClick, setQuery, useLocation } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { MonthGrid, monthLabel, shiftMonth, todayIst, type DayEntry } from '@/components/app/month-grid';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, NotFound, useConfirm, NoAccess } from '@/components/app/states';
import { ZONES } from '@/pages/events';

export default function Setup({ path }: { path: string }) {
  const { me } = useApp();
  if (!isAdmin(me)) return <NoAccess what="Setup" />;
  if (path === '/setup') return <Hub />;
  if (path === '/setup/site') return <Site />;
  if (path === '/setup/calendar') return <CalendarPage />;
  if (path === '/setup/usage') return <Usage />;
  if (path === '/setup/domains') return <SetupDomains />;
  if (path === '/setup/public-site') return <SetupPublicSite />;
  if (path === '/setup/developers') return <SetupDevelopers />;
  if (path === '/setup/privacy') return <SetupPrivacy />;
  return <NotFound />;
}

const go = (to: string) => (e: React.MouseEvent) => linkClick(e, to);

// ---------------------------------------------------------------------------------------------- hub

type Counts = Record<string, number | null>;
type CardDef = { key: string; title: string; hint: string; icon: typeof Users; stat: (c: Counts) => string; links: [string, string][] };
const n = (v: number | null | undefined, one: string, many?: string) => v == null ? 'Not available' : plural(v, one, many);

const GROUPS: { title: string; cards: CardDef[] }[] = [
  { title: 'People and access', cards: [
    { key: 'users', title: 'Users', hint: 'Accounts, roles and access levels. Staff are admins; everyone else is a user.', icon: Users, stat: c => `${n(c.users, 'account')}, ${num(c.staff)} staff`, links: [['Manage access', '/admin/access']] },
    { key: 'groups', title: 'Groups', hint: 'Membership sets used for access and announcements.', icon: UsersRound, stat: c => n(c.groups, 'group'), links: [['View all', '/groups']] },
    { key: 'directory', title: 'Directory', hint: 'Organizations and people, with duplicates to review and merge.', icon: Building2, stat: c => `${n(c.organizations, 'organization')}, ${n(c.people, 'person', 'people')}`, links: [['Organizations', '/organizations'], ['Duplicates', '/admin/duplicates']] },
  ] },
  { title: 'Programmes and delivery', cards: [
    { key: 'programs', title: 'Programs', hint: 'Program records, leads and the trackers inside each.', icon: Layers, stat: c => n(c.programs, 'program'), links: [['View all', '/programs']] },
    { key: 'pipelines', title: 'Campaigns', hint: 'Application pipelines: rounds, evaluation and promotion.', icon: Trophy, stat: c => n(c.pipelines, 'campaign'), links: [['View all', '/campaigns']] },
    { key: 'cohorts', title: 'Startup cohorts', hint: 'Startup pipelines with milestones, fundings and mentoring.', icon: Rocket, stat: c => n(c.cohorts, 'cohort'), links: [['View all', '/startups']] },
    { key: 'events', title: 'Events', hint: 'Tickets, registrations, approvals and check-in.', icon: CalendarDays, stat: c => `${n(c.events, 'published event')}`, links: [['View all', '/events']] },
    { key: 'learning', title: 'Learning', hint: 'Sessions, courses and the reference library.', icon: GraduationCap, stat: c => `${n(c.sessions, 'upcoming session')}, ${n(c.courses, 'published course')}`, links: [['Open', '/learning']] },
    { key: 'funding', title: 'Funding', hint: 'Funds, nominations, recipients and requests.', icon: Wallet, stat: c => n(c.funds, 'active fund'), links: [['View all', '/funding']] },
  ] },
  { title: 'Content and communication', cards: [
    { key: 'forms', title: 'Forms', hint: 'Application, evaluation and feedback forms.', icon: ClipboardList, stat: c => n(c.forms, 'form'), links: [['View all', '/forms']] },
    { key: 'mail', title: 'Mail templates', hint: 'The templates behind every mailing and announcement.', icon: Mail, stat: c => n(c.templates, 'template'), links: [['View all', '/mail-templates']] },
    { key: 'announcements', title: 'Announcements', hint: 'Messages to groups and audiences, by mail and in the app.', icon: Megaphone, stat: c => n(c.announcements, 'announcement'), links: [['View all', '/announcements']] },
    { key: 'noticeboard', title: 'Noticeboard', hint: 'Short notices on the home page and in the portal.', icon: Pin, stat: c => n(c.notices, 'live notice'), links: [['Open', '/noticeboard']] },
  ] },
  { title: 'Site administration', cards: [
    { key: 'site', title: 'Site settings', hint: 'Identity, contact details, defaults, custom options and integrations.', icon: Settings, stat: () => 'Details, preferences, options', links: [['Open', '/setup/site'], ['Integrations', '/setup/site?tab=integrations']] },
    { key: 'calendar', title: 'Calendar', hint: 'Working days and holidays, with events, sessions and fund deadlines.', icon: CalendarDays, stat: c => n(c.holidays, 'upcoming holiday'), links: [['Open', '/setup/calendar']] },
    { key: 'usage', title: 'Site usage', hint: 'Records, storage, mail delivery and login history.', icon: Gauge, stat: c => `${n(c.logins30, 'sign-in')} in 30 days`, links: [['Resources', '/setup/usage'], ['Login history', '/setup/usage?tab=logins']] },
    { key: 'partners', title: 'Partners', hint: 'Corporate partners, from the directory.', icon: Handshake, stat: c => n(c.partners, 'current partner'), links: [['View all', '/organizations?tab=corporates&status=current']] },
    { key: 'public-site', title: 'Public site', hint: 'Home sections, the public menu and content pages such as About or Privacy.', icon: PanelsTopLeft, stat: () => 'Menu and pages', links: [['Open', '/setup/public-site']] },
    { key: 'domains', title: 'Domains', hint: 'Verify domains you own before serving the public site on them.', icon: Globe, stat: () => 'DNS verification', links: [['Open', '/setup/domains']] },
    { key: 'developers', title: 'Developers', hint: 'Webhooks, registered apps and the API.', icon: Code, stat: () => 'Webhooks and apps', links: [['Open', '/setup/developers']] },
    { key: 'privacy', title: 'Privacy', hint: 'Account deletion requests and how long records are kept.', icon: ShieldCheck, stat: () => 'Requests and retention', links: [['Open', '/setup/privacy']] },
    { key: 'audit', title: 'Audit log', hint: 'Who changed what, and when.', icon: ScrollText, stat: c => `${n(c.audit30, 'entry', 'entries')} in 30 days`, links: [['Open', '/admin/audit']] },
  ] },
];
const ALL = GROUPS.flatMap(g => g.cards);

// Recently opened setup pages are kept in this browser only, so visiting a page costs no database write.
const recentKey = (id: string) => `onenasscom.setup.recent.${id}`;
const readRecent = (id: string): { key: string; at: number }[] => { try { return JSON.parse(localStorage.getItem(recentKey(id)) || '[]'); } catch { return []; } };
const noteVisit = (id: string, key: string) => { try { localStorage.setItem(recentKey(id), JSON.stringify([{ key, at: Date.now() }, ...readRecent(id).filter(r => r.key !== key)].slice(0, 5))); } catch { /* storage full or blocked */ } };

function Hub() {
  const { me } = useApp();
  const [d, setD] = useState<{ counts: Counts; pins: string[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const recent = readRecent(me.id).filter(r => ALL.some(c => c.key === r.key));
  useCrumbs([{ label: 'Setup' }]);
  const load = () => api<NonNullable<typeof d>>('/api/setup').then(setD).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (err) return <Page><LoadError message={err} retry={load} /></Page>;

  const togglePin = (key: string) => {
    if (!d) return;
    const next = d.pins.includes(key) ? d.pins.filter(k => k !== key) : [...d.pins, key];
    setD({ ...d, pins: next });
    put('/api/setup/pins', { pins: next }).then(() => ok(next.includes(key) ? 'Pinned to Setup' : 'Unpinned')).catch(e => { setD(d); fail(e); });
  };
  const open = (c: CardDef, to: string) => (e: React.MouseEvent) => { noteVisit(me.id, c.key); linkClick(e, to); };
  const short = (c: CardDef) => (
    <Item key={c.key} variant="outline" size="sm" asChild><a href={c.links[0]![1]} onClick={open(c, c.links[0]![1])}>
      <ItemMedia variant="icon"><c.icon /></ItemMedia>
      <ItemContent><ItemTitle>{c.title}</ItemTitle><ItemDescription>{d ? c.stat(d.counts) : ''}</ItemDescription></ItemContent>
    </a></Item>
  );

  return (
    <Page>
      <PageHeader title="Setup" description="Configuration for this site, organised by the stage of the programme lifecycle it applies to." />
      {!d ? <div className="grid gap-4 md:grid-cols-3">{[0, 1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-40" />)}</div> : <>
        <div className="grid gap-4 md:grid-cols-2">
          <section aria-labelledby="pin-h" className="flex flex-col gap-2">
            <h2 id="pin-h" className="text-sm font-medium text-muted-foreground">Pinned</h2>
            {d.pins.length ? <ItemGroup className="gap-2">{ALL.filter(c => d.pins.includes(c.key)).map(short)}</ItemGroup>
              : <p className="text-sm text-muted-foreground">Nothing pinned. Use the star on a card to keep it here.</p>}
          </section>
          <section aria-labelledby="rec-h" className="flex flex-col gap-2">
            <h2 id="rec-h" className="text-sm font-medium text-muted-foreground">Recently visited</h2>
            {recent.length ? <ItemGroup className="gap-2">{recent.map(r => {
              const c = ALL.find(x => x.key === r.key)!;
              return (
                <Item key={r.key} variant="outline" size="sm" asChild><a href={c.links[0]![1]} onClick={open(c, c.links[0]![1])}>
                  <ItemMedia variant="icon"><c.icon /></ItemMedia>
                  <ItemContent><ItemTitle>{c.title}</ItemTitle><ItemDescription>{ago(r.at)}</ItemDescription></ItemContent>
                </a></Item>
              );
            })}</ItemGroup> : <p className="text-sm text-muted-foreground">Pages you open from here appear in this list, on this browser.</p>}
          </section>
        </div>
        {GROUPS.map(g => (
          <section key={g.title} aria-labelledby={`g-${g.title}`} className="flex flex-col gap-3">
            <h2 id={`g-${g.title}`} className="text-base font-semibold">{g.title}</h2>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{g.cards.map(c => {
              const pinned = d.pins.includes(c.key);
              return (
                <Card key={c.key} className="gap-3">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2"><c.icon className="size-4" /> {c.title}</CardTitle>
                    <CardAction><Button variant="ghost" size="icon" className="size-8" aria-pressed={pinned} aria-label={pinned ? `Unpin ${c.title}` : `Pin ${c.title}`} onClick={() => togglePin(c.key)}>
                      <Star className={pinned ? 'fill-foreground' : ''} /></Button></CardAction>
                    <CardDescription>{c.hint}</CardDescription>
                  </CardHeader>
                  <CardFooter className="mt-auto flex-col items-start gap-3">
                    <p className="text-sm font-medium tabular-nums">{c.stat(d.counts)}</p>
                    <div className="flex flex-wrap gap-2">{c.links.map(([l, to]) => (
                      <Button key={l} variant="outline" size="sm" asChild><a href={to} onClick={open(c, to)}>{l}</a></Button>
                    ))}</div>
                  </CardFooter>
                </Card>
              );
            })}</div>
          </section>
        ))}
      </>}
    </Page>
  );
}

// ---------------------------------------------------------------------------------------------- site settings

type Settings = {
  org_name: string; support_email: string; website: string; linkedin: string; x_url: string; timezone: string; currency: string;
  working_days: number[]; event_categories: string[]; notice_categories: string[]; calendar_public: boolean;
  directory_mentors: boolean; directory_startups: boolean; deal_disclaimer: string;
};
type Integration = { key: string; name: string; purpose: string; ready: boolean; detail?: string };
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SITE_TABS = ['details', 'preferences', 'options', 'directories', 'integrations'] as const;

function Site() {
  const { reload } = useApp();
  const { query } = useLocation();
  const tab = (SITE_TABS as readonly string[]).includes(query.get('tab') ?? '') ? query.get('tab')! : 'details';
  const [d, setD] = useState<{ settings: Settings; last: { key: string; updated_at: number; name: string | null } | null } | null>(null);
  const [v, setV] = useState<Settings | null>(null);
  const [lists, setLists] = useState({ event_categories: '', notice_categories: '' });
  const [integrations, setIntegrations] = useState<Integration[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useCrumbs([{ label: 'Setup', to: '/setup' }, { label: 'Site settings' }]);
  const load = () => api<NonNullable<typeof d>>('/api/settings').then(r => {
    setD(r); setV(r.settings);
    setLists({ event_categories: r.settings.event_categories.join('\n'), notice_categories: r.settings.notice_categories.join('\n') });
  }).catch(e => setErr(e.message));
  useEffect(() => { load(); api<{ integrations: Integration[] }>('/api/settings/integrations').then(r => setIntegrations(r.integrations)).catch(() => setIntegrations([])); }, []);
  if (err) return <Page><LoadError message={err} retry={load} /></Page>;

  const set = (p: Partial<Settings>) => setV(x => x && { ...x, ...p });
  const save = async (keys: (keyof Settings)[]) => {
    if (!v) return;
    const out: Record<string, unknown> = {};
    for (const k of keys) out[k] = k === 'event_categories' || k === 'notice_categories' ? lists[k].split('\n').map(s => s.trim()).filter(Boolean) : v[k];
    setSaving(true);
    try {
      const r = await patch<{ changed: string[]; settings: Settings }>('/api/settings', out);
      setV(r.settings); setD(x => x && { ...x, settings: r.settings });
      setLists({ event_categories: r.settings.event_categories.join('\n'), notice_categories: r.settings.notice_categories.join('\n') });
      ok(r.changed.length ? 'Settings saved' : 'Nothing to save');
      if (r.changed.some(k => k.endsWith('_categories'))) reload().catch(() => {});
    } catch (e) { fail(e); } finally { setSaving(false); }
  };
  const text = (k: keyof Settings, label: string, hint?: string, type = 'text', placeholder?: string) => (
    <Field><FieldLabel htmlFor={`s-${k}`}>{label}</FieldLabel>
      <Input id={`s-${k}`} type={type} placeholder={placeholder} value={String(v?.[k] ?? '')} onChange={e => set({ [k]: e.target.value } as Partial<Settings>)} />
      {hint && <FieldDescription>{hint}</FieldDescription>}</Field>
  );
  const saveBar = (keys: (keyof Settings)[]) => <div className="flex justify-end"><Button disabled={saving || !v} onClick={() => save(keys)}>Save</Button></div>;

  return (
    <Page>
      <PageHeader title="Site settings" description={d?.last ? `Last changed ${ago(d.last.updated_at).replace(/^Just/, 'just')}${d.last.name ? ` by ${d.last.name}` : ''}.` : 'Identity, contact details, defaults, custom options and integrations.'} />
      {!v ? <Skeleton className="h-80" /> : (
        <Tabs value={tab} onValueChange={t => setQuery({ tab: t === 'details' ? null : t })}>
          <TabsList><TabsTrigger value="details">Details</TabsTrigger><TabsTrigger value="preferences">Preferences</TabsTrigger>
            <TabsTrigger value="options">Custom options</TabsTrigger><TabsTrigger value="directories">Directories and deal room</TabsTrigger><TabsTrigger value="integrations">Integrations</TabsTrigger></TabsList>
          <TabsContent value="details" className="max-w-2xl">
            <FieldGroup>
              {text('org_name', 'Organisation name', 'Shown on public pages and in mail footers.')}
              {text('support_email', 'Support email', 'Where people can write for help. Shown on the public support page.', 'email', 'support@nasscom.in')}
              {text('website', 'Website', undefined, 'url', 'https://')}
              {text('linkedin', 'LinkedIn', undefined, 'url', 'https://www.linkedin.com/company/...')}
              {text('x_url', 'X', undefined, 'url', 'https://x.com/...')}
              {saveBar(['org_name', 'support_email', 'website', 'linkedin', 'x_url'])}
            </FieldGroup>
          </TabsContent>
          <TabsContent value="preferences" className="max-w-2xl">
            <FieldGroup>
              <Field><FieldLabel htmlFor="s-tz">Time zone</FieldLabel>
                <Select value={v.timezone} onValueChange={z => set({ timezone: z })}><SelectTrigger id="s-tz" className="w-72"><SelectValue /></SelectTrigger>
                  <SelectContent>{ZONES.map(z => <SelectItem key={z} value={z}>{z.replace(/_/g, ' ')}</SelectItem>)}</SelectContent></Select>
                <FieldDescription>The default for new events. Event and session times are entered as wall-clock times in this zone.</FieldDescription></Field>
              {text('currency', 'Currency', 'Three-letter code used as the default for funds and amounts.', 'text', 'INR')}
              <Field><FieldLabel>Working days</FieldLabel>
                <ToggleGroup type="multiple" variant="outline" className="justify-start" value={v.working_days.map(String)} onValueChange={x => set({ working_days: x.map(Number).sort() })}>
                  {DAYS.map((w, i) => <ToggleGroupItem key={w} value={String(i + 1)} aria-label={w}>{w}</ToggleGroupItem>)}</ToggleGroup>
                <FieldDescription>Other days are shaded on the calendar.</FieldDescription></Field>
              {saveBar(['timezone', 'currency', 'working_days'])}
            </FieldGroup>
          </TabsContent>
          <TabsContent value="options" className="max-w-2xl">
            <FieldGroup>
              <Field><FieldLabel htmlFor="s-ev">Event categories</FieldLabel>
                <Textarea id="s-ev" rows={8} value={lists.event_categories} onChange={e => setLists(l => ({ ...l, event_categories: e.target.value }))} />
                <FieldDescription>One per line. Suggested when creating an event; organisers can still type their own.</FieldDescription></Field>
              <Field><FieldLabel htmlFor="s-nb">Notice categories</FieldLabel>
                <Textarea id="s-nb" rows={5} value={lists.notice_categories} onChange={e => setLists(l => ({ ...l, notice_categories: e.target.value }))} />
                <FieldDescription>One per line. Suggested on the noticeboard.</FieldDescription></Field>
              {saveBar(['event_categories', 'notice_categories'])}
            </FieldGroup>
          </TabsContent>
          <TabsContent value="directories" className="max-w-2xl">
            <FieldGroup>
              <Field orientation="horizontal"><Switch id="s-dm" checked={v.directory_mentors} onCheckedChange={x => set({ directory_mentors: x })} />
                <div><FieldLabel htmlFor="s-dm">Publish the mentor directory</FieldLabel><FieldDescription>At /explore/mentors. Lists only mentors who turned on their own listing in the portal; never shows email or phone.</FieldDescription></div></Field>
              <Field orientation="horizontal"><Switch id="s-ds" checked={v.directory_startups} onCheckedChange={x => set({ directory_startups: x })} />
                <div><FieldLabel htmlFor="s-ds">Publish the startup directory</FieldLabel><FieldDescription>At /explore/startups. Lists only startups whose founder listed them, or whose agreement staff recorded on the organisation page.</FieldDescription></div></Field>
              <Field><FieldLabel htmlFor="s-dd">Deal room disclaimer</FieldLabel>
                <Textarea id="s-dd" rows={6} value={v.deal_disclaimer} onChange={e => set({ deal_disclaimer: e.target.value })} maxLength={2000} />
                <FieldDescription>Investors accept this before they see any listing. Changing it does not ask those who accepted to accept again.</FieldDescription></Field>
              {saveBar(['directory_mentors', 'directory_startups', 'deal_disclaimer'])}
            </FieldGroup>
          </TabsContent>
          <TabsContent value="integrations">
            <p className="mb-3 max-w-3xl text-sm text-muted-foreground">Keys are stored as Cloudflare Worker secrets by the superadmin. This page shows only whether each one is present; it never shows a key.</p>
            {!integrations ? <Skeleton className="h-48" /> : (
              <div className="rounded-lg border"><Table>
                <TableHeader><TableRow><TableHead>Integration</TableHead><TableHead>Used for</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                <TableBody>{integrations.map(i => (
                  <TableRow key={i.key}>
                    <TableCell className="font-medium"><span className="flex items-center gap-2"><KeyRound className="size-4" /> {i.name}</span></TableCell>
                    <TableCell className="text-muted-foreground">{i.purpose}</TableCell>
                    <TableCell><Badge variant={i.ready ? 'secondary' : 'outline'} className="font-normal">{i.ready ? 'Set up' : 'Not set up'}</Badge>
                      {i.detail && <span className="ms-2 text-sm text-muted-foreground">{i.detail}</span>}</TableCell>
                  </TableRow>
                ))}</TableBody>
              </Table></div>
            )}
          </TabsContent>
        </Tabs>
      )}
    </Page>
  );
}

// ---------------------------------------------------------------------------------------------- calendar

type Holiday = { id: string; on_date: string; name: string; kind: string; created_by_name: string | null };
type Cal = {
  month: string; holidays: Holiday[]; working_days: number[]; public: boolean;
  events: { id: string; title: string; on_date: string; time: string; status: string }[];
  sessions: { id: string; title: string; on_date: string; time: string; cancelled: number }[];
  funds: { id: string; title: string; on_date: string }[];
};

function CalendarPage() {
  const { me } = useApp();
  const { query } = useLocation();
  const month = /^\d{4}-\d{2}$/.test(query.get('month') ?? '') ? query.get('month')! : todayIst().slice(0, 7);
  const [d, setD] = useState<Cal | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<Holiday | 'new' | null>(null);
  const [confirm, dialog] = useConfirm();
  useCrumbs([{ label: 'Setup', to: '/setup' }, { label: 'Calendar' }]);
  const load = () => api<Cal>(`/api/calendar?month=${month}`).then(r => { setD(r); setErr(null); }).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [month]);
  const owner = me.role === 'owner', link = `${location.origin}/calendar`;

  const entries = useMemo(() => {
    const out: Record<string, DayEntry[]> = {};
    const add = (day: string, e: DayEntry) => (out[day] ??= []).push(e);
    d?.holidays.forEach(h => add(h.on_date, { key: 'h' + h.id, muted: h.kind === 'holiday', label: <span className="font-medium">{h.name}{h.kind === 'optional' ? ' (optional)' : ''}</span> }));
    d?.events.forEach(e => add(e.on_date, { key: 'e' + e.id, label: <a className="hover:underline" href={`/events/${e.id}`} onClick={go(`/events/${e.id}`)}>{e.time} {e.title}</a> }));
    d?.sessions.forEach(s => add(s.on_date, { key: 's' + s.id, label: <a className={`hover:underline ${s.cancelled ? 'text-muted-foreground line-through' : ''}`} href={`/learning/sessions/${s.id}`} onClick={go(`/learning/sessions/${s.id}`)}>{s.time} {s.title}</a> }));
    d?.funds.forEach(f => add(f.on_date, { key: 'f' + f.id, label: <a className="hover:underline" href={`/funding/${f.id}`} onClick={go(`/funding/${f.id}`)}>Closes: {f.title}</a> }));
    return out;
  }, [d]);

  const setPublic = (on: boolean) => patch('/api/settings', { calendar_public: on }).then(() => { ok(on ? 'Public calendar switched on' : 'Public calendar switched off'); load(); }).catch(fail);
  const remove = async (h: Holiday) => {
    if (!(await confirm({ title: `Remove ${h.name}?`, description: `${date(h.on_date)} becomes a normal day on the calendar.`, action: 'Remove', destructive: true }))) return;
    del(`/api/holidays/${h.id}`).then(() => { ok('Holiday removed'); load(); }).catch(fail);
  };

  return (
    <Page>
      <PageHeader title="Calendar" description="Working days and holidays, with events, learning sessions and fund deadlines for the month."
        actions={<Button onClick={() => setEditing('new')}><Plus /> Add holidays</Button>} />
      {err ? <LoadError message={err} retry={load} /> : <>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setQuery({ month: shiftMonth(month, -1) })}>Previous</Button>
          <Button variant="outline" size="sm" onClick={() => setQuery({ month: null })}>This month</Button>
          <Button variant="outline" size="sm" onClick={() => setQuery({ month: shiftMonth(month, 1) })}>Next</Button>
          <h2 className="ms-2 text-base font-semibold">{monthLabel(month)}</h2>
          {d && <div className="ms-auto flex items-center gap-3">
            {owner ? <Field orientation="horizontal" className="w-auto"><Switch id="cal-pub" checked={d.public} onCheckedChange={setPublic} />
              <FieldLabel htmlFor="cal-pub" className="font-normal">Public calendar</FieldLabel></Field>
              : <span className="text-sm text-muted-foreground">{d.public ? 'Public calendar is on' : 'Public calendar is off'}</span>}
            {d.public && <Button variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(link).then(() => ok('Link copied'), fail)}><Copy /> Copy public link</Button>}
          </div>}
        </div>
        {!d ? <Skeleton className="h-[32rem]" /> : <>
          <MonthGrid month={month} workingDays={d.working_days} entries={entries} />
          <section aria-labelledby="hol-h" className="flex flex-col gap-2">
            <h2 id="hol-h" className="text-base font-semibold">Holidays in {monthLabel(month)}</h2>
            {!d.holidays.length ? <p className="text-sm text-muted-foreground">No holidays this month.</p> : (
              <div className="rounded-lg border"><Table>
                <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Holiday</TableHead><TableHead>Type</TableHead><TableHead className="hidden md:table-cell">Added by</TableHead><TableHead className="w-10"><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
                <TableBody>{d.holidays.map(h => (
                  <TableRow key={h.id}>
                    <TableCell className="tabular-nums">{new Date(h.on_date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</TableCell>
                    <TableCell className="font-medium">{h.name}</TableCell>
                    <TableCell>{h.kind === 'optional' ? 'Optional' : 'Holiday'}</TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{h.created_by_name ?? ''}</TableCell>
                    <TableCell><DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${h.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end"><DropdownMenuItem onSelect={() => setEditing(h)}><Pencil /> Edit</DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onSelect={() => remove(h)}><Trash2 /> Remove</DropdownMenuItem></DropdownMenuContent></DropdownMenu></TableCell>
                  </TableRow>
                ))}</TableBody>
              </Table></div>
            )}
          </section>
        </>}
      </>}
      {editing && <HolidayDialog holiday={editing === 'new' ? undefined : editing} month={month} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {dialog}
    </Page>
  );
}

function HolidayDialog({ holiday, month, onClose, onSaved }: { holiday?: Holiday; month: string; onClose: () => void; onSaved: () => void }) {
  const [mode, setMode] = useState<'one' | 'many'>('one');
  const [v, setV] = useState({ on_date: holiday?.on_date ?? `${month}-01`, name: holiday?.name ?? '', kind: holiday?.kind ?? 'holiday' });
  const [many, setMany] = useState('');
  const [busy, setBusy] = useState(false);
  const parsed = many.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const m = l.match(/^(\d{4}-\d{2}-\d{2})\s*[,\t]\s*(.+?)(\s*[,\t]\s*optional)?$/i); return m ? { on_date: m[1]!, name: m[2]!, kind: m[3] ? 'optional' : 'holiday' } : null; });
  const bad = parsed.findIndex(p => !p);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      if (holiday) { await patch(`/api/holidays/${holiday.id}`, v); ok('Holiday saved'); }
      else if (mode === 'one') { const r = await post<{ added: number }>('/api/holidays', v); ok(r.added ? 'Holiday added' : 'That holiday is already on the calendar'); }
      else { const r = await post<{ added: number; skipped: number }>('/api/holidays', { holidays: parsed }); ok(`${plural(r.added, 'holiday')} added${r.skipped ? `, ${num(r.skipped)} already there` : ''}`); }
      onSaved();
    } catch (err) { fail(err); } finally { setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={holiday ? 'Edit holiday' : 'Add holidays'} description={holiday ? undefined : 'Add one day, or paste a year of holidays at once.'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="hol-form" disabled={busy || (mode === 'many' && !holiday && (!parsed.length || bad >= 0))}>{holiday ? 'Save' : 'Add'}</Button></>}>
      <form id="hol-form" onSubmit={submit}>
        <FieldGroup>
          {!holiday && <ToggleGroup type="single" variant="outline" className="justify-start" value={mode} onValueChange={m => m && setMode(m as 'one' | 'many')}>
            <ToggleGroupItem value="one">One day</ToggleGroupItem><ToggleGroupItem value="many">Several</ToggleGroupItem></ToggleGroup>}
          {mode === 'one' || holiday ? <>
            <Field><FieldLabel htmlFor="h-date">Date</FieldLabel><Input id="h-date" type="date" required value={v.on_date} onChange={e => setV({ ...v, on_date: e.target.value })} className="w-48" /></Field>
            <Field><FieldLabel htmlFor="h-name">Name</FieldLabel><Input id="h-name" required maxLength={120} value={v.name} onChange={e => setV({ ...v, name: e.target.value })} placeholder="Republic Day" /></Field>
            <Field><FieldLabel>Type</FieldLabel>
              <RadioGroup value={v.kind} onValueChange={k => setV({ ...v, kind: k })} className="flex gap-6">
                <Field orientation="horizontal" className="w-auto"><RadioGroupItem id="h-k1" value="holiday" /><FieldLabel htmlFor="h-k1" className="font-normal">Holiday, office closed</FieldLabel></Field>
                <Field orientation="horizontal" className="w-auto"><RadioGroupItem id="h-k2" value="optional" /><FieldLabel htmlFor="h-k2" className="font-normal">Optional holiday</FieldLabel></Field>
              </RadioGroup></Field>
          </> : (
            <Field data-invalid={bad >= 0 || undefined}><FieldLabel htmlFor="h-many">Holidays</FieldLabel>
              <Textarea id="h-many" rows={10} value={many} onChange={e => setMany(e.target.value)} placeholder={'2027-01-26, Republic Day\n2027-03-22, Holi, optional\n2027-08-15, Independence Day'} aria-invalid={bad >= 0} />
              <FieldDescription>{bad >= 0 ? `Line ${bad + 1} is not in the form "YYYY-MM-DD, Name".` : `One per line: date, name, and "optional" where it applies. ${parsed.length ? `${plural(parsed.length, 'holiday')} ready.` : ''}`}</FieldDescription></Field>
          )}
        </FieldGroup>
      </form>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- usage

type UsageData = {
  records: { label: string; count: number | null }[];
  storage: { months: { month: string; files: number; bytes: number }[]; kinds: { kind: string; files: number; bytes: number }[]; ready: boolean };
  mail: ({ type: string } & Record<string, number | string>)[];
};
type LoginRow = { id: number; method: string; at: number; name: string; email: string; role: string; client: string };
const METHOD: Record<string, string> = { password: 'Email and password', email: 'Email code', microsoft: 'Microsoft', google: 'Google', dev: 'Local test sign-in' };
const OWNER_KIND: Record<string, string> = { event: 'Event banners', library: 'Library and lessons', item: 'Pipeline records', ticket: 'Grievances', funding: 'Funding', startup: 'Startups', form: 'Form uploads' };
const MAIL_STATUS = ['sent', 'pending', 'failed', 'suppressed', 'skipped'];

function Usage() {
  const { query } = useLocation();
  const tab = ['logins', 'exports', 'feedback'].includes(query.get('tab') ?? '') ? query.get('tab')! : 'resources';
  useCrumbs([{ label: 'Setup', to: '/setup' }, { label: 'Site usage' }]);
  return (
    <Page>
      <PageHeader title="Site usage" description="What the site holds, how much storage it uses, how mail is delivering and who signed in." />
      <Tabs value={tab} onValueChange={t => setQuery({ tab: t === 'resources' ? null : t, q: null, limit: null })}>
        <TabsList><TabsTrigger value="resources">Resources</TabsTrigger><TabsTrigger value="logins">Login history</TabsTrigger><TabsTrigger value="exports">Exports</TabsTrigger><TabsTrigger value="feedback">Product feedback</TabsTrigger></TabsList>
        <TabsContent value="resources"><Resources /></TabsContent>
        <TabsContent value="logins"><Logins /></TabsContent>
        <TabsContent value="exports"><ExportLog /></TabsContent>
        <TabsContent value="feedback"><Feedback /></TabsContent>
      </Tabs>
    </Page>
  );
}

/** Every export from any list: who, when, which filters and fields (the same log as Account, Exports, for everyone). */
function ExportLog() {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { api('/api/exports?all=1').then(r => setRows(r.rows)).catch(() => setRows([])); }, []);
  if (!rows) return <Skeleton className="h-40" />;
  if (!rows.length) return <p className="text-sm text-muted-foreground">No exports yet.</p>;
  return (
    <div className="overflow-hidden rounded-lg border"><Table>
      <TableHeader className="bg-muted"><TableRow><TableHead>When</TableHead><TableHead>By</TableHead><TableHead>What</TableHead><TableHead className="max-md:hidden">Filters</TableHead><TableHead className="text-end">Rows</TableHead><TableHead className="text-end max-md:hidden">Fields</TableHead></TableRow></TableHeader>
      <TableBody>{rows.map(e => (
        <TableRow key={e.id}>
          <TableCell className="tabular-nums">{dateTime(e.at)}</TableCell><TableCell>{e.user_name}</TableCell>
          <TableCell>{e.label}<p className="text-xs text-muted-foreground">{e.format === 'xlsx' ? 'Excel' : 'CSV'}, {e.scope === 'selected' ? 'selected rows' : 'whole list'}</p></TableCell>
          <TableCell className="max-w-72 whitespace-normal text-muted-foreground max-md:hidden">{[...new URLSearchParams(String(e.path).split('?')[1] ?? '')].map(([k, v]) => `${k}: ${v}`).join(', ') || 'No filters'}</TableCell>
          <TableCell className="text-end tabular-nums">{num(e.rows)}</TableCell><TableCell className="text-end tabular-nums max-md:hidden">{e.fields.length}</TableCell>
        </TableRow>
      ))}</TableBody>
    </Table></div>
  );
}

/** Ratings from Help, Rate onenasscom: net promoter score over 90 days and every comment. */
function Feedback() {
  const [d, setD] = useState<{ rows: any[]; summary: { n: number; avg: number | null; nps: number | null } } | null>(null);
  useEffect(() => { api('/api/feedback').then(setD).catch(() => setD({ rows: [], summary: { n: 0, avg: null, nps: null } })); }, []);
  if (!d) return <Skeleton className="h-40" />;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-4 sm:max-w-xl">
        {([['Ratings, 90 days', num(d.summary.n)], ['Average', d.summary.avg ?? 'None yet'], ['Net promoter score', d.summary.nps ?? 'None yet']] as [string, string | number][]).map(([k, v]) => (
          <Card key={k} className="gap-1 py-4"><CardHeader className="px-4"><CardDescription>{k}</CardDescription><CardTitle className="text-2xl tabular-nums">{v}</CardTitle></CardHeader></Card>
        ))}
      </div>
      {!d.rows.length ? <p className="text-sm text-muted-foreground">No ratings yet. People rate onenasscom from the Help menu.</p> : (
        <div className="overflow-hidden rounded-lg border"><Table>
          <TableHeader className="bg-muted"><TableRow><TableHead>When</TableHead><TableHead>By</TableHead><TableHead className="text-end">Score</TableHead><TableHead>Comment</TableHead></TableRow></TableHeader>
          <TableBody>{d.rows.map((r, i) => (
            <TableRow key={i}><TableCell className="tabular-nums">{dateTime(r.at)}</TableCell><TableCell>{r.user_name ?? 'Former user'}</TableCell><TableCell className="text-end tabular-nums">{r.score}</TableCell><TableCell className="max-w-xl whitespace-normal">{r.comment}</TableCell></TableRow>
          ))}</TableBody>
        </Table></div>
      )}
    </div>
  );
}

function Resources() {
  const [d, setD] = useState<UsageData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api<UsageData>('/api/setup/usage').then(setD).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (err) return <LoadError message={err} retry={load} />;
  if (!d) return <Skeleton className="h-80" />;
  const total = d.storage.kinds.reduce((a, k) => a + (k.bytes || 0), 0);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section aria-labelledby="rec-h" className="flex flex-col gap-2">
        <h2 id="rec-h" className="flex items-center gap-2 text-base font-semibold"><ChartColumn className="size-4" /> Records</h2>
        <div className="rounded-lg border"><Table>
          <TableHeader><TableRow><TableHead>Kind</TableHead><TableHead className="text-end">Count</TableHead></TableRow></TableHeader>
          <TableBody>{d.records.map(r => <TableRow key={r.label}><TableCell>{r.label}</TableCell><TableCell className="text-end tabular-nums">{r.count == null ? 'Not available' : num(r.count)}</TableCell></TableRow>)}</TableBody>
        </Table></div>
      </section>
      <div className="flex flex-col gap-6">
        <section aria-labelledby="sto-h" className="flex flex-col gap-2">
          <h2 id="sto-h" className="flex items-center gap-2 text-base font-semibold"><FileText className="size-4" /> Storage</h2>
          {!d.storage.ready && <p className="text-sm text-muted-foreground">File storage is not set up, so uploads are switched off. Counts below are what was stored before.</p>}
          {!d.storage.kinds.length ? <p className="text-sm text-muted-foreground">No files stored yet.</p> : <>
            <div className="rounded-lg border"><Table>
              <TableHeader><TableRow><TableHead>Used by</TableHead><TableHead className="text-end">Files</TableHead><TableHead className="text-end">Size</TableHead></TableRow></TableHeader>
              <TableBody>
                {d.storage.kinds.map(k => <TableRow key={k.kind}><TableCell>{OWNER_KIND[k.kind] ?? k.kind}</TableCell><TableCell className="text-end tabular-nums">{num(k.files)}</TableCell><TableCell className="text-end tabular-nums">{fileSize(k.bytes || 0)}</TableCell></TableRow>)}
                <TableRow><TableCell className="font-medium">Total</TableCell><TableCell className="text-end font-medium tabular-nums">{num(d.storage.kinds.reduce((a, k) => a + k.files, 0))}</TableCell><TableCell className="text-end font-medium tabular-nums">{fileSize(total)}</TableCell></TableRow>
              </TableBody>
            </Table></div>
            <div className="rounded-lg border"><Table>
              <TableHeader><TableRow><TableHead>Month uploaded</TableHead><TableHead className="text-end">Files</TableHead><TableHead className="text-end">Size</TableHead></TableRow></TableHeader>
              <TableBody>{d.storage.months.map(m => <TableRow key={m.month}><TableCell>{monthLabel(m.month)}</TableCell><TableCell className="text-end tabular-nums">{num(m.files)}</TableCell><TableCell className="text-end tabular-nums">{fileSize(m.bytes || 0)}</TableCell></TableRow>)}</TableBody>
            </Table></div>
          </>}
        </section>
        <section aria-labelledby="mail-h" className="flex flex-col gap-2">
          <h2 id="mail-h" className="flex items-center gap-2 text-base font-semibold"><Mail className="size-4" /> Mail delivery</h2>
          <div className="rounded-lg border"><Table>
            <TableHeader><TableRow><TableHead>Type</TableHead>{MAIL_STATUS.map(s => <TableHead key={s} className="text-end capitalize">{s}</TableHead>)}</TableRow></TableHeader>
            <TableBody>{d.mail.map(m => <TableRow key={m.type}><TableCell>{m.type}</TableCell>{MAIL_STATUS.map(s => <TableCell key={s} className="text-end tabular-nums">{num(Number(m[s] ?? 0))}</TableCell>)}</TableRow>)}</TableBody>
          </Table></div>
        </section>
      </div>
    </div>
  );
}

function Logins() {
  const { query } = useLocation();
  const [q, setQ] = useState(query.get('q') ?? '');
  const dq = useDebounced(q), limit = query.get('limit') ?? '50';
  const [rows, setRows] = useState<LoginRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setQuery({ q: dq || null }); }, [dq]);
  const load = () => api<{ logins: LoginRow[] }>(`/api/setup/logins?limit=${limit}&q=${encodeURIComponent(dq)}`).then(r => { setRows(r.logins); setErr(null); }).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [dq, limit]);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <InputGroup className="w-72"><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput aria-label="Search by name or email" placeholder="Search by name or email" value={q} onChange={e => setQ(e.target.value)} /></InputGroup>
        <Select value={limit} onValueChange={l => setQuery({ limit: l === '50' ? null : l })}><SelectTrigger className="w-40" aria-label="How many"><SelectValue /></SelectTrigger>
          <SelectContent>{['50', '100', '200', '500'].map(l => <SelectItem key={l} value={l}>Show last {l}</SelectItem>)}</SelectContent></Select>
        <p className="text-sm text-muted-foreground">The most recent sign-ins across every account, newest first.</p>
      </div>
      {err ? <LoadError message={err} retry={load} /> : !rows ? <Skeleton className="h-80" /> : !rows.length ? (
        <Empty className="border"><EmptyHeader><EmptyTitle>No sign-ins found</EmptyTitle><EmptyDescription>{dq ? 'Try another name or email.' : 'Sign-ins appear here as people use the site.'}</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="rounded-lg border"><Table>
          <TableHeader><TableRow><TableHead>Person</TableHead><TableHead className="hidden md:table-cell">Role</TableHead><TableHead>Sign-in method</TableHead><TableHead className="hidden lg:table-cell">Browser</TableHead><TableHead>Signed in</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map(r => (
            <TableRow key={r.id}>
              <TableCell><div className="font-medium">{r.name}</div><div className="text-muted-foreground">{r.email}</div></TableCell>
              <TableCell className="hidden md:table-cell">{ROLE_LABEL[r.role] ?? r.role}</TableCell>
              <TableCell>{METHOD[r.method] ?? r.method}</TableCell>
              <TableCell className="hidden text-muted-foreground lg:table-cell">{r.client}</TableCell>
              <TableCell className="tabular-nums" title={dateTime(r.at)}>{ago(r.at)}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table></div>
      )}
    </div>
  );
}

