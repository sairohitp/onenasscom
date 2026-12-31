import { useMemo, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { del, patch, post } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { date } from '@/lib/format';
import { full } from '@/lib/money-format';
import { navigate, setQuery, useLocation } from '@/lib/router';
import { useRows } from '@/hooks/use-rows';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { CellSelect } from '@/components/app/cell-select';
import { Count, TwoPart } from '@/components/app/data-table';
import { AmountInput, DatePicker } from '@/components/app/fields';
import { Figures, Money } from '@/components/app/figures';
import { FUND_KIND, FUND_STATUS, FundingDialog, FundingTable, RequestTable, type Funding as FundingRow, type FundingRequest } from '@/components/app/fundings';
import { ProgramField } from '@/components/app/picker';
import { DialogActions, ResponsiveDialog } from '@/components/app/responsive-dialog';
import { RowsTable, type Col } from '@/components/app/rows-table';
import { MoreMenu, Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, NotFound, useConfirm } from '@/components/app/states';

const SOURCE: Record<string, string> = { nasscom: 'Nasscom', government: 'Government', corporate: 'Corporate', investor: 'Investor', other: 'Other' };

type Fund = {
  id: string; name: string; kind: string; status: string; source_type: string; source: string; corpus: number | null; currency: string; description: string; eligibility: string;
  opens_on: string | null; closes_on: string | null; program_id: string | null; archived: number; updated_at: number;
  nominations: number; recipients: number; committed: number; disbursed: number; pending: number;
};

export default function Funding({ path }: { path: string }) {
  const id = path.match(/^\/funding\/([^/]+)/)?.[1];
  return id ? <FundPage key={id} id={id} /> : <FundList />;
}

/** What an admin can do to a fund, from its row or its page. */
function useFundActions(after: () => unknown) {
  const [confirm, dialog] = useConfirm();
  return {
    dialog,
    archive: (f: Fund) => patch(`/api/funds/${f.id}`, { archived: !f.archived }, f.updated_at).then(() => { ok(f.archived ? `${f.name} restored` : `${f.name} archived`); after(); }).catch(fail),
    remove: async (f: Fund, then = after) => {
      if (await confirm({ title: `Delete ${f.name}?`, action: 'Delete fund', destructive: true })) del(`/api/funds/${f.id}`).then(() => { ok('Fund deleted'); then(); }).catch(fail);
    },
    // The server refuses to delete a fund that has been used, so the action is offered only for one that has not.
    unused: (f: Fund) => !f.nominations && !f.recipients && !f.pending,
  };
}

// ---------------------------------------------------------------------------------------------- list

const TABS = ['funds', 'requests', 'archived'];

function FundList() {
  const { me, boot } = useApp();
  const { query } = useLocation();
  const tab = TABS.includes(query.get('tab') ?? '') ? query.get('tab')! : 'funds', admin = isAdmin(me);
  const { rows, error, reload } = useRows<Fund>(tab === 'archived' ? '/api/funds?archived=1' : '/api/funds');
  const requests = useRows<FundingRequest>('/api/funding-requests');
  const [editing, setEditing] = useState<Fund | 'new' | null>(null);
  const [nominating, setNominating] = useState<Fund | null>(null);
  const act = useFundActions(reload);
  useCrumbs([{ label: 'Work' }, { label: 'Funding' }]);
  const cols = useMemo<Col<Fund>[]>(() => [
    { id: 'name', label: 'Fund', value: f => f.name, cell: f => <TwoPart main={f.name} sub={f.source} />, size: 340 },
    { id: 'kind', label: 'Type', kind: 'choice', value: f => f.kind, names: FUND_KIND, size: 90 },
    { id: 'status', label: 'Status', kind: 'choice', value: f => f.status, names: FUND_STATUS, size: 120, priority: true,
      cell: f => <CellSelect label={`Status of ${f.name}`} value={f.status} names={FUND_STATUS} disabled={!admin || !!f.archived} onChange={status => patch(`/api/funds/${f.id}`, { status }, f.updated_at).then(reload).catch(fail)} /> },
    { id: 'corpus', label: 'Corpus', kind: 'number', value: f => f.corpus, cell: f => <Money n={f.corpus} cur={f.currency} />, size: 140 },
    { id: 'committed', label: 'Committed', kind: 'number', value: f => f.committed, cell: f => <Money n={f.committed} cur={f.currency} />, size: 140 },
    { id: 'disbursed', label: 'Disbursed', kind: 'number', value: f => f.disbursed, cell: f => <Money n={f.disbursed} cur={f.currency} />, size: 140 },
    { id: 'recipients', label: 'Recipients', kind: 'number', value: f => f.recipients, cell: f => <Count n={f.recipients} to={`/funding/${f.id}`} /> },
    { id: 'nominations', label: 'Nominations', kind: 'number', value: f => f.nominations, cell: f => <Count n={f.nominations} to={`/funding/${f.id}?tab=nominations`} /> },
    { id: 'pending', label: 'Requests', kind: 'number', value: f => f.pending, cell: f => <Count n={f.pending} to={`/funding/${f.id}?tab=requests`} /> },
    { id: 'opens', label: 'Opens', kind: 'date', value: f => f.opens_on },
    { id: 'closes', label: 'Closes', kind: 'date', value: f => f.closes_on },
    { id: 'program', label: 'Program', kind: 'choice', value: f => f.program_id, names: Object.fromEntries(boot.programs.map(p => [p.id, p.short || p.name])), size: 130 },
    { id: 'source', label: 'Source type', kind: 'choice', value: f => f.source_type, names: SOURCE, size: 120 },
  ], [boot.programs, admin, reload]);
  const add = admin && <Button onClick={() => setEditing('new')}><Plus /> New fund</Button>;
  return (
    <Page>
      <PageHeader title="Funding" actions={add} tabs={{ value: tab, onChange: v => setQuery({ tab: v === 'funds' ? null : v }),
        items: [['funds', 'Funds'], ['requests', 'Requests', requests.rows?.filter(r => r.status === 'pending').length], ['archived', 'Archived']] }} />
      {tab === 'requests' ? <RequestTable showFund rows={requests.rows} error={requests.error} reload={() => { requests.reload(); reload(); }} />
        : <RowsTable key={tab} id="funds" rows={rows} cols={cols} noun={['fund', 'funds']} error={error} reload={reload} sort="status" href={f => `/funding/${f.id}`} saved={tab === 'funds'} text={f => f.source}
          empty={{ title: tab === 'archived' ? 'No archived funds' : 'No funds yet', action: tab === 'funds' && add }}
          rowActions={f => [!f.archived && { label: 'Nominate a startup', run: () => setNominating(f) }, admin && !f.archived && { label: 'Edit', run: () => setEditing(f) },
            admin && { label: f.archived ? 'Restore' : 'Archive', run: () => act.archive(f) }, admin && act.unused(f) && { label: 'Delete', run: () => act.remove(f), destructive: true }]} />}
      {editing && <FundDialog fund={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={id => { if (editing === 'new') navigate(`/funding/${id}`); else { setEditing(null); reload(); } }} />}
      {nominating && <FundingDialog fund={nominating} onClose={() => setNominating(null)} onSaved={() => { setNominating(null); reload(); }} />}
      {act.dialog}
    </Page>
  );
}

// ---------------------------------------------------------------------------------------------- fund page

function FundPage({ id }: { id: string }) {
  const { me, boot } = useApp();
  const { query } = useLocation();
  const { data, error, reload } = useRows<never, { fund: Fund; fundings: FundingRow[]; requests: FundingRequest[] }>(`/api/funds/${id}`);
  const [editing, setEditing] = useState(false);
  const [nominating, setNominating] = useState(false);
  const act = useFundActions(reload);
  useCrumbs([{ label: 'Work' }, { label: 'Funding', to: '/funding' }, { label: data?.fund.name ?? '' }]);
  if (error && !data) return error === 'Fund not found' ? <NotFound what="fund" /> : <Page><LoadError message={error} retry={reload} /></Page>;
  if (!data) return <Page><Skeleton className="h-8 w-64" /><Skeleton className="h-96 w-full" /></Page>;
  const f = data.fund, admin = isAdmin(me), of = (kind: string) => data.fundings.filter(g => g.kind === kind);
  const left = f.corpus == null ? null : f.corpus - f.committed;
  const tab = ['nominations', 'requests', 'details'].includes(query.get('tab') ?? '') ? query.get('tab')! : 'recipients';
  const nominate = !f.archived && <Button onClick={() => setNominating(true)}><Plus /> Nominate</Button>;
  const facts: [string, string | null | undefined][] = [
    ['Type', FUND_KIND[f.kind]], ['Source', [f.source, SOURCE[f.source_type]].filter(Boolean).join(', ')], ['Program', boot.programs.find(p => p.id === f.program_id)?.name],
    ['Opens', date(f.opens_on)], ['Closes', date(f.closes_on)], ['Description', f.description], ['Eligibility', f.eligibility],
  ];
  return (
    <Page>
      <PageHeader title={<span className="flex min-w-0 flex-wrap items-center gap-2">{f.name}<Badge variant={f.status === 'open' ? 'secondary' : 'outline'} className="font-normal">{f.archived ? 'Archived' : FUND_STATUS[f.status]}</Badge></span>}
        tabs={{ value: tab, onChange: v => setQuery({ tab: v === 'recipients' ? null : v }), items: [['recipients', 'Recipients', of('recipient').length], ['nominations', 'Nominations', of('nomination').length], ['requests', 'Requests', data.requests.length], ['details', 'Details']] }}
        actions={<>{nominate}{admin && <MoreMenu><DropdownMenuItem onSelect={() => setEditing(true)}>Edit</DropdownMenuItem><DropdownMenuItem onSelect={() => act.archive(f)}>{f.archived ? 'Restore' : 'Archive'}</DropdownMenuItem>
          {act.unused(f) && <DropdownMenuItem variant="destructive" onSelect={() => act.remove(f, () => navigate('/funding'))}>Delete</DropdownMenuItem>}</MoreMenu>}</>} />
      <Figures label="Totals" items={[f.corpus != null && ['Corpus', full(f.corpus, f.currency)], ['Committed', full(f.committed, f.currency)], ['Disbursed', full(f.disbursed, f.currency)],
        left != null && [left < 0 ? 'Over the corpus by' : 'Left to commit', full(Math.abs(left), f.currency)]]} />
      {tab === 'recipients' && <FundingTable id="fund-recipients" rows={of('recipient')} currency={f.currency} show={['pipeline', 'paid']} scope="recipients" reload={reload} empty={{ title: 'No recipients yet', action: nominate }} />}
      {tab === 'nominations' && <FundingTable id="fund-nominations" rows={of('nomination')} currency={f.currency} show={['pipeline']} scope="nominations" reload={reload} empty={{ title: 'No nominations yet', action: nominate }} />}
      {tab === 'requests' && <RequestTable rows={data.requests} scope="requests" reload={reload} />}
      {tab === 'details' && <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_minmax(0,80ch)]">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="whitespace-pre-wrap">{v}</dd></div>)}</dl>}
      {editing && <FundDialog fund={f} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
      {nominating && <FundingDialog fund={f} onClose={() => setNominating(false)} onSaved={() => { setNominating(false); setQuery({ tab: 'nominations' }); reload(); }} />}
      {act.dialog}
    </Page>
  );
}

function FundDialog({ fund, onClose, onSaved }: { fund?: Fund; onClose: () => void; onSaved: (id: string) => void }) {
  const [v, setV] = useState({
    name: fund?.name ?? '', kind: fund?.kind ?? 'grant', status: fund?.status ?? 'upcoming', source_type: fund?.source_type ?? 'nasscom', source: fund?.source ?? '',
    corpus: fund?.corpus == null ? '' : String(fund.corpus), currency: fund?.currency ?? 'INR', opens_on: fund?.opens_on ?? null, closes_on: fund?.closes_on ?? null,
    program_id: fund?.program_id ?? null, description: fund?.description ?? '', eligibility: fund?.eligibility ?? '',
  });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof v>) => setV(cur => ({ ...cur, ...p }));
  const save = async (e: FormEvent) => {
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
      <form onSubmit={save} className="flex flex-col gap-3">
        <Field><FieldLabel htmlFor="fn-n">Name</FieldLabel><Input id="fn-n" required autoFocus={!fund} maxLength={120} value={v.name} onChange={e => set({ name: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          {pick('fn-k', 'Type', v.kind, FUND_KIND, kind => set({ kind }))}
          {pick('fn-s', 'Status', v.status, FUND_STATUS, status => set({ status }))}
          {pick('fn-st', 'Source type', v.source_type, SOURCE, source_type => set({ source_type }))}
          <Field><FieldLabel htmlFor="fn-src">Source</FieldLabel><Input id="fn-src" maxLength={200} placeholder="Ministry of Electronics and IT" value={v.source} onChange={e => set({ source: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="fn-c">Corpus</FieldLabel><AmountInput id="fn-c" currency={v.currency} value={v.corpus} onChange={corpus => set({ corpus })} /></Field>
          {pick('fn-cur', 'Currency', v.currency, { INR: 'INR', USD: 'USD', EUR: 'EUR', GBP: 'GBP' }, currency => set({ currency }))}
          <Field><FieldLabel htmlFor="fn-o">Opens on</FieldLabel><DatePicker id="fn-o" value={v.opens_on} onChange={opens_on => set({ opens_on })} /></Field>
          <Field><FieldLabel htmlFor="fn-cl">Closes on</FieldLabel><DatePicker id="fn-cl" min={v.opens_on} value={v.closes_on} onChange={closes_on => set({ closes_on })} /></Field>
          <Field className="sm:col-span-2"><FieldLabel htmlFor="fn-p">Program</FieldLabel><ProgramField id="fn-p" none="No program" value={v.program_id} onChange={program_id => set({ program_id })} /></Field>
        </div>
        <Field><FieldLabel htmlFor="fn-d">Description</FieldLabel><Textarea id="fn-d" rows={3} maxLength={4000} value={v.description} onChange={e => set({ description: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="fn-e">Eligibility</FieldLabel><Textarea id="fn-e" rows={3} maxLength={4000} value={v.eligibility} onChange={e => set({ eligibility: e.target.value })} /></Field>
        <DialogActions><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !v.name.trim()}>{busy && <Spinner over />} {fund ? 'Save' : 'Create fund'}</Button></DialogActions>
      </form>
    </ResponsiveDialog>
  );
}
