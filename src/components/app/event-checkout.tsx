import { useEffect, useMemo, useState } from 'react';
import { Flag, Lock, MapPin, MessageSquare, Minus, Plus, Ticket } from 'lucide-react';
import { api, ApiError, post } from '@/lib/api';
import { fail, ok, type Me } from '@/lib/app';
import { money, plural } from '@/lib/format';
import { useDebounced } from '@/hooks/use-debounced';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { ORDER, pill, Receipt } from '@/components/app/receipt';
import type { Question } from '@/components/app/form-fill';

// The public side of event commerce (feature repository: events.participant, events.public-site, events.support, events.access):
// choosing tickets, attendee details and questions, discounts, GST billing, online or offline payment, the buyer's own
// orders with cancellation requests, invitation-only access, asking the organiser and reporting a problem.

export type PublicTicket = { id: string; name: string; price: number; left: number | null; kind: string; category: string; description: string; state: string; sale_starts: string | null; sale_ends: string | null };
export type CheckoutEvent = {
  id: string; title: string; open: boolean; payments: boolean; approval: boolean; event_type: string; access: string; offline_payment: boolean; offline_instructions: string;
  tickets: PublicTicket[]; questions: Question[]; max_per_order: number; has_codes: boolean; sold_out: boolean; ended: boolean; venue: string; mode: string;
};
type MyOrder = { id: string; number: string; status: string; total: number; event_id: string; tickets: number; refund_status: string };
type Person = { name: string; email: string; phone: string; organization: string; answers: Record<string, unknown> };
const STATE: Record<string, string> = { paused: 'Sale paused', upcoming: 'Sale not started', closed: 'Sale closed', sold_out: 'Sold out' };
const ISSUE: Record<string, string> = { content: 'Wrong or misleading content', payment: 'Payment problem', access: 'Cannot register', abuse: 'Spam or abuse', other: 'Something else' };
const when = (s: string) => s.replace('T', ' ');

/** One answer box per attendee question, in the shapes the server's cleanAnswers expects. */
function Answer({ q, value, onChange, id }: { q: Question; value: unknown; onChange: (v: unknown) => void; id: string }) {
  if (q.type === 'section') return <p className="text-sm font-medium">{q.label}</p>;
  const label = <FieldLabel htmlFor={id}>{q.label}{!q.required && <span className="ms-1 font-normal text-muted-foreground">Optional</span>}</FieldLabel>;
  const help = q.help ? <FieldDescription>{q.help}</FieldDescription> : null;
  const choose = (opts: string[]) => (
    <Select value={value == null ? '' : String(value)} onValueChange={onChange}><SelectTrigger id={id} className="w-full"><SelectValue placeholder="Choose" /></SelectTrigger>
      <SelectContent>{opts.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent></Select>
  );
  if (q.type === 'multi') {
    const cur = Array.isArray(value) ? value as string[] : [];
    return <FieldSet><FieldLegend variant="label">{q.label}</FieldLegend>{help}{(q.options ?? []).map((o, i) => (
      <Field key={o} orientation="horizontal"><Checkbox id={`${id}-${i}`} checked={cur.includes(o)} onCheckedChange={c => onChange(c ? [...cur, o] : cur.filter(x => x !== o))} /><FieldLabel htmlFor={`${id}-${i}`} className="font-normal">{o}</FieldLabel></Field>
    ))}</FieldSet>;
  }
  const input = q.type === 'long' ? <Textarea id={id} rows={3} maxLength={10000} value={String(value ?? '')} onChange={e => onChange(e.target.value)} />
    : q.type === 'single' || q.type === 'dropdown' ? choose(q.options ?? [])
    : q.type === 'yesno' ? choose(['Yes', 'No'])
    : q.type === 'rating' ? choose(['1', '2', '3', '4', '5'])
    : <Input id={id} type={({ email: 'email', phone: 'tel', url: 'url', number: 'number', score: 'number', date: 'date' } as Record<string, string>)[q.type] ?? 'text'} maxLength={1000} value={String(value ?? '')} onChange={e => onChange(e.target.value)} />;
  return <Field>{label}{input}{help}</Field>;
}

export function EventCheckout({ e, me, onOrdered }: { e: CheckoutEvent; me: Me | null; onOrdered: () => void }) {
  const [qty, setQty] = useState<Record<string, number>>(() => {
    const first = e.tickets.find(t => t.state === 'live' && (t.price === 0 || e.payments || e.offline_payment) && t.kind === 'standard');
    return first && e.tickets.filter(t => t.state === 'live').length === 1 ? { [first.id]: 1 } : {};
  });
  const [gift, setGift] = useState<Record<string, string>>({});
  const [people, setPeople] = useState<Person[]>([]);
  const [buyer, setBuyer] = useState({ phone: '', organization: '' });
  const [code, setCode] = useState('');
  const [applied, setApplied] = useState('');
  const [gst, setGst] = useState<{ on: boolean; gstin: string; company: string; address: string; state: string; pin: string }>({ on: false, gstin: '', company: '', address: '', state: '', pin: '' });
  const [method, setMethod] = useState<'online' | 'offline'>(e.payments ? 'online' : 'offline');
  const [quote, setQuote] = useState<{ subtotal: number; discount: number; total: number; discount_label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [guests, setGuests] = useState<{ id: string; first_name: string; last_name: string; email: string; phone: string; organization: string }[]>([]);
  useEffect(() => { if (me) api('/api/me/guests').then(r => setGuests(r.rows)).catch(() => {}); }, [me?.id]);
  const lines = e.tickets.filter(t => (qty[t.id] ?? 0) > 0).map(t => ({ ticket_type_id: t.id, qty: qty[t.id]!, amount: t.kind === 'donation' ? Number(gift[t.id] || 0) : undefined }));
  const count = lines.reduce((a, l) => a + l.qty, 0);
  const key = useDebounced(JSON.stringify([lines, applied]), 300);
  useEffect(() => {
    if (!count) { setQuote(null); return; }
    // Signed out: the price comes from the listed prices (codes apply after sign-in), so the page never calls a signed-in route.
    if (!me) { const subtotal = lines.reduce((a, l) => a + (l.amount != null ? Math.round(l.amount * 100) : e.tickets.find(t => t.id === l.ticket_type_id)?.price ?? 0) * l.qty, 0);
      setQuote({ subtotal, discount: 0, total: subtotal, discount_label: '' }); return; }
    post(`/api/portal/events/${e.id}/quote`, { lines, code: applied }).then(setQuote).catch(err => { setQuote(null); if (applied) { setApplied(''); fail(err); } });
  }, [key]);
  useEffect(() => { // one attendee block per ticket; the first is the buyer unless changed
    setPeople(p => Array.from({ length: count }, (_, i) => p[i] ?? { name: i === 0 ? me?.name ?? '' : '', email: i === 0 ? me?.email ?? '' : '', phone: '', organization: '', answers: {} }));
  }, [count]);
  const groups = useMemo(() => {
    const m = new Map<string, PublicTicket[]>();
    for (const t of e.tickets) m.set(t.category, [...(m.get(t.category) ?? []), t]);
    return [...m.entries()];
  }, [e.tickets]);
  const paid = (quote?.total ?? 0) > 0;
  const max = e.max_per_order;
  const step = (t: PublicTicket, d: number) => setQty({ ...qty, [t.id]: Math.max(0, Math.min((qty[t.id] ?? 0) + d, t.left ?? 99, max - count + (qty[t.id] ?? 0))) });
  const setP = (i: number, p: Partial<Person>) => setPeople(people.map((x, j) => j === i ? { ...x, ...p } : x));
  const utm = (() => { const u = new URLSearchParams(location.search); return { source: u.get('utm_source') ?? '', medium: u.get('utm_medium') ?? '', campaign: u.get('utm_campaign') ?? '' }; })();
  // An affiliate's code arrives as ?ref= on the event link; it is kept for this tab so the sale is credited after sign-in.
  const ref = (() => { const r = new URLSearchParams(location.search).get('ref'); if (r) sessionStorage.setItem(`ref:${e.id}`, r); return r ?? sessionStorage.getItem(`ref:${e.id}`) ?? ''; })();

  const submit = async (x: React.FormEvent) => {
    x.preventDefault(); setBusy(true);
    try {
      const r = await post(`/api/portal/events/${e.id}/order`, {
        lines, code: applied, method: paid ? method : 'free', buyer, utm, ref, gst: gst.on ? gst : undefined,
        attendees: people.map(p => ({ ...p, answers: Object.fromEntries(Object.entries(p.answers).map(([k, v]) => [k, v === 'Yes' ? true : v === 'No' ? false : v])) })),
      });
      if (r.pay_url) { location.assign(r.pay_url); return; }
      ok(r.order.status === 'awaiting_approval' ? 'Sent to the organisers for approval' : r.order.status === 'offline' ? 'Order placed. Pay as instructed to receive your tickets.' : 'You are registered. Your tickets are below.');
      setQty({}); setApplied(''); setCode(''); onOrdered();
    } catch (err) { fail(err); }
    setBusy(false);
  };

  if (!me) return (
    <Card><CardHeader><CardTitle>Register</CardTitle><CardDescription>Sign in first, so your tickets are saved to your account.</CardDescription></CardHeader>
      <CardFooter><Button asChild><a href={`/login?next=/e/${e.id}`}>Sign in to register</a></Button></CardFooter></Card>
  );
  return (
    <Card>
      <CardHeader><CardTitle>{e.event_type === 'rsvp' ? 'RSVP' : 'Tickets'}</CardTitle>
        <CardDescription>As {me.name} ({me.email}). {e.approval ? 'The organisers approve each registration. ' : ''}{max > 1 ? `Up to ${plural(max, 'ticket')} in one order.` : ''}</CardDescription></CardHeader>
      <CardContent>
        <form id="checkout" onSubmit={submit}>
          <FieldGroup>
            {groups.map(([cat, list]) => (
              <FieldSet key={cat || 'all'}>
                {cat && <FieldLegend variant="label">{cat}</FieldLegend>}
                <div className="flex flex-col divide-y rounded-lg border">{list.map(t => {
                  const off = t.state !== 'live' || (t.price > 0 && t.kind === 'standard' && !e.payments && !e.offline_payment);
                  const n = qty[t.id] ?? 0;
                  return (
                    <div key={t.id} className={`flex flex-wrap items-center gap-3 p-3 ${off ? 'opacity-60' : ''}`}>
                      <div className="min-w-0 flex-1"><p className="font-medium">{t.name}</p>
                        {t.description && <p className="text-sm text-muted-foreground">{t.description}</p>}
                        <p className="text-xs text-muted-foreground">{STATE[t.state] ? `${STATE[t.state]}${t.state === 'upcoming' && t.sale_starts ? `, opens ${when(t.sale_starts)}` : ''}`
                          : [t.left != null && t.left <= 20 && `${t.left} left`, t.sale_ends && `sale ends ${when(t.sale_ends)}`, t.price > 0 && t.kind === 'standard' && !e.payments && !e.offline_payment && 'Online payment opens soon'].filter(Boolean).join(', ')}</p></div>
                      <span className="tabular-nums">{t.kind === 'donation' ? `From ${money(Math.max(100, t.price))}` : t.price ? money(t.price) : 'Free'}</span>
                      {max === 1
                        ? <Checkbox aria-label={`Choose ${t.name}`} disabled={off} checked={n > 0} onCheckedChange={c => setQty(c ? { [t.id]: 1 } : {})} />
                        : <div className="flex items-center gap-1" role="group" aria-label={`${t.name} quantity`}>
                          <Button type="button" size="icon" variant="outline" className="size-8" disabled={off || !n} onClick={() => step(t, -1)} aria-label="One fewer"><Minus /></Button>
                          <span className="w-6 text-center tabular-nums" aria-live="polite">{n}</span>
                          <Button type="button" size="icon" variant="outline" className="size-8" disabled={off || count >= max || (t.left != null && n >= t.left)} onClick={() => step(t, 1)} aria-label="One more"><Plus /></Button>
                        </div>}
                      {t.kind === 'donation' && n > 0 && <Field className="basis-full"><FieldLabel htmlFor={`gift-${t.id}`}>Amount for each (₹)</FieldLabel>
                        <Input id={`gift-${t.id}`} type="number" min={Math.max(1, t.price / 100)} step={1} value={gift[t.id] ?? ''} onChange={x => setGift({ ...gift, [t.id]: x.target.value })} /></Field>}
                    </div>
                  );
                })}</div>
              </FieldSet>
            ))}
            {count > 0 && <>
              {people.map((p, i) => (
                <FieldSet key={i}>
                  <div className="flex items-center justify-between gap-2">
                    <FieldLegend variant="label">{count === 1 ? 'Attendee' : `Attendee ${i + 1}`}</FieldLegend>
                    {guests.length > 0 && (
                      <Select value="" onValueChange={id => { const g = guests.find(x => x.id === id); if (g) setP(i, { name: `${g.first_name} ${g.last_name}`, email: g.email, phone: g.phone, organization: g.organization }); }}>
                        <SelectTrigger size="sm" className="w-48" aria-label={`Fill attendee ${i + 1} from saved guests`}><SelectValue placeholder="Saved guests" /></SelectTrigger>
                        <SelectContent>{guests.map(g => <SelectItem key={g.id} value={g.id}>{g.first_name} {g.last_name}</SelectItem>)}</SelectContent>
                      </Select>
                    )}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field><FieldLabel htmlFor={`p${i}-n`}>Name</FieldLabel><Input id={`p${i}-n`} required maxLength={120} value={p.name} onChange={x => setP(i, { name: x.target.value })} /></Field>
                    <Field><FieldLabel htmlFor={`p${i}-e`}>Email</FieldLabel><Input id={`p${i}-e`} required type="email" maxLength={200} value={p.email} onChange={x => setP(i, { email: x.target.value })} /></Field>
                    <Field><FieldLabel htmlFor={`p${i}-p`}>Phone</FieldLabel><Input id={`p${i}-p`} type="tel" maxLength={30} value={p.phone} onChange={x => { setP(i, { phone: x.target.value }); if (!i) setBuyer({ ...buyer, phone: x.target.value }); }} /></Field>
                    <Field><FieldLabel htmlFor={`p${i}-o`}>Organisation</FieldLabel><Input id={`p${i}-o`} maxLength={200} value={p.organization} onChange={x => { setP(i, { organization: x.target.value }); if (!i) setBuyer({ ...buyer, organization: x.target.value }); }} /></Field>
                  </div>
                  {e.questions.map(q => <Answer key={q.id} id={`p${i}-${q.id}`} q={q} value={p.answers[q.id]} onChange={v => setP(i, { answers: { ...p.answers, [q.id]: v } })} />)}
                </FieldSet>
              ))}
              {e.has_codes && <Field><FieldLabel htmlFor="dc">Discount code</FieldLabel>
                <div className="flex gap-2"><Input id="dc" maxLength={40} className="uppercase" value={code} onChange={x => setCode(x.target.value.toUpperCase())} />
                  <Button type="button" variant="outline" disabled={!code.trim()} onClick={() => setApplied(code.trim())}>Apply</Button></div>
                {applied && quote?.discount_label && <FieldDescription>{quote.discount_label} applied.</FieldDescription>}</Field>}
              {paid && <>
                <Field orientation="horizontal"><Switch id="gst-on" checked={gst.on} onCheckedChange={on => setGst({ ...gst, on })} />
                  <FieldContent><FieldLabel htmlFor="gst-on">Bill to a company with a GST number</FieldLabel><FieldDescription>Printed on your receipt.</FieldDescription></FieldContent></Field>
                {gst.on && <div className="grid gap-4 sm:grid-cols-2">
                  {([['gstin', 'GST number', 15], ['company', 'Company name', 200], ['address', 'Address', 300], ['state', 'State', 60], ['pin', 'PIN code', 6]] as const).map(([k, l, m]) => (
                    <Field key={k} className={k === 'address' ? 'sm:col-span-2' : ''}><FieldLabel htmlFor={`gst-${k}`}>{l}</FieldLabel>
                      <Input id={`gst-${k}`} required maxLength={m} value={gst[k]} onChange={x => setGst({ ...gst, [k]: k === 'gstin' ? x.target.value.toUpperCase() : x.target.value })} /></Field>
                  ))}
                </div>}
                {e.payments && e.offline_payment && <FieldSet><FieldLegend variant="label">Payment</FieldLegend>
                  <RadioGroup value={method} onValueChange={m => setMethod(m as 'online' | 'offline')}>
                    <Field orientation="horizontal"><RadioGroupItem id="pm-on" value="online" /><FieldLabel htmlFor="pm-on" className="font-normal">Pay online now</FieldLabel></Field>
                    <Field orientation="horizontal"><RadioGroupItem id="pm-off" value="offline" /><FieldLabel htmlFor="pm-off" className="font-normal">Pay offline (cheque or bank transfer)</FieldLabel></Field>
                  </RadioGroup></FieldSet>}
                {method === 'offline' && e.offline_instructions && <Alert><AlertTitle>How to pay</AlertTitle><AlertDescription className="whitespace-pre-line">{e.offline_instructions}</AlertDescription></Alert>}
              </>}
              {quote && quote.subtotal > 0 && <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Subtotal</dt><dd className="text-end tabular-nums">{money(quote.subtotal)}</dd>
                {quote.discount > 0 && <><dt className="text-muted-foreground">{quote.discount_label || 'Discount'}</dt><dd className="text-end tabular-nums">-{money(quote.discount)}</dd></>}
                <dt className="font-medium">Total</dt><dd className="text-end font-medium tabular-nums">{money(quote.total)}</dd>
              </dl>}
            </>}
          </FieldGroup>
        </form>
      </CardContent>
      <CardFooter><Button type="submit" form="checkout" disabled={busy || !count}>
        {busy ? 'Please wait' : !paid ? (e.event_type === 'rsvp' ? 'Confirm RSVP' : `Register${count > 1 ? ` ${count} people` : ''}`) : method === 'offline' ? `Place order for ${money(quote!.total)}` : `Pay ${money(quote!.total)}`}
      </Button></CardFooter>
    </Card>
  );
}

/** The signed-in buyer's orders for this event, each with its receipt and a way to ask for cancellation. */
export function MyEventOrders({ eventId, me, version }: { eventId: string; me: Me | null; version: number }) {
  const [orders, setOrders] = useState<MyOrder[]>([]);
  const [open, setOpen] = useState<MyOrder | null>(null);
  const [cancel, setCancel] = useState<MyOrder | null>(null);
  useEffect(() => { if (me) api<{ orders: MyOrder[] }>('/api/portal/orders').then(r => setOrders(r.orders.filter(o => o.event_id === eventId && o.status !== 'incomplete'))).catch(() => {}); }, [me, eventId, version]);
  if (!orders.length) return null;
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><Ticket className="size-4" /> Your {plural(orders.length, 'order')}</CardTitle>
        <CardDescription>Show the ticket code at the entrance.</CardDescription></CardHeader>
      <CardContent className="flex flex-col gap-4">{orders.map((o, i) => (
        <div key={o.id} className="flex flex-col gap-3">
          {i > 0 && <Separator />}
          <div className="flex flex-wrap items-center gap-2"><span className="font-medium tabular-nums">Order {o.number}</span>{pill(o.status, ORDER[o.status] ?? o.status)}
            {o.refund_status && <Badge variant="outline" className="font-normal">Refund {o.refund_status}</Badge>}
            <div className="ms-auto flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setOpen(o)}>Receipt</Button>
              {o.status !== 'cancelled' && <Button variant="ghost" size="sm" onClick={() => setCancel(o)}>Request cancellation</Button>}
            </div></div>
          {i === 0 && o.status !== 'cancelled' && <Receipt url={`/api/portal/orders/${o.id}`} inline />}
        </div>
      ))}</CardContent>
      {open && <ResponsiveDialog open onOpenChange={() => setOpen(null)} title={`Order ${open.number}`} className="sm:max-w-xl"><Receipt url={`/api/portal/orders/${open.id}`} /></ResponsiveDialog>}
      {cancel && <CancelRequest o={cancel} onClose={() => setCancel(null)} />}
    </Card>
  );
}

function CancelRequest({ o, onClose }: { o: MyOrder; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const go = () => post(`/api/portal/orders/${o.id}/cancel-request`, { reason }).then(() => { ok('Your request is with the organisers. They reply by email.'); onClose(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={`Cancel order ${o.number}?`} description={o.total ? 'The organisers decide on refunds under their own policy.' : 'The organisers will cancel your tickets.'}
      footer={<><Button variant="outline" onClick={onClose}>Keep my order</Button><Button onClick={go} disabled={!reason.trim()}>Send request</Button></>}>
      <Field><FieldLabel htmlFor="cr-r">Why do you want to cancel?</FieldLabel><Textarea id="cr-r" rows={3} maxLength={2000} value={reason} onChange={x => setReason(x.target.value)} /></Field>
    </ResponsiveDialog>
  );
}

/** Private and password-walled events (S:16.4): until the visitor is admitted the page shows only the name and the way in. */
export function EventLocked({ e, me, onChanged }: { e: { id: string; title: string; need?: string; access: string }; me: Me | null; onChanged: () => void }) {
  const [pw, setPw] = useState(''), [busy, setBusy] = useState(false), [bad, setBad] = useState('');
  const unlock = (x: React.FormEvent) => {
    x.preventDefault(); setBusy(true); setBad('');
    post(`/api/public/event/${e.id}/unlock`, { password: pw }).then(() => { ok('Welcome'); onChanged(); }).catch(err => setBad(err.message)).finally(() => setBusy(false));
  };
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">{e.title}</h1>
      {e.need === 'password' ? (
        <Card><form onSubmit={unlock}>
          <CardHeader><CardTitle className="flex items-center gap-2"><Lock className="size-4" /> This event is private</CardTitle>
            <CardDescription>Enter the password the organisers shared with you to see the event and build your schedule.</CardDescription></CardHeader>
          <CardContent className="pt-4"><Field data-invalid={!!bad || undefined}><FieldLabel htmlFor="ev-pw">Event password</FieldLabel>
            <Input id="ev-pw" type="password" autoComplete="off" autoFocus maxLength={100} value={pw} aria-invalid={!!bad || undefined} onChange={x => { setPw(x.target.value); setBad(''); }} />
            {bad && <FieldError>{bad}</FieldError>}</Field></CardContent>
          <CardFooter className="pt-4"><Button type="submit" disabled={!pw || busy}>Open the event</Button></CardFooter>
        </form></Card>
      ) : e.need === 'signin' ? (
        <Card><CardHeader><CardTitle className="flex items-center gap-2"><Lock className="size-4" /> This event is private</CardTitle>
          <CardDescription>Invited guests sign in to see the event. Use the address the invitation went to.</CardDescription></CardHeader>
          <CardFooter><Button asChild><a href={`/login?next=/e/${e.id}`}>Sign in</a></Button></CardFooter></Card>
      ) : <AccessGate e={e as CheckoutEvent} me={me} onChanged={onChanged} />}
    </div>
  );
}

/** Invitation-only events: what a visitor who was not invited sees. */
export function AccessGate({ e, me, onChanged }: { e: CheckoutEvent; me: Me | null; onChanged: () => void }) {
  const [note, setNote] = useState('');
  const ask = () => post(`/api/portal/events/${e.id}/access`, { note }).then(() => { ok('Request sent to the organisers'); onChanged(); }).catch(fail);
  if (e.access === 'requested') return <Alert><AlertTitle>Access requested</AlertTitle><AlertDescription>The organisers will let you know. You can register here once they approve.</AlertDescription></Alert>;
  if (e.access === 'signin') return <Card><CardHeader><CardTitle>Sign in to register</CardTitle><CardDescription>You have the password. Sign in so your tickets and schedule are kept with your account.</CardDescription></CardHeader>
    <CardFooter><Button asChild><a href={`/login?next=/e/${e.id}`}>Sign in</a></Button></CardFooter></Card>;
  if (e.access === 'declined') return <Alert><AlertTitle>This event is by invitation</AlertTitle><AlertDescription>The organisers could not offer you a place this time.</AlertDescription></Alert>;
  return (
    <Card><CardHeader><CardTitle>This event is by invitation</CardTitle><CardDescription>{me ? `You are signed in as ${me.email}. If you were invited at another address, sign in with that one.` : 'If you were invited, sign in with the address the invitation went to.'}</CardDescription></CardHeader>
      {me && <CardContent><Field><FieldLabel htmlFor="ar-n">Why would you like to attend?</FieldLabel><Textarea id="ar-n" rows={2} maxLength={500} value={note} onChange={x => setNote(x.target.value)} /></Field></CardContent>}
      <CardFooter>{me ? <Button onClick={ask}>Request access</Button> : <Button asChild><a href={`/login?next=/e/${e.id}`}>Sign in</a></Button>}</CardFooter></Card>
  );
}

/** The map link for in-person venues, and the ask-the-organiser and report-a-problem forms (sharing is ShareMenu, beside them). */
export function EventActions({ e, me }: { e: { id: string; title: string; venue: string; mode: string }; me: Me | null }) {
  const [dialog, setDialog] = useState<'question' | 'issue' | null>(null);
  return (
    <div className="flex flex-wrap gap-2">
      {e.venue && e.mode !== 'online' && <Button variant="outline" size="sm" asChild><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.venue)}`} target="_blank" rel="noopener noreferrer"><MapPin /> Map</a></Button>}
      <Button variant="outline" size="sm" onClick={() => setDialog('question')}><MessageSquare /> Ask the organiser</Button>
      <Button variant="ghost" size="sm" onClick={() => setDialog('issue')}><Flag /> Report a problem</Button>
      {dialog && <AskDialog id={e.id} kind={dialog} me={me} onClose={() => setDialog(null)} />}
    </div>
  );
}

function AskDialog({ id, kind, me, onClose }: { id: string; kind: 'question' | 'issue'; me: Me | null; onClose: () => void }) {
  const [v, setV] = useState({ name: me?.name ?? '', email: me?.email ?? '', phone: '', body: '', issue_type: 'other', website: '' });
  const go = () => post(`/api/public/event/${id}/ask`, { ...v, kind }).then(() => { ok(kind === 'issue' ? 'Thank you. The organisers will look into it.' : 'Your question is with the organisers. They reply by email.'); onClose(); })
    .catch(e => fail((e as ApiError).status === 429 ? new Error('Too many requests. Wait a minute and try again.') : e));
  const f = (k: 'name' | 'email' | 'phone', label: string, type: string) => <Field><FieldLabel htmlFor={`ask-${k}`}>{label}</FieldLabel><Input id={`ask-${k}`} type={type} required={kind === 'question'} maxLength={200} value={v[k]} onChange={x => setV({ ...v, [k]: x.target.value })} /></Field>;
  return (
    <ResponsiveDialog open onOpenChange={onClose} title={kind === 'issue' ? 'Report a problem with this event' : 'Ask the organiser'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={!v.body.trim() || (kind === 'question' && (!v.name.trim() || !v.email.trim() || !v.phone.trim()))}>Send</Button></>}>
      <FieldGroup>
        {kind === 'issue' && <Field><FieldLabel htmlFor="ask-t">What is wrong?</FieldLabel>
          <Select value={v.issue_type} onValueChange={issue_type => setV({ ...v, issue_type })}><SelectTrigger id="ask-t" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(ISSUE).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>}
        <div className="grid gap-4 sm:grid-cols-2">{f('name', 'Name', 'text')}{f('email', 'Email', 'email')}</div>
        {kind === 'question' && f('phone', 'Phone', 'tel')}
        <Field><FieldLabel htmlFor="ask-b">{kind === 'issue' ? 'Details' : 'Your question'}</FieldLabel><Textarea id="ask-b" rows={4} maxLength={4000} value={v.body} onChange={x => setV({ ...v, body: x.target.value })} /></Field>
        <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden"><label htmlFor="ask-w">Leave this empty</label><input id="ask-w" tabIndex={-1} autoComplete="off" value={v.website} onChange={x => setV({ ...v, website: x.target.value })} /></div>
      </FieldGroup>
    </ResponsiveDialog>
  );
}
