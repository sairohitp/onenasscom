import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Archive, CalendarDays, FileText, Plus, X } from 'lucide-react';
import { api, patch, post, put } from '@/lib/api';
import { fail, isAdmin, ok, ROLE_TAB, spaceHome, useApp, type Program, type Space } from '@/lib/app';
import { date, num, plural } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Alert, AlertTitle } from '@/components/ui/alert';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { CampaignTable } from '@/components/app/campaign-table';
import { TwoPart } from '@/components/app/data-table';
import { UserPicker } from '@/components/app/fields';
import { DialogActions, ResponsiveDialog } from '@/components/app/responsive-dialog';
import { RowsTable, type Col } from '@/components/app/rows-table';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { SpaceView } from '@/components/app/space-view';
import { StageChart } from '@/components/app/stage-chart';
import { NotFound, useConfirm } from '@/components/app/states';
import { PickerTitle, ProgramPicker } from '@/components/app/picker';
import { EntityIcon } from '@/components/app/entity-icon';
import { NewCampaign } from '@/pages/campaigns';

type Member = { user_id: string; role: 'lead' | 'member'; name: string; email: string };
type Detail = { program: Program & { archived?: number }; members: Member[]; forms: { id: string; title: string; type: string; status: string; responses: number }[]; events: { id: string; title: string; starts_at: string | null; status: string }[] };
const ROLE_ORDER = ['engagements', 'deliverables', 'partnerships', 'tracker', 'tasks'];
const tabName = (s: Space) => ROLE_TAB[s.role] || s.name;

export default function Programs({ path }: { path: string }) {
  const id = path.match(/^\/programs\/([^/]+)/)?.[1];
  return id ? <ProgramPage key={id} id={id} /> : <ProgramList />;
}

// ------------------------------------------------------------------------------------------- list

type ProgramRow = { id: string; name: string; short: string; archived: number; favourite: number; created_at: number; lead: string | null; members: number; campaigns: number; cohorts: number; trackers: number };

function ProgramList() {
  const { boot, me, reload } = useApp();
  const { query } = useLocation();
  const [rows, setRows] = useState<ProgramRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useCrumbs([{ label: 'Work' }, { label: 'Programs' }]);
  const load = () => api<{ rows: ProgramRow[] }>('/api/programs').then(r => { setRows(r.rows); setErr(null); }).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  const cols = useMemo<Col<ProgramRow>[]>(() => {
    const records: Record<string, number> = {};
    for (const s of boot.spaces) if (s.program_id && s.role !== 'campaign' && s.role !== 'cohort') records[s.program_id] = (records[s.program_id] ?? 0) + (s.total ?? 0);
    return [
      { id: 'name', label: 'Program', value: p => p.short || p.name, size: 420, cell: p => <TwoPart main={p.short || p.name} sub={p.short && p.short !== p.name ? p.name : null} /> },
      { id: 'lead', label: 'Lead', kind: 'choice', value: p => p.lead, size: 180, priority: true },
      { id: 'campaigns', label: 'Campaigns', kind: 'number', value: p => p.campaigns },
      { id: 'cohorts', label: 'Startup pipelines', kind: 'number', value: p => p.cohorts, size: 140 },
      { id: 'trackers', label: 'Trackers', kind: 'number', value: p => p.trackers },
      { id: 'records', label: 'Records', kind: 'number', value: p => records[p.id] ?? 0 },
      { id: 'members', label: 'Team', kind: 'number', value: p => p.members },
      { id: 'status', label: 'Status', kind: 'choice', value: p => p.archived ? 'archived' : 'active', names: { active: 'Active', archived: 'Archived' }, size: 110, hidden: true },
      { id: 'favorite', label: 'Favorites', kind: 'bool', value: p => !!p.favourite, hidden: true, size: 100 },
      { id: 'created', label: 'Created', kind: 'moment', value: p => p.created_at, hidden: true },
    ];
  }, [boot.spaces]);
  const add = isAdmin(me) && <Button onClick={() => setQuery({ new: '1' })}><Plus /> New program</Button>;
  return (
    <Page>
      <PageHeader title="Programs" actions={add} />
      <RowsTable id="programs" rows={rows} cols={cols} noun={['program', 'programs']} error={err} reload={load} href={p => `/programs/${p.id}`} text={p => p.name} saved empty={{ title: 'No programs yet', action: add }} />
      {query.get('new') === '1' && <NewProgram onClose={() => setQuery({ new: null })} onCreated={async pid => { await reload(); navigate(`/programs/${pid}`); }} />}
    </Page>
  );
}

const programSchema = z.object({
  name: z.string().trim().min(3, 'Give the full name, at least 3 characters').max(80),
  short: z.string().trim().max(30, 'Keep it under 30 characters').optional(),
  description: z.string().trim().max(500).optional(),
});

/** New program: a validated form (react-hook-form with zod), checked when a field loses focus. */
function NewProgram({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const form = useForm<z.infer<typeof programSchema>>({ resolver: zodResolver(programSchema), mode: 'onBlur', defaultValues: { name: '', short: '', description: '' } });
  const submit = form.handleSubmit(async v => {
    try { const r = await post<{ id: string }>('/api/programs', v); ok('Program created'); onCreated(r.id); } catch (e) { fail(e); }
  });
  return (
    <ResponsiveDialog open onOpenChange={o => { if (!o) onClose(); }} title="New program" className="sm:max-w-lg">
      <Form {...form}>
        <form onSubmit={submit} className="space-y-5">
          <FormField control={form.control} name="name" render={({ field }) => (
            <FormItem><FormLabel>Name</FormLabel><FormControl><Input autoFocus placeholder="Nasscom Innovation Partnership Program" {...field} /></FormControl><FormMessage /></FormItem>
          )} />
          <FormField control={form.control} name="short" render={({ field }) => (
            <FormItem><FormLabel>Short name</FormLabel><FormControl><Input placeholder="NIPP" {...field} /></FormControl><FormMessage /></FormItem>
          )} />
          <FormField control={form.control} name="description" render={({ field }) => (
            <FormItem><FormLabel>What it does</FormLabel><FormControl><Textarea rows={2} {...field} /></FormControl><FormMessage /></FormItem>
          )} />
          <DialogActions>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting && <Spinner over />} Create program</Button>
          </DialogActions>
        </form>
      </Form>
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- one program

function ProgramPage({ id }: { id: string }) {
  const { boot, me, reload } = useApp();
  const { query } = useLocation();
  const program = boot.programs.find(p => p.id === id);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [adding, setAdding] = useState<'tracker' | 'campaign' | 'cohort' | null>(null);
  const [missing, setMissing] = useState(false);
  const load = () => api<Detail>(`/api/programs/${id}`).then(setDetail).catch(e => { if (e?.status === 404) setMissing(true); else fail(e); });
  useEffect(() => { load(); }, [id]);

  const spaces = boot.spaces.filter(s => s.program_id === id);
  const trackers = spaces.filter(s => s.role !== 'campaign' && s.role !== 'cohort').sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
  const campaigns = spaces.filter(s => s.role === 'campaign');
  const admin = isAdmin(me);
  const tabs: [string, string][] = [['overview', 'Overview'], ...trackers.map(s => [s.id, tabName(s)] as [string, string]), ['campaigns', 'Campaigns'], ['people', 'People'], ...(admin ? [['settings', 'Settings'] as [string, string]] : [])];
  const tab = tabs.some(([k]) => k === query.get('tab')) ? query.get('tab')! : 'overview';
  const space = trackers.find(s => s.id === tab);
  const [picking, setPicking] = useState(false);
  const archived = !program && detail?.program?.archived ? detail.program : null;
  useCrumbs(program ? [{ label: 'Programs', to: '/programs' }, { label: program.short, to: `/programs/${id}` }, ...(tab !== 'overview' ? [{ label: tabs.find(t => t[0] === tab)![1] }] : [])] : [{ label: 'Programs', to: '/programs' }, { label: archived?.short ?? 'Not found' }]);
  if (archived) return <ArchivedProgram program={archived} canRestore={me.role === 'owner'} onRestored={reload} />;
  if (!program) return missing || detail ? <NotFound what="program" /> : <Page><Skeleton className="h-8 w-48" /></Page>;

  return (
    <Page>
      <PageHeader
        title={<PickerTitle label="Change program" onClick={() => setPicking(true)}>{program.short}</PickerTitle>}
        actions={admin && <div className="flex gap-2">
          <Button variant="outline" onClick={() => setAdding('tracker')}><Plus /> Tracker</Button>
          <Button variant="outline" onClick={() => setAdding('cohort')}><Plus /> Startup pipeline</Button>
          <Button onClick={() => setAdding('campaign')}><Plus /> Campaign</Button>
        </div>}
      />

      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'overview' ? null : v, item: null, view: null, q: null, stage: null, panel: null })} className="gap-3">
        <div className="overflow-x-auto overflow-y-hidden"><TabsList className="w-max">{tabs.map(([k, l]) => <TabsTrigger key={k} value={k}>{l}</TabsTrigger>)}</TabsList></div>
        <TabsContent value={tab} className="min-w-0">
          {space ? <SpaceView key={space.id} space={space} embedded />
            : tab === 'campaigns' ? <CampaignTable list={campaigns} showProgram={false} scope="campaigns" actions={admin && <Button size="sm" onClick={() => setAdding('campaign')}><Plus /> New campaign</Button>} />
            : tab === 'people' ? <Members id={id} detail={detail} onSaved={load} />
            : tab === 'settings' ? <ProgramSettings program={program} spaces={spaces} onSaved={reload} />
            : <Overview program={program} trackers={trackers} campaigns={campaigns} detail={detail} />}
        </TabsContent>
      </Tabs>

      {/* Switching program keeps the section (campaigns, people, settings); trackers differ per program. */}
      <ProgramPicker open={picking} onOpenChange={setPicking} currentId={id} keepTab={['campaigns', 'people', 'settings'].includes(tab) ? tab : undefined} />
      {adding === 'campaign' && <NewCampaign programId={id} onClose={() => setAdding(null)} onCreated={async sid => { await reload(); setAdding(null); navigate(`/campaigns/${sid}?settings=1`); }} />}
      {adding && adding !== 'campaign' && <NewSpace programId={id} role={adding} onClose={() => setAdding(null)}
        onCreated={async sid => { await reload(); setAdding(null); navigate(adding === 'cohort' ? `/startups/${sid}` : `/programs/${id}?tab=${sid}`); }} />}
    </Page>
  );
}

/** An archived program: kept with its records, out of menus and lists. The superadmin can restore it. */
function ArchivedProgram({ program, canRestore, onRestored }: { program: Program; canRestore: boolean; onRestored: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const restore = async () => { setBusy(true); try { await patch(`/api/programs/${program.id}`, { archived: false }); await onRestored(); ok('Program restored'); } catch (e) { fail(e); setBusy(false); } };
  return (
    <Page>
      <PageHeader title={program.short} actions={canRestore && <Button onClick={restore} disabled={busy}>{busy && <Spinner over />} Restore</Button>} />
      <Alert><Archive /><AlertTitle>Archived</AlertTitle></Alert>
    </Page>
  );
}

function Overview({ program, trackers, campaigns, detail }: { program: Program; trackers: Space[]; campaigns: Space[]; detail: Detail | null }) {
  const main = trackers.find(s => s.role === 'engagements') ?? trackers.find(s => s.role !== 'tasks');
  const [stages, setStages] = useState<{ name: string; count: number }[] | null>(null);
  useEffect(() => { if (main) api(`/api/spaces/${main.id}/meta`).then(m => setStages(m.stages)).catch(() => setStages([])); }, [main?.id]);
  const go = (tab: string) => `/programs/${program.id}?tab=${tab}`;
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {trackers.map(s => (
          <Card key={s.id} className="relative gap-1 py-4 hover:bg-muted/30">
            <CardHeader className="px-4"><CardDescription><a href={go(s.id)} onClick={e => linkClick(e, go(s.id))} className="after:absolute after:inset-0">{tabName(s)}</a></CardDescription>
              <CardTitle className="text-2xl tabular-nums">{num(s.total ?? 0)}</CardTitle></CardHeader>
            {s.role === 'tasks' && <CardContent className="px-4 text-sm text-muted-foreground">{num((s.total ?? 0) - (s.finished ?? 0))} open</CardContent>}
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader><CardTitle>{main ? tabName(main) : 'Records'} by stage</CardTitle>{main && <CardAction><Button variant="ghost" size="sm" asChild><a href={go(main.id)} onClick={e => linkClick(e, go(main.id))}>Open</a></Button></CardAction>}</CardHeader>
          <CardContent>{!main ? <p className="text-sm text-muted-foreground">No tracker yet.</p> : !stages ? <Skeleton className="h-48 w-full" /> : <StageChart stages={stages} label={`${tabName(main)} in each stage`} />}</CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Campaigns</CardTitle><CardAction><Button variant="ghost" size="sm" asChild><a href={go('campaigns')} onClick={e => linkClick(e, go('campaigns'))}>All</a></Button></CardAction></CardHeader>
          <CardContent>{!campaigns.length ? <p className="text-sm text-muted-foreground">No campaigns yet.</p> : (
            <ItemGroup className="gap-1">{campaigns.slice(0, 6).map(c => (
              <Item key={c.id} size="sm" asChild><a href={`/campaigns/${c.id}`} onClick={e => linkClick(e, `/campaigns/${c.id}`)}>
                {c.settings.icon && <ItemMedia variant="icon"><EntityIcon name={c.settings.icon} /></ItemMedia>}
                <ItemContent><ItemTitle className="line-clamp-1">{c.name}</ItemTitle><ItemDescription>{plural(c.total ?? 0, 'application')}</ItemDescription></ItemContent>
                <ItemActions><Badge variant={c.settings.open ? 'secondary' : 'outline'} className="font-normal">{c.settings.open ? 'Open' : 'Closed'}</Badge></ItemActions>
              </a></Item>
            ))}</ItemGroup>
          )}</CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Forms</CardTitle></CardHeader>
          <CardContent>{!detail ? <Skeleton className="h-24 w-full" /> : !detail.forms.length ? <p className="text-sm text-muted-foreground">No forms yet.</p> : (
            <ItemGroup className="gap-1">{detail.forms.slice(0, 6).map(f => (
              <Item key={f.id} size="sm" asChild><a href={`/forms/${f.id}`} onClick={e => linkClick(e, `/forms/${f.id}`)}>
                <ItemMedia variant="icon"><FileText /></ItemMedia>
                <ItemContent><ItemTitle className="line-clamp-1">{f.title}</ItemTitle><ItemDescription className="capitalize">{f.type}, {f.status}</ItemDescription></ItemContent>
                <ItemActions><span className="text-sm tabular-nums text-muted-foreground">{plural(f.responses, 'response')}</span></ItemActions>
              </a></Item>
            ))}</ItemGroup>
          )}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Events</CardTitle></CardHeader>
          <CardContent>{!detail ? <Skeleton className="h-24 w-full" /> : !detail.events.length ? <p className="text-sm text-muted-foreground">No events yet.</p> : (
            <ItemGroup className="gap-1">{detail.events.slice(0, 6).map(e => (
              <Item key={e.id} size="sm" asChild><a href={`/events/${e.id}`} onClick={x => linkClick(x, `/events/${e.id}`)}>
                <ItemMedia variant="icon"><CalendarDays /></ItemMedia>
                <ItemContent><ItemTitle className="line-clamp-1">{e.title}</ItemTitle><ItemDescription>{e.starts_at ? date(e.starts_at.slice(0, 10)) : 'Date to be announced'}</ItemDescription></ItemContent>
              </a></Item>
            ))}</ItemGroup>
          )}</CardContent>
        </Card>
      </div>
    </div>
  );
}

const TRACKER_KINDS: [string, string, string][] = [
  ['engagements', 'Engagements', 'Startup and corporate connects, with stages from first contact to deployment.'],
  ['deliverables', 'Deliverables', 'Events and activities delivered, as a dated list.'],
  ['partnerships', 'Partnerships', 'Partner leads, renewals and revenue on a board.'],
  ['tasks', 'Task board', 'The team\'s own to-dos with owners and due dates.'],
  ['tracker', 'General tracker', 'A blank board to shape with your own fields and stages.'],
];

const NEW_SPACE = {
  cohort: { title: 'New startup pipeline', done: 'Startup pipeline created', hint: 'NIPP cohort 2027' },
  tracker: { title: 'New tracker', done: 'Tracker created', hint: 'Startup engagements' },
};
function NewSpace({ programId, role, onClose, onCreated }: { programId: string; role: 'tracker' | 'cohort'; onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState(role === 'tracker' ? 'engagements' : role);
  const t = NEW_SPACE[role];
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { const r = await post<{ id: string }>(`/api/programs/${programId}/spaces`, { name: name.trim(), role: kind }); ok(t.done); onCreated(r.id); }
    catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => { if (!o) onClose(); }} title={t.title} className="sm:max-w-lg">
      <form onSubmit={submit}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="ns-name">Name</FieldLabel>
            <Input id="ns-name" autoFocus required maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder={t.hint} />
          </Field>
          {role === 'tracker' && (
            <Field>
              <FieldLabel>Kind</FieldLabel>
              <RadioGroup value={kind} onValueChange={setKind} className="gap-2">
                {TRACKER_KINDS.map(([k, l, d]) => (
                  <FieldLabel key={k} htmlFor={`k-${k}`} className="cursor-pointer rounded-lg border p-3 font-normal has-data-[state=checked]:border-ring has-data-[state=checked]:bg-muted/40">
                    <Field orientation="horizontal"><RadioGroupItem id={`k-${k}`} value={k} />
                      <div className="flex flex-col gap-0.5"><span className="font-medium">{l}</span><FieldDescription>{d}</FieldDescription></div></Field>
                  </FieldLabel>
                ))}
              </RadioGroup>
            </Field>
          )}
          <DialogActions>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !name.trim()}>{busy && <Spinner over />} Create</Button>
          </DialogActions>
        </FieldGroup>
      </form>
    </ResponsiveDialog>
  );
}

type MemberRow = Member & { id: string };
function Members({ id, detail, onSaved }: { id: string; detail: Detail | null; onSaved: () => void }) {
  const { boot, me } = useApp();
  const admin = isAdmin(me);
  const list = detail?.members ?? [];
  const save = (next: Member[], done: string) => put(`/api/programs/${id}/members`, { members: next }).then(() => { ok(done); onSaved(); }).catch(fail);
  const rows = useMemo(() => detail && detail.members.map(m => ({ ...m, id: m.user_id })), [detail]);
  const cols: Col<MemberRow>[] = [
    { id: 'name', label: 'Name', value: m => m.name, size: 260 },
    { id: 'email', label: 'Email', value: m => m.email, size: 280 },
    { id: 'role', label: 'Role', kind: 'choice', value: m => m.role, names: { lead: 'Lead', member: 'Member' }, size: 140, priority: true, cell: m => !admin ? (m.role === 'lead' ? 'Lead' : 'Member') : (
      <Select value={m.role} onValueChange={v => save(list.map(x => x.user_id === m.user_id ? { ...x, role: v as Member['role'] } : x), `${m.name} is now ${v === 'lead' ? 'a lead' : 'a member'}`)}>
        <SelectTrigger size="sm" aria-label={`Role of ${m.name}`} className="h-6 w-full border-transparent bg-transparent px-1 shadow-none hover:border-input"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="member">Member</SelectItem><SelectItem value="lead">Lead</SelectItem></SelectContent>
      </Select>) },
    ...(admin ? [{ id: 'remove', label: 'Remove', size: 90, cell: (m: MemberRow) => <Button variant="ghost" size="icon-xs" aria-label={`Remove ${m.name}`} onClick={() => save(list.filter(x => x.user_id !== m.user_id), `${m.name} removed`)}><X /></Button> }] : []),
  ];
  const others = boot.users.filter(u => u.role !== 'applicant' && !list.some(m => m.user_id === u.id));
  return <RowsTable id="program-members" scope="people" rows={rows} cols={cols} noun={['member', 'members']} empty={{ title: 'No members yet' }}
    actions={admin && others.length > 0 && <div className="w-64"><UserPicker label="Add a member" placeholder="Add a member" value={null} users={others}
      onChange={v => { const u = others.find(x => x.id === v); if (u) save([...list, { user_id: u.id, role: 'member', name: u.name, email: u.email }], `${u.name} added`); }} /></div>} />;
}

const KIND: Record<string, string> = { campaign: 'Campaign', cohort: 'Startup pipeline', ...ROLE_TAB, tracker: 'Tracker' };
const settingsOf = (s: Space) => s.level !== 'manage' ? spaceHome(s) : s.role === 'campaign' ? `/campaigns/${s.id}?settings=1` : s.role === 'cohort' ? `/startups/${s.id}?panel=settings` : `/programs/${s.program_id}?tab=${s.id}&panel=settings`;
const SPACE_COLS: Col<Space>[] = [
  { id: 'name', label: 'Name', value: s => s.name, size: 300 },
  { id: 'kind', label: 'Kind', kind: 'choice', value: s => s.role in KIND ? s.role : 'tracker', names: KIND, size: 150 },
  { id: 'records', label: 'Records', kind: 'number', value: s => s.total ?? 0 },
];
/** Program settings use the full width: details on the left, its trackers and campaigns on the right. */
function ProgramSettings({ program, spaces, onSaved }: { program: Program; spaces: Space[]; onSaved: () => Promise<void> }) {
  const { boot, me } = useApp();
  const [v, setV] = useState({ name: program.name, short: program.short, description: program.description, lead_id: program.lead_id ?? '' });
  const [busy, setBusy] = useState(false);
  const [confirm, dialog] = useConfirm();
  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    try { await patch(`/api/programs/${program.id}`, body); await onSaved(); ok('Program saved'); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const archive = async () => {
    if (!await confirm({ title: `Archive ${program.short}?`, description: 'The program disappears from menus. Its trackers and records are kept.', action: 'Archive program', destructive: true })) return;
    await save({ archived: true }); navigate('/programs');
  };
  return (
    <div className="grid gap-6 xl:grid-cols-5">
      <Card className="xl:col-span-2">
        <CardHeader><CardTitle>Details</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={e => { e.preventDefault(); save({ ...v, lead_id: v.lead_id || null }); }}>
            <FieldGroup>
              <Field><FieldLabel htmlFor="p-name">Name</FieldLabel><Input id="p-name" required maxLength={80} value={v.name} onChange={e => setV({ ...v, name: e.target.value })} /></Field>
              <Field><FieldLabel htmlFor="p-short">Short name</FieldLabel><Input id="p-short" maxLength={30} value={v.short} onChange={e => setV({ ...v, short: e.target.value })} /></Field>
              <Field><FieldLabel htmlFor="p-desc">What it does</FieldLabel><Textarea id="p-desc" rows={3} maxLength={500} value={v.description} onChange={e => setV({ ...v, description: e.target.value })} /></Field>
              <Field>
                <FieldLabel htmlFor="p-lead">Program lead</FieldLabel>
                <UserPicker id="p-lead" placeholder="No lead" value={v.lead_id || null} users={boot.users.filter(u => u.role !== 'applicant')} onChange={x => setV({ ...v, lead_id: x ?? '' })} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busy}>Save details</Button>
                {me.role === 'owner' && <Button type="button" variant="ghost" className="ms-auto text-destructive hover:text-destructive" onClick={archive}>Archive program</Button>}
              </div>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
      <Card className="xl:col-span-3">
        <CardHeader><CardTitle>Trackers and campaigns</CardTitle></CardHeader>
        <CardContent>
          <RowsTable id="program-spaces" scope="spaces" rows={spaces} cols={SPACE_COLS} noun={['tracker or campaign', 'trackers and campaigns']} exportName={false} views={false} height="max-h-[32rem]" href={settingsOf} />
        </CardContent>
      </Card>
      {dialog}
    </div>
  );
}
