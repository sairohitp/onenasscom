import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { del, patch, post } from '@/lib/api';
import { fail, isAdmin, ok, useApp, type Space } from '@/lib/app';
import { date, dateTime, isOverdue, lastPeriods, num } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { useRows } from '@/hooks/use-rows';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { CellSelect } from '@/components/app/cell-select';
import { Count } from '@/components/app/data-table';
import { Figures, perCurrency } from '@/components/app/figures';
import { FundingDialog, FundingTable, type Funding } from '@/components/app/fundings';
import { NewSpace } from '@/components/app/new-space';
import { PickerTitle, PipelinePicker } from '@/components/app/picker';
import { MailLog, PipelineMeetings } from '@/components/app/pipeline';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { RowsTable, type Cols } from '@/components/app/rows-table';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { SpaceView } from '@/components/app/space-view';
import { ChartCard, StageChart, TimeChart } from '@/components/app/stage-chart';
import { CONNECT_KINDS, MILESTONE_STATUS, MilestoneDialog, STARTUP_STATUS, type Milestone } from '@/components/app/startups';
import { BlockSkeleton, LoadError, NotFound, useConfirm } from '@/components/app/states';
import { TaskDialog, TaskList, type Task } from '@/pages/me';

export default function Startups({ path }: { path: string }) {
  const id = path.match(/^\/startups\/([^/]+)/)?.[1];
  return id ? <StartupPipeline key={id} id={id} /> : <PipelineList kind="startups" />;
}

type Pipeline = {
  id: string; name: string; program_id: string | null; created_at: number; startups: number; active: number; graduated: number; milestones: number; milestones_done: number; connects: number;
  mentors: number; relationships: number; upcoming: number; requested: number; completed: number;
};

/** Startup pipelines across programs, with what is going on in each; Mentoring opens from the same list with its own figures. */
export function PipelineList({ kind }: { kind: 'startups' | 'mentoring' }) {
  const { boot, me, reload: reloadBoot } = useApp();
  const { query } = useLocation();
  const mentoring = kind === 'mentoring', title = mentoring ? 'Mentoring' : 'Startups';
  useCrumbs([{ label: 'Work' }, { label: title }]);
  const { rows, error, reload } = useRows<Pipeline>('/api/cohorts');
  const cols = useMemo<Cols<Pipeline>>(() => {
    const count = (id: string, label: string, n: (p: Pipeline) => number, to: string) => ({ id, label, kind: 'number' as const, value: n, cell: (p: Pipeline) => <Count n={n(p)} to={`/${kind}/${p.id}${to}`} /> });
    return [
      { id: 'name', label: 'Pipeline', value: p => p.name },
      { id: 'program', label: 'Program', kind: 'choice', value: p => p.program_id, names: Object.fromEntries(boot.programs.map(x => [x.id, x.short || x.name])) },
      ...(mentoring ? [
        count('mentors', 'Mentors', p => p.mentors, '?tab=mentors'), count('ongoing', 'Relationships', p => p.relationships, '?relationships.status=ongoing'),
        count('upcoming', 'Upcoming', p => p.upcoming, '?tab=meetings&meetings.status=upcoming'), count('requested', 'Requested', p => p.requested, '?tab=requests'),
        count('completed', 'Completed', p => p.completed, '?tab=meetings&meetings.status=completed'),
      ] : [
        count('startups', 'Startups', p => p.startups, ''), count('active', 'Active', p => p.active, '?status=active'), count('graduated', 'Graduated', p => p.graduated, '?status=graduated'),
        { id: 'milestones', label: 'Milestones', kind: 'number' as const, value: (p: Pipeline) => p.milestones ? p.milestones_done / p.milestones : null, filter: false,
          cell: (p: Pipeline) => p.milestones ? <a className="tabular-nums hover:underline" href={`/startups/${p.id}?tab=milestones`} onClick={e => { e.stopPropagation(); linkClick(e, `/startups/${p.id}?tab=milestones`); }}>{num(p.milestones_done)} of {num(p.milestones)}</a> : null },
        count('connects', 'Connects', p => p.connects, '?tab=connects&connects.status=pending'),
      ]),
      { id: 'created', label: 'Created', kind: 'moment', value: p => p.created_at },
    ];
  }, [boot.programs, kind, mentoring]);
  const add = isAdmin(me) && <Button onClick={() => setQuery({ new: '1' })}><Plus /> New startup pipeline</Button>;
  return (
    <Page>
      <PageHeader title={title} actions={!mentoring && add} />
      <RowsTable<Pipeline> id={`pipelines-${kind}`} rows={rows} cols={cols} noun={['startup pipeline', 'startup pipelines']} error={error} reload={reload} href={p => `/${kind}/${p.id}`} rowActions={p => [{ label: 'Open', run: () => navigate(`/${kind}/${p.id}`) }, mentoring ? { label: 'Open startups', run: () => navigate(`/startups/${p.id}`) } : { label: 'Open mentoring', run: () => navigate(`/mentoring/${p.id}`) }]} empty={{ title: 'No startup pipelines yet', action: add }} />
      {query.get('new') === '1' && <NewSpace role="cohort" onClose={() => setQuery({ new: null })} onCreated={async id => { await reloadBoot(); navigate(`/startups/${id}`); }} />}
    </Page>
  );
}

const TABS: [string, string][] = [['startups', 'Startups'], ['tasks', 'Tasks'], ['milestones', 'Milestones'], ['evaluations', 'Evaluations'], ['fundings', 'Fundings'], ['meetings', 'Meetings'],
  ['connects', 'Connects'], ['analytics', 'Analytics'], ['mails', 'Announcements']];

/** One startup pipeline (Accubate FIG. 21). */
function StartupPipeline({ id }: { id: string }) {
  const { boot } = useApp();
  const { query } = useLocation();
  const space = boot.spaces.find(s => s.id === id && s.role === 'cohort');
  const program = boot.programs.find(p => p.id === space?.program_id);
  const connects = useRows<Connect>(space ? `/api/spaces/${id}/connects` : null);
  const [picking, setPicking] = useState(false);
  const tab = TABS.some(([k]) => k === query.get('tab')) ? query.get('tab')! : 'startups';
  useCrumbs(space ? [{ label: 'Startups', to: '/startups' }, ...(program ? [{ label: program.short, to: `/programs/${program.id}` }] : []), { label: space.name }] : [{ label: 'Not found' }]);
  if (!space) return <NotFound what="startup pipeline" />;
  const can = space.level !== 'view', waiting = connects.rows?.filter(c => c.status === 'pending').length;
  const openItem = (item: string) => setQuery({ tab: null, item });
  return (
    <Page>
      <PipelinePicker open={picking} onOpenChange={setPicking} currentId={space.id} scope="cohort" />
      <PageHeader title={<PickerTitle label="Change startup pipeline" onClick={() => setPicking(true)}>{space.name}</PickerTitle>}
        tabs={{ value: tab, onChange: v => setQuery({ tab: v === 'startups' ? null : v, item: null, panel: null }), items: TABS.map(([k, l]) => [k, l, k === 'connects' && waiting ? waiting : undefined]) }}
        actions={<Button variant="outline" asChild><a href={`/mentoring/${space.id}`} onClick={e => linkClick(e, `/mentoring/${space.id}`)}>Mentoring</a></Button>} />
      {tab === 'startups' ? <SpaceView space={space} embedded />
        : tab === 'tasks' ? <Tasks space={space} can={can} />
        : tab === 'milestones' ? <Milestones space={space} can={can} onOpen={openItem} />
        : tab === 'evaluations' ? <Evaluations space={space} onOpen={openItem} />
        : tab === 'fundings' ? <Fundings space={space} can={can} />
        : tab === 'meetings' ? <PipelineMeetings space={space} onOpen={openItem} />
        : tab === 'connects' ? <Connects {...connects} can={can} onOpen={openItem} />
        : tab === 'analytics' ? <Analytics space={space} />
        : <MailLog space={space} />}
    </Page>
  );
}

// ------------------------------------------------------------------------------------------- tabs

function Tasks({ space, can }: { space: Space; can: boolean }) {
  const { rows, error, reload } = useRows<Task>(`/api/me/tasks?space=${space.id}`);
  const [adding, setAdding] = useState(false);
  const add = can && <Button size="sm" onClick={() => setAdding(true)}><Plus /> Add task</Button>;
  return <>
    <TaskList id="pipeline-tasks" scope="tasks" space={space} rows={rows} error={error} reload={reload} actions={add} empty={{ title: 'No tasks', action: add }} />
    {adding && <TaskDialog space={space} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
  </>;
}

type MilestoneRow = Milestone & { item_id: string; startup: string; frozen: number };
function Milestones({ space, can, onOpen }: { space: Space; can: boolean; onOpen: (id: string) => void }) {
  const { rows, error, reload } = useRows<MilestoneRow>(`/api/spaces/${space.id}/milestones`);
  const [editing, setEditing] = useState<MilestoneRow | 'new' | null>(null);
  const [confirm, dialog] = useConfirm();
  const setStatus = (m: MilestoneRow, status: string) => patch(`/api/milestones/${m.id}`, { status }).then(reload).catch(fail);
  const cols = useMemo<Cols<MilestoneRow>>(() => [
    { id: 'title', label: 'Milestone', value: m => m.title },
    { id: 'startup', label: 'Startup', value: m => m.startup, cell: m => <button type="button" className="max-w-full truncate hover:underline" onClick={e => { e.stopPropagation(); onOpen(m.item_id); }}>{m.startup}</button> },
    { id: 'due', label: 'Due', kind: 'date', priority: true, value: m => m.due_on, cell: m => <span className={cn('tabular-nums', m.status !== 'done' && isOverdue(m.due_on) && 'font-medium text-destructive')}>{date(m.due_on)}</span> },
    { id: 'status', label: 'Status', kind: 'choice', names: MILESTONE_STATUS, size: 130, priority: true, value: m => m.status, cell: m => <CellSelect disabled={!can} label={`Status of ${m.title}`} value={m.status} names={MILESTONE_STATUS} onChange={v => setStatus(m, v)} /> },
    { id: 'frozen', label: 'Scope frozen', kind: 'bool', value: m => !!m.frozen },
    { id: 'description', label: 'Description', hidden: true, value: m => m.description },
  ], [can, reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async (m: MilestoneRow) => { if (await confirm({ title: `Delete “${m.title}”?`, action: 'Delete milestone', destructive: true })) del(`/api/milestones/${m.id}`).then(() => { ok('Milestone deleted'); reload(); }).catch(fail); };
  const add = can && <Button size="sm" onClick={() => setEditing('new')}><Plus /> Add milestone</Button>;
  return <>
    <RowsTable<MilestoneRow> id="pipeline-milestones" scope="milestones" rows={rows} cols={cols} noun={['milestone', 'milestones']} sort="due" text={m => m.description} error={error} reload={reload} actions={add} empty={{ title: 'No milestones yet', action: add }}
      onOpen={m => can ? setEditing(m) : onOpen(m.item_id)} rowActions={m => [can && { label: 'Edit', run: () => setEditing(m) }, { label: 'Open startup', run: () => onOpen(m.item_id) }, can && { label: 'Delete', run: () => remove(m), destructive: true }]} />
    {editing && <MilestoneDialog space={space} m={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    {dialog}
  </>;
}

type Evaluation = { id: string; item_id: string; startup: string; evaluator: string | null; stage: string | null; total: number; comment: string; at: number };
function Evaluations({ space, onOpen }: { space: Space; onOpen: (id: string) => void }) {
  const { rows, error, reload } = useRows<Evaluation>(`/api/spaces/${space.id}/evaluations`);
  const cols = useMemo<Cols<Evaluation>>(() => [
    { id: 'startup', label: 'Startup', value: r => r.startup },
    { id: 'evaluator', label: 'Evaluator', kind: 'choice', value: r => r.evaluator },
    { id: 'stage', label: 'Round', kind: 'choice', value: r => r.stage },
    { id: 'score', label: 'Score', kind: 'number', size: 80, priority: true, value: r => r.total },
    { id: 'comment', label: 'Comment', size: 320, value: r => r.comment },
    { id: 'at', label: 'Scored', kind: 'moment', value: r => r.at },
  ], []);
  return <>
    {!!rows?.length && <Figures label="Evaluations" items={[['Scores given', rows.length], ['Startups scored', new Set(rows.map(r => r.item_id)).size], ['Evaluators', new Set(rows.map(r => r.evaluator)).size],
      ['Average score', (rows.reduce((a, r) => a + r.total, 0) / rows.length).toFixed(1)]]} />}
    <RowsTable<Evaluation> id="pipeline-evaluations" scope="evaluations" rows={rows} cols={cols} noun={['score', 'scores']} sort="-at" error={error} reload={reload} onOpen={r => onOpen(r.item_id)} empty={{ title: 'No evaluations yet' }} />
  </>;
}

function Fundings({ space, can }: { space: Space; can: boolean }) {
  const { rows, error, reload } = useRows<Funding>(`/api/spaces/${space.id}/fundings`);
  const [adding, setAdding] = useState(false);
  const add = can && <Button size="sm" onClick={() => setAdding(true)}><Plus /> Add funding</Button>;
  const live = rows?.filter(f => f.kind === 'recipient' && f.status !== 'rejected') ?? [];
  return <>
    {!!rows?.length && <Figures label="Fundings" items={[['Startups funded', new Set(live.map(f => f.item_id)).size], ['Funds', new Set(rows.map(f => f.fund_id ?? f.fund)).size],
      ...perCurrency('Committed', live, f => f.amount), ...perCurrency('Paid', live, f => f.disbursed)]} />}
    <FundingTable id="pipeline-fundings" scope="fundings" rows={rows} show={['kind', 'fund', 'paid']} error={error} reload={reload} actions={add} empty={{ title: 'No fundings yet', action: add }} />
    {adding && <FundingDialog space={space} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
  </>;
}

type Connect = { id: string; item_id: string; startup: string; kind: string; message: string; status: string; response: string; user_name: string | null; at: number };
const REQUEST: Record<string, string> = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };
/** What startups ask to be connected with; opening one shows it in full, with the decision and a note to the founder. */
function Connects({ rows, error, reload, can, onOpen }: { rows: Connect[] | null; error: string | null; reload: () => void; can: boolean; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState<Connect | null>(null);
  const cols = useMemo<Cols<Connect>>(() => [
    { id: 'startup', label: 'Startup', value: r => r.startup },
    { id: 'kind', label: 'Type', kind: 'choice', names: CONNECT_KINDS, value: r => r.kind },
    { id: 'message', label: 'Looking for', size: 360, value: r => r.message },
    { id: 'by', label: 'Asked by', value: r => r.user_name ?? 'Founder' },
    { id: 'at', label: 'Asked', kind: 'moment', value: r => r.at },
    { id: 'status', label: 'Status', kind: 'choice', names: REQUEST, size: 100, priority: true, value: r => r.status },
    { id: 'response', label: 'Reply', value: r => r.response },
  ], []);
  return <>
    <RowsTable<Connect> id="pipeline-connects" scope="connects" rows={rows} cols={cols} noun={['request', 'requests']} sort="" error={error} reload={reload} onOpen={setOpen} empty={{ title: 'No connect requests yet' }}
      rowActions={r => [{ label: can && r.status === 'pending' ? 'Review' : 'View request', run: () => setOpen(r) }, { label: 'Open startup', run: () => onOpen(r.item_id) }]} />
    {open && <ConnectReview r={open} can={can} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} onOpen={() => onOpen(open.item_id)} />}
  </>;
}

function ConnectReview({ r, can, onClose, onDone, onOpen }: { r: Connect; can: boolean; onClose: () => void; onDone: () => void; onOpen: () => void }) {
  const [response, setResponse] = useState(''), [busy, setBusy] = useState(false);
  const open = can && r.status === 'pending';
  const decide = async (status: 'approved' | 'rejected') => {
    setBusy(true);
    try { await post(`/api/connects/${r.id}`, { status, response }); ok(`Request ${status}`); onDone(); } catch (e) { fail(e); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`${CONNECT_KINDS[r.kind] ?? 'Connect'}: ${r.startup}`} description={`Asked by ${r.user_name ?? 'the founder'}, ${dateTime(r.at)}${r.status === 'pending' ? '' : `. ${REQUEST[r.status]}`}`} className="sm:max-w-md"
      footer={open ? <><Button variant="outline" disabled={busy} onClick={() => decide('rejected')}>Reject</Button><Button disabled={busy} onClick={() => decide('approved')}>{busy && <Spinner over />} Approve</Button></>
        : <><Button variant="outline" onClick={onOpen}>Open startup</Button><Button onClick={onClose}>Done</Button></>}>
      <p className="break-words whitespace-pre-line">{r.message}</p>
      {open ? <Field><FieldLabel htmlFor="cn-r">Note to the founder</FieldLabel><Textarea id="cn-r" rows={3} maxLength={2000} value={response} onChange={e => setResponse(e.target.value)} /></Field>
        : r.response && <div><p className="font-medium">Reply</p><p className="break-words whitespace-pre-line">{r.response}</p></div>}
    </ResponsiveDialog>
  );
}

type By = { status: string; n: number }[];
type StartupAnalytics = { status: By; months: { month: string; n: number }[]; milestones: By; connects: { kind: string; status: string; n: number }[]; tickets: By; funding: { currency: string; amount: number; startups: number }[] };
function Analytics({ space }: { space: Space }) {
  const { data: d, error, reload } = useRows<never, StartupAnalytics>(`/api/spaces/${space.id}/startup-analytics`);
  if (error) return <LoadError message={error} retry={reload} />;
  if (!d) return <BlockSkeleton />;
  const count = (list: By, s: string) => list.find(r => r.status === s)?.n ?? 0, sum = (list: { n: number }[]) => list.reduce((a, r) => a + r.n, 0);
  const by = (names: Record<string, string>, n: (k: string) => number) => Object.entries(names).map(([k, name]) => ({ name, count: n(k) }));
  const at = (q: string) => `/startups/${space.id}?${q}`;
  return (
    <div className="flex flex-col gap-4">
      <Figures label="Startup pipeline" items={[['Startups', sum(d.status), at('')], ['Active', count(d.status, 'active'), at('status=active')], ['Graduated', count(d.status, 'graduated'), at('status=graduated')],
        ...perCurrency('Committed', d.funding, f => f.amount), ['Milestones done', `${num(count(d.milestones, 'done'))} of ${num(sum(d.milestones))}`, at('tab=milestones')],
        ['Pending connects', sum(d.connects.filter(c => c.status === 'pending')), at('tab=connects&connects.status=pending')], ['Open tickets', count(d.tickets, 'open')]]} />
      <div className="grid gap-3 lg:grid-cols-2 min-[1700px]:grid-cols-4">
        <ChartCard title="Startups by status" empty={!sum(d.status)}><StageChart label="Startups by status" stages={by(STARTUP_STATUS, k => count(d.status, k))} /></ChartCard>
        <ChartCard title="Onboarded each month" empty={!d.months.length}><TimeChart label="Onboarded each month" points={lastPeriods(d.months.map(m => ({ at: m.month, n: m.n })), 'month', 12)} /></ChartCard>
        <ChartCard title="Milestones by status" empty={!sum(d.milestones)}><StageChart label="Milestones by status" stages={by(MILESTONE_STATUS, k => count(d.milestones, k))} /></ChartCard>
        <ChartCard title="Connect requests by type" empty={!sum(d.connects)}><StageChart label="Connect requests by type" stages={by(CONNECT_KINDS, k => sum(d.connects.filter(c => c.kind === k)))} /></ChartCard>
      </div>
    </div>
  );
}
