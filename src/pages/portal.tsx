import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { api, ApiError, patch, post } from '@/lib/api';
import { refParam } from '@/lib/router';
import { fail, ok, type Me } from '@/lib/app';
import { ago, date, dateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { FormFill, type Question } from '@/components/app/form-fill';
import { PublicFrame } from '@/components/app/public-frame';
import { ORDER, pill } from '@/components/app/receipt';
import { SignIn } from '@/pages/login';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ConnectDialog, DocChecklist, FundingRequests, Milestones, Tickets } from '@/components/app/startups';
import { PortalLearning } from '@/components/app/portal-learning';
import { Noticeboard } from '@/components/app/notices';
import { PortalDealRoom, PortalDirectoryProfile } from '@/components/app/deal-room';
import { PortalCredits, PortalResources } from '@/components/app/portal-extras';
import { NewTicketDialog, StatusBadge, TICKET_KIND, TicketThread, type Ticket } from '@/components/app/tickets';
import { MEET_STATUS, MeetingDialog, REL_STATUS, Stars, WallDialog, type MentoringMeeting, type Relationship } from '@/pages/mentoring';

type Props = { page: 'portal' | 'apply'; me: Me | null; programKey?: string };
export default function Portal({ page, me, programKey }: Props) {
  return page === 'apply' ? <Apply programKey={programKey!} me={me} /> : <MyApplications me={me!} />;
}

// A program's public fields asked as questions, so applying looks and works like any other form.
type PField = { key: string; label: string; type: string; options?: { choices?: string[] }; required: number };
const Q_FOR: Record<string, string> = { text: 'short', longtext: 'long', select: 'dropdown', multiselect: 'multi', checkbox: 'yesno', email: 'email', url: 'url', number: 'number', date: 'date', phone: 'phone' };
const asQuestions = (fields: PField[]): Question[] => fields.filter(f => Q_FOR[f.type]).map(f => ({ id: f.key, type: Q_FOR[f.type]!, label: f.label, required: !!f.required, options: f.options?.choices }));

function Apply({ programKey, me }: { programKey: string; me: Me | null }) {
  const [p, setP] = useState<{ name: string; intro: string; open: boolean; fields: PField[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api(`/api/portal/program/${programKey}${refParam()}`).then(setP).catch(e => setError(e.message)); }, [programKey]);
  useEffect(() => { if (p) document.title = `Apply to ${p.name} - onenasscom`; }, [p]);
  const submit = async (data: Record<string, unknown>) => {
    setBusy(true);
    try { await post(`/api/portal/${programKey}/apply`, { data }); location.assign('/portal'); }
    catch (e) { if ((e as ApiError).status === 409) location.assign('/portal'); else { fail(e); setBusy(false); } }
  };
  let body;
  if (error) body = <Empty className="border"><EmptyHeader><EmptyTitle>Program not found</EmptyTitle><EmptyDescription>Check the link you were given.</EmptyDescription></EmptyHeader></Empty>;
  else if (!p) body = <><Skeleton className="h-8 w-2/3" /><Skeleton className="h-40 w-full" /></>;
  else body = <>
    <header className="space-y-2"><h1 className="text-2xl font-semibold tracking-tight">{p.name}</h1>{p.intro && <p className="whitespace-pre-line text-muted-foreground">{p.intro}</p>}</header>
    {!p.open ? <Alert><AlertTitle>Applications are closed</AlertTitle><AlertDescription>This program is not taking applications right now.</AlertDescription></Alert>
      : !me ? <section className="flex max-w-sm flex-col gap-3"><div><h2 className="text-lg font-semibold">Sign in to apply</h2><p className="text-muted-foreground">So you can follow your application after you submit it.</p></div><SignIn next={`/apply/${programKey}`} /></section>
      : me.role !== 'applicant' ? <Alert><AlertTitle>You are signed in as a nasscom team member</AlertTitle><AlertDescription>Open this link in a private window to see the form as an applicant does.</AlertDescription></Alert>
      : <Card><CardContent className="flex flex-col gap-4">
          <FormFill questions={asQuestions(p.fields)} onSubmit={submit} busy={busy} draftKey={`apply:${programKey}`} />
          <p className="text-xs text-muted-foreground">Signed in as {me.email}. You can apply once.</p>
        </CardContent></Card>}
  </>;
  return <PublicFrame me={me} narrow>{body}</PublicFrame>;
}

type Answer = { key: string; label: string; type: string; options?: { choices?: string[] }; value: unknown };
type App = {
  id: string; title: string; program: string; submitted: number; status: string; closed: boolean; steps: string[]; answers: Answer[];
  active: boolean; canEdit: boolean; editUntil: number | null; request: string | null; messages: { id: string; body: string; at: number; user_name: string | null }[];
};

/** The applicant's own view: each application, where it stands (public stage names only), and what they sent. */
function MyApplications({ me }: { me: Me }) {
  const [apps, setApps] = useState<App[] | null>(null);
  const [asking, setAsking] = useState<App | null>(null);
  const [editing, setEditing] = useState<App | null>(null);
  const load = () => api<{ applications: App[] }>('/api/portal/mine').then(r => setApps(r.applications)).catch(fail);
  useEffect(() => { load(); document.title = 'My applications - onenasscom'; }, []);
  return (
    <PublicFrame me={me} narrow>
      <Noticeboard endpoint="/api/portal/notices" />
      <MyOrders />
      <MyStartups />
      <MyClaims />
      <MyMentoring />
      <PortalDealRoom />
      <PortalDirectoryProfile />
      <PortalCredits />
      <PortalResources />
      <h1 className="text-2xl font-semibold tracking-tight">Your applications</h1>
      {!apps ? <Skeleton className="h-40 w-full" /> : !apps.length ? (
        <Empty className="border"><EmptyHeader><EmptyTitle>No applications yet</EmptyTitle><EmptyDescription>Use the link a program shared with you, or pick an open call.</EmptyDescription></EmptyHeader>
          <Button variant="outline" asChild><a href="/explore#calls">See open calls</a></Button></Empty>
      ) : apps.map(a => {
        const at = a.steps.indexOf(a.status);
        return (
          <Card key={a.id}>
            <CardHeader><CardTitle>{a.title}</CardTitle><CardDescription>{a.program}, submitted {date(a.submitted)}</CardDescription>
              <CardAction><Badge variant={a.closed ? 'outline' : 'secondary'} className="font-normal">{a.status}</Badge></CardAction></CardHeader>
            <CardContent className="flex flex-col gap-4">
              {!a.closed && a.steps.length > 1 && <ol className="flex flex-col gap-2 sm:flex-row sm:gap-0" aria-label="Progress">
                {a.steps.map((s, i) => (
                  <li key={s} aria-current={i === at ? 'step' : undefined} className="flex flex-1 items-center gap-2 text-sm">
                    <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums', i < at && 'border-foreground bg-foreground text-background', i === at && 'border-foreground font-semibold')}>
                      {i < at ? <Check className="size-3.5" /> : i + 1}</span>
                    <span className={cn(i > at && 'text-muted-foreground', i === at && 'font-medium')}>{s}</span>
                    {i < a.steps.length - 1 && <span className="mx-2 hidden h-px flex-1 bg-border sm:block" />}
                  </li>
                ))}
              </ol>}
              {a.messages.length > 0 && <section aria-label="Messages from the team" className="flex flex-col gap-2">
                <h3 className="text-sm font-medium">Messages from the team</h3>
                {a.messages.map(m => <div key={m.id} className="rounded-lg border p-3 text-sm"><p className="mb-1 text-xs text-muted-foreground">{m.user_name ?? 'nasscom'}, {ago(m.at)}</p><p className="whitespace-pre-line">{m.body}</p></div>)}
              </section>}
              {a.canEdit ? <Alert><AlertTitle>You can edit your answers until {dateTime(a.editUntil)}</AlertTitle>
                  <AlertDescription><Button size="sm" className="mt-2" onClick={() => setEditing(a)}>Edit answers</Button></AlertDescription></Alert>
                : a.active && (a.request === 'pending' ? <p className="text-sm text-muted-foreground">Your request to edit is with the team.</p>
                  : <Button variant="outline" size="sm" className="self-start" onClick={() => setAsking(a)}>Ask to edit my answers</Button>)}
              <Collapsible>
                <CollapsibleTrigger asChild><Button variant="link" className="h-auto p-0">What you submitted</Button></CollapsibleTrigger>
                <CollapsibleContent><dl className="mt-3 grid gap-3">{a.answers.map(x => (
                  <div key={x.label}><dt className="text-xs text-muted-foreground">{x.label}</dt>
                    <dd className="text-sm whitespace-pre-line">{x.value == null || x.value === '' ? <span className="text-muted-foreground">Not given</span> : Array.isArray(x.value) ? x.value.join(', ') : x.type === 'date' ? date(String(x.value)) : x.type === 'checkbox' ? (x.value ? 'Yes' : 'No') : String(x.value)}</dd></div>
                ))}</dl></CollapsibleContent>
              </Collapsible>
            </CardContent>
          </Card>
        );
      })}
      {asking && <AskEdit app={asking} onClose={() => setAsking(null)} onDone={() => { setAsking(null); load(); }} />}
      {editing && <EditAnswers app={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />}
      <PortalLearning />
      <MySupport />
    </PublicFrame>
  );
}

function AskEdit({ app, onClose, onDone }: { app: App; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(''), [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try { await post(`/api/portal/items/${app.id}/edit-request`, { reason }); ok('Request sent'); onDone(); } catch (e) { fail(e); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Ask to edit your answers" description={`The ${app.program} team decides, and you are notified either way.`} className="sm:max-w-md">
      <FieldGroup className="pb-4 sm:pb-0">
        <Field><FieldLabel htmlFor="ae-r">What would you like to change?</FieldLabel><Textarea id="ae-r" rows={3} maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={send}>Send request</Button></div>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

/** Editing submitted answers while the team allows it; the server keeps only the form's own fields. */
function EditAnswers({ app, onClose, onDone }: { app: App; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState<Record<string, unknown>>(() => Object.fromEntries(app.answers.map(a => [a.key, a.value])));
  const [busy, setBusy] = useState(false);
  const set = (k: string, x: unknown) => setV(o => ({ ...o, [k]: x }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await patch(`/api/portal/items/${app.id}`, { data: v }); ok('Answers saved'); onDone(); } catch (err) { fail(err); setBusy(false); }
  };
  const input = (a: Answer) => {
    const id = `ea-${a.key}`, val = v[a.key];
    if (a.type === 'longtext') return <Textarea id={id} rows={4} value={String(val ?? '')} onChange={e => set(a.key, e.target.value)} />;
    if (a.type === 'select') return <NativeSelect id={id} value={String(val ?? '')} onChange={e => set(a.key, e.target.value || null)} className="w-full">
      <NativeSelectOption value="">Not given</NativeSelectOption>{(a.options?.choices ?? []).map(c => <NativeSelectOption key={c} value={c}>{c}</NativeSelectOption>)}</NativeSelect>;
    if (a.type === 'multiselect') { const cur = Array.isArray(val) ? val as string[] : []; return <div className="flex flex-col gap-2">{(a.options?.choices ?? []).map(c => (
      <label key={c} className="flex items-center gap-2 text-sm"><Checkbox checked={cur.includes(c)} onCheckedChange={x => set(a.key, x ? [...cur, c] : cur.filter(y => y !== c))} />{c}</label>))}</div>; }
    if (a.type === 'checkbox') return <label className="flex items-center gap-2 text-sm"><Checkbox id={id} checked={!!val} onCheckedChange={x => set(a.key, !!x)} />Yes</label>;
    const type = ({ email: 'email', url: 'url', number: 'number', date: 'date', phone: 'tel' } as Record<string, string>)[a.type] ?? 'text';
    return <Input id={id} type={type} value={String(val ?? '')} onChange={e => set(a.key, e.target.value)} />;
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Edit your answers" description={`${app.program}. Open until ${dateTime(app.editUntil)}.`} className="sm:max-w-2xl">
      <form onSubmit={save} className="max-h-[70dvh] overflow-y-auto pb-4 sm:pb-0"><FieldGroup>
        {app.answers.map(a => <Field key={a.key}><FieldLabel htmlFor={`ea-${a.key}`}>{a.label}</FieldLabel>{input(a)}</Field>)}
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>Save answers</Button></div>
      </FieldGroup></form>
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- founders and mentors

type MyStartup = { id: string; title: string; status: string; scope_frozen: number; pipeline: string };
const STATUS_LABEL: Record<string, string> = { active: 'Active', graduated: 'Graduated', dropped: 'Dropped off', closed: 'Closed' };

/** The person's own grievances and help requests across the platform, and the form to raise one (SRS 10.2). */
/** Event orders across all events, newest first, each linking to its event page where the tickets and receipt are. */
function MyOrders() {
  const [rows, setRows] = useState<{ id: string; number: string; status: string; total: number; event_id: string; title: string; starts_at: string | null; tickets: number }[] | null>(null);
  useEffect(() => { api<{ orders: any[] }>('/api/portal/orders').then(r => setRows(r.orders.filter(o => o.status !== 'incomplete'))).catch(() => setRows([])); }, []);
  if (!rows?.length) return null;
  return (
    <section id="orders" aria-labelledby="or-h" className="flex flex-col gap-3">
      <h2 id="or-h" className="text-lg font-semibold tracking-tight">Your event tickets</h2>
      <ul className="divide-y rounded-lg border">{rows.map(o => (
        <li key={o.id}><a href={`/e/${o.event_id}`} className="flex items-start gap-3 px-3 py-2 text-sm hover:bg-muted/50">
          <div className="min-w-0 flex-1"><p className="font-medium">{o.title}</p><p className="text-muted-foreground">Order {o.number}, {o.tickets} ticket{o.tickets === 1 ? '' : 's'}{o.starts_at ? `, ${dateTime(o.starts_at)}` : ''}</p></div>
          {pill(o.status, ORDER[o.status] ?? o.status)}
        </a></li>
      ))}</ul>
    </section>
  );
}

function MySupport() {
  const [rows, setRows] = useState<Ticket[] | null>(null);
  const [raising, setRaising] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const load = () => api<{ rows: Ticket[] }>('/api/portal/tickets').then(r => setRows(r.rows)).catch(fail);
  useEffect(() => { load(); }, []);
  return (
    <section aria-labelledby="sp-h" className="flex flex-col gap-3">
      <div className="flex items-center gap-2"><h2 id="sp-h" className="text-lg font-semibold tracking-tight">Support</h2>
        <Button variant="outline" size="sm" className="ms-auto" onClick={() => setRaising(true)}>Raise a grievance</Button></div>
      {!rows ? <Skeleton className="h-16 w-full" /> : !rows.length ? <p className="text-sm text-muted-foreground">Something not working, or a concern about a program? Raise it here and the team replies on this page.</p> : (
        <ul className="divide-y rounded-lg border">{rows.map(t => (
          <li key={t.id}><button type="button" className="flex w-full items-start gap-3 px-3 py-2 text-start text-sm hover:bg-muted/50" onClick={() => setOpen(t.id)}>
            <div className="min-w-0 flex-1"><p className="font-medium">{t.subject}</p><p className="text-muted-foreground">{TICKET_KIND[t.kind] ?? 'Ticket'}{t.startup ? `, ${t.startup}` : ''}, updated {ago(t.updated_at ?? t.at)}</p></div>
            <StatusBadge s={t.status} />
          </button></li>
        ))}</ul>
      )}
      {raising && <NewTicketDialog endpoint="/api/portal/tickets" title="Raise a grievance" description="The team is notified and replies here." kinds={false} extra={{ kind: 'grievance' }}
        onClose={() => setRaising(false)} onSaved={() => { setRaising(false); load(); }} />}
      {open && <TicketThread id={open} onClose={() => { setOpen(null); load(); }} />}
    </section>
  );
}

/** A founder's onboarded startups (SRS 6.3): milestones, documents, funding requests, help tickets and connect requests. */
function MyStartups() {
  const [d, setD] = useState<{ rows: MyStartup[]; docTypes: Record<string, string[]> } | null>(null);
  const [connect, setConnect] = useState<string | null>(null);
  useEffect(() => { api<NonNullable<typeof d>>('/api/portal/startups').then(setD).catch(fail); }, []);
  if (!d?.rows.length) return null;
  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">Your startup</h1>
      {d.rows.map(s => (
        <Card key={s.id}>
          <CardHeader><CardTitle>{s.title}</CardTitle><CardDescription>{s.pipeline}</CardDescription>
            <CardAction><Badge variant="secondary" className="font-normal">{STATUS_LABEL[s.status] ?? s.status}</Badge></CardAction></CardHeader>
          <CardContent>
            <Tabs defaultValue="milestones" className="gap-3">
              <TabsList className="flex-wrap"><TabsTrigger value="milestones">Milestones</TabsTrigger><TabsTrigger value="documents">Documents</TabsTrigger><TabsTrigger value="funding">Funding</TabsTrigger><TabsTrigger value="help">Help</TabsTrigger></TabsList>
              <TabsContent value="milestones"><Milestones id={s.id} can /></TabsContent>
              <TabsContent value="documents"><DocChecklist id={s.id} docTypes={d.docTypes} can /></TabsContent>
              <TabsContent value="funding"><FundingRequests id={s.id} /></TabsContent>
              <TabsContent value="help"><Tickets id={s.id} /></TabsContent>
            </Tabs>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => setConnect(s.id)}>Ask for a mentor, investor or market connect</Button>
          </CardContent>
        </Card>
      ))}
      {connect && <ConnectDialog itemId={connect} onClose={() => setConnect(null)} />}
    </section>
  );
}

type Claim = { id: string; org_id: string; org_name: string; status: string; role_title: string; review_note: string; created_at: number };
const CLAIM_FIELDS: Record<string, string> = { description: 'About', website: 'Website', linkedin: 'LinkedIn', sector: 'Sector', sub_sector: 'Sub-sector', city: 'City', state: 'State', country: 'Country', legal_name: 'Legal name' };
/** Company profiles the founder claimed (Tracxn T:8.14.5); approved claimants suggest corrections that staff review. */
function MyClaims() {
  const [rows, setRows] = useState<Claim[] | null>(null);
  const [edit, setEdit] = useState<Claim | null>(null);
  const [v, setV] = useState({ field: 'description', proposed: '', message: '' });
  useEffect(() => { api<{ rows: Claim[] }>('/api/me/claims').then(r => setRows(r.rows)).catch(() => setRows([])); }, []);
  if (!rows?.length) return null;
  const send = async () => {
    try { await post(`/api/me/claims/${edit!.id}/edit`, v); ok('Correction sent. Nasscom staff review it before it changes the profile.'); setEdit(null); setV({ field: 'description', proposed: '', message: '' }); } catch (e) { fail(e); }
  };
  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">Company profiles you claimed</h1>
      {rows.map(c => (
        <Card key={c.id}>
          <CardHeader><CardTitle>{c.org_name}</CardTitle><CardDescription>{c.role_title}, claimed {ago(c.created_at)}{c.review_note ? `. ${c.review_note}` : ''}</CardDescription>
            <CardAction><Badge variant="secondary" className="font-normal">{c.status === 'pending' ? 'Under review' : c.status === 'approved' ? 'Approved' : 'Not approved'}</Badge></CardAction></CardHeader>
          {c.status === 'approved' && <CardContent><Button size="sm" variant="outline" onClick={() => setEdit(c)}>Suggest a correction</Button></CardContent>}
        </Card>
      ))}
      <ResponsiveDialog open={!!edit} onOpenChange={o => !o && setEdit(null)} title={`Suggest a correction to ${edit?.org_name ?? ''}`} description="Staff check each correction before it changes the profile. Nothing is emailed."
        footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button disabled={!v.proposed.trim()} onClick={send}>Send</Button></>}>
        <FieldGroup>
          <Field><FieldLabel htmlFor="cc-field">Detail</FieldLabel><NativeSelect id="cc-field" value={v.field} onChange={e => setV({ ...v, field: e.target.value })}>{Object.entries(CLAIM_FIELDS).map(([k, l]) => <NativeSelectOption key={k} value={k}>{l}</NativeSelectOption>)}</NativeSelect></Field>
          <Field><FieldLabel htmlFor="cc-val">Corrected value</FieldLabel>{v.field === 'description' ? <Textarea id="cc-val" value={v.proposed} maxLength={4000} onChange={e => setV({ ...v, proposed: e.target.value })} /> : <Input id="cc-val" value={v.proposed} maxLength={300} onChange={e => setV({ ...v, proposed: e.target.value })} />}</Field>
          <Field><FieldLabel htmlFor="cc-msg">Note for staff</FieldLabel><Input id="cc-msg" value={v.message} maxLength={2000} onChange={e => setV({ ...v, message: e.target.value })} /></Field>
        </FieldGroup>
      </ResponsiveDialog>
    </section>
  );
}

type MyRel = Relationship & { as: 'mentor' | 'mentee'; schedule: MentoringMeeting[] };

/** Mentoring relationships the person is part of, as a mentor or a founder (SRS 7). */
function MyMentoring() {
  const [rows, setRows] = useState<MyRel[] | null>(null);
  const [wall, setWall] = useState<MyRel | null>(null);
  const [meeting, setMeeting] = useState<{ rel: MyRel; m?: MentoringMeeting } | null>(null);
  const [rate, setRate] = useState<MentoringMeeting | null>(null);
  const load = () => api<{ rows: MyRel[] }>('/api/portal/mentoring').then(r => setRows(r.rows)).catch(fail);
  useEffect(() => { load(); }, []);
  const setStatus = (m: MentoringMeeting, status: string) => patch(`/api/mentoring-meetings/${m.id}`, { status }).then(load).catch(fail);
  if (!rows?.length) return null;
  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">Mentoring</h1>
      {rows.map(r => (
        <Card key={r.id}>
          <CardHeader>
            <CardTitle>{r.as === 'mentor' ? r.mentees.map(m => m.title).join(', ') : r.mentor_name}</CardTitle>
            <CardDescription>{r.as === 'mentor' ? 'You are the mentor' : 'Your mentor'}, {r.kind === 'anchor' ? 'anchor mentoring' : 'one-time meeting'}</CardDescription>
            <CardAction><Badge variant="outline" className="font-normal">{REL_STATUS[r.status]}</Badge></CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {r.schedule.length ? <ul className="divide-y rounded-lg border">{r.schedule.map(m => (
              <li key={m.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1"><p className="font-medium">{m.title}</p>
                  <p className="text-muted-foreground">{m.starts_at ? `${dateTime(m.starts_at)}, ${m.minutes} min` : 'Time to be confirmed'}. {MEET_STATUS[m.status]}</p>
                  {m.link && m.status === 'upcoming' && <a className="text-primary underline-offset-4 hover:underline" href={m.link} target="_blank" rel="noreferrer">Join link</a>}</div>
                {m.status === 'completed' && (m.my_rating ? <Stars n={m.my_rating} /> : <Button size="sm" variant="outline" onClick={() => setRate(m)}>Give feedback</Button>)}
                {r.as === 'mentor' && m.status === 'requested' && <><Button size="sm" variant="outline" onClick={() => setStatus(m, 'cancelled')}>Decline</Button><Button size="sm" onClick={() => setMeeting({ rel: r, m })}>Set time and confirm</Button></>}
                {r.as === 'mentor' && m.status === 'upcoming' && <><Button size="sm" variant="outline" onClick={() => setStatus(m, 'not_happened')}>Did not happen</Button><Button size="sm" variant="outline" onClick={() => setStatus(m, 'completed')}>Mark completed</Button></>}
                {r.as === 'mentee' && m.status === 'requested' && m.requested_by && <Button size="sm" variant="ghost" onClick={() => setStatus(m, 'cancelled')}>Withdraw request</Button>}
              </li>
            ))}</ul> : <p className="text-muted-foreground">No meetings yet.</p>}
            <div className="flex flex-wrap gap-2">
              {r.status === 'ongoing' && <Button size="sm" onClick={() => setMeeting({ rel: r })}>{r.as === 'mentor' ? 'Schedule a meeting' : 'Request a meeting'}</Button>}
              <Button size="sm" variant="outline" onClick={() => setWall(r)}>Wall</Button>
            </div>
          </CardContent>
        </Card>
      ))}
      {wall && <WallDialog rel={wall} onClose={() => setWall(null)} />}
      {meeting && <MeetingDialog relId={meeting.rel.id} meeting={meeting.m} request={!meeting.m && meeting.rel.as === 'mentee'} onClose={() => setMeeting(null)} onSaved={() => { setMeeting(null); load(); }} />}
      {rate && <RateMeeting meeting={rate} onClose={() => setRate(null)} onDone={() => { setRate(null); load(); }} />}
    </section>
  );
}

function RateMeeting({ meeting, onClose, onDone }: { meeting: MentoringMeeting; onClose: () => void; onDone: () => void }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => { setBusy(true); try { await post(`/api/mentoring-meetings/${meeting.id}/feedback`, { rating, comment }); ok('Thank you for the feedback'); onDone(); } catch (e) { fail(e); setBusy(false); } };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="How was the meeting?" description={meeting.title} className="sm:max-w-md">
      <div className="flex flex-col gap-3 pb-4 sm:pb-0">
        <div role="radiogroup" aria-label="Rating" className="flex gap-1">{[1, 2, 3, 4, 5].map(n => (
          <Button key={n} type="button" role="radio" aria-checked={rating === n} variant={rating >= n ? 'default' : 'outline'} size="icon-sm" onClick={() => setRating(n)}>{n}</Button>
        ))}</div>
        <Field><FieldLabel htmlFor="rt-c">Comment</FieldLabel><Textarea id="rt-c" rows={3} value={comment} onChange={e => setComment(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy || !rating} onClick={send}>Send</Button></div>
      </div>
    </ResponsiveDialog>
  );
}
