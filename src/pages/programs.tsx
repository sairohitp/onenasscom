import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Archive, ChevronDown, Plus } from 'lucide-react';
import { api, patch, post, put } from '@/lib/api';
import { fail, isAdmin, ok, ROLE_TAB, spaceHome, useApp, type Program, type Space } from '@/lib/app';
import { date, num, plural } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { useRows } from '@/hooks/use-rows';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Alert, AlertTitle } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { CampaignTable } from '@/components/app/campaign-table';
import { CellSelect } from '@/components/app/cell-select';
import { Count, TwoPart } from '@/components/app/data-table';
import { UserPicker } from '@/components/app/fields';
import { Figures, type Figure } from '@/components/app/figures';
import { NewSpace } from '@/components/app/new-space';
import { DialogActions, ResponsiveDialog } from '@/components/app/responsive-dialog';
import { RowsTable, type Col, type Cols } from '@/components/app/rows-table';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { SpaceView } from '@/components/app/space-view';
import { ChartCard, StageChart } from '@/components/app/stage-chart';
import { NotFound, useConfirm } from '@/components/app/states';
import { PickerDialog, PickerTitle, ProgramPicker } from '@/components/app/picker';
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
  const { rows, error, reload: load } = useRows<ProgramRow>('/api/programs');
  useCrumbs([{ label: 'Work' }, { label: 'Programs' }]);
  const cols = useMemo<Cols<ProgramRow>>(() => {
    const records: Record<string, number> = {};
    for (const s of boot.spaces) if (s.program_id && s.role !== 'campaign' && s.role !== 'cohort') records[s.program_id] = (records[s.program_id] ?? 0) + (s.total ?? 0);
    return [
      { id: 'name', label: 'Program', value: p => p.short || p.name, size: 420, cell: p => <TwoPart main={p.short || p.name} sub={p.short && p.short !== p.name ? p.name : null} /> },
      { id: 'lead', label: 'Lead', kind: 'choice', value: p => p.lead, size: 180, priority: true },
      { id: 'campaigns', label: 'Campaigns', kind: 'number', value: p => p.campaigns, cell: p => <Count n={p.campaigns} to={`/programs/${p.id}?tab=campaigns`} /> },
      { id: 'cohorts', label: 'Startup pipelines', kind: 'number', value: p => p.cohorts, cell: p => <Count n={p.cohorts} to={`/startups?program=${p.id}`} /> },
      { id: 'trackers', label: 'Trackers', kind: 'number', value: p => p.trackers },
      { id: 'records', label: 'Records', kind: 'number', value: p => records[p.id] ?? 0 },
      { id: 'members', label: 'Team', kind: 'number', value: p => p.members, cell: p => <Count n={p.members} to={`/programs/${p.id}?tab=people`} /> },
      { id: 'status', label: 'Status', kind: 'choice', value: p => p.archived ? 'archived' : 'active', names: { active: 'Active', archived: 'Archived' }, size: 110, hidden: true },
      { id: 'favorite', label: 'Favorites', kind: 'bool', value: p => !!p.favourite, hidden: true, size: 100 },
      { id: 'created', label: 'Created', kind: 'moment', value: p => p.created_at, hidden: true },
    ];
  }, [boot.spaces]);
  const add = isAdmin(me) && <Button onClick={() => setQuery({ new: '1' })}><Plus /> New program</Button>;
  return (
    <Page>
      <PageHeader title="Programs" actions={add} />
      <RowsTable id="programs" rows={rows} cols={cols} noun={['program', 'programs']} error={error} reload={load} href={p => `/programs/${p.id}`} text={p => p.name} saved empty={{ title: 'No programs yet', action: add }}
        rowActions={p => [{ label: 'Open', run: () => navigate(`/programs/${p.id}`) }, isAdmin(me) && !p.archived && { label: 'Settings', run: () => navigate(`/programs/${p.id}?tab=settings`) }]} />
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
            <FormItem><FormLabel>Name</FormLabel><FormControl><Input autoFocus aria-required placeholder="Nasscom Innovation Partnership Program" {...field} /></FormControl><FormMessage /></FormItem>
          )} />
          <FormField control={form.control} name="short" render={({ field }) => (
            <FormItem><FormLabel>Short name</FormLabel><FormControl><Input placeholder="NIPP" {...field} /></FormControl><FormMessage /></FormItem>
          )} />
          <FormField control={form.control} name="description" render={({ field }) => (
            <FormItem><FormLabel>Description</FormLabel><FormControl><Textarea rows={2} {...field} /></FormControl><FormMessage /></FormItem>
          )} />
          <DialogActions>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={form.formState.isSubmitting || !form.watch('name').trim()}>{form.formState.isSubmitting && <Spinner over />} Create program</Button>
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

  const count: Record<string, number | undefined> = { campaigns: campaigns.length, people: detail?.members.length };
  return (
    <Page>
      <PageHeader title={<PickerTitle label="Change program" onClick={() => setPicking(true)}>{program.short}</PickerTitle>}
        tabs={{ value: tab, onChange: v => setQuery({ tab: v === 'overview' ? null : v, ...Object.fromEntries([...query.keys()].filter(k => k !== 'tab').map(k => [k, null])) }), items: tabs.map(([k, l]) => [k, l, count[k]]) }}
        actions={admin && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button><Plus /> New <ChevronDown /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setAdding('campaign')}>Campaign</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setAdding('cohort')}>Startup pipeline</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setAdding('tracker')}>Tracker</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>} />
      {space ? <SpaceView key={space.id} space={space} embedded />
        : tab === 'campaigns' ? <CampaignTable list={campaigns} showProgram={false} scope="campaigns" actions={admin && <Button size="sm" variant="outline" onClick={() => setAdding('campaign')}><Plus /> New campaign</Button>} />
        : tab === 'people' ? <Members id={id} detail={detail} onSaved={load} />
        : tab === 'settings' ? <ProgramSettings program={program} spaces={spaces} onSaved={reload} />
        : <Overview program={program} spaces={spaces} trackers={trackers} campaigns={campaigns} detail={detail} />}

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
      <Alert><Archive /><AlertTitle>This program is archived. Its records are kept.</AlertTitle></Alert>
    </Page>
  );
}

/** The program at a glance: what each part holds, then where its records stand and what is running. */
function Overview({ program, spaces, trackers, campaigns, detail }: { program: Program; spaces: Space[]; trackers: Space[]; campaigns: Space[]; detail: Detail | null }) {
  const main = trackers.find(s => s.role === 'engagements') ?? trackers.find(s => s.role !== 'tasks'), cohorts = spaces.filter(s => s.role === 'cohort');
  const [stages, setStages] = useState<{ name: string; count: number }[] | null>(null);
  useEffect(() => { if (main) api(`/api/spaces/${main.id}/meta`).then(m => setStages(m.stages)).catch(() => setStages([])); }, [main?.id]);
  const go = (tab: string) => `/programs/${program.id}?tab=${tab}`;
  return (
    <div className="flex flex-col gap-4">
      <Figures label={program.short} items={[...trackers.map((s): Figure => s.role === 'tasks' ? ['Open tasks', (s.total ?? 0) - (s.finished ?? 0), go(s.id)] : [tabName(s), s.total ?? 0, go(s.id)]),
        ...cohorts.map((s): Figure => [s.name, s.total ?? 0, `/startups/${s.id}`]), !!campaigns.length && ['Applications', campaigns.reduce((a, c) => a + (c.total ?? 0), 0), go('campaigns')]]} />
      <div className="grid gap-3 lg:grid-cols-2 min-[1700px]:grid-cols-4">
        {main && <ChartCard title={`${tabName(main)} by stage`} empty={!!stages && !stages.some(s => s.count)}>{!stages ? <Skeleton className="h-48 w-full" /> : <StageChart stages={stages} label={`${tabName(main)} by stage`} />}</ChartCard>}
        <Short title="Campaigns" to={go('campaigns')} rows={campaigns.map(c => ({ id: c.id, to: `/campaigns/${c.id}`, name: c.name, icon: c.settings.icon, side: c.settings.open ? `${num(c.total)}, open` : `${num(c.total)}, closed` }))} />
        <Short title="Forms" to={`/forms?program=${program.id}`} rows={detail && detail.forms.map(f => ({ id: f.id, to: `/forms/${f.id}`, name: f.title, side: plural(f.responses, 'response') }))} />
        <Short title="Events" to={`/events?program=${program.id}`} rows={detail && detail.events.map(e => ({ id: e.id, to: `/events/${e.id}`, name: e.title, side: e.starts_at ? date(e.starts_at.slice(0, 10)) : 'No date yet' }))} />
      </div>
    </div>
  );
}

/** The first few of a set, each on one line, with a link to all of them. */
function Short({ title, to, rows }: { title: string; to: string; rows: { id: string; to: string; name: string; side: string; icon?: string }[] | null }) {
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle>{!!rows && rows.length > 8 && <CardAction><a className="text-primary hover:underline" href={to} onClick={e => linkClick(e, to)}>All {num(rows.length)}</a></CardAction>}</CardHeader>
      <CardContent>{!rows ? <Skeleton className="h-24 w-full" /> : !rows.length ? <p className="text-muted-foreground">None yet</p> : (
        <ul className="-my-1">{rows.slice(0, 8).map(r => (
          <li key={r.id} className="flex items-center gap-2 border-b py-1 last:border-b-0"><EntityIcon name={r.icon} className="size-4 shrink-0" />
            <a href={r.to} onClick={e => linkClick(e, r.to)} className="min-w-0 flex-1 truncate hover:underline">{r.name}</a><span className="shrink-0 tabular-nums text-muted-foreground">{r.side}</span></li>
        ))}</ul>
      )}</CardContent>
    </Card>
  );
}

type MemberRow = Member & { id: string };
const MEMBER_ROLE: Record<string, string> = { lead: 'Lead', member: 'Member' };
function Members({ id, detail, onSaved }: { id: string; detail: Detail | null; onSaved: () => void }) {
  const { boot, me } = useApp();
  const [adding, setAdding] = useState(false);
  const admin = isAdmin(me);
  const list = detail?.members ?? [];
  const save = (next: Member[], done: string) => put(`/api/programs/${id}/members`, { members: next }).then(() => { ok(done); onSaved(); }).catch(fail);
  const setRole = (m: Member, role: string) => save(list.map(x => x.user_id === m.user_id ? { ...x, role: role as Member['role'] } : x), `${m.name} is now a ${MEMBER_ROLE[role]!.toLowerCase()}`);
  const rows = useMemo(() => detail && detail.members.map(m => ({ ...m, id: m.user_id })), [detail]);
  const cols: Cols<MemberRow> = [
    { id: 'name', label: 'Name', value: m => m.name, size: 260 },
    { id: 'email', label: 'Email', value: m => m.email, size: 280 },
    { id: 'role', label: 'Role', kind: 'choice', value: m => m.role, names: MEMBER_ROLE, size: 120, priority: true, cell: m => <CellSelect disabled={!admin} label={`Role of ${m.name}`} value={m.role} names={MEMBER_ROLE} onChange={v => setRole(m, v)} /> },
  ];
  const others = boot.users.filter(u => u.role !== 'applicant' && !list.some(m => m.user_id === u.id));
  const add = admin && <Button size="sm" variant="outline" disabled={!detail || !others.length} onClick={() => setAdding(true)}><Plus /> Add member</Button>;
  return <>
    <RowsTable id="program-members" scope="people" rows={rows} cols={cols} noun={['member', 'members']} empty={{ title: 'No members yet', action: add }} actions={add}
      rowActions={m => admin ? [{ label: m.role === 'lead' ? 'Make a member' : 'Make a lead', run: () => { setRole(m, m.role === 'lead' ? 'member' : 'lead'); } }, { label: 'Remove', run: () => { save(list.filter(x => x.user_id !== m.user_id), `${m.name} removed`); }, destructive: true }] : []} />
    <PickerDialog open={adding} onOpenChange={setAdding} title="Add member" noun={['person', 'people']} statuses={false} local={others.map(u => ({ id: u.id, name: u.name, sub: u.email, label: '', active: true }))}
      onPick={r => { const u = others.find(x => x.id === r?.id); if (u) save([...list, { user_id: u.id, role: 'member', name: u.name, email: u.email }], `${u.name} added`); }} />
  </>;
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
  const changed = v.name !== program.name || v.short !== program.short || v.description !== program.description || v.lead_id !== (program.lead_id ?? '');
  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    try { await patch(`/api/programs/${program.id}`, body); await onSaved(); ok('Program saved'); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const archive = async () => {
    if (!await confirm({ title: `Archive ${program.short}?`, description: 'The program disappears from menus. Its trackers and records are kept.', action: 'Archive program', destructive: true })) return;
    await save({ archived: true }); navigate('/programs');
  };
  return (
    <div className="grid gap-3 xl:grid-cols-5">
      <Card className="xl:col-span-2">
        <CardHeader><CardTitle>Details</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={e => { e.preventDefault(); save({ ...v, lead_id: v.lead_id || null }); }}>
            <FieldGroup>
              <Field><FieldLabel htmlFor="p-name">Name</FieldLabel><Input id="p-name" required maxLength={80} value={v.name} onChange={e => setV({ ...v, name: e.target.value })} /></Field>
              <Field><FieldLabel htmlFor="p-short">Short name</FieldLabel><Input id="p-short" maxLength={30} value={v.short} onChange={e => setV({ ...v, short: e.target.value })} /></Field>
              <Field><FieldLabel htmlFor="p-desc">Description</FieldLabel><Textarea id="p-desc" rows={3} maxLength={500} value={v.description} onChange={e => setV({ ...v, description: e.target.value })} /></Field>
              <Field>
                <FieldLabel htmlFor="p-lead">Program lead</FieldLabel>
                <UserPicker id="p-lead" placeholder="No lead" value={v.lead_id || null} users={boot.users.filter(u => u.role !== 'applicant')} onChange={x => setV({ ...v, lead_id: x ?? '' })} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busy || !changed}>{busy && <Spinner over />} Save</Button>
                {me.role === 'owner' && <Button type="button" variant="ghost" className="ms-auto" onClick={archive}>Archive program</Button>}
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
