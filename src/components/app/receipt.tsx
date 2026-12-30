import { useEffect, useState } from 'react';
import { Receipt as ReceiptIcon } from 'lucide-react';
import { api } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { LoadError } from '@/components/app/states';

export const ORDER: Record<string, string> = {
  pending: 'Awaiting payment', offline: 'Offline payment pending', awaiting_approval: 'Awaiting approval', completed: 'Completed', incomplete: 'Incomplete', cancelled: 'Cancelled',
};
const REG: Record<string, string> = { pending: 'Awaiting payment', awaiting_approval: 'Awaiting approval', confirmed: 'Confirmed', cancelled: 'Cancelled', checked_in: 'Checked in' };
export type Order = {
  id: string; number: string; buyer_name: string; buyer_email: string; buyer_phone: string; organization: string; status: string; method: string; subtotal: number; discount: number; total: number;
  discount_code: string | null; payment_id: string | null; offline_ref: string; gstin: string; gst_company: string; gst_address: string; gst_state: string; gst_pin: string; utm_source: string;
  payment_ref?: string; refund_amount: number; refund_status: string; refund_note: string; created_at: number; completed_at: number | null; tickets: number; ticket_names: string;
};
export const pill = (s: string, label: string) => <Badge variant={s === 'completed' || s === 'checked_in' ? 'secondary' : 'outline'} className={s === 'cancelled' || s === 'incomplete' ? 'font-normal text-muted-foreground' : 'font-normal'}>{label}</Badge>;
const Loading = () => <div className="flex flex-col gap-2">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>;

type ReceiptData = {
  order: Order; event: { id: string; title: string; starts_at: string | null; timezone: string; venue: string; gst_number: string; pan: string }; offline_instructions: string;
  tickets: { id: string; name: string; email: string; status: string; amount: number; code: string; seat: string; bib: string; ticket: string }[]; seller: { name?: string } | null;
};
/** The order receipt: buyer, tickets with their codes, amounts and tax details. Prints cleanly from the browser. */
/** An order's receipt; `inline` drops the event line, status and number when it sits under a header that already shows them. */
export function Receipt({ url, inline }: { url: string; inline?: boolean }) {
  const [r, setR] = useState<ReceiptData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<ReceiptData>(url).then(setR).catch(e => setErr(e.message)); }, [url]);
  if (err) return <LoadError message={err} />;
  if (!r) return <Loading />;
  const o = r.order;
  return (
    <div className="flex flex-col gap-4 text-sm">
      {!inline && <div className="flex flex-wrap items-start justify-between gap-2">
        <div><p className="font-medium">{r.event.title}</p><p className="text-muted-foreground">{r.event.starts_at ? `${dateTime(r.event.starts_at)} ${r.event.timezone}` : 'Date to be announced'}{r.event.venue ? `, ${r.event.venue}` : ''}</p></div>
        {pill(o.status, ORDER[o.status] ?? o.status)}
      </div>}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        {!inline && <><dt className="text-muted-foreground">Order</dt><dd className="tabular-nums">{o.number}</dd></>}
        <dt className="text-muted-foreground">Placed</dt><dd>{dateTime(new Date(o.created_at).toISOString())}</dd>
        <dt className="text-muted-foreground">Buyer</dt><dd>{o.buyer_name}<br /><span className="text-muted-foreground">{o.buyer_email}</span></dd>
        <dt className="text-muted-foreground">Payment</dt><dd>{o.method === 'free' ? (o.payment_ref === 'complimentary' ? 'Complimentary' : 'Free') : o.method === 'offline' ? `Offline${o.offline_ref ? `, reference ${o.offline_ref}` : ''}` : `Online${o.payment_id ? `, ${o.payment_id}` : ''}`}</dd>
        {o.gstin && <><dt className="text-muted-foreground">Billed to</dt><dd>{o.gst_company}, GSTIN {o.gstin}<br /><span className="text-muted-foreground">{o.gst_address}, {o.gst_state} {o.gst_pin}</span></dd></>}
        {(r.event.gst_number || r.event.pan) && <><dt className="text-muted-foreground">Organiser tax details</dt><dd>{[r.event.gst_number && `GSTIN ${r.event.gst_number}`, r.event.pan && `PAN ${r.event.pan}`].filter(Boolean).join(', ')}</dd></>}
      </dl>
      {r.offline_instructions && <Alert><AlertTitle>How to pay</AlertTitle><AlertDescription className="whitespace-pre-line">{r.offline_instructions}</AlertDescription></Alert>}
      <div className="overflow-hidden rounded-lg border"><Table>
        <TableHeader className="bg-muted/50"><TableRow><TableHead className="ps-3">Attendee</TableHead><TableHead>Ticket</TableHead><TableHead>Code</TableHead><TableHead className="pe-3 text-end">Amount</TableHead></TableRow></TableHeader>
        <TableBody>{r.tickets.map(t => (
          <TableRow key={t.id}><TableCell className="ps-3">{t.name}<br /><span className="text-xs text-muted-foreground">{t.email}</span></TableCell>
            <TableCell>{t.ticket}{t.seat && <span className="block text-xs text-muted-foreground">Seat {t.seat}</span>}{t.bib && <span className="block text-xs text-muted-foreground">Bib {t.bib}</span>}</TableCell>
            <TableCell className="font-mono text-xs">{t.code || REG[t.status]}</TableCell><TableCell className="pe-3 text-end tabular-nums">{t.amount ? money(t.amount) : 'Free'}</TableCell></TableRow>
        ))}</TableBody>
        <TableFooter>
          {o.discount > 0 && <TableRow><TableCell colSpan={3} className="ps-3">Discount{o.discount_code ? ` (${o.discount_code})` : ''}</TableCell><TableCell className="pe-3 text-end tabular-nums">-{money(o.discount)}</TableCell></TableRow>}
          <TableRow><TableCell colSpan={3} className="ps-3 font-medium">Total</TableCell><TableCell className="pe-3 text-end font-medium tabular-nums">{money(o.total)}</TableCell></TableRow>
          {o.refund_amount > 0 && <TableRow><TableCell colSpan={3} className="ps-3">Refund {o.refund_status === 'processed' ? 'processed' : 'requested'}</TableCell><TableCell className="pe-3 text-end tabular-nums">{money(o.refund_amount)}</TableCell></TableRow>}
        </TableFooter>
      </Table></div>
      <Button variant="outline" className="self-start print:hidden" onClick={() => print()}><ReceiptIcon /> Print receipt</Button>
    </div>
  );
}

