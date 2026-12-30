import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Archive, CalendarDays, FileText, Layers, Plus, Settings, Trash2, UserPlus } from 'lucide-react';
import { api, patch, post, put } from '@/lib/api';
import { fail, isAdmin, ok, ROLE_TAB, useApp, type Program, type Space } from '@/lib/app';
import { date, initials, num, plural } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Alert, AlertTitle } from '@/components/ui/alert';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { CampaignTable } from '@/components/app/campaign-table';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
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

function ProgramList() {
  const { boot, me, reload } = useApp();
  const [adding, setAdding] = useState(false);
  const [members, setMembers] = useState<Record<string, Member[]>>({});
  useCrumbs([{ label: 'Work' }, { label: 'Programs' }]);
  // Members are per program; a handful of programs, so fetch each once for the cards.
  useEffect(() => { boot.programs.forEach(p => api<Detail>(`/api/programs/${p.id}`).then(d => setMembers(m => ({ ...m, [p.id]: d.members }))).catch(() => {})); }, [boot.programs]);
  const spacesOf = (p: Program) => boot.spaces.filter(s => s.program_id === p.id);

  return (
    <Page>
      <PageHeader title="Programs"
        actions={isAdmin(me) && <Button onClick={() => setAdding(true)}><Plus /> New program</Button>} />
      {!boot.programs.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Layers /></EmptyMedia><EmptyTitle>No programs yet</EmptyTitle><EmptyDescription>Create the first program to give its team trackers and campaigns.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {boot.programs.map(p => {
            const sp = spacesOf(p), campaigns = sp.filter(s => s.role === 'campaign'), trackers = sp.filter(s => s.role !== 'campaign' && s.role !== 'cohort');
            const team = members[p.id], lead = team?.find(m => m.role === 'lead') ?? boot.users.find(u => u.id === p.lead_id);
            return (
              <Card key={p.id} className="relative gap-4 transition-colors hover:bg-muted/30">
                <CardHeader>
                  <CardTitle><a href={`/programs/${p.id}`} onClick={e => linkClick(e, `/programs/${p.id}`)} className="after:absolute after:inset-0 hover:underline">{p.short}</a></CardTitle>
                  <CardDescription className="line-clamp-2">{p.name !== p.short ? p.name : p.description}</CardDescription>
                </CardHeader>
                <CardContent>
                  <dl className="grid grid-cols-3 gap-2 text-sm">
                    <div><dt className="text-muted-foreground">Records</dt><dd className="text-lg font-semibold tabular-nums">{num(trackers.reduce((a, s) => a + (s.total ?? 0), 0))}</dd></div>
                    <div><dt className="text-muted-foreground">Trackers</dt><dd className="text-lg font-semibold tabular-nums">{trackers.length}</dd></div>
                    <div><dt className="text-muted-foreground">Campaigns</dt><dd className="text-lg font-semibold tabular-nums">{campaigns.length}</dd></div>
                  </dl>
                </CardContent>
                <CardFooter className="relative z-10 min-h-8 gap-3 text-sm text-muted-foreground">
                  {team === undefined ? <Skeleton className="h-6 w-24" /> : team.length ? <>
                    <AvatarGroup>
                      {team.slice(0, 4).map(m => <Avatar key={m.user_id} className="size-7"><AvatarFallback className="text-xs" title={m.name}>{initials(m.name)}</AvatarFallback></Avatar>)}
                      {team.length > 4 && <AvatarGroupCount className="size-7 text-xs">+{team.length - 4}</AvatarGroupCount>}
                    </AvatarGroup>
                    <span className="truncate">{lead ? `Led by ${lead.name}` : plural(team.length, 'member')}</span>
                  </> : <span>No members yet</span>}
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
      {adding && <NewProgram onClose={() => setAdding(false)} onCreated={async pid => { await reload(); navigate(`/programs/${pid}`); }} />}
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
        <form onSubmit={submit} className="space-y-5 pb-4 sm:pb-0">
          <FormField control={form.control} name="name" render={({ field }) => (
            <FormItem><FormLabel>Name</FormLabel><FormControl><Input autoFocus placeholder="Nasscom Innovation Partnership Program" {...field} /></FormControl><FormMessage /></FormItem>
          )} />
          <FormField control={form.control} name="short" render={({ field }) => (
            <FormItem><FormLabel>Short name <span className="font-normal text-muted-foreground">(optional)</span></FormLabel><FormControl><Input placeholder="NIPP" {...field} /></FormControl><FormDescription>Shown in menus and tables.</FormDescription><FormMessage /></FormItem>
          )} />
          <FormField control={form.control} name="description" render={({ field }) => (
            <FormItem><FormLabel>What it does <span className="font-normal text-muted-foreground">(optional)</span></FormLabel><FormControl><Textarea rows={2} {...field} /></FormControl><FormMessage /></FormItem>
          )} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting && <Spinner />} Create program</Button>
          </div>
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
            : tab === 'campaigns' ? <CampaignTable list={campaigns} showProgram={false} />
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
      <PageHeader title={program.short} actions={canRestore && <Button onClick={restore} disabled={busy}>{busy && <Spinner />} Restore</Button>} />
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
  cohort: { title: 'New startup pipeline', done: 'Startup pipeline created', hint: 'NIPP cohort 2027', description: 'Holds startups onboarded from a campaign, with their profile, documents, milestones, fundings and mentoring.' },
  tracker: { title: 'New tracker', done: 'Tracker created', hint: 'Startup engagements', description: undefined },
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
      <form onSubmit={submit} className="pb-4 sm:pb-0">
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
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !name.trim()}>{busy && <Spinner />} Create</Button>
          </div>
        </FieldGroup>
      </form>
    </ResponsiveDialog>
  );
}

function Members({ id, detail, onSaved }: { id: string; detail: Detail | null; onSaved: () => void }) {
  const { boot, me } = useApp();
  const admin = isAdmin(me);
  if (!detail) return <Skeleton className="h-40 w-full" />;
  const list = detail.members;
  const save = (next: Member[]) => put(`/api/programs/${id}/members`, { members: next }).then(() => { ok('Members saved'); onSaved(); }).catch(fail);
  const others = boot.users.filter(u => u.role !== 'applicant' && !list.some(m => m.user_id === u.id));
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <p className="text-sm text-muted-foreground">The people who run this program. Everyone on the Nasscom team can still see its records.</p>
      {!list.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><UserPlus /></EmptyMedia><EmptyTitle>No members yet</EmptyTitle><EmptyDescription>Add the people who run this program, and mark its lead.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead className="w-40">Role</TableHead>{admin && <TableHead className="w-12"><span className="sr-only">Remove</span></TableHead>}</TableRow></TableHeader>
            <TableBody>{list.map(m => (
              <TableRow key={m.user_id}>
                <TableCell className="font-medium"><div className="flex items-center gap-2"><Avatar className="size-7"><AvatarFallback className="text-xs">{initials(m.name)}</AvatarFallback></Avatar>{m.name}</div></TableCell>
                <TableCell className="text-muted-foreground">{m.email}</TableCell>
                <TableCell>{admin ? (
                  <Select value={m.role} onValueChange={v => save(list.map(x => x.user_id === m.user_id ? { ...x, role: v as Member['role'] } : x))}>
                    <SelectTrigger size="sm" aria-label={`Role of ${m.name}`} className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="member">Member</SelectItem><SelectItem value="lead">Lead</SelectItem></SelectContent>
                  </Select>
                ) : m.role === 'lead' ? 'Lead' : 'Member'}</TableCell>
                {admin && <TableCell><Button variant="ghost" size="icon-sm" aria-label={`Remove ${m.name}`} onClick={() => save(list.filter(x => x.user_id !== m.user_id))}><Trash2 /></Button></TableCell>}
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
      {admin && others.length > 0 && (
        <Field className="max-w-sm">
          <FieldLabel htmlFor="add-member">Add a team member</FieldLabel>
          <Select value="" onValueChange={v => { const u = boot.users.find(x => x.id === v); if (u) save([...list, { user_id: u.id, role: 'member', name: u.name, email: u.email }]); }}>
            <SelectTrigger id="add-member" className="w-full"><SelectValue placeholder="Choose a person" /></SelectTrigger>
            <SelectContent>{others.map(u => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      )}
    </div>
  );
}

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
    if (!await confirm({ title: `Archive ${program.short}?`, description: 'The program disappears from menus. Its trackers and records stay in the database.', action: 'Archive program', destructive: true })) return;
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
              <Field><FieldLabel htmlFor="p-desc">What it does <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Textarea id="p-desc" rows={3} maxLength={500} value={v.description} onChange={e => setV({ ...v, description: e.target.value })} /></Field>
              <Field>
                <FieldLabel htmlFor="p-lead">Program lead <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel>
                <Select value={v.lead_id || '__none'} onValueChange={x => setV({ ...v, lead_id: x === '__none' ? '' : x })}>
                  <SelectTrigger id="p-lead" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="__none">No lead</SelectItem>{boot.users.filter(u => u.role !== 'applicant').map(u => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent>
                </Select>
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
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Kind</TableHead><TableHead className="text-end">Records</TableHead><TableHead className="w-44"><span className="sr-only">Settings</span></TableHead></TableRow></TableHeader>
              <TableBody>{spaces.map(s => {
                const to = s.role === 'campaign' ? `/campaigns/${s.id}?panel=settings` : s.role === 'cohort' ? `/startups/${s.id}?panel=settings` : `/programs/${program.id}?tab=${s.id}&panel=settings`;
                return (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium">{s.name}</TableCell>
                    <TableCell className="text-muted-foreground">{s.role === 'campaign' ? 'Campaign' : s.role === 'cohort' ? 'Startup pipeline' : ROLE_TAB[s.role] || 'Tracker'}</TableCell>
                    <TableCell className="text-end tabular-nums">{num(s.total ?? 0)}</TableCell>
                    <TableCell className="text-end">{s.level === 'manage' && <Button variant="ghost" size="sm" asChild><a href={to} onClick={e => linkClick(e, to)}><Settings /> Fields and stages</a></Button>}</TableCell>
                  </TableRow>
                );
              })}</TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      {dialog}
    </div>
  );
}
