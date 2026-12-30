import { useEffect, useState } from 'react';
import { Copy, Download, KeyRound, Trash2 } from 'lucide-react';
import { api, del, post } from '@/lib/api';
import { fail, ok, type Me } from '@/lib/app';
import { ago, date } from '@/lib/format';
import { draftsOn, setDraftsOn } from '@/lib/drafts';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useConfirm } from './states';

// Account tabs of wave 6: My data (account.privacy) and API access (setup.api).

type Retention = { sign_ins: number; notifications: number; audit: number; event_chat: number };
type DeletionReq = { id: string; reason: string; status: 'requested' | 'declined' | 'done' | 'withdrawn'; note: string; requested_at: number; decided_at: number | null };
const days = (n: number) => n % 365 === 0 ? `${n / 365} year${n === 365 ? '' : 's'}` : `${n} days`;

/** A copy of everything held about the person, the stated retention periods, cookies and storage, and account deletion. */
export function MyData({ me }: { me: Me }) {
  const [d, setD] = useState<{ request: DeletionReq | null; retention: Retention } | null>(null);
  const [reason, setReason] = useState('');
  const [drafts, setDrafts] = useState(draftsOn());
  const [confirm, confirmDialog] = useConfirm();
  const load = () => api('/api/me/deletion').then(setD).catch(fail);
  useEffect(() => { load(); }, []);
  const ask = async () => {
    if (!await confirm({ title: 'Ask to delete your account?', description: 'An admin reviews the request. Once carried out, you are signed out everywhere, your profile, preferences, event profiles, chats and sign-in history are removed, and you cannot sign in again with this account. Paid orders keep the buyer name and email because tax records require it.', action: 'Send request', destructive: true })) return;
    post('/api/me/deletion', { reason }).then(() => { ok('Request sent to the admins'); setReason(''); load(); }).catch(fail);
  };
  const r = d?.retention, open = d?.request?.status === 'requested';
  return (
    <div className="flex flex-col gap-6">
      <Card><CardHeader><CardTitle>Download my data</CardTitle><CardDescription>One file with your account, preferences, sign-ins, applications, event tickets and orders, profiles, chat messages, notifications and assistant conversations.</CardDescription></CardHeader>
        <CardFooter><Button variant="outline" asChild><a href="/api/me/export" download><Download /> Download (JSON)</a></Button></CardFooter></Card>

      <Card><CardHeader><CardTitle>How long we keep things</CardTitle><CardDescription>Older records are removed automatically once a day.</CardDescription></CardHeader>
        <CardContent>{r && <ul className="flex flex-col divide-y rounded-md border">
          {([['Sign-in history', r.sign_ins], ['Notifications', r.notifications], ['Event chat messages', r.event_chat], ['Security audit log', r.audit]] as [string, number][]).map(([l, n]) => (
            <li key={l} className="flex items-center gap-2 px-3 py-2"><span className="me-auto">{l}</span><span className="tabular-nums">{days(n)}</span></li>
          ))}
          <li className="flex items-center gap-2 px-3 py-2"><span className="me-auto">Unsent form answers on this device</span><span>24 hours</span></li>
          <li className="flex items-center gap-2 px-3 py-2"><span className="me-auto">Applications, orders and records</span><span>While your account exists</span></li>
        </ul>}</CardContent></Card>

      <Card><CardHeader><CardTitle>Cookies and storage</CardTitle><CardDescription>onenasscom uses no analytics or advertising cookies and no third-party trackers.</CardDescription></CardHeader>
        <CardContent><FieldGroup>
          <Field orientation="horizontal"><Switch id="ck-need" checked disabled />
            <FieldContent><FieldLabel htmlFor="ck-need">Sign-in cookie</FieldLabel><FieldDescription>Keeps you signed in and protects forms from forgery. Always on: the site cannot work without it.</FieldDescription></FieldContent></Field>
          <Field orientation="horizontal"><Switch id="ck-draft" checked={drafts} onCheckedChange={c => { setDraftsOn(c); setDrafts(c); ok(c ? 'Form drafts are kept on this device' : 'Form drafts switched off and cleared'); }} />
            <FieldContent><FieldLabel htmlFor="ck-draft">Keep unsent form answers</FieldLabel><FieldDescription>Saves what you type into forms on this device for 24 hours, so a dropped connection does not lose it. Applies to this browser only.</FieldDescription></FieldContent></Field>
          <Field orientation="horizontal"><Switch id="ck-ana" checked={false} disabled />
            <FieldContent><FieldLabel htmlFor="ck-ana">Analytics and advertising</FieldLabel><FieldDescription>Not used.</FieldDescription></FieldContent></Field>
        </FieldGroup></CardContent></Card>

      <Card><CardHeader><CardTitle>Delete my account</CardTitle><CardDescription>{me.role === 'owner' ? 'The superadmin account cannot be deleted. Hand the role to someone else first.' : 'Send a request to the admins. You can withdraw it until they act on it.'}</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-3">
          {d?.request && <Alert><AlertTitle>{{ requested: 'Your request is with the admins', declined: 'Your last request was declined', done: 'Carried out', withdrawn: 'You withdrew your last request' }[d.request.status]}</AlertTitle>
            <AlertDescription>Sent {date(new Date(d.request.requested_at).toISOString().slice(0, 10))}.{d.request.note ? ` Note from the admins: ${d.request.note}` : ''}</AlertDescription></Alert>}
          {me.role !== 'owner' && !open && <Field><FieldLabel htmlFor="del-r">Reason (optional)</FieldLabel><Textarea id="del-r" rows={2} maxLength={1000} value={reason} onChange={x => setReason(x.target.value)} /></Field>}
        </CardContent>
        {me.role !== 'owner' && <CardFooter className="gap-2">{open ? <Button variant="outline" onClick={() => del('/api/me/deletion').then(() => { ok('Request withdrawn'); load(); }).catch(fail)}>Withdraw request</Button>
          : <Button variant="destructive" onClick={ask}><Trash2 /> Ask to delete my account</Button>}</CardFooter>}</Card>
      {confirmDialog}
    </div>
  );
}

type Token = { id: string; name: string; scope: 'read' | 'write'; hint: string; created_at: number; last_used_at: number | null; revoked_at: number | null };
const METHODS: [string, string, string][] = [
  ['GET', '/api/v1/me', 'Who the token belongs to'], ['GET', '/api/v1/events', 'Events'], ['GET', '/api/v1/events/{id}/agenda', 'Sessions, rooms and people of an event'],
  ['GET', '/api/v1/events/{id}/registrations', 'Registrations (emails only with a read and write token)'], ['GET', '/api/v1/me/agenda', 'Sessions you have a place in'],
  ['POST', '/api/v1/events/{id}/sessions', 'Add a session'], ['PATCH', '/api/v1/sessions/{id}', 'Change a session'], ['DELETE', '/api/v1/sessions/{id}', 'Delete a session'],
  ['POST', '/api/v1/events/{id}/people', 'Add a speaker or sponsor'], ['PATCH', '/api/v1/people/{id}', 'Change a speaker or sponsor'], ['DELETE', '/api/v1/people/{id}', 'Remove a speaker or sponsor'],
];

/** Personal access tokens for the onenasscom API. One active token per person; a new one replaces the old. */
export function ApiAccess() {
  const [tokens, setTokens] = useState<Token[] | null>(null);
  const [name, setName] = useState('');
  const [scope, setScope] = useState<'read' | 'write'>('read');
  const [fresh, setFresh] = useState('');
  const [confirm, confirmDialog] = useConfirm();
  const load = () => api<{ tokens: Token[] }>('/api/me/tokens').then(r => setTokens(r.tokens)).catch(fail);
  useEffect(() => { load(); }, []);
  const active = tokens?.find(t => !t.revoked_at);
  const create = async () => {
    if (active && !await confirm({ title: 'Replace your token?', description: 'Your current token stops working at once. Update any system that uses it.', action: 'Create new token' })) return;
    post<{ token: string }>('/api/me/tokens', { name, scope }).then(r => { setFresh(r.token); setName(''); load(); }).catch(fail);
  };
  const revoke = async (t: Token) => {
    if (!await confirm({ title: 'Revoke this token?', description: 'Anything using it stops working at once.', action: 'Revoke', destructive: true })) return;
    del(`/api/me/tokens/${t.id}`).then(() => { setFresh(''); load(); }).catch(fail);
  };
  return (
    <div className="flex flex-col gap-6">
      {fresh && <Alert><KeyRound /><AlertTitle>Copy your token now</AlertTitle><AlertDescription className="flex flex-col gap-2">It is shown only this once. Store it in your password manager or the other system's secret settings.
        <div className="flex gap-2"><Input readOnly value={fresh} className="font-mono text-xs" onFocus={x => x.currentTarget.select()} />
          <Button variant="outline" size="icon" aria-label="Copy token" onClick={() => navigator.clipboard.writeText(fresh).then(() => ok('Token copied'))}><Copy /></Button></div></AlertDescription></Alert>}
      <Card><CardHeader><CardTitle>Personal access token</CardTitle><CardDescription>Lets another system act as you through the API, with your permissions. Up to 30 requests a minute.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-4">
          {tokens && tokens.length > 0 && <Table><TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Access</TableHead><TableHead>Ends with</TableHead><TableHead>Last used</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{tokens.map(t => (
              <TableRow key={t.id}><TableCell>{t.name}{t.revoked_at && <Badge variant="outline" className="ms-2 font-normal">Revoked</Badge>}</TableCell><TableCell>{t.scope === 'write' ? 'Read and write' : 'Read only'}</TableCell>
                <TableCell className="font-mono text-xs">...{t.hint}</TableCell><TableCell>{t.last_used_at ? ago(t.last_used_at) : 'Never'}</TableCell>
                <TableCell className="text-right">{!t.revoked_at && <Button variant="ghost" size="sm" onClick={() => revoke(t)}>Revoke</Button>}</TableCell></TableRow>
            ))}</TableBody></Table>}
          <FieldGroup>
            <Field className="max-w-sm"><FieldLabel htmlFor="tk-n">Name</FieldLabel><Input id="tk-n" maxLength={80} value={name} onChange={x => setName(x.target.value)} placeholder="Event app sync" /></Field>
            <RadioGroup value={scope} onValueChange={x => setScope(x as 'read' | 'write')}>
              <Field orientation="horizontal"><RadioGroupItem id="tk-r" value="read" /><FieldContent><FieldLabel htmlFor="tk-r">Read only</FieldLabel><FieldDescription>Can read; email addresses are always left out.</FieldDescription></FieldContent></Field>
              <Field orientation="horizontal"><RadioGroupItem id="tk-w" value="write" /><FieldContent><FieldLabel htmlFor="tk-w">Read and write</FieldLabel><FieldDescription>Can also change sessions and speakers on events you manage.</FieldDescription></FieldContent></Field>
            </RadioGroup>
          </FieldGroup>
        </CardContent>
        <CardFooter><Button onClick={create}><KeyRound /> {active ? 'Replace token' : 'Create token'}</Button></CardFooter></Card>
      <Card><CardHeader><CardTitle>Methods</CardTitle><CardDescription>Send the token as: Authorization: Bearer onk_... Requests and answers are JSON.</CardDescription></CardHeader>
        <CardContent><Table><TableBody>{METHODS.map(([m, p, d]) => <TableRow key={m + p}><TableCell className="w-20 font-mono text-xs">{m}</TableCell><TableCell className="font-mono text-xs">{p}</TableCell><TableCell>{d}</TableCell></TableRow>)}</TableBody></Table></CardContent></Card>
      {confirmDialog}
    </div>
  );
}
