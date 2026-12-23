import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Bell, Building2, Columns3, KanbanSquare, ListChecks, Plus, Rows3, Settings2, Trash2, X } from 'lucide-react';
import { api, del, patch, post, put } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { download, toCsv } from '@/lib/csv';
import { ago, date, isoDay, num, PARTNER_STATUS, plural, rupees } from '@/lib/format';
import { useMoney } from '@/lib/money';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { DirectoryPicker, EntityLink, MultiChoice } from '@/components/app/fields';
import { EDIT_FIELDS, MEMBER_STATUS, Money, MoneySwitch, REQUEST_KIND, RequestDialog } from '@/components/app/org-intel';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, NotFound, useConfirm } from '@/components/app/states';

// Directory intelligence (feature wave 3): lists and sourcing boards, relationship pipelines, compare, sectors,
// membership and requests. Routes under /directory/.

type Org = { id: string; name: string; kind: string; sector: string; city: string; country: string; website: string; is_startup: number; is_corporate: number; funding_stage: string | null; partner_status: string };
type Mandate = { kinds?: string[]; sectors?: string[]; places?: string[]; stages?: string[]; tech?: string[]; member?: boolean };
type ListRow = { id: string; name: string; description: string; sharing: string; alert: number; board: number; owner_name: string; count: number; alerts: number; mine: boolean; can_edit: boolean; updated_at: number };

const SHARING: Record<string, string> = { private: 'Only me', view: 'Colleagues can view', edit: 'Colleagues can edit' };
const KIND_CHOICES = ['startup', 'corporate', 'investor', 'government', 'academia', 'association', 'other'];
const STAGES = ['Pre-seed', 'Seed', 'Series A', 'Series B', 'Series C', 'Series D+', 'Growth', 'Bootstrapped', 'Listed'];
const TECH = ['AI / ML', 'Generative AI', 'IoT', 'Cybersecurity', 'Cloud / SaaS', 'Blockchain', 'AR / VR', 'Robotics', 'Drones', 'Semiconductors', 'Quantum', 'Biotech', 'Cleantech', 'Space tech', 'Data analytics', 'Computer vision'];
const typeOf = (o: Org) => [o.is_startup ? 'Startup' : '', o.is_corporate ? 'Corporate' : ''].filter(Boolean).join(', ') || o.kind[0].toUpperCase() + o.kind.slice(1);
const place = (o: { city: string; country: string }) => [o.city, o.country && o.country !== 'India' ? o.country : ''].filter(Boolean).join(', ');
const Loading = () => <div className="flex flex-col gap-2">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>;
function useGet<T>(url: string | null) {
  const [d, setD] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => url ? api<T>(url).then(r => { setD(r); setErr(null); }).catch(e => setErr(e.message)) : Promise.resolve();
  useEffect(() => { setD(null); load(); }, [url]);
  return { d, err, load };
}
const orgLink = (o: { id: string; name: string }) => <EntityLink id={o.id} type="organization">{o.name}</EntityLink>;

export default function DirectoryIntel({ path }: { path: string }) {
  const m = path.match(/^\/directory\/lists\/([\w-]{1,64})$/);
  if (m) return <ListDetail key={m[1]} id={m[1]} />;
  switch (path) {
    case '/directory/lists': return <Lists />;
    case '/directory/pipeline': return <Pipeline />;
    case '/directory/compare': return <Compare />;
    case '/directory/sectors': return <Sectors />;
    case '/directory/membership': return <Membership />;
    case '/directory/requests': return <Requests />;
    default: return <NotFound />;
  }
}

// ================================================================================================ lists

function Lists() {
  useCrumbs([{ label: 'Directory' }, { label: 'Lists' }]);
  const { query } = useLocation();
  const tab = query.get('tab') || 'lists';
  const lists = useGet<{ rows: ListRow[] }>('/api/org-lists');
  const following = useGet<{ rows: (Org & { followed_at: number; updated_at: number })[] }>(tab === 'following' ? '/api/me/following' : null);
  const [create, setCreate] = useState<'list' | 'board' | null>(() => new URLSearchParams(location.search).get('new') === '1' ? 'list' : null);
  return (
    <Page>
      <PageHeader title="Lists" description="Collect organisations for a purpose. Sourcing boards carry a mandate and tell you when a new organisation matches."
        actions={<><Button variant="outline" onClick={() => setCreate('board')}><Bell /> New sourcing board</Button><Button onClick={() => setCreate('list')}><Plus /> New list</Button></>} />
      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'lists' ? null : v })}>
        <TabsList><TabsTrigger value="lists">Lists and boards</TabsTrigger><TabsTrigger value="following">Following</TabsTrigger></TabsList>
      </Tabs>
      {tab === 'lists' ? (lists.err ? <LoadError message={lists.err} retry={lists.load} /> : !lists.d ? <Loading /> : !lists.d.rows.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><ListChecks /></EmptyMedia><EmptyTitle>No lists yet</EmptyTitle><EmptyDescription>Start one here, or pick organisations in the directory and choose Add to list.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader className="bg-muted"><TableRow><TableHead className="w-[38%]">List</TableHead><TableHead>Owner</TableHead><TableHead>Sharing</TableHead><TableHead className="text-right">Organizations</TableHead><TableHead className="text-right">Alerts</TableHead><TableHead>Updated</TableHead></TableRow></TableHeader>
            <TableBody>{lists.d.rows.map(l => (
              <TableRow key={l.id} className="cursor-pointer" onClick={() => navigate(`/directory/lists/${l.id}`)}>
                <TableCell className="whitespace-normal"><a href={`/directory/lists/${l.id}`} onClick={e => linkClick(e, `/directory/lists/${l.id}`)} className="font-medium hover:underline">{l.name}</a>{!!l.board && <Badge variant="outline" className="ml-2 font-normal">Sourcing board</Badge>}
                  {l.description && <p className="line-clamp-1 text-muted-foreground">{l.description}</p>}</TableCell>
                <TableCell>{l.mine ? 'You' : l.owner_name}</TableCell>
                <TableCell className="text-muted-foreground">{SHARING[l.sharing]}</TableCell>
                <TableCell className="text-right tabular-nums">{num(l.count)}</TableCell>
                <TableCell className="text-right tabular-nums">{l.board ? num(l.alerts) : ''}</TableCell>
                <TableCell className="tabular-nums text-muted-foreground">{ago(l.updated_at)}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )) : following.err ? <LoadError message={following.err} retry={following.load} /> : !following.d ? <Loading /> : !following.d.rows.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Bell /></EmptyMedia><EmptyTitle>You follow no organisation</EmptyTitle><EmptyDescription>Open a profile and choose Follow to be told when it changes.</EmptyDescription></EmptyHeader></Empty>
      ) : <OrgTable rows={following.d.rows} extra={{ head: 'Last change', cell: o => <span className="tabular-nums text-muted-foreground">{ago((o as any).updated_at)}</span> }} />}
      {create && <ListDialog board={create === 'board'} onClose={() => setCreate(null)} onDone={id => navigate(`/directory/lists/${id}`)} />}
    </Page>
  );
}

function OrgTable({ rows, extra, onRemove, selected, onSelect }: { rows: Org[]; extra?: { head: string; cell: (o: Org) => React.ReactNode }; onRemove?: (o: Org) => void; selected?: Set<string>; onSelect?: (ids: Set<string>) => void }) {
  const all = !!selected && rows.length > 0 && rows.every(r => selected.has(r.id));
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader className="bg-muted"><TableRow>
          {onSelect && <TableHead className="w-10"><Checkbox aria-label="Select all" checked={all} onCheckedChange={v => onSelect(new Set(v ? rows.map(r => r.id) : []))} /></TableHead>}
          <TableHead className="w-[30%]">Organization</TableHead><TableHead>Type</TableHead><TableHead>Sector</TableHead><TableHead>Stage or status</TableHead><TableHead>Location</TableHead>{extra && <TableHead>{extra.head}</TableHead>}{onRemove && <TableHead className="w-10" />}
        </TableRow></TableHeader>
        <TableBody>{rows.map(o => (
          <TableRow key={o.id} data-state={selected?.has(o.id) ? 'selected' : undefined}>
            {onSelect && <TableCell><Checkbox aria-label={`Select ${o.name}`} checked={selected!.has(o.id)} onCheckedChange={v => { const s = new Set(selected); v ? s.add(o.id) : s.delete(o.id); onSelect(s); }} /></TableCell>}
            <TableCell className="whitespace-normal font-medium">{orgLink(o)}</TableCell>
            <TableCell>{typeOf(o)}</TableCell>
            <TableCell className="max-w-56 whitespace-normal"><span className="line-clamp-2">{o.sector}</span></TableCell>
            <TableCell>{o.funding_stage || (o.partner_status ? PARTNER_STATUS[o.partner_status] : '')}</TableCell>
            <TableCell>{place(o)}</TableCell>
            {extra && <TableCell>{extra.cell(o)}</TableCell>}
            {onRemove && <TableCell><Button variant="ghost" size="icon-sm" aria-label={`Remove ${o.name}`} onClick={() => onRemove(o)}><X /></Button></TableCell>}
          </TableRow>
        ))}</TableBody>
      </Table>
    </div>
  );
}

/** New list, or a sourcing board in three steps: name, mandates, alerts and sharing. */
function ListDialog({ board, list, onClose, onDone }: { board: boolean; list?: any; onClose: () => void; onDone: (id: string) => void }) {
  const [step, setStep] = useState(list ? 1 : 0);
  const [v, setV] = useState({ name: list?.name ?? '', description: list?.description ?? '', sharing: list?.sharing ?? 'private', alert: list ? !!list.alert : board, mandates: (list?.rule?.mandates?.length ? list.rule.mandates : [{}]) as Mandate[] });
  const [busy, setBusy] = useState(false);
  const steps = board || list?.rule?.mandates?.length ? ['Name', 'Mandates', 'Alerts and sharing'] : ['Name', 'Sharing'];
  const isBoard = steps.length === 3;
  const last = step === steps.length - 1;
  const setM = (i: number, m: Mandate) => setV({ ...v, mandates: v.mandates.map((x, j) => j === i ? m : x) });
  const save = async () => {
    setBusy(true);
    const b = { name: v.name, description: v.description, sharing: v.sharing, ...(isBoard ? { rule: { mandates: v.mandates }, alert: v.alert } : {}) };
    try {
      if (list) { await patch(`/api/org-lists/${list.id}`, b); ok('List saved'); onDone(list.id); }
      else { const r = await post('/api/org-lists', b); ok(`${v.name.trim()} created`); onDone(r.id); }
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const named = !!v.name.trim();
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={list ? `${isBoard ? 'Board' : 'List'} settings` : isBoard ? 'New sourcing board' : 'New list'}
      description={`Step ${step + 1} of ${steps.length}: ${steps[step]}`}
      footer={<>
        {step > 0 ? <Button variant="outline" onClick={() => setStep(step - 1)}>Back</Button> : <Button variant="outline" onClick={onClose}>Cancel</Button>}
        {last ? <Button onClick={save} disabled={busy || !named}>{list ? 'Save' : 'Create'}</Button> : <Button onClick={() => setStep(step + 1)} disabled={!named}>Next</Button>}
      </>}>
      <Progress value={(step + 1) / steps.length * 100} className="mb-4 h-1" aria-label="Progress" />
      {step === 0 && <FieldGroup>
        <Field><FieldLabel htmlFor="ls-name">Name</FieldLabel><Input id="ls-name" autoFocus value={v.name} maxLength={120} onChange={e => setV({ ...v, name: e.target.value })} placeholder={isBoard ? 'Deep tech startups in Bengaluru' : 'GCC summit invitees'} /></Field>
        <Field><FieldLabel htmlFor="ls-desc">Purpose <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Textarea id="ls-desc" rows={3} maxLength={1000} value={v.description} onChange={e => setV({ ...v, description: e.target.value })} /></Field>
      </FieldGroup>}
      {isBoard && step === 1 && <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">An organisation matches when it meets every condition of at least one mandate. Leave a condition empty to ignore it.</p>
        {v.mandates.map((m, i) => (
          <FieldSet key={i} className="rounded-lg border p-4">
            <FieldLegend variant="label" className="flex w-full items-center justify-between">Mandate {i + 1}{v.mandates.length > 1 && <Button variant="ghost" size="icon-sm" aria-label={`Remove mandate ${i + 1}`} onClick={() => setV({ ...v, mandates: v.mandates.filter((_, j) => j !== i) })}><X /></Button>}</FieldLegend>
            <FieldGroup className="grid gap-3 sm:grid-cols-2">
              <Field><FieldLabel htmlFor={`m${i}-k`}>Type</FieldLabel><MultiChoice id={`m${i}-k`} value={m.kinds ?? []} choices={KIND_CHOICES} onChange={kinds => setM(i, { ...m, kinds })} /></Field>
              <Field><FieldLabel htmlFor={`m${i}-s`}>Sector</FieldLabel><MultiChoice id={`m${i}-s`} value={m.sectors ?? []} choices={[]} onChange={sectors => setM(i, { ...m, sectors })} placeholder="Type a sector, press Enter" /></Field>
              <Field><FieldLabel htmlFor={`m${i}-p`}>City, state or country</FieldLabel><MultiChoice id={`m${i}-p`} value={m.places ?? []} choices={[]} onChange={places => setM(i, { ...m, places })} placeholder="Type a place, press Enter" /></Field>
              <Field><FieldLabel htmlFor={`m${i}-st`}>Funding stage</FieldLabel><MultiChoice id={`m${i}-st`} value={m.stages ?? []} choices={STAGES} onChange={stages => setM(i, { ...m, stages })} /></Field>
              <Field className="sm:col-span-2"><FieldLabel htmlFor={`m${i}-t`}>Technology</FieldLabel><MultiChoice id={`m${i}-t`} value={m.tech ?? []} choices={TECH} onChange={tech => setM(i, { ...m, tech })} /></Field>
              <Field orientation="horizontal" className="sm:col-span-2"><Switch id={`m${i}-mem`} checked={!!m.member} onCheckedChange={member => setM(i, { ...m, member })} /><FieldLabel htmlFor={`m${i}-mem`} className="font-normal">Nasscom members only</FieldLabel></Field>
            </FieldGroup>
          </FieldSet>
        ))}
        {v.mandates.length < 5 && <Button variant="outline" className="self-start" onClick={() => setV({ ...v, mandates: [...v.mandates, {}] })}><Plus /> Add a mandate</Button>}
      </div>}
      {last && <FieldGroup>
        {isBoard && <Field orientation="horizontal"><Switch id="ls-alert" checked={v.alert} onCheckedChange={alert => setV({ ...v, alert })} /><div><FieldLabel htmlFor="ls-alert" className="font-normal">Notify me when a new organisation matches</FieldLabel><FieldDescription>In-app notification. Matches are also kept under Alerts on the board.</FieldDescription></div></Field>}
        <Field><FieldLabel>Who can see it</FieldLabel>
          <RadioGroup value={v.sharing} onValueChange={sharing => setV({ ...v, sharing })}>
            {Object.entries(SHARING).map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><RadioGroupItem value={k} /> {l}</label>)}
          </RadioGroup>
          <FieldDescription>Sharing reaches Nasscom staff only. Only you can change settings or delete it.</FieldDescription>
        </Field>
      </FieldGroup>}
    </ResponsiveDialog>
  );
}

function ListDetail({ id }: { id: string }) {
  const { d, err, load } = useGet<{ list: any; rows: Org[]; alerts: { org_id: string; name: string; at: number; added: number }[] }>(`/api/org-lists/${id}`);
  const [tab, setTab] = useState('orgs');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<string[]>([]);
  const [settings, setSettings] = useState(false);
  const [matches, setMatches] = useState<{ rows: Org[]; total: number } | null>(null);
  const [confirm, dialog] = useConfirm();
  const l = d?.list;
  useCrumbs([{ label: 'Directory' }, { label: 'Lists', to: '/directory/lists' }, { label: l?.name ?? 'List' }]);
  useEffect(() => { if (tab === 'matches' && l) api(`/api/org-lists/${id}/matches`).then(setMatches).catch(fail); }, [tab, l?.updated_at]);
  if (err) return err.includes('not found') ? <NotFound what="list" /> : <Page><LoadError message={err} retry={load} /></Page>;
  if (!d || !l) return <Page><Skeleton className="h-7 w-72" /><Loading /></Page>;
  const board = !!l.rule.mandates.length;
  const add = async (ids: string[]) => { try { const r = await post(`/api/org-lists/${id}/items`, { org_ids: ids }); ok(`${plural(r.added, 'organization')} added`); setAdding([]); load(); setMatches(null); if (tab === 'matches') api(`/api/org-lists/${id}/matches`).then(setMatches); } catch (e) { fail(e); } };
  const remove = async (o: Org) => { try { await del(`/api/org-lists/${id}/items/${o.id}`); ok(`${o.name} removed`, () => add([o.id])); load(); } catch (e) { fail(e); } };
  const removeList = async () => {
    if (!await confirm({ title: `Delete ${l.name}?`, description: 'The list goes; the organisations stay in the directory.', action: 'Delete list', destructive: true })) return;
    try { await del(`/api/org-lists/${id}`); ok('List deleted'); navigate('/directory/lists'); } catch (e) { fail(e); }
  };
  const exportCsv = () => download(`${l.name}.csv`, toCsv([['Organization', 'Type', 'Sector', 'Stage or status', 'City', 'Country', 'Website'], ...d.rows.map(o => [o.name, typeOf(o), o.sector, o.funding_stage || PARTNER_STATUS[o.partner_status] || '', o.city, o.country, o.website])]));
  const compare = () => navigate(`/directory/compare?ids=${[...sel].slice(0, 10).join(',')}`);
  return (
    <Page>
      <PageHeader title={<span className="flex items-center gap-2">{l.name}{board && <Badge variant="outline" className="font-normal">Sourcing board</Badge>}</span>}
        description={[l.description, `${l.mine ? 'Yours' : `Owned by ${l.owner_name}`}, ${SHARING[l.sharing].toLowerCase()}`].filter(Boolean).join(' · ')}
        actions={<>
          <Button variant="outline" size="sm" onClick={() => navigate('/directory/lists')}><ArrowLeft /> Lists</Button>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!d.rows.length}>Export CSV</Button>
          {l.mine && <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="sm"><Settings2 /> Settings</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setSettings(true)}>{board ? 'Mandates, alerts and sharing' : 'Name and sharing'}</DropdownMenuItem>
              <DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={removeList}><Trash2 /> Delete list</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
        </>} />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="orgs">Organizations <span className="tabular-nums text-muted-foreground">{num(d.rows.length)}</span></TabsTrigger>
          {board && <TabsTrigger value="matches">Matching now</TabsTrigger>}
          {board && <TabsTrigger value="alerts">Alerts <span className="tabular-nums text-muted-foreground">{num(d.alerts.length)}</span></TabsTrigger>}
        </TabsList>
      </Tabs>
      {tab === 'orgs' && <>
        <div className="flex flex-wrap items-end gap-2">
          {l.can_edit && <Field className="w-full max-w-md"><FieldLabel htmlFor="ld-add" className="sr-only">Add organizations</FieldLabel><DirectoryPicker id="ld-add" target="organizations" multiple value={adding} refs={{}} onChange={setAdding} placeholder="Find organizations to add" /></Field>}
          {l.can_edit && <Button onClick={() => add(adding)} disabled={!adding.length}><Plus /> Add {adding.length || ''}</Button>}
          <span className="flex-1" />
          {sel.size > 0 && <Button variant="outline" onClick={compare} disabled={sel.size < 2}>Compare {sel.size > 10 ? 'first 10' : sel.size}</Button>}
        </div>
        {!d.rows.length ? <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Building2 /></EmptyMedia><EmptyTitle>Nothing on this list yet</EmptyTitle><EmptyDescription>{board ? 'Open Matching now to add the organisations that meet the mandate.' : 'Find organisations above, or add them from a profile.'}</EmptyDescription></EmptyHeader></Empty>
          : <OrgTable rows={d.rows} selected={sel} onSelect={setSel} onRemove={l.can_edit ? remove : undefined} />}
        <p className="text-sm text-muted-foreground">{num(d.rows.length)} of 1,000 places used.</p>
      </>}
      {tab === 'matches' && (!matches ? <Loading /> : !matches.rows.length ? <p className="text-sm text-muted-foreground">Every organisation that meets the mandate is already on the board.</p> : <>
        <div className="flex items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{plural(matches.total, 'organization')} match and are not on the board yet{matches.total > matches.rows.length ? `; the ${num(matches.rows.length)} most recently updated are shown` : ''}.</p>
          {l.can_edit && <Button size="sm" onClick={() => add(matches.rows.map(r => r.id))}>Add {num(matches.rows.length)} to the board</Button>}</div>
        <OrgTable rows={matches.rows} />
      </>)}
      {tab === 'alerts' && (!d.alerts.length ? <p className="text-sm text-muted-foreground">No alerts yet. When a new or updated organisation meets the mandate, it appears here{l.alert ? ' and you get a notification' : ''}.</p> : (
        <div className="overflow-hidden rounded-lg border"><Table>
          <TableHeader className="bg-muted"><TableRow><TableHead>Organization</TableHead><TableHead>Matched</TableHead><TableHead>On the board</TableHead></TableRow></TableHeader>
          <TableBody>{d.alerts.map(a => <TableRow key={a.org_id}><TableCell className="font-medium">{orgLink({ id: a.org_id, name: a.name })}</TableCell><TableCell className="tabular-nums text-muted-foreground">{ago(a.at)}</TableCell>
            <TableCell>{a.added ? 'Added' : l.can_edit ? <Button size="sm" variant="outline" onClick={() => add([a.org_id])}>Add</Button> : 'Not added'}</TableCell></TableRow>)}</TableBody>
        </Table></div>
      ))}
      {settings && <ListDialog board={board} list={l} onClose={() => setSettings(false)} onDone={() => { setSettings(false); load(); }} />}
      {dialog}
    </Page>
  );
}

// ================================================================================================ pipeline

type Pipe = { id: string; name: string; stages: string[]; is_default: number; deals: number; value: number | null };
type Deal = { id: string; org_id: string; org_name: string; sector: string; city: string; stage: string; owner_id: string | null; owner_name: string | null; value: number | null; next_step: string; next_date: string | null; notes: string; updated_at: number };

function Pipeline() {
  useCrumbs([{ label: 'Directory' }, { label: 'Pipeline' }]);
  const { query } = useLocation();
  const pipes = useGet<{ rows: Pipe[] }>('/api/crm/pipelines');
  const pid = query.get('p') || pipes.d?.rows[0]?.id || null;
  const p = pipes.d?.rows.find(x => x.id === pid);
  const deals = useGet<{ rows: Deal[] }>(p ? `/api/crm/pipelines/${p.id}/deals` : null);
  const [view, setView] = useState(() => localStorage.getItem('pipeline:view') || 'board');
  const [edit, setEdit] = useState<Deal | null>(null);
  const [pipeDlg, setPipeDlg] = useState<Pipe | 'new' | null>(null);
  const [adding, setAdding] = useState<string[]>([]);
  const [drag, setDrag] = useState<string | null>(null);
  const { fmt } = useMoney();
  const reload = () => { deals.load(); pipes.load(); };
  const move = async (d: Deal, stage: string) => {
    if (d.stage === stage) return;
    try { await patch(`/api/crm/deals/${d.id}`, { stage }); ok(`${d.org_name} moved to ${stage}`); reload(); } catch (e) { fail(e); }
  };
  const addOrgs = async () => {
    if (!p) return;
    let n = 0;
    for (const org of adding) { try { await post('/api/crm/deals', { pipeline_id: p.id, org_id: org }); n++; } catch (e) { fail(e); } }
    if (n) ok(`${plural(n, 'organization')} added to ${p.stages[0]}`);
    setAdding([]); reload();
  };
  if (pipes.err) return <Page><LoadError message={pipes.err} retry={pipes.load} /></Page>;
  const rows = deals.d?.rows ?? [];
  const total = (s?: string) => rows.filter(d => !s || d.stage === s).reduce((a, d) => a + (d.value ?? 0), 0);
  return (
    <Page>
      <PageHeader title="Pipeline" description="Partner, member and investor conversations, stage by stage. Add an organisation here or from its profile."
        actions={<>
          {pipes.d && <Select value={pid ?? ''} onValueChange={v => setQuery({ p: v })}>
            <SelectTrigger className="w-56" aria-label="Pipeline"><SelectValue placeholder="Choose a pipeline" /></SelectTrigger>
            <SelectContent>{pipes.d.rows.map(x => <SelectItem key={x.id} value={x.id}>{x.name}{x.is_default ? ' (default)' : ''}</SelectItem>)}</SelectContent>
          </Select>}
          {p && <Button variant="outline" onClick={() => setPipeDlg(p)}><Settings2 /> Stages</Button>}
          <Button onClick={() => setPipeDlg('new')}><Plus /> New pipeline</Button>
        </>} />
      {!p ? (pipes.d ? <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><KanbanSquare /></EmptyMedia><EmptyTitle>No pipelines</EmptyTitle><EmptyDescription>Create one to start tracking conversations.</EmptyDescription></EmptyHeader></Empty> : <Loading />) : <>
        <div className="flex flex-wrap items-end gap-2">
          <Field className="w-full max-w-md"><FieldLabel htmlFor="pl-add" className="sr-only">Add organizations</FieldLabel><DirectoryPicker id="pl-add" target="organizations" multiple value={adding} refs={{}} onChange={setAdding} placeholder={`Add organizations to ${p.stages[0]}`} /></Field>
          <Button onClick={addOrgs} disabled={!adding.length}><Plus /> Add {adding.length || ''}</Button>
          <span className="flex-1" />
          <p className="text-sm text-muted-foreground">{plural(rows.length, 'organization')}{total() ? ` · ${fmt(total() / 100, 'INR').text} in play` : ''}</p>
          <ToggleGroup type="single" variant="outline" size="sm" value={view} onValueChange={v => { if (v) { setView(v); localStorage.setItem('pipeline:view', v); } }}>
            <ToggleGroupItem value="board" aria-label="Board view"><Columns3 /></ToggleGroupItem><ToggleGroupItem value="table" aria-label="Table view"><Rows3 /></ToggleGroupItem>
          </ToggleGroup>
        </div>
        {deals.err ? <LoadError message={deals.err} retry={deals.load} /> : !deals.d ? <Loading /> : view === 'board' ? (
          <div className="flex gap-3 overflow-x-auto pb-2">
            {p.stages.map(s => {
              const col = rows.filter(d => d.stage === s);
              return (
                <div key={s} className={cn('flex w-64 shrink-0 flex-col gap-2 rounded-lg bg-muted/60 p-2', drag && 'outline-dashed outline-1 outline-border')}
                  onDragOver={e => e.preventDefault()} onDrop={() => { const d = rows.find(x => x.id === drag); setDrag(null); if (d) move(d, s); }}>
                  <div className="flex items-baseline justify-between px-1"><span className="font-medium">{s}</span><span className="text-sm tabular-nums text-muted-foreground">{num(col.length)}{total(s) ? ` · ${fmt(total(s) / 100, 'INR').text}` : ''}</span></div>
                  {col.map(d => (
                    <button key={d.id} draggable onDragStart={() => setDrag(d.id)} onDragEnd={() => setDrag(null)} onClick={() => setEdit(d)}
                      className="flex flex-col gap-1 rounded-md border bg-card p-2.5 text-left text-sm shadow-xs outline-none hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring">
                      <span className="font-medium">{d.org_name}</span>
                      {(d.value != null || d.owner_name) && <span className="text-muted-foreground">{[d.value != null ? fmt(d.value / 100, 'INR').text : '', d.owner_name].filter(Boolean).join(' · ')}</span>}
                      {d.next_step && <span className="line-clamp-2 text-muted-foreground">Next: {d.next_step}{d.next_date ? `, ${date(d.next_date)}` : ''}</span>}
                    </button>
                  ))}
                  {!col.length && <p className="px-1 py-4 text-center text-sm text-muted-foreground">Drop here</p>}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border"><Table>
            <TableHeader className="bg-muted"><TableRow><TableHead className="w-[28%]">Organization</TableHead><TableHead>Stage</TableHead><TableHead className="text-right">Value</TableHead><TableHead>Owner</TableHead><TableHead>Next step</TableHead><TableHead>Updated</TableHead></TableRow></TableHeader>
            <TableBody>{rows.map(d => (
              <TableRow key={d.id} className="cursor-pointer" onClick={() => setEdit(d)}>
                <TableCell className="font-medium">{d.org_name}</TableCell>
                <TableCell onClick={e => e.stopPropagation()}><Select value={d.stage} onValueChange={s => move(d, s)}><SelectTrigger size="sm" className="w-40" aria-label={`Stage of ${d.org_name}`}><SelectValue /></SelectTrigger><SelectContent>{p.stages.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></TableCell>
                <TableCell className="text-right tabular-nums">{d.value != null ? fmt(d.value / 100, 'INR').text : ''}</TableCell>
                <TableCell>{d.owner_name}</TableCell>
                <TableCell className="max-w-64 whitespace-normal"><span className="line-clamp-2">{d.next_step}{d.next_date ? ` (${date(d.next_date)})` : ''}</span></TableCell>
                <TableCell className="tabular-nums text-muted-foreground">{ago(d.updated_at)}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table></div>
        )}
      </>}
      {edit && p && <DealDialog deal={edit} stages={p.stages} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
      {pipeDlg && <PipeDialog pipe={pipeDlg === 'new' ? null : pipeDlg} onClose={() => setPipeDlg(null)} onDone={id => { setPipeDlg(null); pipes.load(); if (id) setQuery({ p: id }); else deals.load(); }} />}
    </Page>
  );
}

function DealDialog({ deal, stages, onClose, onDone }: { deal: Deal; stages: string[]; onClose: () => void; onDone: () => void }) {
  const { boot } = useApp();
  const staff = boot.users.filter(u => u.role !== 'applicant');
  const [v, setV] = useState({ stage: deal.stage, owner_id: deal.owner_id ?? '', value: deal.value == null ? '' : String(deal.value / 100), next_step: deal.next_step, next_date: deal.next_date ?? '', notes: deal.notes });
  const [confirm, dialog] = useConfirm();
  const save = async () => { try { await patch(`/api/crm/deals/${deal.id}`, { ...v, owner_id: v.owner_id || null, value: v.value === '' ? null : v.value, next_date: v.next_date || null }); ok('Saved'); onDone(); } catch (e) { fail(e); } };
  const remove = async () => {
    if (!await confirm({ title: `Take ${deal.org_name} out of this pipeline?`, description: 'Its stage, value and next step here are deleted. The organisation stays in the directory.', action: 'Remove', destructive: true })) return;
    try { await del(`/api/crm/deals/${deal.id}`); ok('Removed from the pipeline'); onDone(); } catch (e) { fail(e); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={deal.org_name} description={[deal.sector, deal.city].filter(Boolean).join(' · ') || undefined}
      footer={<><Button variant="ghost" className="mr-auto text-destructive" onClick={remove}><Trash2 /> Remove</Button><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="dd-stage">Stage</FieldLabel><Select value={v.stage} onValueChange={stage => setV({ ...v, stage })}><SelectTrigger id="dd-stage" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{stages.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></Field>
          <Field><FieldLabel htmlFor="dd-owner">Owner</FieldLabel><Select value={v.owner_id || '__none'} onValueChange={o => setV({ ...v, owner_id: o === '__none' ? '' : o })}><SelectTrigger id="dd-owner" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="__none">No owner</SelectItem>{staff.map(u => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent></Select></Field>
          <Field><FieldLabel htmlFor="dd-value">Value in rupees</FieldLabel><Input id="dd-value" type="number" min={0} inputMode="decimal" value={v.value} onChange={e => setV({ ...v, value: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="dd-date">Next step date</FieldLabel><Input id="dd-date" type="date" value={v.next_date} onChange={e => setV({ ...v, next_date: e.target.value })} /></Field>
        </div>
        <Field><FieldLabel htmlFor="dd-next">Next step</FieldLabel><Input id="dd-next" maxLength={300} value={v.next_step} onChange={e => setV({ ...v, next_step: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="dd-notes">Notes</FieldLabel><Textarea id="dd-notes" rows={4} maxLength={4000} value={v.notes} onChange={e => setV({ ...v, notes: e.target.value })} /></Field>
        <a className="text-sm hover:underline" href={`/organizations/${deal.org_id}`} onClick={e => { linkClick(e, `/organizations/${deal.org_id}`); onClose(); }}>Open the profile</a>
      </FieldGroup>
      {dialog}
    </ResponsiveDialog>
  );
}

function PipeDialog({ pipe, onClose, onDone }: { pipe: Pipe | null; onClose: () => void; onDone: (id?: string) => void }) {
  const { me } = useApp();
  const [name, setName] = useState(pipe?.name ?? '');
  const [stages, setStages] = useState<{ was: string | null; name: string }[]>((pipe?.stages ?? ['Prospect', 'In conversation', 'Agreed']).map(s => ({ was: pipe ? s : null, name: s })));
  const [def, setDef] = useState(!!pipe?.is_default);
  const [confirm, dialog] = useConfirm();
  const save = async () => {
    const list = stages.map(s => s.name.trim()).filter(Boolean);
    const renames = Object.fromEntries(stages.filter(s => s.was && s.name.trim() && s.was !== s.name.trim()).map(s => [s.was, s.name.trim()]));
    try {
      if (pipe) { await patch(`/api/crm/pipelines/${pipe.id}`, { name, stages: list, renames, ...(def && !pipe.is_default ? { is_default: true } : {}) }); ok('Pipeline saved'); onDone(); }
      else { const r = await post('/api/crm/pipelines', { name, stages: list, is_default: def }); ok(`${name.trim()} created`); onDone(r.id); }
    } catch (e) { fail(e); }
  };
  const remove = async () => {
    if (!pipe || !await confirm({ title: `Delete ${pipe.name}?`, description: `Its ${plural(pipe.deals, 'organization')} come off this pipeline. They stay in the directory.`, action: 'Delete pipeline', destructive: true })) return;
    try { await del(`/api/crm/pipelines/${pipe.id}`); ok('Pipeline deleted'); onDone(''); } catch (e) { fail(e); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={pipe ? `${pipe.name}: stages` : 'New pipeline'} description="Stages run left to right. Renaming a stage keeps its organisations in place."
      footer={<>{pipe && isAdmin(me) && !pipe.is_default && <Button variant="ghost" className="mr-auto text-destructive" onClick={remove}><Trash2 /> Delete</Button>}<Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!name.trim() || stages.filter(s => s.name.trim()).length < 2}>{pipe ? 'Save' : 'Create'}</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="pp-name">Name</FieldLabel><Input id="pp-name" autoFocus maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Investor relations" /></Field>
        <Field><FieldLabel>Stages</FieldLabel>
          <div className="flex flex-col gap-2">{stages.map((s, i) => (
            <div key={i} className="flex gap-2"><Input aria-label={`Stage ${i + 1}`} maxLength={60} value={s.name} onChange={e => setStages(stages.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
              <Button variant="ghost" size="icon" aria-label={`Remove stage ${i + 1}`} disabled={stages.length <= 2} onClick={() => setStages(stages.filter((_, j) => j !== i))}><X /></Button></div>
          ))}</div>
          {stages.length < 15 && <Button variant="outline" size="sm" className="self-start" onClick={() => setStages([...stages, { was: null, name: '' }])}><Plus /> Add stage</Button>}
        </Field>
        {!pipe?.is_default && <Field orientation="horizontal"><Switch id="pp-def" checked={def} onCheckedChange={setDef} /><FieldLabel htmlFor="pp-def" className="font-normal">Make this the default pipeline</FieldLabel></Field>}
      </FieldGroup>
      {dialog}
    </ResponsiveDialog>
  );
}

// ================================================================================================ compare

function Compare() {
  useCrumbs([{ label: 'Directory' }, { label: 'Compare' }]);
  const { query } = useLocation();
  const ids = (query.get('ids') || '').split(',').filter(Boolean).slice(0, 10);
  const { d, err, load } = useGet<{ rows: any[] }>(ids.length ? `/api/directory/compare?ids=${ids.join(',')}` : null);
  const { fmt } = useMoney();
  const setIds = (v: string[]) => setQuery({ ids: v.slice(0, 10).join(',') || null });
  const rows = d?.rows ?? [];
  const metrics: [string, (r: any) => React.ReactNode][] = [
    ['Type', r => [r.is_startup ? 'Startup' : '', r.is_corporate ? 'Corporate' : ''].filter(Boolean).join(', ') || r.kind],
    ['Sector', r => [r.sector, r.sub_sector].filter(Boolean).join(', ')], ['Location', r => place(r)], ['Team', r => r.team_name],
    ['Founded', r => r.founded_year], ['Funding stage', r => r.funding_stage], ['Rounds on record', r => num(r.rounds)],
    ['Total funding', r => r.funding_inr != null ? <>{fmt(r.funding_inr, 'INR').text}{r.unconverted ? <span className="text-muted-foreground"> + {r.unconverted} without a rate</span> : null}</> : r.unconverted ? `${r.unconverted} rounds without a rate` : ''],
    ['Last round', r => r.last_round ? `${r.last_round}${r.last_round_on ? `, ${date(r.last_round_on)}` : ''}` : ''], ['Employees', r => r.employees], ['Annual revenue', r => r.annual_revenue], ['DPIIT recognised', r => r.is_startup ? (r.dpiit ? 'Yes' : 'No') : ''],
    ['Technology', r => r.technology?.join(', ')], ['Partner status', r => PARTNER_STATUS[r.partner_status] ?? ''], ['Membership', r => r.membership ? MEMBER_STATUS[r.membership] : 'Not a member'],
    ['People', r => num(r.people_count)], ['Organizations engaged', r => num(r.engaged)], ['Records', r => num(r.records)], ['Followers', r => num(r.followers)],
  ];
  return (
    <Page>
      <PageHeader title="Compare" description="Up to ten organisations side by side. Funding totals use the rounds on record, restated with the rates set by admins." actions={<MoneySwitch />} />
      <Field className="max-w-2xl"><FieldLabel htmlFor="cmp-pick">Organizations</FieldLabel><DirectoryPicker id="cmp-pick" target="organizations" multiple value={ids} refs={Object.fromEntries(rows.map(r => [r.id, { title: r.name, type: 'organization' as const }]))} onChange={setIds} placeholder="Add an organization" />
        <FieldDescription>{ids.length}/10 chosen. Pick organisations in a list or the directory and choose Compare to start from there.</FieldDescription></Field>
      {err ? <LoadError message={err} retry={load} /> : !ids.length ? null : !d ? <Loading /> : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader className="bg-muted"><TableRow><TableHead className="sticky left-0 w-44 bg-muted">Measure</TableHead>{rows.map(r => <TableHead key={r.id} className="min-w-44 whitespace-normal">{orgLink(r)}</TableHead>)}</TableRow></TableHeader>
            <TableBody>{metrics.map(([label, f]) => (
              <TableRow key={label}><TableCell className="sticky left-0 bg-background font-medium">{label}</TableCell>{rows.map(r => <TableCell key={r.id} className="whitespace-normal">{f(r) || <span className="text-muted-foreground">Not recorded</span>}</TableCell>)}</TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
    </Page>
  );
}

// ================================================================================================ sectors

function Sectors() {
  useCrumbs([{ label: 'Directory' }, { label: 'Sectors' }]);
  const { me } = useApp();
  const [months, setMonths] = useState('12');
  const { d, err, load } = useGet<{ rows: { sector: string; orgs: number; startups: number; corporates: number; rounds: number; funding_inr: number | null }[]; unconverted: number; no_sector: number }>(`/api/directory/sectors?months=${months}`);
  const [geo, setGeo] = useState<{ sector: string; places: string[] }>({ sector: '', places: [] });
  const geoData = useGet<{ rows: { place: string; orgs: number; startups: number; rounds: number; funding_inr: number | null }[] }>(geo.sector && geo.places.length ? `/api/directory/sectors/places?months=${months}&sector=${encodeURIComponent(geo.sector)}&places=${encodeURIComponent(geo.places.join(','))}` : null);
  const places = useGet<{ rows: { place: string; n: number }[] }>('/api/directory/places');
  const [ask, setAsk] = useState(false);
  const [rates, setRates] = useState(false);
  const { fmt, reload } = useMoney();
  const period = months === '0' ? 'all time' : `the last ${months === '12' ? '12 months' : months === '36' ? '3 years' : `${months} months`}`;
  const top = Math.max(1, ...(d?.rows.map(r => r.funding_inr ?? 0) ?? [1]));
  return (
    <Page>
      <PageHeader title="Sectors" description={`Sectors ranked by funding recorded in ${period}, with how many organisations the directory holds in each.`}
        actions={<>
          <Select value={months} onValueChange={setMonths}><SelectTrigger className="w-40" aria-label="Period"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="3">Last 3 months</SelectItem><SelectItem value="12">Last 12 months</SelectItem><SelectItem value="36">Last 3 years</SelectItem><SelectItem value="0">All time</SelectItem></SelectContent></Select>
          <MoneySwitch />
          {isAdmin(me) && <Button variant="outline" onClick={() => setRates(true)}>Currency rates</Button>}
          <Button variant="outline" onClick={() => setAsk(true)}>Request coverage</Button>
        </>} />
      {d && (d.unconverted > 0 || d.no_sector > 0) && <Alert><AlertDescription>
        {d.unconverted > 0 && <span>{plural(d.unconverted, 'round')} in another currency {d.unconverted === 1 ? 'is' : 'are'} left out of the totals until an admin sets a rate for {d.unconverted === 1 ? 'it' : 'them'}. </span>}
        {d.no_sector > 0 && <span>{plural(d.no_sector, 'organization')} {d.no_sector === 1 ? 'has' : 'have'} no sector and {d.no_sector === 1 ? 'is' : 'are'} not counted.</span>}
      </AlertDescription></Alert>}
      {err ? <LoadError message={err} retry={load} /> : !d ? <Loading /> : !d.rows.length ? <p className="text-sm text-muted-foreground">No organisation has a sector yet.</p> : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader className="bg-muted"><TableRow><TableHead className="w-10 text-right">#</TableHead><TableHead className="w-[30%]">Sector</TableHead><TableHead className="w-[22%]">Funding</TableHead><TableHead className="text-right">Rounds</TableHead><TableHead className="text-right">Organizations</TableHead><TableHead className="text-right">Startups</TableHead><TableHead className="text-right">Corporates</TableHead></TableRow></TableHeader>
            <TableBody>{d.rows.map((r, i) => (
              <TableRow key={r.sector} className="cursor-pointer" onClick={() => navigate(`/organizations?tab=all&sector=${encodeURIComponent(r.sector)}`)}>
                <TableCell className="text-right tabular-nums text-muted-foreground">{i + 1}</TableCell>
                <TableCell className="whitespace-normal font-medium">{r.sector}</TableCell>
                <TableCell>{r.funding_inr ? <div className="flex items-center gap-2"><span className="w-20 shrink-0 tabular-nums">{fmt(r.funding_inr, 'INR').text}</span><span className="h-1.5 rounded-full bg-foreground/70" style={{ width: `${Math.max(2, r.funding_inr / top * 100)}%` }} /></div> : <span className="text-muted-foreground">None recorded</span>}</TableCell>
                <TableCell className="text-right tabular-nums">{num(r.rounds)}</TableCell>
                <TableCell className="text-right tabular-nums">{num(r.orgs)}</TableCell>
                <TableCell className="text-right tabular-nums">{num(r.startups)}</TableCell>
                <TableCell className="text-right tabular-nums">{num(r.corporates)}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
      <Card>
        <CardHeader><CardTitle className="text-lg">One sector across places</CardTitle><CardDescription>Compare a sector in up to three cities, states or countries for {period}.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field><FieldLabel htmlFor="geo-sector">Sector</FieldLabel><Select value={geo.sector} onValueChange={sector => setGeo({ ...geo, sector })}><SelectTrigger id="geo-sector" className="w-full"><SelectValue placeholder="Choose a sector" /></SelectTrigger><SelectContent>{d?.rows.map(r => <SelectItem key={r.sector} value={r.sector}>{r.sector}</SelectItem>)}</SelectContent></Select></Field>
            <Field><FieldLabel htmlFor="geo-places">Places</FieldLabel><MultiChoice id="geo-places" value={geo.places} choices={places.d?.rows.map(p => p.place) ?? []} onChange={p => setGeo({ ...geo, places: p.slice(0, 3) })} placeholder="Up to three" /></Field>
          </div>
          {geoData.d && <div className="overflow-hidden rounded-lg border"><Table>
            <TableHeader className="bg-muted"><TableRow><TableHead>Place</TableHead><TableHead className="text-right">Organizations</TableHead><TableHead className="text-right">Startups</TableHead><TableHead className="text-right">Rounds</TableHead><TableHead className="text-right">Funding</TableHead></TableRow></TableHeader>
            <TableBody>{geoData.d.rows.map(r => <TableRow key={r.place}><TableCell className="font-medium">{r.place}</TableCell><TableCell className="text-right tabular-nums">{num(r.orgs)}</TableCell><TableCell className="text-right tabular-nums">{num(r.startups)}</TableCell><TableCell className="text-right tabular-nums">{num(r.rounds)}</TableCell><TableCell className="text-right tabular-nums">{r.funding_inr ? fmt(r.funding_inr, 'INR').text : '-'}</TableCell></TableRow>)}</TableBody>
          </Table></div>}
        </CardContent>
      </Card>
      {ask && <RequestDialog kind="coverage" onClose={() => setAsk(false)} onDone={() => setAsk(false)} />}
      {rates && <RatesDialog onClose={() => setRates(false)} onDone={() => { setRates(false); reload(); load(); }} />}
    </Page>
  );
}

function RatesDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<{ currency: string; inr: string; as_of: string }[] | null>(null);
  useEffect(() => { api('/api/directory/fx').then(r => setRows(r.currencies.filter((c: string) => c !== 'INR').map((c: string) => { const x = r.rates.find((y: any) => y.currency === c); return { currency: c, inr: x ? String(x.inr) : '', as_of: x?.as_of ?? '' }; }))).catch(fail); }, []);
  const save = async () => { try { await put('/api/directory/fx', { rates: rows }); ok('Rates saved'); onDone(); } catch (e) { fail(e); } };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Currency rates" description="Rupees for one unit of each currency, with the date the rate is from (for example the RBI reference rate). Amounts are restated only where a rate is set; clear a rate to stop using it."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!rows}>Save rates</Button></>}>
      {!rows ? <Loading /> : <div className="flex flex-col gap-2">{rows.map((r, i) => (
        <div key={r.currency} className="grid grid-cols-[3.5rem_1fr_1fr] items-center gap-2">
          <span className="font-medium">{r.currency}</span>
          <Input aria-label={`Rupees per ${r.currency}`} type="number" min={0} step="any" inputMode="decimal" placeholder="Not set" value={r.inr} onChange={e => setRows(rows.map((x, j) => j === i ? { ...x, inr: e.target.value } : x))} />
          <Input aria-label={`${r.currency} rate date`} type="date" value={r.as_of} onChange={e => setRows(rows.map((x, j) => j === i ? { ...x, as_of: e.target.value } : x))} />
        </div>
      ))}</div>}
    </ResponsiveDialog>
  );
}

// ================================================================================================ membership

type Member = { id: string; org_id: string; org_name: string; sector: string; plan_id: string; plan_name: string; starts_on: string; ends_on: string; status: string; renewed: number; notes: string };
type Plan = { id: string; name: string; months: number; grace_days: number; fee: number; description: string; active: number; used: number };

function Membership() {
  useCrumbs([{ label: 'Directory' }, { label: 'Membership' }]);
  const { me } = useApp();
  const { query } = useLocation();
  const tab = query.get('tab') || 'members';
  const [range, setRange] = useState({ from: '', to: '' });
  const members = useGet<{ rows: Member[]; report: { from: string; to: string; joined: number; renewed: number; expired: number } }>(`/api/memberships?from=${range.from}&to=${range.to}`);
  const plans = useGet<{ rows: Plan[] }>('/api/membership/plans');
  const requests = useGet<{ rows: any[] }>(tab === 'requests' ? '/api/org-requests?kind=membership&status=open' : null);
  const [status, setStatus] = useState('all');
  const [add, setAdd] = useState<{ org?: string; name?: string; request?: string } | null>(null);
  const [plan, setPlan] = useState<Partial<Plan> | null>(null);
  const [confirm, dialog] = useConfirm();
  const rows = (members.d?.rows ?? []).filter(m => status === 'all' || m.status === status);
  const counts = (s: string) => (members.d?.rows ?? []).filter(m => m.status === s).length;
  const renew = async (m: Member) => {
    if (!await confirm({ title: `Renew ${m.org_name}?`, description: `A new ${m.plan_name} membership starts the day after ${date(m.ends_on)}, so the record has no gap.`, action: 'Renew' })) return;
    try { await post(`/api/memberships/${m.id}/renew`, {}); ok(`${m.org_name} renewed`); members.load(); } catch (e) { fail(e); }
  };
  const cancel = async (m: Member) => {
    if (!await confirm({ title: `Cancel ${m.org_name}'s membership?`, description: 'It stops counting as a member straight away. You can reinstate it from the profile history if this was a mistake.', action: 'Cancel membership', destructive: true })) return;
    try { await patch(`/api/memberships/${m.id}`, { cancelled: true }); ok('Membership cancelled'); members.load(); } catch (e) { fail(e); }
  };
  const exportCsv = () => download('memberships.csv', toCsv([['Organization', 'Sector', 'Plan', 'Starts', 'Ends', 'Status'], ...rows.map(m => [m.org_name, m.sector, m.plan_name, m.starts_on, m.ends_on, MEMBER_STATUS[m.status]])]));
  const r = members.d?.report;
  return (
    <Page>
      <PageHeader title="Membership" description="Nasscom members, their plans and renewals. A membership runs for its plan's length; after it ends, the grace period applies before it counts as expired."
        actions={<><Button variant="outline" onClick={exportCsv} disabled={!rows.length}>Export CSV</Button><Button onClick={() => setAdd({})} disabled={!plans.d?.rows.some(p => p.active)}><Plus /> Add member</Button></>} />
      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'members' ? null : v })}>
        <TabsList><TabsTrigger value="members">Members</TabsTrigger><TabsTrigger value="requests">Requests</TabsTrigger><TabsTrigger value="plans">Plans</TabsTrigger><TabsTrigger value="report">Report</TabsTrigger></TabsList>
      </Tabs>
      {tab === 'members' && (members.err ? <LoadError message={members.err} retry={members.load} /> : !members.d ? <Loading /> : <>
        {plans.d && !plans.d.rows.length && <Alert><AlertDescription>{isAdmin(me) ? 'Create a plan under Plans first; every membership belongs to one.' : 'An admin needs to create a membership plan first.'}</AlertDescription></Alert>}
        <ToggleGroup type="single" variant="outline" size="sm" value={status} onValueChange={v => v && setStatus(v)} className="flex-wrap">
          <ToggleGroupItem value="all">All {num(members.d.rows.length)}</ToggleGroupItem>
          {['active', 'grace', 'expired', 'upcoming'].map(s => <ToggleGroupItem key={s} value={s}>{MEMBER_STATUS[s]} {num(counts(s))}</ToggleGroupItem>)}
        </ToggleGroup>
        {!rows.length ? <Empty className="border"><EmptyHeader><EmptyTitle>No members here</EmptyTitle><EmptyDescription>Add a member, or approve a membership request.</EmptyDescription></EmptyHeader></Empty> : (
          <div className="overflow-x-auto rounded-lg border"><Table>
            <TableHeader className="bg-muted"><TableRow><TableHead className="w-[30%]">Organization</TableHead><TableHead>Plan</TableHead><TableHead>Status</TableHead><TableHead>Starts</TableHead><TableHead>Ends</TableHead><TableHead className="w-40" /></TableRow></TableHeader>
            <TableBody>{rows.map(m => (
              <TableRow key={m.id}>
                <TableCell className="whitespace-normal font-medium">{orgLink({ id: m.org_id, name: m.org_name })}</TableCell>
                <TableCell>{m.plan_name}</TableCell>
                <TableCell><Badge variant={m.status === 'active' ? 'secondary' : 'outline'} className="font-normal">{MEMBER_STATUS[m.status]}</Badge>{!!m.renewed && <span className="ml-2 text-muted-foreground">Renewed</span>}</TableCell>
                <TableCell className="tabular-nums">{date(m.starts_on)}</TableCell>
                <TableCell className="tabular-nums">{date(m.ends_on)}</TableCell>
                <TableCell className="text-right"><div className="flex justify-end gap-1">
                  {!m.renewed && m.status !== 'upcoming' && <Button size="sm" variant="outline" onClick={() => renew(m)}>Renew</Button>}
                  <Button size="sm" variant="ghost" onClick={() => cancel(m)}>Cancel</Button>
                </div></TableCell>
              </TableRow>
            ))}</TableBody>
          </Table></div>
        )}
      </>)}
      {tab === 'requests' && (!requests.d ? <Loading /> : !requests.d.rows.length ? <p className="text-sm text-muted-foreground">No open membership requests. Staff raise them from an organisation's profile, under Request.</p> : (
        <div className="overflow-hidden rounded-lg border"><Table>
          <TableHeader className="bg-muted"><TableRow><TableHead>Organization</TableHead><TableHead>Raised by</TableHead><TableHead>Notes</TableHead><TableHead>When</TableHead><TableHead className="w-48" /></TableRow></TableHeader>
          <TableBody>{requests.d.rows.map(q => (
            <TableRow key={q.id}>
              <TableCell className="font-medium">{q.org_id ? orgLink({ id: q.org_id, name: q.org_name }) : ''}</TableCell><TableCell>{q.requested_by_name}</TableCell>
              <TableCell className="max-w-72 whitespace-normal"><span className="line-clamp-2">{q.message}</span></TableCell><TableCell className="tabular-nums text-muted-foreground">{ago(q.created_at)}</TableCell>
              <TableCell className="text-right"><div className="flex justify-end gap-1">
                <Button size="sm" onClick={() => setAdd({ org: q.org_id, name: q.org_name, request: q.id })}>Approve</Button>
                <Button size="sm" variant="ghost" onClick={() => patch(`/api/org-requests/${q.id}`, { status: 'declined' }).then(() => { ok('Request declined'); requests.load(); }).catch(fail)}>Decline</Button>
              </div></TableCell>
            </TableRow>
          ))}</TableBody>
        </Table></div>
      ))}
      {tab === 'plans' && (!plans.d ? <Loading /> : <>
        {isAdmin(me) && <Button className="self-start" onClick={() => setPlan({ months: 12, grace_days: 30, fee: 0, active: 1 })}><Plus /> New plan</Button>}
        {!plans.d.rows.length ? <p className="text-sm text-muted-foreground">No plans yet.</p> : (
          <div className="overflow-hidden rounded-lg border"><Table>
            <TableHeader className="bg-muted"><TableRow><TableHead>Plan</TableHead><TableHead className="text-right">Length</TableHead><TableHead className="text-right">Grace</TableHead><TableHead className="text-right">Fee</TableHead><TableHead className="text-right">Memberships</TableHead><TableHead>State</TableHead></TableRow></TableHeader>
            <TableBody>{plans.d.rows.map(p => (
              <TableRow key={p.id} className={cn(isAdmin(me) && 'cursor-pointer')} onClick={() => isAdmin(me) && setPlan(p)}>
                <TableCell className="whitespace-normal font-medium">{p.name}{p.description && <p className="line-clamp-1 font-normal text-muted-foreground">{p.description}</p>}</TableCell>
                <TableCell className="text-right tabular-nums">{plural(p.months, 'month')}</TableCell><TableCell className="text-right tabular-nums">{plural(p.grace_days, 'day')}</TableCell>
                <TableCell className="text-right tabular-nums">{p.fee ? rupees(p.fee) : 'None'}</TableCell><TableCell className="text-right tabular-nums">{num(p.used)}</TableCell>
                <TableCell>{p.active ? 'Offered' : 'Retired'}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table></div>
        )}
      </>)}
      {tab === 'report' && (!r ? <Loading /> : <>
        <div className="flex flex-wrap items-end gap-3">
          <Field className="w-44"><FieldLabel htmlFor="rp-from">From</FieldLabel><Input id="rp-from" type="date" value={range.from || r.from} onChange={e => setRange({ ...range, from: e.target.value })} /></Field>
          <Field className="w-44"><FieldLabel htmlFor="rp-to">To</FieldLabel><Input id="rp-to" type="date" value={range.to || r.to} onChange={e => setRange({ ...range, to: e.target.value })} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {([['Joined', r.joined, 'New memberships that started in the period'], ['Renewed', r.renewed, 'Renewals that started in the period'], ['Expired', r.expired, 'Grace period ran out in the period with no renewal']] as const).map(([t, n, h]) => (
            <Card key={t}><CardHeader><CardDescription>{t}</CardDescription><CardTitle className="text-2xl tabular-nums">{num(n)}</CardTitle></CardHeader><CardContent className="text-sm text-muted-foreground">{h}</CardContent></Card>
          ))}
        </div>
      </>)}
      {add && <MemberDialog plans={(plans.d?.rows ?? []).filter(p => p.active)} preset={add} onClose={() => setAdd(null)} onDone={() => { setAdd(null); members.load(); requests.load(); }} />}
      {plan && <PlanDialog plan={plan} onClose={() => setPlan(null)} onDone={() => { setPlan(null); plans.load(); }} />}
      {dialog}
    </Page>
  );
}

function MemberDialog({ plans, preset, onClose, onDone }: { plans: Plan[]; preset: { org?: string; name?: string; request?: string }; onClose: () => void; onDone: () => void }) {
  const [org, setOrg] = useState<string[]>(preset.org ? [preset.org] : []);
  const [v, setV] = useState({ plan_id: plans[0]?.id ?? '', starts_on: isoDay(), notes: '' });
  const p = plans.find(x => x.id === v.plan_id);
  const save = async () => { try { await post('/api/memberships', { org_id: org[0], ...v, request_id: preset.request }); ok('Membership added'); onDone(); } catch (e) { fail(e); } };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={preset.name ? `Membership for ${preset.name}` : 'Add a member'} description={p ? `${p.name} runs ${plural(p.months, 'month')} from the start date, then ${plural(p.grace_days, 'day')} of grace.` : undefined}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!org.length || !p}>Add membership</Button></>}>
      <FieldGroup>
        {!preset.org && <Field><FieldLabel htmlFor="mb-org">Organization</FieldLabel><DirectoryPicker id="mb-org" target="organizations" value={org} refs={{}} onChange={setOrg} /></Field>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="mb-plan">Plan</FieldLabel><Select value={v.plan_id} onValueChange={plan_id => setV({ ...v, plan_id })}><SelectTrigger id="mb-plan" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{plans.map(x => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent></Select></Field>
          <Field><FieldLabel htmlFor="mb-start">Starts on</FieldLabel><Input id="mb-start" type="date" value={v.starts_on} onChange={e => setV({ ...v, starts_on: e.target.value })} /></Field>
        </div>
        <Field><FieldLabel htmlFor="mb-notes">Notes <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Textarea id="mb-notes" rows={3} maxLength={2000} value={v.notes} onChange={e => setV({ ...v, notes: e.target.value })} /></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

function PlanDialog({ plan, onClose, onDone }: { plan: Partial<Plan>; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ name: plan.name ?? '', months: String(plan.months ?? 12), grace_days: String(plan.grace_days ?? 30), fee: plan.fee ? String(plan.fee / 100) : '', description: plan.description ?? '', active: plan.active !== 0 });
  const save = async () => {
    const b = { ...v, months: Number(v.months), grace_days: Number(v.grace_days), fee: v.fee || 0 };
    try { plan.id ? await patch(`/api/membership/plans/${plan.id}`, b) : await post('/api/membership/plans', b); ok('Plan saved'); onDone(); } catch (e) { fail(e); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={plan.id ? plan.name! : 'New membership plan'} description={plan.used ? `Changes apply to new memberships; the ${plural(plan.used, 'existing one')} keep their dates.` : undefined}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!v.name.trim()}>Save plan</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="pl-name">Name</FieldLabel><Input id="pl-name" maxLength={80} value={v.name} onChange={e => setV({ ...v, name: e.target.value })} placeholder="Annual corporate" /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field><FieldLabel htmlFor="pl-months">Months</FieldLabel><Input id="pl-months" type="number" min={1} max={120} value={v.months} onChange={e => setV({ ...v, months: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="pl-grace">Grace days</FieldLabel><Input id="pl-grace" type="number" min={0} max={365} value={v.grace_days} onChange={e => setV({ ...v, grace_days: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="pl-fee">Fee in rupees</FieldLabel><Input id="pl-fee" type="number" min={0} value={v.fee} onChange={e => setV({ ...v, fee: e.target.value })} placeholder="0" /></Field>
        </div>
        <Field><FieldLabel htmlFor="pl-desc">Description</FieldLabel><Textarea id="pl-desc" rows={3} maxLength={1000} value={v.description} onChange={e => setV({ ...v, description: e.target.value })} /></Field>
        <Field orientation="horizontal"><Switch id="pl-active" checked={v.active} onCheckedChange={active => setV({ ...v, active })} /><FieldLabel htmlFor="pl-active" className="font-normal">Offered for new memberships</FieldLabel></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ================================================================================================ requests

const RQ_STATUS: Record<string, string> = { open: 'Open', in_progress: 'In progress', done: 'Done', declined: 'Declined' };
function Requests() {
  useCrumbs([{ label: 'Directory' }, { label: 'Requests' }]);
  const { query } = useLocation();
  const scope = query.get('scope') || 'mine', status = query.get('status') || 'open';
  const { d, err, load } = useGet<{ rows: any[]; turnaround: { days: number | null; count: number } }>(`/api/org-requests?scope=${scope === 'all' ? 'all' : 'mine'}&status=${status}`);
  const [open, setOpen] = useState<string | null>(query.get('open'));
  const [ask, setAsk] = useState(false);
  const row = d?.rows.find(r => r.id === open);
  return (
    <Page>
      <PageHeader title="Requests" description={`Data updates, suggested edits, questions, research and coverage requests.${d?.turnaround.days != null ? ` Research requests take ${d.turnaround.days < 1 ? 'under a day' : `${d.turnaround.days} days`} on average (last 6 months, ${plural(d.turnaround.count, 'request')}).` : ''}`}
        actions={<Button onClick={() => setAsk(true)}><Plus /> Research request</Button>} />
      <div className="flex flex-wrap gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={scope} onValueChange={v => v && setQuery({ scope: v === 'mine' ? null : v })}><ToggleGroupItem value="mine">Mine</ToggleGroupItem><ToggleGroupItem value="all">Everyone's</ToggleGroupItem></ToggleGroup>
        <ToggleGroup type="single" variant="outline" size="sm" value={status} onValueChange={v => v && setQuery({ status: v === 'open' ? null : v })}><ToggleGroupItem value="open">Open</ToggleGroupItem><ToggleGroupItem value="closed">Closed</ToggleGroupItem><ToggleGroupItem value="any">All</ToggleGroupItem></ToggleGroup>
      </div>
      {err ? <LoadError message={err} retry={load} /> : !d ? <Loading /> : !d.rows.length ? <p className="text-sm text-muted-foreground">No requests here.{scope === 'mine' ? ' Mine shows requests you raised or that are assigned to you.' : ''}</p> : (
        <div className="overflow-x-auto rounded-lg border"><Table>
          <TableHeader className="bg-muted"><TableRow><TableHead>Kind</TableHead><TableHead className="w-[22%]">Organization</TableHead><TableHead className="w-[30%]">Request</TableHead><TableHead>Raised by</TableHead><TableHead>Assigned</TableHead><TableHead>Status</TableHead><TableHead>Raised</TableHead></TableRow></TableHeader>
          <TableBody>{d.rows.map(r => (
            <TableRow key={r.id} className="cursor-pointer" onClick={() => setOpen(r.id)}>
              <TableCell>{REQUEST_KIND[r.kind]}</TableCell>
              <TableCell className="whitespace-normal">{r.org_id ? orgLink({ id: r.org_id, name: r.org_name }) : <span className="text-muted-foreground">General</span>}</TableCell>
              <TableCell className="whitespace-normal"><span className="line-clamp-2">{r.kind === 'edit' ? `${EDIT_FIELDS[r.field] ?? r.field}: ${r.proposed}` : r.message}</span></TableCell>
              <TableCell>{r.requested_by_name}</TableCell><TableCell>{r.assigned_to_name ?? <span className="text-muted-foreground">Nobody</span>}</TableCell>
              <TableCell><Badge variant={r.status === 'open' ? 'secondary' : 'outline'} className="font-normal">{RQ_STATUS[r.status]}</Badge></TableCell>
              <TableCell className="tabular-nums text-muted-foreground">{ago(r.created_at)}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table></div>
      )}
      {row && <RequestReview r={row} onClose={() => { setOpen(null); setQuery({ open: null }); }} onDone={() => { setOpen(null); setQuery({ open: null }); load(); }} />}
      {ask && <RequestDialog kind="research" onClose={() => setAsk(false)} onDone={() => { setAsk(false); load(); }} />}
    </Page>
  );
}

function RequestReview({ r, onClose, onDone }: { r: any; onClose: () => void; onDone: () => void }) {
  const { boot } = useApp();
  const staff = useMemo(() => boot.users.filter(u => u.role !== 'applicant'), [boot.users]);
  const [v, setV] = useState({ status: r.status, assigned_to: r.assigned_to ?? '', resolution: r.resolution, apply: r.kind === 'edit' && r.field !== 'name' });
  const save = async () => { try { await patch(`/api/org-requests/${r.id}`, { ...v, assigned_to: v.assigned_to || null }); ok(v.apply && v.status === 'done' && r.kind === 'edit' ? 'Done, and the profile is updated' : 'Request saved'); onDone(); } catch (e) { fail(e); } };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`${REQUEST_KIND[r.kind]}${r.org_name ? `: ${r.org_name}` : ''}`} description={`Raised by ${r.requested_by_name ?? 'a former user'}, ${ago(r.created_at)}`}
      footer={<><Button variant="outline" onClick={onClose}>Close</Button><Button onClick={save}>Save</Button></>}>
      <FieldGroup>
        {r.kind === 'edit' && <Alert><AlertDescription><span className="font-medium">{EDIT_FIELDS[r.field] ?? r.field}</span> should read <span className="font-medium">{r.proposed}</span></AlertDescription></Alert>}
        {r.message && <p className="whitespace-pre-wrap text-sm">{r.message}</p>}
        {r.kind === 'membership' && <p className="text-sm text-muted-foreground">Approve it on the Membership page, under Requests, to choose the plan.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="rr-status">Status</FieldLabel><Select value={v.status} onValueChange={status => setV({ ...v, status })}><SelectTrigger id="rr-status" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(RQ_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
          <Field><FieldLabel htmlFor="rr-who">Assigned to</FieldLabel><Select value={v.assigned_to || '__none'} onValueChange={a => setV({ ...v, assigned_to: a === '__none' ? '' : a })}><SelectTrigger id="rr-who" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="__none">Nobody</SelectItem>{staff.map(u => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent></Select></Field>
        </div>
        {r.kind === 'edit' && v.status === 'done' && r.status !== 'done' && (r.field === 'name'
          ? <FieldDescription>Rename the organisation on its profile, so duplicates are checked.</FieldDescription>
          : <Field orientation="horizontal"><Switch id="rr-apply" checked={v.apply} onCheckedChange={apply => setV({ ...v, apply })} /><FieldLabel htmlFor="rr-apply" className="font-normal">Write the corrected value to the profile</FieldLabel></Field>)}
        <Field><FieldLabel htmlFor="rr-res">Answer or resolution</FieldLabel><Textarea id="rr-res" rows={4} maxLength={4000} value={v.resolution} onChange={e => setV({ ...v, resolution: e.target.value })} /><FieldDescription>The person who raised it is notified in the app when the status changes.</FieldDescription></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}
