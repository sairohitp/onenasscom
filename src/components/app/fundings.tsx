import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { del, patch, post } from '@/lib/api';
import { fail, ok, recordPath, useApp, type Space } from '@/lib/app';
import { date, isoDay } from '@/lib/format';
import { full } from '@/lib/money-format';
import { useRows } from '@/hooks/use-rows';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { CellSelect } from '@/components/app/cell-select';
import { TwoPart } from '@/components/app/data-table';
import { AmountInput, DatePicker } from '@/components/app/fields';
import { Money } from '@/components/app/figures';
import { FundField, PipelineField, StartupField, type PickedFund } from '@/components/app/picker';
import { DialogActions, ResponsiveDialog } from '@/components/app/responsive-dialog';
import { RowsTable, type Cols } from '@/components/app/rows-table';
import { useConfirm } from '@/components/app/states';

// Fundings (SRS 9.3): nominations, recipients with their payments, and founders' requests. The Funding pages and a startup
// pipeline's Fundings tab show them through the same tables and dialogs.

export const FUND_KIND: Record<string, string> = { grant: 'Grant', equity: 'Equity', debt: 'Debt' };
export const FUND_STATUS: Record<string, string> = { open: 'Open', upcoming: 'Upcoming', closed: 'Closed' };
const KIND: Record<string, string> = { recipient: 'Recipient', nomination: 'Nomination' };
const STATUS: Record<string, string> = { nominated: 'Nominated', approved: 'Approved', disbursed: 'Disbursed', rejected: 'Rejected' };
const REQUEST: Record<string, string> = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };

export type Funding = {
  id: string; space_id: string; item_id: string; startup: string; pipeline?: string; kind: string; fund: string; fund_id: string | null; currency?: string;
  amount: number | null; status: string; on_date: string | null; notes: string; disbursed: number;
};
export type FundingRequest = {
  id: string; space_id: string; item_id: string; startup: string; pipeline: string; fund: string | null; fund_id: string | null; currency: string; amount: number | null;
  purpose: string; status: string; response: string; user_name: string | null; at: number; decided_at: number | null;
};

function useCanEdit() {
  const { boot } = useApp();
  return (spaceId: string) => { const s = boot.spaces.find(x => x.id === spaceId); return !!s && s.level !== 'view'; };
}

export function FundingTable({ id, rows, currency, show, scope, error, reload, actions, empty }: {
  id: string; rows: Funding[] | null; currency?: string; show: ('kind' | 'fund' | 'pipeline' | 'paid')[]; scope?: string; error?: string | null; reload: () => unknown; actions?: ReactNode; empty: { title: string; action?: ReactNode };
}) {
  const { boot } = useApp();
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState<Funding | null>(null);
  const [paying, setPaying] = useState<Funding | null>(null);
  const [confirm, dialog] = useConfirm();
  const cur = (g: Funding) => g.currency ?? currency ?? 'INR';
  const payable = (g: Funding) => g.kind === 'recipient' && g.status !== 'rejected';
  const setStatus = (g: Funding, status: string) => patch(`/api/fundings/${g.id}`, { status }).then(reload).catch(fail);
  const promote = (g: Funding) => patch(`/api/fundings/${g.id}`, { kind: 'recipient', status: g.status === 'nominated' ? 'approved' : g.status }).then(() => { ok(`${g.startup} is now a recipient`); reload(); }).catch(fail);
  const remove = async (g: Funding) => {
    if (await confirm({ title: `Remove ${g.fund} for ${g.startup}?`, description: g.disbursed ? `Its recorded payments of ${full(g.disbursed, cur(g))} are removed too.` : undefined, action: 'Remove', destructive: true }))
      del(`/api/fundings/${g.id}`).then(() => { ok('Removed'); reload(); }).catch(fail);
  };
  const has = (k: typeof show[number]) => show.includes(k), key = show.join();
  const cols = useMemo<Cols<Funding>>(() => [
    { id: 'startup', label: 'Startup', value: g => g.startup },
    has('kind') && { id: 'kind', label: 'Type', kind: 'choice', value: g => g.kind, names: KIND, size: 120 },
    has('fund') && { id: 'fund', label: 'Fund', kind: 'choice', value: g => g.fund, size: 240 },
    has('pipeline') && { id: 'pipeline', label: 'Pipeline', kind: 'choice', value: g => g.pipeline, size: 200 },
    { id: 'amount', label: 'Amount', kind: 'number', value: g => g.amount, cell: g => <Money n={g.amount} cur={cur(g)} />, priority: true },
    has('paid') && { id: 'paid', label: 'Paid', kind: 'number', value: g => g.kind === 'recipient' ? g.disbursed : null, cell: g => !payable(g) ? null
      : <button type="button" className="underline-offset-2 outline-none hover:underline focus-visible:underline" aria-label={`Payments to ${g.startup}`} onClick={e => { e.stopPropagation(); setPaying(g); }}><Money n={g.disbursed} cur={cur(g)} /></button> },
    has('paid') && { id: 'left', label: 'Left to pay', kind: 'number', value: g => payable(g) && g.amount != null ? Math.max(0, g.amount - g.disbursed) : null, cell: g => payable(g) && g.amount != null ? <Money n={Math.max(0, g.amount - g.disbursed)} cur={cur(g)} /> : null },
    { id: 'date', label: 'Date', kind: 'date', value: g => g.on_date },
    { id: 'status', label: 'Status', kind: 'choice', value: g => g.status, names: STATUS, size: 130, priority: true, cell: g => <CellSelect label={`Status of ${g.startup}`} value={g.status} names={STATUS} disabled={!canEdit(g.space_id)} onChange={v => setStatus(g, v)} /> },
    { id: 'notes', label: 'Notes', value: g => g.notes, filter: false },
  ], [key, boot.spaces, currency, reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const to = (g: Funding) => recordPath({ id: g.item_id, space_id: g.space_id }, boot.spaces);
  return <>
    <RowsTable id={id} rows={rows} cols={cols} noun={['funding', 'fundings']} scope={scope} sort="-date" error={error} reload={reload} actions={actions} empty={empty} href={to}
      onOpen={g => canEdit(g.space_id) ? setEditing(g) : undefined}
      rowActions={g => canEdit(g.space_id) && [payable(g) && { label: 'Payments', run: () => setPaying(g) }, g.kind === 'nomination' && g.status !== 'rejected' && { label: 'Make recipient', run: () => promote(g) },
        { label: 'Edit', run: () => setEditing(g) }, { label: 'Remove', run: () => remove(g), destructive: true }] || []} />
    {editing && <FundingDialog row={{ ...editing, currency: cur(editing) }} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    {paying && <PaymentsDialog funding={rows?.find(g => g.id === paying.id) ?? paying} currency={cur(paying)} onClose={() => setPaying(null)} onChanged={reload} />}
    {dialog}
  </>;
}

/** Adds or edits one funding. The pipeline or the fund is fixed when the page already says which. */
export function FundingDialog({ space, fund, kind = 'nomination', row, onClose, onSaved }: { space?: Space; fund?: PickedFund; kind?: string; row?: Funding; onClose: () => void; onSaved: () => void }) {
  const { boot } = useApp();
  const canEdit = useCanEdit();
  const [spaceId, setSpaceId] = useState<string | null>(space?.id ?? row?.space_id ?? null);
  const [item, setItem] = useState<{ id: string; title: string } | null>(row ? { id: row.item_id, title: row.startup } : null);
  const [picked, setPicked] = useState<PickedFund | null>(fund ?? (row?.fund_id ? { id: row.fund_id, name: row.fund, currency: row.currency ?? 'INR' } : null));
  const [v, setV] = useState({ kind: row?.kind ?? kind, fund: row && !row.fund_id ? row.fund : '', amount: row?.amount == null ? '' : String(row.amount), on_date: row ? row.on_date : isoDay(), status: row?.status ?? (kind === 'recipient' ? 'approved' : 'nominated'), notes: row?.notes ?? '' });
  const [busy, setBusy] = useState(false);
  const at = boot.spaces.find(s => s.id === spaceId), locked = !!at && !canEdit(at.id);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    const body = { ...v, fund: picked?.name ?? v.fund, fund_id: picked?.id ?? null };
    try { if (row) await patch(`/api/fundings/${row.id}`, body); else await post(`/api/spaces/${spaceId}/fundings`, { ...body, item_id: item!.id }); ok(row ? 'Saved' : `${item!.title} added`); onSaved(); }
    catch (err) { fail(err); setBusy(false); }
  };
  const pick = (id: string, label: string, value: string, names: Record<string, string>, on: (x: string) => void) => (
    <Field><FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select value={value} onValueChange={on}><SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{Object.entries(names).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
  );
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={row ? row.startup : fund ? `Nominate to ${fund.name}` : 'New funding'} className="sm:max-w-lg">
      <form onSubmit={save} className="flex flex-col gap-3">
        {!space && !row && <Field><FieldLabel htmlFor="fg-s">Startup pipeline</FieldLabel><PipelineField id="fg-s" required value={spaceId} onChange={id => { setSpaceId(id); setItem(null); }} />
          {locked && <p role="alert" className="text-sm text-destructive">You can view this pipeline but not change it</p>}</Field>}
        {!row && at && !locked && <Field><FieldLabel htmlFor="fg-i">Startup</FieldLabel><StartupField id="fg-i" required space={at} value={item} onChange={setItem} /></Field>}
        {!fund && <Field><FieldLabel htmlFor="fg-f">Fund</FieldLabel><FundField id="fg-f" value={picked} onChange={setPicked} none="Another fund or grant" /></Field>}
        {!picked && <Field><FieldLabel htmlFor="fg-n">Name of the fund or grant</FieldLabel><Input id="fg-n" required maxLength={120} value={v.fund} onChange={e => setV({ ...v, fund: e.target.value })} /></Field>}
        <div className="grid gap-3 sm:grid-cols-2">
          {pick('fg-k', 'Type', v.kind, KIND, x => setV({ ...v, kind: x, status: x === 'recipient' && v.status === 'nominated' ? 'approved' : v.status }))}
          {pick('fg-st', 'Status', v.status, STATUS, status => setV({ ...v, status }))}
          <Field><FieldLabel htmlFor="fg-a">Amount</FieldLabel><AmountInput id="fg-a" currency={picked?.currency} value={v.amount} onChange={amount => setV({ ...v, amount })} /></Field>
          <Field><FieldLabel htmlFor="fg-d">Date</FieldLabel><DatePicker id="fg-d" value={v.on_date} onChange={on_date => setV({ ...v, on_date })} /></Field>
        </div>
        <Field><FieldLabel htmlFor="fg-t">Notes</FieldLabel><Textarea id="fg-t" rows={2} maxLength={2000} value={v.notes} onChange={e => setV({ ...v, notes: e.target.value })} /></Field>
        <DialogActions><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !item || locked}>{busy && <Spinner over />} {row ? 'Save' : fund ? 'Nominate' : 'Add funding'}</Button></DialogActions>
      </form>
    </ResponsiveDialog>
  );
}

type Payment = { id: string; amount: number; on_date: string; conditions: string };

/** What a recipient has been paid, with room for the next payment. */
function PaymentsDialog({ funding: g, currency, onClose, onChanged }: { funding: Funding; currency: string; onClose: () => void; onChanged: () => unknown }) {
  const { rows, error, reload } = useRows<Payment>(`/api/fundings/${g.id}/tranches`);
  const canEdit = useCanEdit()(g.space_id);
  const left = g.amount == null ? null : Math.max(0, g.amount - g.disbursed);
  const [v, setV] = useState({ amount: left ? String(left) : '', on_date: isoDay() as string | null, conditions: '' });
  const [busy, setBusy] = useState(false);
  const [confirm, dialog] = useConfirm();
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { const r = await post<{ disbursed: boolean }>(`/api/fundings/${g.id}/tranches`, v); ok(r.disbursed ? 'Paid in full, marked disbursed' : 'Payment recorded'); onChanged(); onClose(); }
    catch (err) { fail(err); setBusy(false); }
  };
  const remove = async (t: Payment) => {
    if (await confirm({ title: `Remove the payment of ${full(t.amount, currency)}?`, description: g.status === 'disbursed' ? 'The funding goes back to approved.' : undefined, action: 'Remove', destructive: true }))
      del(`/api/tranches/${t.id}`).then(() => { reload(); onChanged(); }).catch(fail);
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`Payments to ${g.startup}`} description={g.amount == null ? `${full(g.disbursed, currency)} paid` : `${full(g.disbursed, currency)} of ${full(g.amount, currency)} paid`} className="sm:max-w-lg">
      {error ? <p role="alert" className="text-destructive">{error}</p> : !rows ? <Skeleton className="h-16 w-full" /> : rows.length > 0 && (
        <Table>
          <TableHeader><TableRow><TableHead>Paid on</TableHead><TableHead className="text-end">Amount</TableHead><TableHead>Conditions</TableHead><TableHead className="w-10"><span className="sr-only">Remove</span></TableHead></TableRow></TableHeader>
          <TableBody>{rows.map(t => (
            <TableRow key={t.id}><TableCell className="tabular-nums">{date(t.on_date)}</TableCell><TableCell className="text-end"><Money n={t.amount} cur={currency} /></TableCell><TableCell className="whitespace-normal">{t.conditions}</TableCell>
              <TableCell>{canEdit && <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove the payment of ${date(t.on_date)}`} onClick={() => remove(t)}><X /></Button>}</TableCell></TableRow>
          ))}</TableBody>
        </Table>
      )}
      {canEdit && left !== 0 ? (
        <form onSubmit={save} className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field><FieldLabel htmlFor="pm-a">Amount</FieldLabel><AmountInput id="pm-a" required currency={currency} value={v.amount} onChange={amount => setV({ ...v, amount })} /></Field>
            <Field><FieldLabel htmlFor="pm-d">Paid on</FieldLabel><DatePicker id="pm-d" required value={v.on_date} onChange={on_date => setV({ ...v, on_date })} /></Field>
          </div>
          <Field><FieldLabel htmlFor="pm-c">Conditions</FieldLabel><Textarea id="pm-c" rows={2} maxLength={1000} value={v.conditions} onChange={e => setV({ ...v, conditions: e.target.value })} /></Field>
          <DialogActions><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !Number(v.amount)}>{busy && <Spinner over />} Record payment</Button></DialogActions>
        </form>
      ) : <DialogActions><Button type="button" variant="outline" onClick={onClose}>Close</Button></DialogActions>}
      {dialog}
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- requests

export function RequestTable({ rows, showFund, scope, error, reload }: { rows: FundingRequest[] | null; showFund?: boolean; scope?: string; error?: string | null; reload: () => unknown }) {
  const [open, setOpen] = useState<FundingRequest | null>(null);
  const cols = useMemo<Cols<FundingRequest>>(() => [
    { id: 'startup', label: 'Startup', value: r => r.startup, cell: r => <TwoPart main={r.startup} sub={r.purpose} />, size: 420 },
    showFund && { id: 'fund', label: 'Fund', kind: 'choice', value: r => r.fund ?? 'Any fund', size: 220 },
    { id: 'pipeline', label: 'Pipeline', kind: 'choice', value: r => r.pipeline, size: 200 },
    { id: 'amount', label: 'Amount', kind: 'number', value: r => r.amount, cell: r => <Money n={r.amount} cur={r.currency} /> },
    { id: 'status', label: 'Status', kind: 'choice', value: r => r.status, names: REQUEST, size: 120, priority: true, cell: r => <Badge variant={r.status === 'pending' ? 'secondary' : 'outline'} className="font-normal">{REQUEST[r.status] ?? r.status}</Badge> },
    { id: 'by', label: 'Asked by', value: r => r.user_name },
    { id: 'asked', label: 'Asked', kind: 'moment', value: r => r.at },
    { id: 'reply', label: 'Reply', value: r => r.response, hidden: true },
  ], [showFund]);
  return <>
    <RowsTable id={showFund ? 'funding-requests' : 'fund-requests'} rows={rows} cols={cols} noun={['request', 'requests']} scope={scope} sort="status" text={r => r.purpose} error={error} reload={reload} onOpen={setOpen} activeId={open?.id}
      empty={{ title: 'No funding requests' }} rowActions={r => [{ label: 'Open', run: () => setOpen(r) }]} />
    {open && <RequestDialog r={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} />}
  </>;
}

function RequestDialog({ r, onClose, onDone }: { r: FundingRequest; onClose: () => void; onDone: () => void }) {
  const [fund, setFund] = useState<PickedFund | null>(null);
  const [amount, setAmount] = useState(r.amount == null ? '' : String(r.amount));
  const [response, setResponse] = useState('');
  const [busy, setBusy] = useState('');
  const deciding = useCanEdit()(r.space_id) && r.status === 'pending', needFund = !r.fund_id;
  const decide = async (status: 'approved' | 'rejected') => {
    setBusy(status);
    try {
      await post(`/api/funding-requests/${r.id}`, { status, response, ...(status === 'approved' ? { amount, fund_id: fund?.id } : {}) });
      ok(status === 'approved' ? `Approved, ${r.startup} is nominated` : 'Request rejected'); onDone();
    } catch (err) { fail(err); setBusy(''); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`Request from ${r.startup}`} description={[r.fund ?? 'Any fund', r.pipeline, `${date(r.at)}${r.user_name ? ` by ${r.user_name}` : ''}`].join(', ')} className="sm:max-w-lg">
      <p className="whitespace-pre-wrap">{r.purpose}</p>
      {deciding ? (
        <form onSubmit={e => { e.preventDefault(); decide('approved'); }} className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {needFund && <Field><FieldLabel htmlFor="rq-f">Fund</FieldLabel><FundField id="rq-f" value={fund} onChange={setFund} /></Field>}
            <Field><FieldLabel htmlFor="rq-a">Amount</FieldLabel><AmountInput id="rq-a" currency={fund?.currency ?? r.currency} value={amount} onChange={setAmount} /></Field>
          </div>
          <Field><FieldLabel htmlFor="rq-r">Reply to the founder</FieldLabel><Textarea id="rq-r" rows={3} maxLength={2000} value={response} onChange={e => setResponse(e.target.value)} /></Field>
          <DialogActions><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="button" variant="outline" disabled={!!busy} onClick={() => decide('rejected')}>{busy === 'rejected' && <Spinner over />} Reject</Button>
            <Button type="submit" disabled={!!busy || (needFund && !fund)}>{busy === 'approved' && <Spinner over />} Approve</Button></DialogActions>
        </form>
      ) : <>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1">
          <dt className="text-muted-foreground">Status</dt><dd>{REQUEST[r.status] ?? r.status}{r.decided_at ? `, ${date(r.decided_at)}` : ''}</dd>
          {r.amount != null && <><dt className="text-muted-foreground">Amount</dt><dd><Money n={r.amount} cur={r.currency} /></dd></>}
          {r.response && <><dt className="text-muted-foreground">Reply</dt><dd className="whitespace-pre-wrap">{r.response}</dd></>}
        </dl>
        <DialogActions><Button type="button" variant="outline" onClick={onClose}>Close</Button></DialogActions>
      </>}
    </ResponsiveDialog>
  );
}
