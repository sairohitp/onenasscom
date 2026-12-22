import { useEffect, useState } from 'react';
import { Plus, Rocket, Search, Trash2 } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, ok, useApp, type Item, type Space } from '@/lib/app';
import { date, num, plural } from '@/lib/format';
import { linkClick, setQuery, useLocation } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Item as Row, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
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
import { SpaceView } from '@/components/app/space-view';
import { StageChart } from '@/components/app/stage-chart';
import { NotFound, useConfirm } from '@/components/app/states';
import { MailLog, PipelineMeetings, tabLabel, useCount } from '@/components/app/pipeline';
import { CONNECT_KINDS, STARTUP_STATUS, StatusChips } from '@/components/app/startups';
import { TaskDialog, TaskList } from '@/pages/me';

export default function Startups({ path }: { path: string }) {
  const id = path.match(/^\/startups\/([^/]+)/)?.[1];
  return id ? <StartupPipeline key={id} id={id} /> : <PipelineList kind="startups" />;
}

/** Startup pipelines across programs; also the chooser for Mentoring. */
export function PipelineList({ kind }: { kind: 'startups' | 'mentoring' }) {
  const { boot } = useApp();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 150).toLowerCase();
  useCrumbs([{ label: 'Work' }, { label: kind === 'startups' ? 'Startups' : 'Mentoring' }]);
  const all = boot.spaces.filter(s => s.role === 'cohort');
  const list = all.filter(s => !dq || s.name.toLowerCase().includes(dq));
  const base = kind === 'startups' ? '/startups' : '/mentoring';
  return (
    <Page>
      <PageHeader title={kind === 'startups' ? 'Startups' : 'Mentoring'} description={kind === 'startups'
        ? 'Startup pipelines: startups onboarded into a program, with their milestones, documents, fundings and meetings. Create one from its program.'
        : 'Mentors and the startups they work with, per startup pipeline.'} />
      <InputGroup className="h-8 w-full sm:w-80">
        <InputGroupAddon><Search /></InputGroupAddon>
        <InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${plural(all.length, 'startup pipeline')}`} aria-label="Search startup pipelines" />
      </InputGroup>
      {!list.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Rocket /></EmptyMedia><EmptyTitle>No startup pipelines {all.length ? 'match' : 'yet'}</EmptyTitle>
          <EmptyDescription>{all.length ? 'Clear the search.' : 'Open a program and choose New startup pipeline. Onboarding applications from a campaign fills it.'}</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <ItemGroup className="max-w-4xl gap-2">{list.map(s => {
          const program = boot.programs.find(p => p.id === s.program_id);
          return (
            <Row key={s.id} variant="outline" asChild><a href={`${base}/${s.id}`} onClick={e => linkClick(e, `${base}/${s.id}`)}>
              <ItemContent><ItemTitle>{s.name}</ItemTitle><ItemDescription>{program ? program.short : 'No program'}</ItemDescription></ItemContent>
              <ItemActions><span className="tabular-nums text-muted-foreground">{plural(s.total ?? 0, 'startup')}</span></ItemActions>
            </a></Row>
          );
        })}</ItemGroup>
      )}
    </Page>
  );
}

const TABS = ['startups', 'tasks', 'milestones', 'evaluations', 'fundings', 'meetings', 'connects', 'analytics', 'mails'] as const;

/** One startup pipeline (FIG. 21): nine tabs, following the Applications pattern. */
function StartupPipeline({ id }: { id: string }) {
  const { boot } = useApp();
  const { query } = useLocation();
  const space = boot.spaces.find(s => s.id === id && s.role === 'cohort');
  const program = boot.programs.find(p => p.id === space?.program_id);
  const [pendingConnects] = useCount(space ? `/api/spaces/${id}/connects?status=pending` : null);
  const tab = (TABS as readonly string[]).includes(query.get('tab') ?? '') ? query.get('tab')! : 'startups';
  useCrumbs(space ? [{ label: 'Startups', to: '/startups' }, ...(program ? [{ label: program.short, to: `/programs/${program.id}` }] : []), { label: space.name }] : [{ label: 'Not found' }]);
  if (!space) return <NotFound what="startup pipeline" />;
  const can = space.level !== 'view';
  const openItem = (item: string) => setQuery({ tab: null, item });
  return (
    <Page>
      <PageHeader title={space.name} description={program ? `${program.short} startup pipeline` : 'Startup pipeline'}
        actions={<Button variant="outline" asChild><a href={`/mentoring/${space.id}`} onClick={e => linkClick(e, `/mentoring/${space.id}`)}>Mentoring</a></Button>} />
      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'startups' ? null : v, item: null, panel: null, status: null })} className="gap-4">
        <ScrollArea className="w-full"><TabsList>
          <TabsTrigger value="startups">Startups</TabsTrigger><TabsTrigger value="tasks">Tasks</TabsTrigger><TabsTrigger value="milestones">Milestones</TabsTrigger>
          <TabsTrigger value="evaluations">Evaluations</TabsTrigger><TabsTrigger value="fundings">Fundings</TabsTrigger><TabsTrigger value="meetings">Meetings</TabsTrigger>
          <TabsTrigger value="connects">{tabLabel('Connects', pendingConnects)}</TabsTrigger><TabsTrigger value="analytics">Analytics</TabsTrigger><TabsTrigger value="mails">Announcement log</TabsTrigger>
        </TabsList><ScrollBar orientation="horizontal" /></ScrollArea>
        <TabsContent value="startups" className="min-w-0">
          <SpaceView space={space} embedded intro={<StatusChips value={query.get('status')} onChange={v => setQuery({ status: v })} />} />
        </TabsContent>
        <TabsContent value="tasks" className="max-w-4xl"><PipelineTasks space={space} can={can} /></TabsContent>
        <TabsContent value="milestones"><PipelineMilestones space={space} onOpen={openItem} /></TabsContent>
        <TabsContent value="evaluations"><Evaluations space={space} onOpen={openItem} /></TabsContent>
        <TabsContent value="fundings"><Fundings space={space} can={can} onOpen={openItem} /></TabsContent>
        <TabsContent value="meetings"><PipelineMeetings space={space} onOpen={openItem} statuses /></TabsContent>
        <TabsContent value="connects"><Connects space={space} can={can} onOpen={openItem} /></TabsContent>
        <TabsContent value="analytics"><Analytics space={space} /></TabsContent>
        <TabsContent value="mails" className="min-w-0"><MailLog space={space} /></TabsContent>
      </Tabs>
    </Page>
  );
}

// ------------------------------------------------------------------------------------------- shared bits

/** Type at least three characters to find a startup in this pipeline (FIG. 22). */
export function StartupPicker({ space, value, onChange }: { space: Space; value: Item | null; onChange: (i: Item) => void }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 200);
  const [rows, setRows] = useState<Item[]>([]);
  useEffect(() => {
    if (dq.trim().length < 3) { setRows([]); return; }
    api<{ rows: Item[] }>(`/api/spaces/${space.id}/items?q=${encodeURIComponent(dq.trim())}&limit=20&sort=title&dir=asc`).then(r => setRows(r.rows)).catch(fail);
  }, [dq, space.id]);
  return (
    <Command shouldFilter={false} className="rounded-lg border">
      <CommandInput value={q} onValueChange={setQ} placeholder={value ? value.title : 'Start typing a startup name (3 letters or more)'} />
      <CommandList className="max-h-48">
        {dq.trim().length >= 3 && <CommandEmpty>No startup found.</CommandEmpty>}
        <CommandGroup>{rows.map(i => <CommandItem key={i.id} value={i.id} onSelect={() => { onChange(i); setQ(''); }}>{i.title}{i.data.founder_name ? <span className="ms-auto text-muted-foreground">{i.data.founder_name}</span> : null}</CommandItem>)}</CommandGroup>
      </CommandList>
    </Command>
  );
}

function Tiles({ items }: { items: [string, string | number][] }) {
  return (
    <dl className="grid max-w-4xl grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map(([k, v]) => <div key={k} className="rounded-lg border px-3 py-2"><dt className="text-muted-foreground">{k}</dt><dd className="text-lg font-semibold tabular-nums">{typeof v === 'number' ? num(v) : v}</dd></div>)}
    </dl>
  );
}

// ------------------------------------------------------------------------------------------- tabs

function PipelineTasks({ space, can }: { space: Space; can: boolean }) {
  const [picking, setPicking] = useState(false);
  const [item, setItem] = useState<Item | null>(null);
  const [adding, setAdding] = useState(false);
  const [v, setV] = useState(0);
  return (
    <div className="flex flex-col gap-3">
      {can && <Button size="sm" className="self-end" onClick={() => { setItem(null); setPicking(true); }}><Plus /> Add new task</Button>}
      <TaskList key={v} url={`/api/me/tasks?space=${space.id}`} canAdd={false} />
      {picking && (
        <ResponsiveDialog open onOpenChange={o => !o && setPicking(false)} title="Which startup is the task for?" className="sm:max-w-md">
          <div className="flex flex-col gap-3 pb-4 sm:pb-0">
            <StartupPicker space={space} value={item} onChange={setItem} />
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setPicking(false)}>Cancel</Button><Button disabled={!item} onClick={() => { setPicking(false); setAdding(true); }}>Continue</Button></div>
          </div>
        </ResponsiveDialog>
      )}
      {adding && item && <TaskDialog itemId={item.id} founder={item.applicant_id ? { id: item.applicant_id, name: String(item.data.founder_name || 'Founder') } : null}
        onClose={() => setAdding(false)} onSaved={() => { setAdding(false); setV(x => x + 1); }} />}
    </div>
  );
}

type MilestoneRow = { id: string; item_id: string; startup: string; title: string; due_on: string | null; status: string; frozen: number };
const MS_LABEL: Record<string, string> = { todo: 'To do', in_progress: 'In progress', done: 'Done' };
function PipelineMilestones({ space, onOpen }: { space: Space; onOpen: (id: string) => void }) {
  const [status, setStatus] = useState('all');
  const [rows, setRows] = useState<MilestoneRow[] | null>(null);
  useEffect(() => { setRows(null); api<{ rows: MilestoneRow[] }>(`/api/spaces/${space.id}/milestones${status === 'all' ? '' : `?status=${status}`}`).then(r => setRows(r.rows)).catch(fail); }, [space.id, status]);
  return (
    <div className="flex max-w-5xl flex-col gap-3">
      <p className="text-muted-foreground">Milestones are set on each startup's profile. Freeze or unfreeze a startup's scope from the Startups tab by selecting it.</p>
      <ToggleGroup type="single" variant="outline" size="sm" value={status} onValueChange={v => v && setStatus(v)} aria-label="Milestone status" className="self-start">
        <ToggleGroupItem value="all">All</ToggleGroupItem>{Object.entries(MS_LABEL).map(([k, l]) => <ToggleGroupItem key={k} value={k}>{l}</ToggleGroupItem>)}
      </ToggleGroup>
      {!rows ? <Skeleton className="h-40 w-full" /> : !rows.length ? <Empty className="border"><EmptyHeader><EmptyTitle>No milestones found</EmptyTitle><EmptyDescription>Open a startup and add milestones on its Milestones tab.</EmptyDescription></EmptyHeader></Empty> : (
        <Table>
          <TableHeader><TableRow><TableHead>Startup</TableHead><TableHead>Milestone</TableHead><TableHead>Due</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map(m => (
            <TableRow key={m.id} className="cursor-pointer" onClick={() => onOpen(m.item_id)}>
              <TableCell className="font-medium">{m.startup}{m.frozen ? <Badge variant="outline" className="ms-2 font-normal">Frozen</Badge> : null}</TableCell>
              <TableCell>{m.title}</TableCell><TableCell className="tabular-nums">{m.due_on ? date(m.due_on) : ''}</TableCell><TableCell>{MS_LABEL[m.status]}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
      )}
    </div>
  );
}

type EvalRow = { id: string; item_id: string; startup: string; evaluator: string | null; stage: string | null; total: number; comment: string; at: number };
function Evaluations({ space, onOpen }: { space: Space; onOpen: (id: string) => void }) {
  const [rows, setRows] = useState<EvalRow[] | null>(null);
  useEffect(() => { api<{ rows: EvalRow[] }>(`/api/spaces/${space.id}/evaluations`).then(r => setRows(r.rows)).catch(fail); }, [space.id]);
  if (!rows) return <Skeleton className="h-40 w-full max-w-5xl" />;
  const startups = new Set(rows.map(r => r.item_id)).size;
  return (
    <div className="flex max-w-5xl flex-col gap-3">
      <Tiles items={[['Scores given', rows.length], ['Startups scored', startups], ['Evaluators', new Set(rows.map(r => r.evaluator)).size], ['Average score', rows.length ? (rows.reduce((a, r) => a + r.total, 0) / rows.length).toFixed(1) : '0']]} />
      <p className="text-muted-foreground">Scores are given on each startup's Evaluation tab when the pipeline has scoring criteria (Fields and stages).</p>
      {!rows.length ? <Empty className="border"><EmptyHeader><EmptyTitle>No evaluations yet</EmptyTitle></EmptyHeader></Empty> : (
        <Table>
          <TableHeader><TableRow><TableHead>Startup</TableHead><TableHead>Evaluator</TableHead><TableHead className="text-end">Score</TableHead><TableHead>Comment</TableHead><TableHead>When</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map(r => (
            <TableRow key={r.id} className="cursor-pointer" onClick={() => onOpen(r.item_id)}>
              <TableCell className="font-medium">{r.startup}</TableCell><TableCell>{r.evaluator}</TableCell><TableCell className="text-end tabular-nums">{r.total}</TableCell>
              <TableCell className="max-w-xs truncate text-muted-foreground">{r.comment}</TableCell><TableCell className="tabular-nums">{date(r.at)}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
      )}
    </div>
  );
}

type FundingRow = { id: string; item_id: string; startup: string; kind: string; fund: string; amount: number | null; status: string; on_date: string | null; notes: string };
const FUND_STATUS: Record<string, string> = { nominated: 'Nominated', approved: 'Approved', rejected: 'Rejected', disbursed: 'Disbursed' };
function Fundings({ space, can, onOpen }: { space: Space; can: boolean; onOpen: (id: string) => void }) {
  const [kind, setKind] = useState<'nomination' | 'recipient'>('nomination');
  const [d, setD] = useState<{ rows: FundingRow[]; summary: { startups: number; funds: number; amount: number } } | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirm, dialog] = useConfirm();
  const load = () => api(`/api/spaces/${space.id}/fundings?kind=${kind}`).then(setD).catch(fail);
  useEffect(() => { setD(null); load(); }, [space.id, kind]);
  const setStatus = (f: FundingRow, status: string) => patch(`/api/fundings/${f.id}`, { status }).then(load).catch(fail);
  const remove = async (f: FundingRow) => { if (await confirm({ title: `Remove ${f.fund} for ${f.startup}?`, action: 'Remove', destructive: true })) del(`/api/fundings/${f.id}`).then(load).catch(fail); };
  return (
    <div className="flex max-w-5xl flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={kind} onValueChange={v => v && setKind(v as typeof kind)} aria-label="Fundings">
          <ToggleGroupItem value="nomination">Nominations</ToggleGroupItem><ToggleGroupItem value="recipient">Recipients</ToggleGroupItem>
        </ToggleGroup>
        {can && <Button size="sm" className="ms-auto" onClick={() => setAdding(true)}><Plus /> Add {kind === 'nomination' ? 'nomination' : 'recipient'}</Button>}
      </div>
      {!d ? <Skeleton className="h-40 w-full" /> : <>
        <Tiles items={[['Unique startups', d.summary.startups], ['Unique funds', d.summary.funds], ['Total amount (INR)', num(d.summary.amount)]]} />
        {!d.rows.length ? <Empty className="border"><EmptyHeader><EmptyTitle>No {kind === 'nomination' ? 'nominations' : 'recipients'} found</EmptyTitle></EmptyHeader></Empty> : (
          <Table>
            <TableHeader><TableRow><TableHead>Startup</TableHead><TableHead>Fund or grant</TableHead><TableHead className="text-end">Amount (INR)</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{d.rows.map(f => (
              <TableRow key={f.id}>
                <TableCell><button type="button" className="font-medium underline-offset-4 hover:underline" onClick={() => onOpen(f.item_id)}>{f.startup}</button></TableCell>
                <TableCell>{f.fund}</TableCell><TableCell className="text-end tabular-nums">{f.amount == null ? '' : num(f.amount)}</TableCell><TableCell className="tabular-nums">{f.on_date ? date(f.on_date) : ''}</TableCell>
                <TableCell>
                  <Select value={f.status} onValueChange={v => setStatus(f, v)} disabled={!can}><SelectTrigger size="sm" className="h-7 w-32" aria-label="Status"><SelectValue /></SelectTrigger>
                    <SelectContent>{Object.entries(FUND_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
                </TableCell>
                <TableCell className="text-end">{can && <Button variant="ghost" size="icon-sm" aria-label="Remove" onClick={() => remove(f)}><Trash2 /></Button>}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        )}
      </>}
      {adding && <FundingDialog space={space} kind={kind} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
      {dialog}
    </div>
  );
}

function FundingDialog({ space, kind, onClose, onSaved }: { space: Space; kind: string; onClose: () => void; onSaved: () => void }) {
  const [item, setItem] = useState<Item | null>(null);
  const [v, setV] = useState({ fund: '', fund_id: '', amount: '', on_date: '', status: kind === 'recipient' ? 'disbursed' : 'nominated', notes: '' });
  const [funds, setFunds] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ funds: { id: string; name: string }[] }>('/api/funds').then(r => setFunds(r.funds)).catch(() => setFunds([])); }, []);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!item) return; setBusy(true);
    try { await post(`/api/spaces/${space.id}/fundings`, { ...v, fund_id: v.fund_id || null, kind, item_id: item.id }); ok('Saved'); onSaved(); } catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={kind === 'recipient' ? 'Add funding recipient' : 'Add nomination'} className="sm:max-w-md">
      <form onSubmit={save} className="flex flex-col gap-3 pb-4 sm:pb-0">
        <Field><FieldLabel>Startup{item ? `: ${item.title}` : ''}</FieldLabel><StartupPicker space={space} value={item} onChange={setItem} /></Field>
        {funds.length > 0 && <Field><FieldLabel htmlFor="fd-l">Fund</FieldLabel>
          <Select value={v.fund_id || 'other'} onValueChange={id => setV({ ...v, fund_id: id === 'other' ? '' : id, fund: funds.find(f => f.id === id)?.name ?? '' })}><SelectTrigger id="fd-l" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{funds.map(f => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}<SelectItem value="other">Another fund or grant</SelectItem></SelectContent></Select></Field>}
        {!v.fund_id && <Field><FieldLabel htmlFor="fd-f">{funds.length ? 'Name of the fund or grant' : 'Fund or grant'}</FieldLabel><Input id="fd-f" required maxLength={120} value={v.fund} onChange={e => setV({ ...v, fund: e.target.value })} /></Field>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="fd-a">Amount (INR)</FieldLabel><Input id="fd-a" inputMode="decimal" value={v.amount} onChange={e => setV({ ...v, amount: e.target.value.replace(/[^\d.]/g, '') })} /></Field>
          <Field><FieldLabel htmlFor="fd-d">Date</FieldLabel><Input id="fd-d" type="date" value={v.on_date} onChange={e => setV({ ...v, on_date: e.target.value })} /></Field>
        </div>
        <Field><FieldLabel htmlFor="fd-n">Notes</FieldLabel><Textarea id="fd-n" rows={2} value={v.notes} onChange={e => setV({ ...v, notes: e.target.value })} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !item || !v.fund.trim()}>{busy && <Spinner />} Save</Button></div>
      </form>
    </ResponsiveDialog>
  );
}

type ConnectRow = { id: string; item_id: string; startup: string; kind: string; message: string; status: string; response: string; user_name: string | null; at: number };
function Connects({ space, can, onOpen }: { space: Space; can: boolean; onOpen: (id: string) => void }) {
  const [kind, setKind] = useState('mentor');
  const [status, setStatus] = useState('all');
  const [rows, setRows] = useState<ConnectRow[] | null>(null);
  const [deciding, setDeciding] = useState<{ r: ConnectRow; status: 'approved' | 'rejected' } | null>(null);
  const [response, setResponse] = useState('');
  const load = () => api<{ rows: ConnectRow[] }>(`/api/spaces/${space.id}/connects?kind=${kind}${status === 'all' ? '' : `&status=${status}`}`).then(r => setRows(r.rows)).catch(fail);
  useEffect(() => { setRows(null); load(); }, [space.id, kind, status]);
  const decide = async () => {
    if (!deciding) return;
    try { await post(`/api/connects/${deciding.r.id}`, { status: deciding.status, response }); ok(`Request ${deciding.status}`); setDeciding(null); setResponse(''); load(); } catch (e) { fail(e); }
  };
  return (
    <div className="flex max-w-4xl flex-col gap-3">
      <ToggleGroup type="single" variant="outline" size="sm" value={kind} onValueChange={v => v && setKind(v)} aria-label="Connect type" className="self-start">
        {Object.entries(CONNECT_KINDS).map(([k, l]) => <ToggleGroupItem key={k} value={k}>{l}</ToggleGroupItem>)}
      </ToggleGroup>
      <ToggleGroup type="single" variant="outline" size="sm" value={status} onValueChange={v => v && setStatus(v)} aria-label="Request status" className="self-start">
        <ToggleGroupItem value="all">All</ToggleGroupItem><ToggleGroupItem value="pending">Pending</ToggleGroupItem><ToggleGroupItem value="approved">Approved</ToggleGroupItem><ToggleGroupItem value="rejected">Rejected</ToggleGroupItem>
      </ToggleGroup>
      {!rows ? <Skeleton className="h-32 w-full" /> : !rows.length ? <Empty className="border"><EmptyHeader><EmptyTitle>No connect requests received</EmptyTitle><EmptyDescription>Founders ask for mentor, investor and market access introductions from their portal.</EmptyDescription></EmptyHeader></Empty> : (
        <ul className="divide-y rounded-lg border">{rows.map(r => (
          <li key={r.id} className="flex flex-wrap items-start gap-3 px-3 py-2">
            <div className="min-w-0 flex-1">
              <button type="button" className="font-medium underline-offset-4 hover:underline" onClick={() => onOpen(r.item_id)}>{r.startup}</button>
              <p className="whitespace-pre-line">{r.message}</p>
              <p className="text-muted-foreground">{r.user_name ?? 'Founder'}, {date(r.at)}{r.response ? `. Reply: ${r.response}` : ''}</p>
            </div>
            {r.status === 'pending' && can ? <div className="flex gap-1">
              <Button size="sm" variant="outline" onClick={() => setDeciding({ r, status: 'rejected' })}>Reject</Button>
              <Button size="sm" onClick={() => setDeciding({ r, status: 'approved' })}>Approve</Button>
            </div> : <Badge variant="outline" className="font-normal capitalize">{r.status}</Badge>}
          </li>
        ))}</ul>
      )}
      {deciding && (
        <ResponsiveDialog open onOpenChange={o => !o && setDeciding(null)} title={`${deciding.status === 'approved' ? 'Approve' : 'Reject'} request from ${deciding.r.startup}`} description="The founder is notified with your note." className="sm:max-w-md">
          <div className="flex flex-col gap-3 pb-4 sm:pb-0">
            <Field><FieldLabel htmlFor="cn-r">Note to the founder</FieldLabel><Textarea id="cn-r" rows={3} value={response} onChange={e => setResponse(e.target.value)} placeholder={deciding.status === 'approved' ? 'Who you will introduce them to, and when' : 'Why, and what they could do instead'} /></Field>
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setDeciding(null)}>Cancel</Button><Button onClick={decide}>{deciding.status === 'approved' ? 'Approve' : 'Reject'}</Button></div>
          </div>
        </ResponsiveDialog>
      )}
    </div>
  );
}

type StartupAnalytics = { status: { status: string; n: number }[]; months: { month: string; n: number }[]; milestones: { status: string; n: number }[]; connects: { kind: string; status: string; n: number }[]; tickets: { status: string; n: number }[]; funding: { startups: number; amount: number } };
function Analytics({ space }: { space: Space }) {
  const [d, setD] = useState<StartupAnalytics | null>(null);
  useEffect(() => { api<StartupAnalytics>(`/api/spaces/${space.id}/startup-analytics`).then(setD).catch(fail); }, [space.id]);
  if (!d) return <Skeleton className="h-64 w-full max-w-5xl" />;
  const total = d.status.reduce((a, r) => a + r.n, 0);
  const count = (list: { status: string; n: number }[], s: string) => list.find(r => r.status === s)?.n ?? 0;
  const msTotal = d.milestones.reduce((a, r) => a + r.n, 0);
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <Tiles items={[['Startups', total], ['Active', count(d.status, 'active')], ['Graduated', count(d.status, 'graduated')], ['Funded startups', d.funding.startups],
        ['Funding (INR)', num(d.funding.amount)], ['Milestones done', `${count(d.milestones, 'done')} of ${msTotal}`], ['Open help tickets', count(d.tickets, 'open')], ['Pending connects', d.connects.filter(c => c.status === 'pending').reduce((a, c) => a + c.n, 0)]]} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Startups by status</CardTitle></CardHeader><CardContent><StageChart label="Startups by status" stages={Object.entries(STARTUP_STATUS).map(([k, l]) => ({ name: l, count: count(d.status, k) }))} /></CardContent></Card>
        <Card><CardHeader><CardTitle>Onboarded each month</CardTitle><CardDescription>Last 12 months with onboarding</CardDescription></CardHeader><CardContent>{d.months.length ? <StageChart label="Onboarded each month" stages={d.months.map(m => ({ name: m.month, count: m.n }))} /> : <p className="text-muted-foreground">No data</p>}</CardContent></Card>
        <Card><CardHeader><CardTitle>Milestones</CardTitle></CardHeader><CardContent><StageChart label="Milestones by status" stages={Object.entries(MS_LABEL).map(([k, l]) => ({ name: l, count: count(d.milestones, k) }))} /></CardContent></Card>
        <Card><CardHeader><CardTitle>Connect requests</CardTitle></CardHeader><CardContent><StageChart label="Connect requests by type" stages={Object.entries(CONNECT_KINDS).map(([k, l]) => ({ name: l, count: d.connects.filter(c => c.kind === k).reduce((a, c) => a + c.n, 0) }))} /></CardContent></Card>
      </div>
    </div>
  );
}
