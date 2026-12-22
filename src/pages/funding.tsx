import { useEffect, useState } from 'react';
import { HandCoins, Plus, Search, Trash2 } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, isAdmin, ok, recordPath, useApp, type Item } from '@/lib/app';
import { date, isoDay, num, plural } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { FacetFilter, ResetFilters } from '@/components/app/filters';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, NotFound, useConfirm } from '@/components/app/states';
import { StartupPicker } from '@/pages/startups';

export const FUND_KIND: Record<string, string> = { grant: 'Grant', equity: 'Equity', debt: 'Debt' };
const FUND_STATUS: Record<string, string> = { open: 'Open', upcoming: 'Upcoming', closed: 'Closed' };
const SOURCE: Record<string, string> = { nasscom: 'Nasscom', government: 'Government', corporate: 'Corporate', investor: 'Investor', other: 'Other' };
const FUNDING_STATUS: Record<string, string> = { nominated: 'Nominated', approved: 'Approved', rejected: 'Rejected', disbursed: 'Disbursed' };
const REQ_STATUS: Record<string, string> = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };

type Fund = {
  id: string; name: string; kind: string; status: string; source_type: string; source: string; corpus: number | null; currency: string; description: string; eligibility: string;
  opens_on: string | null; closes_on: string | null; program_id: string | null; archived: number; updated_at: number;
  nominations: number; recipients: number; committed: number; disbursed: number; pending: number;
};
type Funding = { id: string; space_id: string; item_id: string; startup: string; pipeline: string; kind: string; amount: number | null; status: string; on_date: string | null; notes: string; disbursed: number };
type Tranche = { id: string; funding_id: string; amount: number; on_date: string; conditions: string };
type Req = { id: string; item_id: string; startup: string; pipeline: string; fund: string | null; fund_id: string | null; amount: number | null; purpose: string; status: string; response: string; user_name: string | null; at: number };

const amt = (n: number | null | undefined, cur = 'INR') => n == null ? '' : `${cur === 'INR' ? '₹' : cur + ' '}${num(Math.round(n))}`;
const window_ = (f: Pick<Fund, 'opens_on' | 'closes_on'>) => f.opens_on && f.closes_on ? `${date(f.opens_on)} to ${date(f.closes_on)}` : f.closes_on ? `Closes ${date(f.closes_on)}` : f.opens_on ? `Opens ${date(f.opens_on)}` : '';
const StatusBadge = ({ s, labels }: { s: string; labels: Record<string, string> }) => <Badge variant={s === 'open' || s === 'pending' ? 'secondary' : 'outline'} className="font-normal">{labels[s] ?? s}</Badge>;

export default function Funding({ path }: { path: string }) {
  const id = path.match(/^\/funding\/([^/]+)/)?.[1];
  return id ? <FundPage key={id} id={id} /> : <FundList />;
}

function Tiles({ items }: { items: [string, string | number][] }) {
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map(([k, v]) => <div key={k} className="rounded-lg border px-3 py-2"><dt className="text-muted-foreground">{k}</dt><dd className="text-lg font-semibold tabular-nums">{typeof v === 'number' ? num(v) : v}</dd></div>)}
    </dl>
  );
}

// ---------------------------------------------------------------------------------------------- list

function FundList() {
  const { me } = useApp();
  const { query } = useLocation();
  const [funds, setFunds] = useState<Fund[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const dq = useDebounced(q, 150).toLowerCase();
  const tab = query.get('tab') === 'requests' ? 'requests' : 'funds', kind = query.get('kind'), status = query.get('status'), archived = query.get('archived') === '1';
  useCrumbs([{ label: 'Work' }, { label: 'Funding' }]);
  const load = () => { setErr(null); api<{ funds: Fund[] }>(`/api/funds${archived ? '?archived=1' : ''}`).then(r => setFunds(r.funds)).catch(e => setErr(e.message)); };
  useEffect(() => { setFunds(null); load(); }, [archived]);

  const all = funds ?? [];
  const list = all.filter(f => (!kind || f.kind === kind) && (!status || f.status === status) && (!dq || `${f.name} ${f.source}`.toLowerCase().includes(dq)));
  const count = (s: string) => all.filter(f => f.status === s).length;
  const sum = (k: 'corpus' | 'committed' | 'disbursed') => all.reduce((a, f) => a + (f[k] ?? 0), 0);

  return (
    <Page>
      <PageHeader title="Funding" description="Grant, equity and debt funds: nominations from startup pipelines, recipients, tranches and founders' requests."
        actions={isAdmin(me) && tab === 'funds' && <Button onClick={() => setAdding(true)}><Plus /> New fund</Button>} />
      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'funds' ? null : v })} className="gap-3">
        <TabsList><TabsTrigger value="funds">Funds</TabsTrigger><TabsTrigger value="requests">Requests</TabsTrigger></TabsList>
        <TabsContent value="funds" className="flex flex-col gap-3">
          {funds && !archived && <Tiles items={[['Open', count('open')], ['Upcoming', count('upcoming')], ['Closed', count('closed')], ['Committed (INR)', num(Math.round(sum('committed')))]]} />}
          <div className="flex flex-wrap items-center gap-2">
            <InputGroup className="h-8 w-full sm:w-72">
              <InputGroupAddon><Search /></InputGroupAddon>
              <InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${plural(all.length, 'fund')}`} aria-label="Search funds" />
            </InputGroup>
            <FacetFilter title="Type" value={kind} onChange={v => setQuery({ kind: v })} options={Object.entries(FUND_KIND).map(([value, label]) => ({ value, label, count: all.filter(f => f.kind === value).length }))} />
            <FacetFilter title="Status" value={status} onChange={v => setQuery({ status: v })} options={Object.entries(FUND_STATUS).map(([value, label]) => ({ value, label, count: count(value) }))} />
            <ResetFilters show={!!(kind || status)} onClick={() => setQuery({ kind: null, status: null })} />
            <Button variant="ghost" size="sm" className="ms-auto" onClick={() => setQuery({ archived: archived ? null : '1' })}>{archived ? 'Show current funds' : 'Show archived'}</Button>
          </div>
          {err ? <LoadError message={err} retry={load} /> : !funds ? <Skeleton className="h-64 w-full" /> : !list.length ? (
            <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><HandCoins /></EmptyMedia><EmptyTitle>{all.length ? 'No funds match' : archived ? 'No archived funds' : 'No funds yet'}</EmptyTitle>
              <EmptyDescription>{all.length ? 'Clear the search or filters.' : archived ? 'Archived funds appear here.' : 'Add a fund, then nominate startups to it from any startup pipeline.'}</EmptyDescription></EmptyHeader></Empty>
          ) : (
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader className="bg-muted/50"><TableRow>
                  <TableHead className="ps-4">Fund</TableHead><TableHead>Type</TableHead><TableHead>Status</TableHead><TableHead className="hidden lg:table-cell">Window</TableHead>
                  <TableHead className="text-end">Corpus</TableHead><TableHead className="hidden text-end md:table-cell">Committed</TableHead><TableHead className="hidden text-end md:table-cell">Disbursed</TableHead>
                  <TableHead className="hidden text-end sm:table-cell">Recipients</TableHead><TableHead className="pe-4 text-end">Requests</TableHead>
                </TableRow></TableHeader>
                <TableBody>{list.map(f => (
                  <TableRow key={f.id}>
                    <TableCell className="ps-4 font-medium"><a className="hover:underline" href={`/funding/${f.id}`} onClick={x => linkClick(x as any, `/funding/${f.id}`)}>{f.name}</a>
                      {f.source && <div className="font-normal text-muted-foreground">{f.source}</div>}</TableCell>
                    <TableCell>{FUND_KIND[f.kind]}</TableCell>
                    <TableCell><StatusBadge s={f.status} labels={FUND_STATUS} /></TableCell>
                    <TableCell className="hidden whitespace-nowrap tabular-nums lg:table-cell">{window_(f)}</TableCell>
                    <TableCell className="text-end tabular-nums">{amt(f.corpus, f.currency)}</TableCell>
                    <TableCell className="hidden text-end tabular-nums md:table-cell">{amt(f.committed, f.currency)}</TableCell>
                    <TableCell className="hidden text-end tabular-nums md:table-cell">{amt(f.disbursed, f.currency)}</TableCell>
                    <TableCell className="hidden text-end tabular-nums sm:table-cell">{num(f.recipients)}</TableCell>
                    <TableCell className="pe-4 text-end tabular-nums">{f.pending ? <Badge variant="secondary" className="font-normal">{num(f.pending)} pending</Badge> : ''}</TableCell>
                  </TableRow>
                ))}</TableBody>
              </Table>
            </div>
          )}
        </TabsContent>
        <TabsContent value="requests"><Requests funds={all} onChanged={load} /></TabsContent>
      </Tabs>
      {adding && <FundDialog onClose={() => setAdding(false)} onSaved={id => navigate(`/funding/${id}`)} />}
    </Page>
  );
}

// ---------------------------------------------------------------------------------------------- fund page

function FundPage({ id }: { id: string }) {
  const { me, boot } = useApp();
  const { query } = useLocation();
  const [d, setD] = useState<{ fund: Fund; fundings: Funding[]; tranches: Tranche[]; requests: Req[] } | null>(null);
  const [err, setErr] = useState<{ status?: number; message: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [nominating, setNominating] = useState(false);
  const [paying, setPaying] = useState<Funding | null>(null);
  const [confirm, dialog] = useConfirm();
  const tab = query.get('tab') || 'recipients';
  const load = () => api(`/api/funds/${id}`).then(setD).catch(e => setErr({ status: e.status, message: e.message }));
  useEffect(() => { load(); }, [id]);
  useCrumbs([{ label: 'Work' }, { label: 'Funding', to: '/funding' }, { label: d?.fund.name ?? '' }]);
  if (err) return err.status === 404 ? <NotFound what="fund" /> : <Page><LoadError message={err.message} retry={load} /></Page>;
  if (!d) return <Page><Skeleton className="h-96 w-full" /></Page>;
  const f = d.fund, admin = isAdmin(me);
  const remaining = f.corpus == null ? null : f.corpus - f.committed;
  const nominations = d.fundings.filter(g => g.kind === 'nomination'), recipients = d.fundings.filter(g => g.kind === 'recipient');

  const setStatus = (g: Funding, status: string) => patch(`/api/fundings/${g.id}`, { status }).then(load).catch(fail);
  const promote = (g: Funding) => patch(`/api/fundings/${g.id}`, { kind: 'recipient', status: g.status === 'nominated' ? 'approved' : g.status }).then(() => { ok(`${g.startup} moved to recipients`); load(); }).catch(fail);
  const removeTranche = async (t: Tranche, g: Funding) => {
    if (await confirm({ title: `Remove the payment of ${amt(t.amount, f.currency)} to ${g.startup}?`, description: 'The funding returns to approved if it was marked disbursed.', action: 'Remove', destructive: true }))
      del(`/api/tranches/${t.id}`).then(load).catch(fail);
  };
  const archive = () => patch(`/api/funds/${f.id}`, { archived: !f.archived }, f.updated_at).then(() => { ok(f.archived ? 'Fund restored' : 'Fund archived'); load(); }).catch(fail);

  const fundingTable = (rows: Funding[], recipient: boolean) => !rows.length ? (
    <Empty className="border"><EmptyHeader><EmptyTitle>{recipient ? 'No recipients yet' : 'No nominations yet'}</EmptyTitle>
      <EmptyDescription>{recipient ? 'Move a nomination here once it is approved, or record a payment against it.' : 'Nominate startups from any startup pipeline.'}</EmptyDescription></EmptyHeader></Empty>
  ) : (
    <div className="overflow-hidden rounded-lg border">
      <Table>
        <TableHeader className="bg-muted/50"><TableRow>
          <TableHead className="ps-4">Startup</TableHead><TableHead className="hidden md:table-cell">Pipeline</TableHead><TableHead className="text-end">Amount</TableHead>
          {recipient && <TableHead className="hidden text-end sm:table-cell">Paid</TableHead>}<TableHead className="hidden sm:table-cell">Date</TableHead><TableHead>Status</TableHead><TableHead className="pe-4" />
        </TableRow></TableHeader>
        <TableBody>{rows.map(g => {
          const paid = d.tranches.filter(t => t.funding_id === g.id);
          return (
            <TableRow key={g.id} className="align-top">
              <TableCell className="ps-4 font-medium">
                <a className="hover:underline" href={recordPath({ id: g.item_id, space_id: g.space_id }, boot.spaces)} onClick={x => linkClick(x as any, recordPath({ id: g.item_id, space_id: g.space_id }, boot.spaces))}>{g.startup}</a>
                {recipient && paid.length > 0 && <ul className="mt-1 flex flex-col gap-0.5 font-normal text-muted-foreground">{paid.map(t => (
                  <li key={t.id} className="flex items-center gap-2 tabular-nums">{date(t.on_date)}: {amt(t.amount, f.currency)}{t.conditions && <span className="truncate">({t.conditions})</span>}
                    <Button variant="ghost" size="icon-sm" className="size-5" aria-label="Remove payment" onClick={() => removeTranche(t, g)}><Trash2 className="size-3" /></Button></li>
                ))}</ul>}
              </TableCell>
              <TableCell className="hidden md:table-cell">{g.pipeline}</TableCell>
              <TableCell className="text-end tabular-nums">{amt(g.amount, f.currency)}</TableCell>
              {recipient && <TableCell className="hidden text-end sm:table-cell">
                <div className="tabular-nums">{amt(g.disbursed, f.currency)}</div>
                {g.amount ? <Progress value={Math.min(100, (g.disbursed / g.amount) * 100)} className="mt-1 h-1" aria-label="Share paid" /> : null}
              </TableCell>}
              <TableCell className="hidden tabular-nums sm:table-cell">{g.on_date ? date(g.on_date) : ''}</TableCell>
              <TableCell>
                <Select value={g.status} onValueChange={v => setStatus(g, v)}><SelectTrigger size="sm" className="h-7 w-32" aria-label="Status"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(FUNDING_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
              </TableCell>
              <TableCell className="pe-4 text-end whitespace-nowrap">
                {recipient ? g.status !== 'rejected' && <Button variant="outline" size="sm" onClick={() => setPaying(g)}>Record payment</Button>
                  : g.status !== 'rejected' && <Button variant="outline" size="sm" onClick={() => promote(g)}>Make recipient</Button>}
              </TableCell>
            </TableRow>
          );
        })}</TableBody>
      </Table>
    </div>
  );

  return (
    <Page>
      <PageHeader title={<span className="flex flex-wrap items-center gap-2">{f.name}<StatusBadge s={f.status} labels={FUND_STATUS} />{f.archived ? <Badge variant="outline" className="font-normal">Archived</Badge> : null}</span>}
        description={[FUND_KIND[f.kind], SOURCE[f.source_type] + (f.source ? `: ${f.source}` : ''), window_(f)].filter(Boolean).join(', ')}
        actions={<div className="flex gap-2">
          {admin && <Button variant="outline" onClick={archive}>{f.archived ? 'Restore' : 'Archive'}</Button>}
          {admin && <Button variant="outline" onClick={() => setEditing(true)}>Edit</Button>}
          {!f.archived && <Button onClick={() => setNominating(true)}><Plus /> Nominate</Button>}
        </div>} />
      <Tiles items={[
        ['Corpus', amt(f.corpus, f.currency) || 'Not set'], ['Committed', amt(f.committed, f.currency)],
        ['Disbursed', amt(f.disbursed, f.currency)], [remaining != null && remaining < 0 ? 'Over-committed' : 'Remaining', remaining == null ? 'Not set' : amt(Math.abs(remaining), f.currency)],
      ]} />
      {f.corpus ? <Progress value={Math.min(100, (f.committed / f.corpus) * 100)} className="h-1.5" aria-label="Share of corpus committed" /> : null}
      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'recipients' ? null : v })} className="gap-3">
        <TabsList className="flex-wrap">
          <TabsTrigger value="recipients">Recipients ({num(recipients.length)})</TabsTrigger><TabsTrigger value="nominations">Nominations ({num(nominations.length)})</TabsTrigger>
          <TabsTrigger value="requests">Requests ({num(d.requests.length)})</TabsTrigger><TabsTrigger value="about">About</TabsTrigger>
        </TabsList>
        <TabsContent value="recipients">{fundingTable(recipients, true)}</TabsContent>
        <TabsContent value="nominations">{fundingTable(nominations, false)}</TabsContent>
        <TabsContent value="requests"><RequestTable rows={d.requests} funds={[f]} onChanged={load} /></TabsContent>
        <TabsContent value="about">
          <dl className="grid max-w-3xl gap-4">
            <div><dt className="text-muted-foreground">Description</dt><dd className="whitespace-pre-wrap">{f.description || 'Not provided.'}</dd></div>
            <div><dt className="text-muted-foreground">Eligibility</dt><dd className="whitespace-pre-wrap">{f.eligibility || 'Not provided.'}</dd></div>
          </dl>
        </TabsContent>
      </Tabs>
      {editing && <FundDialog fund={f} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load(); }} />}
      {nominating && <NominateDialog fund={f} onClose={() => setNominating(false)} onSaved={() => { setNominating(false); setQuery({ tab: 'nominations' }); load(); }} />}
      {paying && <TrancheDialog funding={paying} currency={f.currency} onClose={() => setPaying(null)} onSaved={() => { setPaying(null); load(); }} />}
      {dialog}
    </Page>
  );
}

// ---------------------------------------------------------------------------------------------- requests

function Requests({ funds, onChanged }: { funds: Fund[]; onChanged: () => void }) {
  const [status, setStatus] = useState('pending');
  const [rows, setRows] = useState<Req[] | null>(null);
  const load = () => api<{ rows: Req[] }>(`/api/funding-requests${status === 'all' ? '' : `?status=${status}`}`).then(r => setRows(r.rows)).catch(fail);
  useEffect(() => { setRows(null); load(); }, [status]);
  return (
    <div className="flex flex-col gap-3">
      <Select value={status} onValueChange={setStatus}><SelectTrigger size="sm" className="w-40" aria-label="Status"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="all">All requests</SelectItem>{Object.entries(REQ_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
      {!rows ? <Skeleton className="h-40 w-full" /> : <RequestTable rows={rows} funds={funds} showFund onChanged={() => { load(); onChanged(); }} />}
    </div>
  );
}

function RequestTable({ rows, funds, showFund, onChanged }: { rows: Req[]; funds: Pick<Fund, 'id' | 'name' | 'status' | 'archived'>[]; showFund?: boolean; onChanged: () => void }) {
  const [deciding, setDeciding] = useState<{ r: Req; status: 'approved' | 'rejected' } | null>(null);
  if (!rows.length) return <Empty className="border"><EmptyHeader><EmptyTitle>No funding requests</EmptyTitle><EmptyDescription>Founders ask for funding from their portal; requests appear here for review.</EmptyDescription></EmptyHeader></Empty>;
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table>
        <TableHeader className="bg-muted/50"><TableRow>
          <TableHead className="ps-4">Startup</TableHead>{showFund && <TableHead>Fund</TableHead>}<TableHead>Purpose</TableHead><TableHead className="text-end">Amount</TableHead>
          <TableHead className="hidden sm:table-cell">Asked</TableHead><TableHead className="pe-4">Status</TableHead>
        </TableRow></TableHeader>
        <TableBody>{rows.map(r => (
          <TableRow key={r.id} className="align-top">
            <TableCell className="ps-4"><div className="font-medium">{r.startup}</div><div className="text-muted-foreground">{r.pipeline}</div></TableCell>
            {showFund && <TableCell>{r.fund_id ? <a className="hover:underline" href={`/funding/${r.fund_id}`} onClick={x => linkClick(x as any, `/funding/${r.fund_id}`)}>{r.fund}</a> : <span className="text-muted-foreground">Any fund</span>}</TableCell>}
            <TableCell className="max-w-md whitespace-pre-wrap">{r.purpose}{r.response && <div className="mt-1 text-muted-foreground">Reply: {r.response}</div>}</TableCell>
            <TableCell className="text-end tabular-nums">{amt(r.amount)}</TableCell>
            <TableCell className="hidden whitespace-nowrap tabular-nums sm:table-cell">{date(r.at)}{r.user_name && <div className="text-muted-foreground">{r.user_name}</div>}</TableCell>
            <TableCell className="pe-4">{r.status === 'pending' ? (
              <div className="flex gap-2"><Button size="sm" onClick={() => setDeciding({ r, status: 'approved' })}>Approve</Button><Button size="sm" variant="outline" onClick={() => setDeciding({ r, status: 'rejected' })}>Reject</Button></div>
            ) : <StatusBadge s={r.status} labels={REQ_STATUS} />}</TableCell>
          </TableRow>
        ))}</TableBody>
      </Table>
      {deciding && <DecideDialog {...deciding} funds={funds} onClose={() => setDeciding(null)} onDone={() => { setDeciding(null); onChanged(); }} />}
    </div>
  );
}

function DecideDialog({ r, status, funds, onClose, onDone }: { r: Req; status: 'approved' | 'rejected'; funds: Pick<Fund, 'id' | 'name' | 'status' | 'archived'>[]; onClose: () => void; onDone: () => void }) {
  const [fundId, setFundId] = useState(r.fund_id ?? '');
  const [amount, setAmount] = useState(r.amount == null ? '' : String(r.amount));
  const [response, setResponse] = useState('');
  const [busy, setBusy] = useState(false);
  const approve = status === 'approved', needFund = approve && !r.fund_id;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      await post(`/api/funding-requests/${r.id}`, { status, response, ...(approve ? { amount, fund_id: fundId || undefined } : {}) });
      ok(approve ? `Approved: ${r.startup} is nominated to the fund` : 'Request rejected'); onDone();
    } catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`${approve ? 'Approve' : 'Reject'} the request from ${r.startup}`}
      description={approve ? 'Approving adds an approved nomination to the fund. The founder is notified.' : 'The founder is notified with your reply.'} className="sm:max-w-md">
      <form onSubmit={submit} className="flex flex-col gap-3 pb-4 sm:pb-0">
        {needFund && <Field><FieldLabel htmlFor="dr-f">Fund</FieldLabel>
          <Select value={fundId} onValueChange={setFundId}><SelectTrigger id="dr-f" className="w-full"><SelectValue placeholder="Choose the fund" /></SelectTrigger>
            <SelectContent>{funds.filter(f => !f.archived).map(f => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent></Select></Field>}
        {approve && <Field><FieldLabel htmlFor="dr-a">Amount (INR)</FieldLabel><Input id="dr-a" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} /></Field>}
        <Field><FieldLabel htmlFor="dr-r">Reply to the founder</FieldLabel><Textarea id="dr-r" rows={3} maxLength={2000} value={response} onChange={e => setResponse(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant={approve ? 'default' : 'destructive'} disabled={busy || (needFund && !fundId)}>{busy && <Spinner />} {approve ? 'Approve' : 'Reject'}</Button></div>
      </form>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- dialogs

function FundDialog({ fund, onClose, onSaved }: { fund?: Fund; onClose: () => void; onSaved: (id: string) => void }) {
  const { boot } = useApp();
  const [v, setV] = useState({
    name: fund?.name ?? '', kind: fund?.kind ?? 'grant', status: fund?.status ?? 'upcoming', source_type: fund?.source_type ?? 'nasscom', source: fund?.source ?? '',
    corpus: fund?.corpus == null ? '' : String(fund.corpus), currency: fund?.currency ?? 'INR', opens_on: fund?.opens_on ?? '', closes_on: fund?.closes_on ?? '',
    program_id: fund?.program_id ?? '', description: fund?.description ?? '', eligibility: fund?.eligibility ?? '',
  });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof v>) => setV({ ...v, ...p });
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      if (fund) { await patch(`/api/funds/${fund.id}`, v, fund.updated_at); ok('Fund saved'); onSaved(fund.id); }
      else { const r = await post<{ id: string }>('/api/funds', v); ok('Fund created'); onSaved(r.id); }
    } catch (err) { fail(err); setBusy(false); }
  };
  const pick = (id: string, label: string, value: string, opts: Record<string, string>, on: (x: string) => void) => (
    <Field><FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select value={value} onValueChange={on}><SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{Object.entries(opts).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
  );
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={fund ? 'Edit fund' : 'New fund'} className="sm:max-w-2xl">
      <form onSubmit={save} className="flex flex-col gap-3 pb-4 sm:pb-0">
        <Field><FieldLabel htmlFor="fn-n">Name</FieldLabel><Input id="fn-n" required maxLength={120} value={v.name} onChange={e => set({ name: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          {pick('fn-k', 'Type', v.kind, FUND_KIND, kind => set({ kind }))}
          {pick('fn-s', 'Status', v.status, FUND_STATUS, status => set({ status }))}
          {pick('fn-st', 'Source type', v.source_type, SOURCE, source_type => set({ source_type }))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field className="sm:col-span-2"><FieldLabel htmlFor="fn-src">Source</FieldLabel><Input id="fn-src" maxLength={200} placeholder="For example, the ministry, corporate partner or investor" value={v.source} onChange={e => set({ source: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="fn-p">Program</FieldLabel>
            <Select value={v.program_id || 'none'} onValueChange={p => set({ program_id: p === 'none' ? '' : p })}><SelectTrigger id="fn-p" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="none">No program</SelectItem>{boot.programs.map(p => <SelectItem key={p.id} value={p.id}>{p.short}</SelectItem>)}</SelectContent></Select></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field className="sm:col-span-2"><FieldLabel htmlFor="fn-c">Corpus</FieldLabel><Input id="fn-c" inputMode="decimal" value={v.corpus} onChange={e => set({ corpus: e.target.value.replace(/[^\d.]/g, '') })} />
            <FieldDescription>Remaining is worked out from recipients' amounts.</FieldDescription></Field>
          {pick('fn-cur', 'Currency', v.currency, { INR: 'INR', USD: 'USD', EUR: 'EUR', GBP: 'GBP' }, currency => set({ currency }))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="fn-o">Opens on</FieldLabel><Input id="fn-o" type="date" value={v.opens_on} onChange={e => set({ opens_on: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="fn-cl">Closes on</FieldLabel><Input id="fn-cl" type="date" min={v.opens_on || undefined} value={v.closes_on} onChange={e => set({ closes_on: e.target.value })} /></Field>
        </div>
        <Field><FieldLabel htmlFor="fn-d">Description</FieldLabel><Textarea id="fn-d" rows={3} maxLength={4000} value={v.description} onChange={e => set({ description: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="fn-e">Eligibility</FieldLabel><Textarea id="fn-e" rows={3} maxLength={4000} value={v.eligibility} onChange={e => set({ eligibility: e.target.value })} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !v.name.trim()}>{busy && <Spinner />} Save</Button></div>
      </form>
    </ResponsiveDialog>
  );
}

function NominateDialog({ fund, onClose, onSaved }: { fund: Fund; onClose: () => void; onSaved: () => void }) {
  const { boot } = useApp();
  const pipelines = boot.spaces.filter(s => s.role === 'cohort' && s.level !== 'view');
  const [spaceId, setSpaceId] = useState(pipelines.length === 1 ? pipelines[0]!.id : '');
  const [item, setItem] = useState<Item | null>(null);
  const [v, setV] = useState({ amount: '', on_date: isoDay(), notes: '' });
  const [busy, setBusy] = useState(false);
  const space = pipelines.find(s => s.id === spaceId);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!item || !space) return; setBusy(true);
    try { await post(`/api/spaces/${space.id}/fundings`, { ...v, kind: 'nomination', status: 'nominated', fund_id: fund.id, fund: fund.name, item_id: item.id }); ok(`${item.title} nominated`); onSaved(); }
    catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`Nominate a startup to ${fund.name}`} className="sm:max-w-md">
      <form onSubmit={save} className="flex flex-col gap-3 pb-4 sm:pb-0">
        {!pipelines.length ? <p className="text-muted-foreground">There is no startup pipeline you can edit. Create one from its program first.</p> : <>
          <Field><FieldLabel htmlFor="nm-p">Startup pipeline</FieldLabel>
            <Select value={spaceId} onValueChange={id => { setSpaceId(id); setItem(null); }}><SelectTrigger id="nm-p" className="w-full"><SelectValue placeholder="Choose a pipeline" /></SelectTrigger>
              <SelectContent>{pipelines.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select></Field>
          {space && <Field><FieldLabel>Startup{item ? `: ${item.title}` : ''}</FieldLabel><StartupPicker space={space} value={item} onChange={setItem} /></Field>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field><FieldLabel htmlFor="nm-a">Amount ({fund.currency})</FieldLabel><Input id="nm-a" inputMode="decimal" value={v.amount} onChange={e => setV({ ...v, amount: e.target.value.replace(/[^\d.]/g, '') })} /></Field>
            <Field><FieldLabel htmlFor="nm-d">Date</FieldLabel><Input id="nm-d" type="date" value={v.on_date} onChange={e => setV({ ...v, on_date: e.target.value })} /></Field>
          </div>
          <Field><FieldLabel htmlFor="nm-n">Notes</FieldLabel><Textarea id="nm-n" rows={2} value={v.notes} onChange={e => setV({ ...v, notes: e.target.value })} /></Field>
        </>}
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !item}>{busy && <Spinner />} Nominate</Button></div>
      </form>
    </ResponsiveDialog>
  );
}

function TrancheDialog({ funding, currency, onClose, onSaved }: { funding: Funding; currency: string; onClose: () => void; onSaved: () => void }) {
  const left = funding.amount == null ? null : Math.max(0, funding.amount - funding.disbursed);
  const [v, setV] = useState({ amount: left ? String(left) : '', on_date: isoDay(), conditions: '' });
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { const r = await post<{ disbursed: boolean }>(`/api/fundings/${funding.id}/tranches`, v); ok(r.disbursed ? 'Paid in full: marked disbursed' : 'Payment recorded'); onSaved(); }
    catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`Record a payment to ${funding.startup}`}
      description={funding.amount == null ? 'No committed amount is set, so payments are not capped.' : `${amt(funding.disbursed, currency)} of ${amt(funding.amount, currency)} paid so far.`} className="sm:max-w-md">
      <form onSubmit={save} className="flex flex-col gap-3 pb-4 sm:pb-0">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="tr-a">Amount ({currency})</FieldLabel><Input id="tr-a" required inputMode="decimal" value={v.amount} onChange={e => setV({ ...v, amount: e.target.value.replace(/[^\d.]/g, '') })} /></Field>
          <Field><FieldLabel htmlFor="tr-d">Paid on</FieldLabel><Input id="tr-d" type="date" required value={v.on_date} onChange={e => setV({ ...v, on_date: e.target.value })} /></Field>
        </div>
        <Field><FieldLabel htmlFor="tr-c">Conditions</FieldLabel><Textarea id="tr-c" rows={2} maxLength={1000} placeholder="For example, released on completing the second milestone" value={v.conditions} onChange={e => setV({ ...v, conditions: e.target.value })} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !Number(v.amount)}>{busy && <Spinner />} Record payment</Button></div>
      </form>
    </ResponsiveDialog>
  );
}
