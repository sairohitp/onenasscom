import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, XAxis, YAxis } from 'recharts';
import { Circle, CircleCheck, Download, Mail, MessageSquare, Plus, Receipt as ReceiptIcon, Search, ShieldCheck, Tag, Ticket, Upload, UserPlus, Users } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { download, readSheet, toCsv } from '@/lib/csv';
import { ago, money, num, plural, rupees } from '@/lib/format';
import { useDebounced } from '@/hooks/use-debounced';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { FacetFilter } from '@/components/app/filters';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { LoadError, useConfirm } from '@/components/app/states';
import { ORDER, pill, Receipt, type Order } from '@/components/app/receipt';

// Event commerce for organisers (feature repository: events.overview, orders, pending-payments, cancel-refund, attendees,
// add-attendee, contacts, discounts, support, access, team activity) and the receipt the buyer and the team both see.

const REG: Record<string, string> = { pending: 'Awaiting payment', awaiting_approval: 'Awaiting approval', confirmed: 'Confirmed', cancelled: 'Cancelled', checked_in: 'Checked in' };
const SALE: Record<string, string> = { live: 'On sale', paused: 'Paused', upcoming: 'Sale not started', closed: 'Sale closed', sold_out: 'Sold out', off: 'Off' };
const ISSUE: Record<string, string> = { content: 'Wrong or misleading content', payment: 'Payment problem', access: 'Cannot register', abuse: 'Spam or abuse', other: 'Something else' };

const fileName = (title: string, what: string) => `${title.replace(/[^\w]+/g, '-')}-${what}.csv`;
function useList<T>(url: string, key: string) {
  const [list, setList] = useState<T[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api<any>(url).then(r => { setList(r[key]); setErr(null); }).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [url]);
  return { list, err, load };
}
const Loading = () => <div className="flex flex-col gap-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>;
const Nothing = ({ icon: Icon, title, text }: { icon: typeof Ticket; title: string; text: string }) => (
  <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Icon /></EmptyMedia><EmptyTitle>{title}</EmptyTitle><EmptyDescription>{text}</EmptyDescription></EmptyHeader></Empty>
);
const SearchBox = ({ q, setQ, label }: { q: string; setQ: (v: string) => void; label: string }) => (
  <InputGroup className="h-8 w-full sm:w-72"><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder={label} aria-label={label} /></InputGroup>
);

// ---------------------------------------------------------------------------------------------- overview

type Overview = { checklist?: { key: string; label: string; done: boolean; tab: string | null }[]; days?: number | null;
  registered: number; checked_in: number; gross: number; refunds: number; net: number; discounts: number; completed: number; incomplete: number; offline: number; cancelled: number;
  open_questions: number; access_requests: number; visits: number; daily: { day: string; n: number }[]; sources: { source: string; orders: number; revenue: number }[];
  tickets: { id: string; name: string; price: number; kind: string; capacity: number | null; taken: number; left: number | null; state: string }[];
};
const daily = { n: { label: 'Registrations', color: 'var(--chart-2)' } } satisfies ChartConfig;

export function EventOverview({ id, go }: { id: string; go: (tab: string) => void }) {
  const [o, setO] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api<Overview>(`/api/events/${id}/overview`).then(setO).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [id]);
  if (err) return <LoadError message={err} retry={load} />;
  if (!o) return <Loading />;
  const tiles: [string, string, string?][] = [
    ['Registered', num(o.registered)], ['Checked in', num(o.checked_in)], ['Net sales', rupees(o.net)], ['Page visits', num(o.visits)],
    ['Completed orders', num(o.completed)], ['Incomplete orders', num(o.incomplete), 'orders'], ['Offline payments pending', num(o.offline), 'orders'], ['Refunds', rupees(o.refunds), 'orders'],
  ];
  const todo = [o.open_questions && [`${plural(o.open_questions, 'question')} waiting for a reply`, 'questions'], o.access_requests && [`${plural(o.access_requests, 'access request')} to decide`, 'access'],
    o.offline && [`${plural(o.offline, 'offline payment')} to confirm`, 'orders']].filter(Boolean) as [string, string][];
  return (
    <div className="flex flex-col gap-4">
      {todo.length > 0 && <Alert><AlertTitle>Needs attention</AlertTitle><AlertDescription className="flex flex-wrap gap-2">
        {todo.map(([t, tab]) => <Button key={tab} variant="link" className="h-auto p-0" onClick={() => go(tab)}>{t}</Button>)}</AlertDescription></Alert>}
      {o.checklist && o.checklist.some(c => !c.done) && <Card className="gap-2 py-4"><CardHeader className="px-4"><CardTitle className="text-base">Getting ready</CardTitle>
        <CardDescription>{o.checklist.filter(c => c.done).length} of {o.checklist.length} done{o.days != null && o.days >= 0 ? `, ${o.days === 0 ? 'the event is today' : `${plural(o.days, 'day')} to go`}` : ''}</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-1 px-4">{o.checklist.map(c => (
          <div key={c.key} className="flex items-center gap-2 text-sm">{c.done ? <CircleCheck className="size-4" aria-label="Done" /> : <Circle className="size-4 text-muted-foreground" aria-label="To do" />}
            {c.tab && !c.done ? <Button variant="link" className="h-auto p-0 font-normal" onClick={() => go(c.tab!)}>{c.label}</Button> : <span className={c.done ? 'text-muted-foreground' : ''}>{c.label}</span>}</div>
        ))}</CardContent></Card>}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map(([k, v, tab]) => (
          <Card key={k} className={`gap-1 py-4 ${tab ? 'cursor-pointer hover:bg-muted/40' : ''}`} onClick={tab ? () => go(tab) : undefined}>
            <CardHeader className="px-4"><CardDescription>{k}</CardDescription><CardTitle className="text-2xl tabular-nums">{v}</CardTitle></CardHeader>
          </Card>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Ticket sales</CardTitle><CardDescription>Seats taken include unpaid checkouts held for 30 minutes and offline orders awaiting confirmation.</CardDescription></CardHeader>
          <CardContent className="px-0">
            <Table>
              <TableHeader><TableRow><TableHead className="ps-6">Ticket</TableHead><TableHead>State</TableHead><TableHead className="text-end">Taken</TableHead><TableHead className="pe-6 text-end">Left</TableHead></TableRow></TableHeader>
              <TableBody>{o.tickets.map(t => (
                <TableRow key={t.id}><TableCell className="ps-6">{t.name}<span className="ms-2 text-muted-foreground">{t.kind === 'donation' ? 'Donation' : t.price ? money(t.price) : 'Free'}</span></TableCell>
                  <TableCell>{pill(t.state === 'live' ? 'completed' : t.state, SALE[t.state] ?? t.state)}</TableCell>
                  <TableCell className="text-end tabular-nums">{num(t.taken)}</TableCell><TableCell className="pe-6 text-end tabular-nums">{t.left == null ? 'No limit' : num(t.left)}</TableCell></TableRow>
              ))}</TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Registrations by day</CardTitle><CardDescription>Confirmed tickets, India time.</CardDescription></CardHeader>
          <CardContent>
            {!o.daily.length ? <p className="text-sm text-muted-foreground">No registrations yet.</p> : <>
              <ChartContainer config={daily} className="aspect-auto h-48 w-full" aria-hidden="true">
                <BarChart data={o.daily} margin={{ left: 0, right: 0, top: 4, bottom: 0 }}>
                  <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} tickFormatter={(d: string) => d.slice(5)} minTickGap={16} />
                  <YAxis allowDecimals={false} width={28} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
                  <ChartTooltip cursor={false} content={<ChartTooltipContent hideIndicator />} />
                  <Bar dataKey="n" fill="var(--color-n)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                </BarChart>
              </ChartContainer>
              <table className="sr-only"><caption>Registrations by day</caption><thead><tr><th>Day</th><th>Registrations</th></tr></thead>
                <tbody>{o.daily.map(d => <tr key={d.day}><td>{d.day}</td><td>{d.n}</td></tr>)}</tbody></table>
            </>}
          </CardContent>
        </Card>
      </div>
      {o.sources.length > 0 && <Card>
        <CardHeader><CardTitle>Where orders came from</CardTitle><CardDescription>From the utm_source on the event link; Direct when there is none.</CardDescription></CardHeader>
        <CardContent className="px-0"><Table>
          <TableHeader><TableRow><TableHead className="ps-6">Source</TableHead><TableHead className="text-end">Orders</TableHead><TableHead className="pe-6 text-end">Sales</TableHead></TableRow></TableHeader>
          <TableBody>{o.sources.map(s => <TableRow key={s.source}><TableCell className="ps-6">{s.source}</TableCell><TableCell className="text-end tabular-nums">{num(s.orders)}</TableCell><TableCell className="pe-6 text-end tabular-nums">{rupees(s.revenue)}</TableCell></TableRow>)}</TableBody>
        </Table></CardContent>
      </Card>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- orders

export function EventOrders({ event, admin, onChanged }: { event: { id: string; title: string }; admin: boolean; onChanged: () => void }) {
  const { list, err, load } = useList<Order>(`/api/events/${event.id}/orders`, 'orders');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [open, setOpen] = useState<{ kind: 'receipt' | 'confirm' | 'refund' | 'tax' | 'cancel'; o: Order } | null>(null);
  const dq = useDebounced(q, 150).toLowerCase();
  if (err) return <LoadError message={err} retry={load} />;
  if (!list) return <Loading />;
  const rows = list.filter(o => (!status || o.status === status) && (!dq || `${o.number} ${o.buyer_name} ${o.buyer_email} ${o.organization} ${o.discount_code ?? ''}`.toLowerCase().includes(dq)));
  const done = () => { setOpen(null); load(); onChanged(); };
  const resend = (o: Order) => post(`/api/orders/${o.id}/resend`).then(r => ok(r.mailed ? 'Tickets emailed again' : 'Saved. Email is not set up, so nothing was sent.')).catch(fail);
  const processed = (o: Order) => post(`/api/orders/${o.id}/refund`, { processed: true }).then(() => { ok('Refund marked processed'); load(); }).catch(fail);
  const csv = () => download(fileName(event.title, 'orders'), toCsv([
    ['Order', 'Buyer', 'Email', 'Phone', 'Organisation', 'Tickets', 'Ticket types', 'Status', 'Method', 'Subtotal (INR)', 'Discount (INR)', 'Total (INR)', 'Discount code', 'Payment reference', 'GSTIN', 'Company', 'Source', 'Refund (INR)', 'Refund status', 'Placed'],
    ...list.map(o => [o.number, o.buyer_name, o.buyer_email, o.buyer_phone, o.organization, o.tickets, o.ticket_names, ORDER[o.status], o.method, o.subtotal / 100, o.discount / 100, o.total / 100, o.discount_code,
      o.payment_id || o.offline_ref, o.gstin, o.gst_company, o.utm_source, o.refund_amount / 100, o.refund_status, new Date(o.created_at).toISOString()]),
  ]));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox q={q} setQ={setQ} label={`Search ${plural(list.length, 'order')}`} />
        <FacetFilter title="Status" value={status} onChange={setStatus} options={Object.entries(ORDER).map(([value, label]) => ({ value, label, count: list.filter(o => o.status === value).length }))} />
        {list.length > 0 && <Button variant="outline" size="sm" className="ms-auto" onClick={csv}><Download /> Export</Button>}
      </div>
      {!rows.length ? <Nothing icon={ReceiptIcon} title={list.length ? 'Nothing matches' : 'No orders yet'} text={list.length ? 'Clear the search or filter.' : 'Orders appear as people register.'} /> : (
        <div className="overflow-hidden rounded-lg border"><Table>
          <TableHeader className="bg-muted/50"><TableRow>
            <TableHead className="ps-4">Order</TableHead><TableHead>Buyer</TableHead><TableHead className="hidden md:table-cell">Tickets</TableHead><TableHead>Status</TableHead>
            <TableHead className="text-end">Total</TableHead><TableHead className="hidden lg:table-cell">Placed</TableHead><TableHead className="w-10 pe-4"><span className="sr-only">Actions</span></TableHead>
          </TableRow></TableHeader>
          <TableBody>{rows.map(o => (
            <TableRow key={o.id}>
              <TableCell className="ps-4 tabular-nums"><button className="hover:underline" onClick={() => setOpen({ kind: 'receipt', o })}>{o.number}</button></TableCell>
              <TableCell><span className="font-medium">{o.buyer_name}</span><span className="block text-xs text-muted-foreground">{o.buyer_email}</span></TableCell>
              <TableCell className="hidden md:table-cell">{o.tickets} <span className="text-muted-foreground">{o.ticket_names}</span></TableCell>
              <TableCell>{pill(o.status, ORDER[o.status] ?? o.status)}{o.refund_status && <span className="mt-1 block text-xs text-muted-foreground">Refund {o.refund_status}</span>}</TableCell>
              <TableCell className="text-end tabular-nums">{o.total ? money(o.total) : 'Free'}{o.discount > 0 && <span className="block text-xs text-muted-foreground">-{money(o.discount)}</span>}</TableCell>
              <TableCell className="hidden text-muted-foreground lg:table-cell">{ago(o.created_at)}</TableCell>
              <TableCell className="pe-4 text-end">
                <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="sm">Manage</Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setOpen({ kind: 'receipt', o })}>View receipt</DropdownMenuItem>
                    {o.status === 'completed' && <DropdownMenuItem onSelect={() => resend(o)}>Email tickets again</DropdownMenuItem>}
                    {admin && o.status === 'offline' && <DropdownMenuItem onSelect={() => setOpen({ kind: 'confirm', o })}>Confirm payment</DropdownMenuItem>}
                    {admin && o.total > 0 && !o.refund_status && (o.payment_id || o.offline_ref) && <DropdownMenuItem onSelect={() => setOpen({ kind: 'refund', o })}>Refund</DropdownMenuItem>}
                    {admin && o.refund_status === 'requested' && <DropdownMenuItem onSelect={() => processed(o)}>Mark refund processed</DropdownMenuItem>}
                    {admin && <DropdownMenuItem onSelect={() => setOpen({ kind: 'tax', o })}>Edit tax details</DropdownMenuItem>}
                    {admin && o.status !== 'cancelled' && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={() => setOpen({ kind: 'cancel', o })}>Cancel order</DropdownMenuItem></>}
                  </DropdownMenuContent></DropdownMenu>
              </TableCell>
            </TableRow>
          ))}</TableBody>
        </Table></div>
      )}
      {open?.kind === 'receipt' && <ResponsiveDialog open onOpenChange={() => setOpen(null)} title={`Order ${open.o.number}`} className="sm:max-w-xl"><Receipt url={`/api/orders/${open.o.id}`} /></ResponsiveDialog>}
      {open?.kind === 'confirm' && <ConfirmPayment o={open.o} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'refund' && <RefundDialog o={open.o} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'tax' && <TaxDialog o={open.o} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'cancel' && <CancelDialog o={open.o} onClose={() => setOpen(null)} onDone={done} />}
    </div>
  );
}

function ConfirmPayment({ o, onClose, onDone }: { o: Order; onClose: () => void; onDone: () => void }) {
  const [ref, setRef] = useState('');
  const go = () => post(`/api/orders/${o.id}/confirm`, { reference: ref }).then(r => { ok(r.mailed ? 'Payment confirmed and tickets emailed' : 'Payment confirmed'); onDone(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={`Confirm ${money(o.total)} from ${o.buyer_name}`} description="The tickets are issued and emailed once you confirm."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={!ref.trim()}>Confirm payment</Button></>}>
      <Field><FieldLabel htmlFor="cp-ref">Cheque, deposit or receipt reference</FieldLabel><Input id="cp-ref" autoFocus maxLength={120} value={ref} onChange={e => setRef(e.target.value)} /></Field>
    </ResponsiveDialog>
  );
}

function RefundDialog({ o, onClose, onDone }: { o: Order; onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState('full');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [cancel, setCancel] = useState(o.status !== 'cancelled');
  const fee = Math.round(o.total * 236 / 10_000);
  const go = () => post(`/api/orders/${o.id}/refund`, { mode, amount: Number(amount), note, cancel }).then(r => { ok(`Refund of ${money(r.amount)} recorded`); onDone(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={`Refund order ${o.number}`} description="This records the refund for finance. Return the money in Razorpay or by bank transfer, then mark it processed."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={mode === 'custom' && !(Number(amount) > 0)}>Record refund</Button></>}>
      <FieldGroup>
        <RadioGroup value={mode} onValueChange={setMode}>
          {([['full', `Full amount, ${money(o.total)}`], ['less_fee', `Full amount less the gateway fee, ${money(o.total - fee)}`], ['custom', 'Another amount']] as const).map(([k, l]) => (
            <Field key={k} orientation="horizontal"><RadioGroupItem id={`rf-${k}`} value={k} /><FieldLabel htmlFor={`rf-${k}`} className="font-normal">{l}</FieldLabel></Field>
          ))}
        </RadioGroup>
        {mode === 'custom' && <Field><FieldLabel htmlFor="rf-amt">Amount (₹)</FieldLabel><Input id="rf-amt" type="number" min={1} max={o.total / 100} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} />
          <FieldDescription>Up to {money(o.total)}, the amount paid.</FieldDescription></Field>}
        <Field><FieldLabel htmlFor="rf-note">Note</FieldLabel><Textarea id="rf-note" rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></Field>
        {o.status !== 'cancelled' && <Field orientation="horizontal"><Switch id="rf-cx" checked={cancel} onCheckedChange={setCancel} /><FieldLabel htmlFor="rf-cx">Also cancel the tickets</FieldLabel></Field>}
      </FieldGroup>
    </ResponsiveDialog>
  );
}

function TaxDialog({ o, onClose, onDone }: { o: Order; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ gstin: o.gstin, company: o.gst_company, address: o.gst_address, state: o.gst_state, pin: o.gst_pin });
  const f = (k: keyof typeof v, label: string, max: number) => <Field><FieldLabel htmlFor={`tx-${k}`}>{label}</FieldLabel><Input id={`tx-${k}`} maxLength={max} value={v[k]} onChange={e => setV({ ...v, [k]: k === 'gstin' ? e.target.value.toUpperCase() : e.target.value })} /></Field>;
  const go = () => patch(`/api/orders/${o.id}/tax`, v).then(() => { ok('Tax details saved'); onDone(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={`Tax details for ${o.number}`} description="Printed on the receipt as the billing details."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={go}>Save</Button></>}>
      <FieldGroup>{f('gstin', 'GST number', 15)}{f('company', 'Company name', 200)}{f('address', 'Address', 300)}<div className="grid grid-cols-2 gap-4">{f('state', 'State', 60)}{f('pin', 'PIN code', 6)}</div></FieldGroup>
    </ResponsiveDialog>
  );
}

function CancelDialog({ o, onClose, onDone }: { o: Order; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const go = () => post(`/api/orders/${o.id}/cancel`, { reason }).then(() => { ok('Order cancelled'); onDone(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={`Cancel order ${o.number}?`} description={`All ${plural(o.tickets, 'ticket')} are cancelled and the buyer is told by email.${o.total ? ' Record any refund separately.' : ''}`}
      footer={<><Button variant="outline" onClick={onClose}>Keep order</Button><Button variant="destructive" onClick={go}>Cancel order</Button></>}>
      <Field><FieldLabel htmlFor="cx-r">Reason</FieldLabel><Textarea id="cx-r" rows={2} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /><FieldDescription>Included in the email.</FieldDescription></Field>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- attendees

export type Reg = {
  id: string; ticket_type_id: string; order_id: string | null; name: string; email: string; phone: string; organization: string; status: string; amount: number; code: string; created_at: number;
  checked_in_at: number | null; seat: string; bib: string; source: string; answers: string;
  /** Later of sign-in, registration and check-in; inactive when the attendee has never signed in. */
  last_activity?: number; inactive?: boolean;
};
type AttendeeProps = {
  event: { id: string; title: string; status: string; attendee_form_id?: string | null; mail?: boolean }; tickets: { id: string; name: string; active: number; left: number | null }[];
  registrations: Reg[]; admin: boolean; onChanged: () => void;
};
const SOURCE: Record<string, string> = { online: 'Online', manual: 'Added by hand', upload: 'Uploaded list', invitation: 'Invitation' };

export function EventAttendees({ event, tickets, registrations, admin, onChanged }: AttendeeProps) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [ticket, setTicket] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<'add' | 'upload' | 'group' | Reg | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const dq = useDebounced(q, 150).toLowerCase();
  const names = useMemo(() => new Map(tickets.map(t => [t.id, t.name])), [tickets]);
  const list = registrations.filter(r => (!status || r.status === status) && (!ticket || r.ticket_type_id === ticket) && (!dq || `${r.name} ${r.email} ${r.organization} ${r.code} ${r.seat} ${r.bib}`.toLowerCase().includes(dq)));
  const set = (id: string, s: string) => patch(`/api/registrations/${id}`, { status: s }).then(onChanged).then(() => ok(REG[s]!)).catch(fail);
  const cancel = async (r: Reg) => { if (await confirm({ title: `Cancel ${r.name}'s ticket?`, description: r.amount ? 'Record any refund from the Orders tab; cancelling a ticket does not move money.' : undefined, action: 'Cancel ticket', destructive: true })) set(r.id, 'cancelled'); };
  const all = list.length > 0 && list.every(r => picked.has(r.id));
  const toggle = (id: string) => { const n = new Set(picked); n.has(id) ? n.delete(id) : n.add(id); setPicked(n); };
  const csv = () => download(fileName(event.title, 'attendees'), toCsv([
    ['Name', 'Email', 'Phone', 'Organisation', 'Ticket', 'Status', 'Amount (INR)', 'Ticket code', 'Seat', 'Bib', 'Source', 'Registered', 'Checked in', 'Answers'],
    ...registrations.map(r => [r.name, r.email, r.phone, r.organization, names.get(r.ticket_type_id), REG[r.status], r.amount / 100, r.code, r.seat, r.bib, SOURCE[r.source] ?? r.source,
      new Date(r.created_at).toISOString(), r.checked_in_at ? new Date(r.checked_in_at).toISOString() : '', r.answers && r.answers !== '{}' ? r.answers : '']),
  ]));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox q={q} setQ={setQ} label={`Search ${plural(registrations.length, 'attendee')}`} />
        <FacetFilter title="Status" value={status} onChange={setStatus} options={Object.entries(REG).map(([value, label]) => ({ value, label, count: registrations.filter(r => r.status === value).length }))} />
        {tickets.length > 1 && <FacetFilter title="Ticket" value={ticket} onChange={setTicket} options={tickets.map(t => ({ value: t.id, label: t.name, count: registrations.filter(r => r.ticket_type_id === t.id).length }))} />}
        <div className="ms-auto flex flex-wrap gap-2">
          {admin && picked.size > 0 && <Button variant="outline" size="sm" onClick={() => setDialog('group')}><Users /> Add {picked.size} to a group</Button>}
          {admin && event.status === 'published' && <><Button variant="outline" size="sm" onClick={() => setDialog('upload')}><Upload /> Upload list</Button><Button size="sm" onClick={() => setDialog('add')}><UserPlus /> Add attendee</Button></>}
          {registrations.length > 0 && <Button variant="outline" size="sm" onClick={csv}><Download /> Export</Button>}
        </div>
      </div>
      {!list.length ? <Nothing icon={Ticket} title={registrations.length ? 'Nothing matches' : 'No attendees yet'} text={registrations.length ? 'Clear the search or filters.' : event.status === 'draft' ? 'Add tickets, then open registrations.' : 'Share the public link, or add attendees by hand.'} /> : (
        <div className="overflow-hidden rounded-lg border"><Table>
          <TableHeader className="bg-muted/50"><TableRow>
            {admin && <TableHead className="w-8 ps-4"><Checkbox aria-label="Select all shown" checked={all} onCheckedChange={c => setPicked(c ? new Set(list.map(r => r.id)) : new Set())} /></TableHead>}
            <TableHead className={admin ? '' : 'ps-4'}>Name</TableHead><TableHead className="hidden md:table-cell">Organisation</TableHead><TableHead>Ticket</TableHead><TableHead>Status</TableHead>
            <TableHead className="hidden text-end sm:table-cell">Paid</TableHead><TableHead className="hidden md:table-cell">Code</TableHead><TableHead className="hidden lg:table-cell">Last activity</TableHead><TableHead className="w-10 pe-4"><span className="sr-only">Actions</span></TableHead>
          </TableRow></TableHeader>
          <TableBody>{list.map(r => (
            <TableRow key={r.id} data-state={picked.has(r.id) ? 'selected' : undefined}>
              {admin && <TableCell className="ps-4"><Checkbox aria-label={`Select ${r.name}`} checked={picked.has(r.id)} onCheckedChange={() => toggle(r.id)} /></TableCell>}
              <TableCell className={admin ? '' : 'ps-4'}><span className="font-medium">{r.name}</span><span className="block text-xs text-muted-foreground">{r.email}</span></TableCell>
              <TableCell className="hidden md:table-cell">{r.organization}</TableCell>
              <TableCell>{names.get(r.ticket_type_id)}{(r.seat || r.bib) && <span className="block text-xs text-muted-foreground">{[r.seat && `Seat ${r.seat}`, r.bib && `Bib ${r.bib}`].filter(Boolean).join(', ')}</span>}</TableCell>
              <TableCell>{pill(r.status, REG[r.status] ?? r.status)}</TableCell>
              <TableCell className="hidden text-end tabular-nums sm:table-cell">{r.amount ? money(r.amount) : ''}</TableCell>
              <TableCell className="hidden font-mono text-xs md:table-cell">{r.status === 'confirmed' || r.status === 'checked_in' ? r.code : ''}</TableCell>
              <TableCell className="hidden text-muted-foreground lg:table-cell">{r.inactive ? <Badge variant="outline" className="font-normal" title="Has never signed in">Inactive</Badge> : r.last_activity ? ago(r.last_activity) : ''}</TableCell>
              <TableCell className="pe-4 text-end">{r.status === 'awaiting_approval' && admin ? (
                <div className="flex justify-end gap-1"><Button size="sm" onClick={() => set(r.id, 'confirmed')}>Approve</Button><Button size="sm" variant="outline" onClick={() => set(r.id, 'cancelled')}>Decline</Button></div>
              ) : admin && r.status !== 'cancelled' && (
                <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="sm">Manage</Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setDialog(r)}>Edit details</DropdownMenuItem>
                    {r.status === 'confirmed' && <DropdownMenuItem onSelect={() => set(r.id, 'checked_in')}>Check in</DropdownMenuItem>}
                    {r.status !== 'checked_in' && <DropdownMenuItem variant="destructive" onSelect={() => cancel(r)}>Cancel ticket</DropdownMenuItem>}
                  </DropdownMenuContent></DropdownMenu>
              )}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table></div>
      )}
      {dialog === 'add' && <AddAttendee event={event} tickets={tickets} onClose={() => setDialog(null)} onDone={() => { setDialog(null); onChanged(); }} />}
      {dialog === 'upload' && <UploadAttendees event={event} tickets={tickets} onClose={() => setDialog(null)} onDone={() => { setDialog(null); onChanged(); }} />}
      {dialog === 'group' && <AddToGroup event={event} ids={[...picked]} onClose={() => setDialog(null)} onDone={() => { setDialog(null); setPicked(new Set()); }} />}
      {dialog && typeof dialog === 'object' && <EditAttendee r={dialog} onClose={() => setDialog(null)} onDone={() => { setDialog(null); onChanged(); }} />}
      {confirmDialog}
    </div>
  );
}

function TicketPick({ tickets, value, onChange }: { tickets: AttendeeProps['tickets']; value: string; onChange: (v: string) => void }) {
  return (
    <Field><FieldLabel htmlFor="at-tk">Ticket type</FieldLabel>
      <Select value={value} onValueChange={onChange}><SelectTrigger id="at-tk" className="w-full"><SelectValue placeholder="Choose a ticket" /></SelectTrigger>
        <SelectContent>{tickets.filter(t => t.active).map(t => <SelectItem key={t.id} value={t.id}>{t.name}{t.left != null ? `, ${t.left} left` : ''}</SelectItem>)}</SelectContent></Select>
      <FieldDescription>Complimentary: issued free of charge whatever the ticket's price, with no payment asked for. The receipt says Complimentary.</FieldDescription></Field>
  );
}
/** The email switch on staff actions: off and locked while outgoing email is switched off, so nothing is promised that will not happen. */
function MailSwitch({ id, label, checked, onChange, mail }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void; mail?: boolean }) {
  return (
    <Field orientation="horizontal"><Switch id={id} checked={!!mail && checked} disabled={!mail} onCheckedChange={onChange} />
      <FieldContent><FieldLabel htmlFor={id}>{label}</FieldLabel>{!mail && <FieldDescription>Outgoing email is switched off, so nothing is emailed. Tickets show on the person's event page and here.</FieldDescription>}</FieldContent></Field>
  );
}
const issued = (r: any) => ok(`${plural(r.added, 'ticket')} issued${r.skipped ? `, ${r.skipped} already registered` : ''}${r.invalid ? `, ${r.invalid} rows without a valid email` : ''}${r.mailed ? `, ${r.mailed} emailed` : ''}`);

function AddAttendee({ event, tickets, onClose, onDone }: { event: AttendeeProps['event']; tickets: AttendeeProps['tickets']; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ name: '', email: '', phone: '', organization: '' });
  const [tk, setTk] = useState(tickets.find(t => t.active)?.id ?? '');
  const [notify, setNotify] = useState(true);
  const go = () => post(`/api/events/${event.id}/attendees`, { ticket_type_id: tk, people: [v], notify: notify && !!event.mail }).then(r => { issued(r); onDone(); }).catch(fail);
  const f = (k: keyof typeof v, label: string, type = 'text') => <Field><FieldLabel htmlFor={`aa-${k}`}>{label}</FieldLabel><Input id={`aa-${k}`} type={type} value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} /></Field>;
  return (
    <ResponsiveDialog open onOpenChange={onClose} title="Add an attendee" footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={!tk || !v.email.trim()}>Issue ticket</Button></>}>
      <FieldGroup><TicketPick tickets={tickets} value={tk} onChange={setTk} />{f('name', 'Name')}{f('email', 'Email', 'email')}<div className="grid grid-cols-2 gap-4">{f('phone', 'Phone', 'tel')}{f('organization', 'Organisation')}</div>
        <MailSwitch id="aa-n" label="Email the ticket" checked={notify} onChange={setNotify} mail={event.mail} /></FieldGroup>
    </ResponsiveDialog>
  );
}

function UploadAttendees({ event, tickets, onClose, onDone }: { event: AttendeeProps['event']; tickets: AttendeeProps['tickets']; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<Record<string, string>[] | null>(null);
  const [tk, setTk] = useState(tickets.find(t => t.active)?.id ?? '');
  const [notify, setNotify] = useState(true);
  const pickCol = (cols: string[], re: RegExp) => cols.find(c => re.test(c)) ?? '';
  const read = async (f: File) => {
    try {
      const { columns, rows } = await readSheet(f);
      const c = { name: pickCol(columns, /name/i), email: pickCol(columns, /e-?mail/i), phone: pickCol(columns, /phone|mobile/i), organization: pickCol(columns, /organi[sz]ation|company|startup/i) };
      if (!c.email || !rows.length) throw new Error('Empty File / Invalid Format');
      setRows(rows.map(r => ({ name: r[c.name] ?? '', email: r[c.email] ?? '', phone: r[c.phone] ?? '', organization: r[c.organization] ?? '' })));
    } catch (e) { fail(e); }
  };
  const go = () => post(`/api/events/${event.id}/attendees`, { ticket_type_id: tk, people: rows, notify: notify && !!event.mail, source: 'upload' }).then(r => { issued(r); onDone(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title="Upload attendees" description="A .csv or .xlsx file with an Email column; Name, Phone and Organisation are used when present. Duplicates are skipped."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={!tk || !rows?.length}>Issue {rows ? plural(rows.length, 'ticket') : 'tickets'}</Button></>}>
      <FieldGroup>
        <TicketPick tickets={tickets} value={tk} onChange={setTk} />
        <Field><FieldLabel htmlFor="up-f">File</FieldLabel><Input id="up-f" type="file" accept=".csv,.xlsx" onChange={e => { const f = e.target.files?.[0]; if (f) read(f); }} />
          {rows && <FieldDescription>{plural(rows.length, 'row')} read. The first is {rows[0]!.name || rows[0]!.email}.</FieldDescription>}</Field>
        <MailSwitch id="up-n" label="Email each ticket (first 200)" checked={notify} onChange={setNotify} mail={event.mail} />
      </FieldGroup>
    </ResponsiveDialog>
  );
}

function AddToGroup({ event, ids, onClose, onDone }: { event: AttendeeProps['event']; ids: string[]; onClose: () => void; onDone: () => void }) {
  const [group, setGroup] = useState(event.title);
  const [groups, setGroups] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => { api<any>('/api/groups').then(r => setGroups(r.rows ?? [])).catch(() => {}); }, []);
  const go = () => post(`/api/events/${event.id}/contacts`, { group, registration_ids: ids }).then(r => { ok(`${plural(r.added, 'person', 'people')} added to ${group}`); onDone(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={`Add ${plural(ids.length, 'attendee')} to a group`} description="Groups are the mailing lists used by announcements. A new name creates a group."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={!group.trim()}>Add to group</Button></>}>
      <Field><FieldLabel htmlFor="gp-n">Group (tag)</FieldLabel><Input id="gp-n" list="gp-list" maxLength={120} value={group} onChange={e => setGroup(e.target.value)} />
        <datalist id="gp-list">{groups.map(g => <option key={g.id} value={g.title} />)}</datalist></Field>
    </ResponsiveDialog>
  );
}

function EditAttendee({ r, onClose, onDone }: { r: Reg; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ name: r.name, email: r.email, phone: r.phone, organization: r.organization, seat: r.seat, bib: r.bib });
  const f = (k: keyof typeof v, label: string, max = 200) => <Field><FieldLabel htmlFor={`ea-${k}`}>{label}</FieldLabel><Input id={`ea-${k}`} maxLength={max} value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} /></Field>;
  const answers = Object.entries(JSON.parse(r.answers || '{}') as Record<string, unknown>);
  const go = () => patch(`/api/registrations/${r.id}/details`, v).then(() => { ok('Attendee updated'); onDone(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={`Edit ${r.name}`} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={go}>Save</Button></>}>
      <FieldGroup>{f('name', 'Name', 120)}{f('email', 'Email')}<div className="grid grid-cols-2 gap-4">{f('phone', 'Phone', 30)}{f('organization', 'Organisation')}</div>
        <div className="grid grid-cols-2 gap-4">{f('seat', 'Seat', 20)}{f('bib', 'Bib number', 20)}</div>
        {answers.length > 0 && <><Separator /><dl className="grid gap-1 text-sm">{answers.map(([k, a]) => <div key={k}><dt className="text-muted-foreground">{k}</dt><dd>{Array.isArray(a) ? a.join(', ') : String(a)}</dd></div>)}</dl></>}
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- discounts

type Discount = { id: string; kind: string; code: string; percent: number; amount: number; min_qty: number; max_uses: number | null; starts_on: string | null; ends_on: string | null; active: number; used: number; given: number };
const KIND: Record<string, string> = { code: 'Discount code', bulk: 'Bulk discount', flat: 'Flat discount' };

export function EventDiscounts({ id, admin }: { id: string; admin: boolean }) {
  const { list, err, load } = useList<Discount>(`/api/events/${id}/discounts`, 'discounts');
  const [edit, setEdit] = useState<Partial<Discount> | null>(null);
  const [send, setSend] = useState<Discount | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  if (err) return <LoadError message={err} retry={load} />;
  if (!list) return <Loading />;
  const remove = async (d: Discount) => { if (await confirm({ title: `Delete ${d.code || KIND[d.kind]}?`, action: 'Delete', destructive: true })) del(`/api/discounts/${d.id}`).then(() => { ok('Discount deleted'); load(); }).catch(fail); };
  const toggle = (d: Discount) => patch(`/api/discounts/${d.id}`, { ...d, amount_rupees: d.amount / 100, active: !d.active }).then(load).catch(fail);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">A code needs the buyer to type it. Bulk and flat discounts apply on their own; when several fit, the buyer gets the largest. Donations are never discounted.</p>
      {!list.length ? <Nothing icon={Tag} title="No discounts" text="Add a code for partners, early birds or past attendees." /> : (
        <ItemGroup className="gap-2">{list.map(d => (
          <Item key={d.id} variant="outline">
            <ItemContent>
              <ItemTitle>{d.code || KIND[d.kind]}<Badge variant="outline" className="font-normal">{d.percent ? `${d.percent}% off` : `${money(d.amount)} off`}</Badge>{!d.active && <Badge variant="outline" className="font-normal text-muted-foreground">Off</Badge>}</ItemTitle>
              <ItemDescription>{[KIND[d.kind], d.min_qty > 1 && `from ${d.min_qty} tickets`, `used ${d.used}${d.max_uses ? ` of ${d.max_uses}` : ''}`, d.given ? `${money(d.given)} given` : '',
                d.starts_on || d.ends_on ? `valid ${d.starts_on ?? 'now'} to ${d.ends_on ?? 'the event'}` : ''].filter(Boolean).join(', ')}</ItemDescription>
            </ItemContent>
            {admin && <ItemActions>
              <Switch aria-label={`${d.code || KIND[d.kind]} active`} checked={!!d.active} onCheckedChange={() => toggle(d)} />
              <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="sm">Manage</Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setEdit(d)}>Edit</DropdownMenuItem>
                  {d.kind === 'code' && d.active ? <DropdownMenuItem onSelect={() => setSend(d)}>Send to past attendees</DropdownMenuItem> : null}
                  <DropdownMenuItem variant="destructive" onSelect={() => remove(d)}>Delete</DropdownMenuItem>
                </DropdownMenuContent></DropdownMenu>
            </ItemActions>}
          </Item>
        ))}</ItemGroup>
      )}
      {admin && <Button variant="outline" className="self-start" onClick={() => setEdit({ kind: 'code', percent: 10, min_qty: 1, active: 1 })}><Plus /> Add discount</Button>}
      {edit && <DiscountDialog id={id} d={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(); }} />}
      {send && <SendCode d={send} eventId={id} onClose={() => setSend(null)} />}
      {confirmDialog}
    </div>
  );
}

function DiscountDialog({ id, d, onClose, onDone }: { id: string; d: Partial<Discount>; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ kind: d.kind ?? 'code', code: d.code ?? '', by: d.amount ? 'amount' : 'percent', percent: String(d.percent || ''), amount: d.amount ? String(d.amount / 100) : '',
    min_qty: String(d.min_qty ?? 1), max_uses: d.max_uses ? String(d.max_uses) : '', starts_on: d.starts_on ?? '', ends_on: d.ends_on ?? '', active: d.active !== 0 });
  const go = () => {
    const payload = { ...v, percent: v.by === 'percent' ? Number(v.percent) : 0, amount_rupees: v.by === 'amount' ? Number(v.amount) : 0, min_qty: Number(v.min_qty) || 1, max_uses: v.max_uses ? Number(v.max_uses) : null };
    (d.id ? patch(`/api/discounts/${d.id}`, payload) : post(`/api/events/${id}/discounts`, payload)).then(() => { ok('Discount saved'); onDone(); }).catch(fail);
  };
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={d.id ? 'Edit discount' : 'New discount'} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={go}>Save</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="dc-k">Type</FieldLabel>
          <Select value={v.kind} onValueChange={kind => setV({ ...v, kind, min_qty: kind === 'bulk' && Number(v.min_qty) < 2 ? '5' : v.min_qty })}><SelectTrigger id="dc-k" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(KIND).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
        {v.kind === 'code' && <Field><FieldLabel htmlFor="dc-c">Code</FieldLabel><Input id="dc-c" maxLength={40} className="uppercase" value={v.code} onChange={e => setV({ ...v, code: e.target.value.toUpperCase().replace(/\s/g, '') })} /></Field>}
        <div className="grid grid-cols-2 gap-4">
          <Field><FieldLabel htmlFor="dc-by">Off by</FieldLabel>
            <Select value={v.by} onValueChange={by => setV({ ...v, by })}><SelectTrigger id="dc-by" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="percent">Percentage</SelectItem><SelectItem value="amount">Amount (₹)</SelectItem></SelectContent></Select></Field>
          {v.by === 'percent'
            ? <Field><FieldLabel htmlFor="dc-p">Percent off</FieldLabel><Input id="dc-p" type="number" min={1} max={100} value={v.percent} onChange={e => setV({ ...v, percent: e.target.value })} /></Field>
            : <Field><FieldLabel htmlFor="dc-a">Amount off the order (₹)</FieldLabel><Input id="dc-a" type="number" min={1} value={v.amount} onChange={e => setV({ ...v, amount: e.target.value })} /></Field>}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field><FieldLabel htmlFor="dc-m">From how many tickets</FieldLabel><Input id="dc-m" type="number" min={1} value={v.min_qty} onChange={e => setV({ ...v, min_qty: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="dc-u">Uses allowed</FieldLabel><Input id="dc-u" type="number" min={1} placeholder="Unlimited" value={v.max_uses} onChange={e => setV({ ...v, max_uses: e.target.value })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field><FieldLabel htmlFor="dc-s">Valid from</FieldLabel><Input id="dc-s" type="date" value={v.starts_on} onChange={e => setV({ ...v, starts_on: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="dc-e">Valid until</FieldLabel><Input id="dc-e" type="date" min={v.starts_on || undefined} value={v.ends_on} onChange={e => setV({ ...v, ends_on: e.target.value })} /></Field>
        </div>
        <Field orientation="horizontal"><Switch id="dc-on" checked={v.active} onCheckedChange={active => setV({ ...v, active })} /><FieldLabel htmlFor="dc-on">Active</FieldLabel></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

function SendCode({ d, eventId, onClose }: { d: Discount; eventId: string; onClose: () => void }) {
  const [events, setEvents] = useState<{ id: string; title: string; registered: number }[]>([]);
  const [from, setFrom] = useState('');
  useEffect(() => { api<any>('/api/events').then(r => setEvents(r.events.filter((e: any) => e.id !== eventId && e.registered > 0))).catch(fail); }, []);
  const go = () => post(`/api/discounts/${d.id}/send`, { from_event: from }).then(r => { ok(r.sent ? `Code sent to ${plural(r.sent, 'person', 'people')}` : 'Email is not set up, so nothing was sent'); onClose(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={`Send ${d.code} to past attendees`} description="Each confirmed attendee of the chosen event gets one email with the code and the event link."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={!from}><Mail /> Send code</Button></>}>
      <Field><FieldLabel htmlFor="sc-e">Attendees of</FieldLabel>
        <Select value={from} onValueChange={setFrom}><SelectTrigger id="sc-e" className="w-full"><SelectValue placeholder={events.length ? 'Choose an event' : 'No past event has attendees'} /></SelectTrigger>
          <SelectContent>{events.map(e => <SelectItem key={e.id} value={e.id}>{e.title}, {plural(e.registered, 'attendee')}</SelectItem>)}</SelectContent></Select></Field>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- questions

type Question = { id: string; kind: string; issue_type: string; name: string; email: string; phone: string; body: string; status: string; reply: string; replied_by_name: string | null; replied_at: number | null;
  created_at: number; order_id: string | null; order_number: string | null; order_total: number | null; order_status: string | null };
const QKIND: Record<string, string> = { question: 'Question', cancellation: 'Cancellation request', issue: 'Issue report' };

export function EventQuestions({ id, admin, onRefund }: { id: string; admin: boolean; onRefund: () => void }) {
  const { list, err, load } = useList<Question>(`/api/events/${id}/questions`, 'questions');
  const [kind, setKind] = useState<string | null>(null);
  const [open, setOpen] = useState<Question | null>(null);
  if (err) return <LoadError message={err} retry={load} />;
  if (!list) return <Loading />;
  const rows = list.filter(q => !kind || q.kind === kind);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <FacetFilter title="Type" value={kind} onChange={setKind} options={Object.entries(QKIND).map(([value, label]) => ({ value, label, count: list.filter(q => q.kind === value).length }))} />
      </div>
      {!rows.length ? <Nothing icon={MessageSquare} title="No questions" text="Questions from the public page, cancellation requests and issue reports land here." /> : (
        <ItemGroup className="gap-2">{rows.map(q => (
          <Item key={q.id} variant="outline" className={q.status === 'open' ? '' : 'opacity-70'}>
            <ItemContent>
              <ItemTitle>{q.name}<Badge variant="outline" className="font-normal">{QKIND[q.kind]}{q.kind === 'issue' && q.issue_type ? `: ${ISSUE[q.issue_type] ?? q.issue_type}` : ''}</Badge>
                {q.status !== 'open' && <Badge variant="secondary" className="font-normal">{q.status === 'answered' ? 'Answered' : 'Closed'}</Badge>}</ItemTitle>
              <ItemDescription className="line-clamp-none whitespace-pre-line">{q.body}</ItemDescription>
              <p className="text-xs text-muted-foreground">{[q.email, q.phone, q.order_number && `order ${q.order_number}`, ago(q.created_at)].filter(Boolean).join(', ')}</p>
              {q.reply && <p className="mt-1 border-s-2 ps-3 text-sm whitespace-pre-line">{q.reply}<span className="block text-xs text-muted-foreground">{q.replied_by_name}{q.replied_at ? `, ${ago(q.replied_at)}` : ''}</span></p>}
            </ItemContent>
            <ItemActions>
              {q.status === 'open' && <Button size="sm" onClick={() => setOpen(q)}>Reply</Button>}
              {q.status !== 'open' && <Button size="sm" variant="ghost" onClick={() => post(`/api/event-questions/${q.id}/reply`, { status: 'open' }).then(load).catch(fail)}>Reopen</Button>}
              {q.status === 'open' && <Button size="sm" variant="ghost" onClick={() => post(`/api/event-questions/${q.id}/reply`, { status: 'closed' }).then(load).catch(fail)}>Close</Button>}
            </ItemActions>
          </Item>
        ))}</ItemGroup>
      )}
      {open && <ReplyDialog q={open} admin={admin} onClose={() => setOpen(null)} onDone={r => { setOpen(null); load(); if (r) { ok('Cancelled. Record the refund from the Orders tab if one is due.'); onRefund(); } }} />}
    </div>
  );
}

function ReplyDialog({ q, admin, onClose, onDone }: { q: Question; admin: boolean; onClose: () => void; onDone: (refund: boolean) => void }) {
  const [reply, setReply] = useState('');
  const [accept, setAccept] = useState(false);
  const go = () => post(`/api/event-questions/${q.id}/reply`, { reply, accept }).then(r => { ok(r.mailed ? 'Reply sent' : 'Reply saved. Email is not set up, so it was not emailed.'); onDone(!!r.refund); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={`Reply to ${q.name}`} description={q.email ? `Sent to ${q.email}.` : 'This person left no email address; the reply is kept here.'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={!reply.trim()}>Send reply</Button></>}>
      <FieldGroup>
        <p className="rounded-md bg-muted p-3 text-sm whitespace-pre-line">{q.body}</p>
        <Field><FieldLabel htmlFor="rp-t">Reply</FieldLabel><Textarea id="rp-t" rows={5} autoFocus maxLength={4000} value={reply} onChange={e => setReply(e.target.value)} /></Field>
        {q.kind === 'cancellation' && admin && q.order_status !== 'cancelled' && <Field orientation="horizontal"><Switch id="rp-a" checked={accept} onCheckedChange={setAccept} />
          <FieldContent><FieldLabel htmlFor="rp-a">Cancel order {q.order_number}</FieldLabel><FieldDescription>{q.order_total ? `Paid ${money(q.order_total)}. Record the refund from the Orders tab.` : 'Free order.'}</FieldDescription></FieldContent></Field>}
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- access

type Invite = { email: string; name: string; source: string; status: string; note: string; at: number; registered: number | null };

export function EventAccess({ event, admin }: { event: { id: string; visibility?: string; status: string }; admin: boolean }) {
  const { list, err, load } = useList<Invite>(`/api/events/${event.id}/invites`, 'invites');
  const [inviting, setInviting] = useState(false);
  if (err) return <LoadError message={err} retry={load} />;
  if (!list) return <Loading />;
  const decide = (email: string, status: string) => patch(`/api/events/${event.id}/invites`, { email, status }).then(() => { ok(status === 'invited' ? 'Approved' : 'Declined'); load(); }).catch(fail);
  const remove = (email: string) => del(`/api/events/${event.id}/invites?email=${encodeURIComponent(email)}`).then(load).catch(fail);
  return (
    <div className="flex flex-col gap-3">
      {(event.visibility === 'public' || event.visibility === 'password' || !event.visibility) && <Alert><ShieldCheck /><AlertTitle>{event.visibility === 'password' ? 'This event opens with its password' : 'This event is public'}</AlertTitle>
        <AlertDescription>{event.visibility === 'password' ? 'Anyone with the event password can register. Invited people also get in without it.' : 'Anyone with the link can register.'} Choose an invite-only level under Details to admit invited people only.</AlertDescription></Alert>}
      {!list.length ? <Nothing icon={ShieldCheck} title="No invitations" text="Invite people by email. Visitors who are not invited can ask for access." /> : (
        <div className="overflow-hidden rounded-lg border"><Table>
          <TableHeader className="bg-muted/50"><TableRow><TableHead className="ps-4">Person</TableHead><TableHead>Status</TableHead><TableHead className="hidden md:table-cell">Note</TableHead><TableHead className="w-10 pe-4"><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
          <TableBody>{list.map(i => (
            <TableRow key={i.email}>
              <TableCell className="ps-4"><span className="font-medium">{i.name || i.email}</span>{i.name && <span className="block text-xs text-muted-foreground">{i.email}</span>}</TableCell>
              <TableCell>{pill(i.registered ? 'completed' : i.status, i.registered ? 'Registered' : i.status === 'requested' ? 'Asked for access' : i.status === 'invited' ? 'Invited' : 'Declined')}</TableCell>
              <TableCell className="hidden text-muted-foreground md:table-cell">{i.note}</TableCell>
              <TableCell className="pe-4 text-end">{admin && (i.status === 'requested'
                ? <div className="flex justify-end gap-1"><Button size="sm" onClick={() => decide(i.email, 'invited')}>Approve</Button><Button size="sm" variant="outline" onClick={() => decide(i.email, 'declined')}>Decline</Button></div>
                : <Button size="sm" variant="ghost" onClick={() => remove(i.email)}>Remove</Button>)}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table></div>
      )}
      {admin && <Button variant="outline" className="self-start" onClick={() => setInviting(true)}><Plus /> Invite people</Button>}
      {inviting && <InviteDialog event={event} onClose={() => setInviting(false)} onDone={() => { setInviting(false); load(); }} />}
    </div>
  );
}

function InviteDialog({ event, onClose, onDone }: { event: { id: string; status: string; mail?: boolean }; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState('');
  const [notify, setNotify] = useState(true);
  const go = () => post(`/api/events/${event.id}/invites`, { text, notify: notify && !!event.mail }).then(r => { ok(`${plural(r.invited, 'person', 'people')} invited${r.mailed ? `, ${r.mailed} emailed` : ''}`); onDone(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title="Invite people" description="One per line: email, then the name if you have it. Invited people register by signing in with that address."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={!text.trim()}>Invite</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="iv-t">People</FieldLabel><Textarea id="iv-t" rows={8} placeholder={'asha@example.com, Asha Rao\nravi@example.com'} value={text} onChange={e => setText(e.target.value)} /></Field>
        {event.status === 'published' && <MailSwitch id="iv-n" label="Email the invitation (first 500)" checked={notify} onChange={setNotify} mail={event.mail} />}
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- activity

export function EventActivity({ id }: { id: string }) {
  const { list, err, load } = useList<{ id: number; action: string; detail: string; at: number; user_name: string | null }>(`/api/events/${id}/activity`, 'activity');
  if (err) return <LoadError message={err} retry={load} />;
  if (!list) return <Loading />;
  if (!list.length) return <Nothing icon={ReceiptIcon} title="No activity yet" text="Changes, orders and decisions on this event are listed here." />;
  return (
    <ol className="flex max-w-3xl flex-col">{list.map(a => (
      <li key={a.id} className="grid grid-cols-[7rem_1fr] gap-3 border-b py-2 text-sm last:border-0">
        <span className="text-muted-foreground tabular-nums" title={new Date(a.at).toLocaleString()}>{ago(a.at)}</span>
        <span><span className="font-medium">{a.action}</span>{a.detail && <span className="text-muted-foreground">: {a.detail}</span>}<span className="block text-xs text-muted-foreground">{a.user_name ?? 'Visitor or system'}</span></span>
      </li>
    ))}</ol>
  );
}
