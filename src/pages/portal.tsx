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
import { SignIn } from '@/pages/login';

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
          <FormFill questions={asQuestions(p.fields)} onSubmit={submit} busy={busy} />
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
