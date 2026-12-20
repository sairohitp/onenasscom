import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { api, ApiError, post } from '@/lib/api';
import { fail, type Me } from '@/lib/app';
import { date } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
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
  useEffect(() => { api(`/api/portal/program/${programKey}`).then(setP).catch(e => setError(e.message)); }, [programKey]);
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
      : !me ? <Card><CardHeader><CardTitle>Sign in to apply</CardTitle><CardDescription>So you can follow your application after you submit it.</CardDescription></CardHeader><CardContent><SignIn next={`/apply/${programKey}`} /></CardContent></Card>
      : me.role !== 'applicant' ? <Alert><AlertTitle>You are signed in as a nasscom team member</AlertTitle><AlertDescription>Open this link in a private window to see the form as an applicant does.</AlertDescription></Alert>
      : <Card><CardContent className="flex flex-col gap-4">
          <FormFill questions={asQuestions(p.fields)} onSubmit={submit} busy={busy} />
          <p className="text-xs text-muted-foreground">Signed in as {me.email}. You can apply once.</p>
        </CardContent></Card>}
  </>;
  return <PublicFrame me={me} narrow>{body}</PublicFrame>;
}

type App = { id: string; title: string; program: string; submitted: number; status: string; closed: boolean; steps: string[]; answers: { label: string; type: string; value: unknown }[] };

/** The applicant's own view: each application, where it stands (public stage names only), and what they sent. */
function MyApplications({ me }: { me: Me }) {
  const [apps, setApps] = useState<App[] | null>(null);
  useEffect(() => { api<{ applications: App[] }>('/api/portal/mine').then(r => setApps(r.applications)).catch(fail); document.title = 'My applications - onenasscom'; }, []);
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
    </PublicFrame>
  );
}
