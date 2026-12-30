import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Plus, Settings2, Trash2 } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { ago, date } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { amountText, DEAL_STATUS, DealBody, DealForm, type Deal } from '@/components/app/deal-room';
import { EntityLink } from '@/components/app/fields';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, NotFound, useConfirm } from '@/components/app/states';

// The deal room for staff (feature wave 5): every listing by group and stage, review before investors see it, the
// interest each listing drew. Routes: /deals and /deals/:id.

type Group = { id: string; name: string; stages: string[] };

export default function Deals({ path }: { path: string }) {
  if (path === '/deals') return <Board />;
  const m = path.match(/^\/deals\/([0-9a-f-]{36})$/);
  return m ? <DealPage key={m[1]} id={m[1]} /> : <NotFound />;
}

function Board() {
  useCrumbs([{ label: 'Deal room' }]);
  const admin = isAdmin(useApp().me);
  const { query } = useLocation();
  const [d, setD] = useState<{ groups: Group[]; rows: Deal[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editingGroups, setEditingGroups] = useState(false);
  const load = () => api<{ groups: Group[]; rows: Deal[] }>('/api/deals').then(setD).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  const view = query.get('view') === 'list' ? 'list' : 'board';
  const status = query.get('status') ?? 'open';
  const group = d?.groups.find(g => g.id === query.get('group')) ?? d?.groups[0];
  const rows = useMemo(() => (d?.rows ?? []).filter(r => status === 'all' || (status === 'open' ? r.status === 'review' || r.status === 'live' : r.status === status)), [d, status]);
  const review = (d?.rows ?? []).filter(r => r.status === 'review').length;

  return (
    <Page>
      <PageHeader title="Deal room" description="Fundraises listed by startups or by the team. Review each before investors see it; interest reaches the person who listed it in the app, never by email."
        actions={<>{admin && <Button variant="outline" onClick={() => setEditingGroups(true)}><Settings2 /> Groups and stages</Button>}<Button onClick={() => setAdding(true)}><Plus /> Add deal</Button></>} />
      {err ? <LoadError message={err} retry={load} /> : !d ? <Skeleton className="h-64" /> : <>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={status} onValueChange={v => setQuery({ status: v === 'open' ? null : v })}><TabsList>
            <TabsTrigger value="open">Open</TabsTrigger><TabsTrigger value="review">In review{review ? ` (${review})` : ''}</TabsTrigger><TabsTrigger value="live">Live</TabsTrigger><TabsTrigger value="closed">Closed</TabsTrigger><TabsTrigger value="all">All</TabsTrigger>
          </TabsList></Tabs>
          {d.groups.length > 1 && <Select value={group?.id} onValueChange={v => setQuery({ group: v })}><SelectTrigger className="w-48" aria-label="Group"><SelectValue /></SelectTrigger>
            <SelectContent>{d.groups.map(g => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}</SelectContent></Select>}
          <ToggleGroup type="single" variant="outline" value={view} onValueChange={v => v && setQuery({ view: v === 'board' ? null : v })} className="ml-auto">
            <ToggleGroupItem value="board">Board</ToggleGroupItem><ToggleGroupItem value="list">List</ToggleGroupItem></ToggleGroup>
        </div>
        {!rows.length ? <Empty className="border"><EmptyHeader><EmptyTitle>No deals here</EmptyTitle><EmptyDescription>Founders list deals from their portal; you can add one with Add deal. New listings wait in review until you make them live.</EmptyDescription></EmptyHeader></Empty>
          : view === 'board' && group ? (
            <div className="flex gap-3 overflow-x-auto pb-2">{group.stages.map(s => {
              const list = rows.filter(r => r.group_id === group.id && r.stage === s);
              return <section key={s} className="flex w-72 shrink-0 flex-col gap-2 rounded-lg bg-muted/50 p-2" aria-label={s}>
                <h2 className="flex items-center justify-between px-1 text-sm font-medium">{s}<span className="text-muted-foreground tabular-nums">{list.length}</span></h2>
                {list.map(r => <a key={r.id} href={`/deals/${r.id}`} onClick={e => linkClick(e, `/deals/${r.id}`)} className="rounded-md border bg-background p-3 text-sm hover:bg-muted/30">
                  <span className="block font-medium">{r.title}</span>
                  <span className="block text-xs text-muted-foreground">{[r.round, amountText(r)].filter(Boolean).join(' · ')}</span>
                  <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">{r.status !== 'live' && <Badge variant={r.status === 'review' ? 'default' : 'outline'} className="font-normal">{DEAL_STATUS[r.status]}</Badge>}{r.interest > 0 && `${r.interest} interested`}</span>
                </a>)}
              </section>;
            })}</div>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm"><thead className="bg-muted"><tr>{['Company', 'Round', 'Amount', 'Stage', 'Status', 'Interest', 'Listed by', 'Updated'].map(h => <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>)}</tr></thead>
                <tbody>{rows.map(r => <tr key={r.id} className="cursor-pointer border-t hover:bg-muted/30" onClick={() => navigate(`/deals/${r.id}`)}>
                  <td className="px-3 py-2 font-medium"><a href={`/deals/${r.id}`} onClick={e => linkClick(e, `/deals/${r.id}`)}>{r.title}</a></td><td className="px-3 py-2">{r.round}</td><td className="px-3 py-2 tabular-nums">{r.amount ? amountText(r) : ''}</td>
                  <td className="px-3 py-2">{r.stage}</td><td className="px-3 py-2">{DEAL_STATUS[r.status]}</td><td className="px-3 py-2 tabular-nums">{r.interest || ''}</td><td className="px-3 py-2 text-muted-foreground">{r.listed_by_name}</td><td className="px-3 py-2 text-muted-foreground">{ago(r.updated_at)}</td>
                </tr>)}</tbody></table>
            </div>
          )}
      </>}
      <DealForm open={adding} onClose={() => setAdding(false)} onSaved={id => { setAdding(false); if (id) navigate(`/deals/${id}`); }} endpoint="/api/deals" staff />
      {editingGroups && d && <GroupsDialog groups={d.groups} onClose={() => setEditingGroups(false)} onSaved={() => { setEditingGroups(false); load(); }} />}
    </Page>
  );
}

function DealPage({ id }: { id: string }) {
  const admin = isAdmin(useApp().me);
  const [d, setD] = useState<{ deal: Deal; interest: { user_id: string; name: string; email: string; firm: string; note: string; at: number }[]; groups: Group[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const load = () => api<NonNullable<typeof d>>(`/api/deals/${id}`).then(setD).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [id]);
  useCrumbs([{ label: 'Deal room', to: '/deals' }, { label: d?.deal.title ?? 'Deal' }]);
  if (err) return <Page><LoadError message={err} retry={load} /></Page>;
  if (!d) return <Page><Skeleton className="h-64" /></Page>;
  const x = d.deal, group = d.groups.find(g => g.id === x.group_id);
  const change = async (p: Record<string, unknown>, msg: string) => { try { await patch(`/api/deals/${id}`, { ...p, updated_at: x.updated_at }); ok(msg); load(); } catch (e) { fail(e); } };
  const remove = async () => {
    if (!(await confirm({ title: `Delete ${x.title}?`, description: 'The listing and the interest it drew are removed. Withdrawing keeps the record; delete only listings made in error.', action: 'Delete deal', destructive: true }))) return;
    try { await del(`/api/deals/${id}`); ok('Deal deleted'); navigate('/deals'); } catch (e) { fail(e); }
  };
  return (
    <Page>
      <PageHeader title={x.title} description={[x.round, amountText(x), x.org_name && x.org_name !== x.title ? x.org_name : null].filter(Boolean).join(' · ')}
        actions={<>
          <Button variant="outline" onClick={() => navigate('/deals')}><ArrowLeft /> Deal room</Button>
          <Button variant="outline" onClick={() => setEditing(true)}>Edit</Button>
          {admin && <Button variant="outline" size="icon" aria-label="Delete deal" onClick={remove}><Trash2 /></Button>}
          {x.status === 'review' && <Button onClick={() => change({ status: 'live' }, 'Live: investors can read it')}>Make live</Button>}
        </>} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card><CardContent><DealBody d={x} /></CardContent></Card>
        <div className="flex flex-col gap-4">
          <Card><CardContent><FieldGroup>
            <Field><FieldLabel htmlFor="dl-st">Status</FieldLabel>
              <Select value={x.status} onValueChange={v => change({ status: v }, `Status: ${DEAL_STATUS[v as Deal['status']]}`)}><SelectTrigger id="dl-st" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(DEAL_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
              <FieldDescription>Investors see live listings only.</FieldDescription></Field>
            {d.groups.length > 1 && <Field><FieldLabel htmlFor="dl-g">Group</FieldLabel>
              <Select value={x.group_id} onValueChange={v => change({ group_id: v }, 'Moved')}><SelectTrigger id="dl-g" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{d.groups.map(g => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}</SelectContent></Select></Field>}
            {group && <Field><FieldLabel htmlFor="dl-s">Stage</FieldLabel>
              <Select value={x.stage} onValueChange={v => change({ stage: v }, `Stage: ${v}`)}><SelectTrigger id="dl-s" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{group.stages.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></Field>}
            <div className="flex flex-col gap-1 text-sm">
              {x.org_id && <span>Directory: <EntityLink id={x.org_id} type="organization">{x.org_name ?? x.title}</EntityLink></span>}
              <span className="text-muted-foreground">Listed by {x.listed_by_name ?? 'unknown'} on {date(new Date(x.created_at).toISOString())}</span>
            </div>
          </FieldGroup></CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Interest</CardTitle><CardDescription>{d.interest.length ? `${d.interest.length} investor${d.interest.length === 1 ? '' : 's'}` : 'No investor has said they are interested yet.'}</CardDescription></CardHeader>
            {d.interest.length > 0 && <CardContent><ul className="flex flex-col gap-3 text-sm">{d.interest.map(i => <li key={i.user_id}>
              <p className="font-medium">{i.name}{i.firm && <span className="font-normal text-muted-foreground">, {i.firm}</span>}</p>
              <p className="text-muted-foreground">{i.email} · {ago(i.at)}</p>{i.note && <p className="mt-1 whitespace-pre-wrap">{i.note}</p>}
            </li>)}</ul></CardContent>}
          </Card>
        </div>
      </div>
      <DealForm open={editing} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load(); }} endpoint="/api/deals" initial={x} staff />
      {confirmDialog}
    </Page>
  );
}

function GroupsDialog({ groups, onClose, onSaved }: { groups: Group[]; onClose: () => void; onSaved: () => void }) {
  const [rows, setRows] = useState(groups.map(g => ({ ...g, text: g.stages.join('\n') })));
  const [name, setName] = useState(''), [stages, setStages] = useState('Listed\nIn conversation\nDue diligence\nTerm sheet\nClosed');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      for (const g of rows) { const orig = groups.find(x => x.id === g.id)!; const st = g.text.split('\n').map(s => s.trim()).filter(Boolean); if (g.name !== orig.name || st.join('|') !== orig.stages.join('|')) await patch(`/api/deals/groups/${g.id}`, { name: g.name, stages: st }); }
      if (name.trim()) await post('/api/deals/groups', { name, stages: stages.split('\n').map(s => s.trim()).filter(Boolean) });
      ok('Groups saved'); onSaved();
    } catch (e) { fail(e); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Groups and stages" description="Each group has its own stages, one per line, in order. A stage that still holds deals cannot be removed."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={save}>Save</Button></>}>
      <FieldGroup>
        {rows.map((g, i) => <div key={g.id} className="grid gap-2 rounded-md border p-3">
          <Input aria-label="Group name" value={g.name} onChange={e => setRows(r => r.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} maxLength={80} />
          <Textarea aria-label={`${g.name} stages`} rows={4} value={g.text} onChange={e => setRows(r => r.map((x, j) => j === i ? { ...x, text: e.target.value } : x))} />
        </div>)}
        <Field><FieldLabel htmlFor="ng-name">New group</FieldLabel><Input id="ng-name" value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="Leave blank to add none" />
          {name.trim() && <Textarea aria-label="New group stages" rows={4} value={stages} onChange={e => setStages(e.target.value)} />}</Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}
