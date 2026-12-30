import { useEffect, useState } from 'react';
import { Check, ChevronsUpDown, Copy, Download, KeyRound, LogOut, MonitorSmartphone, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { api, del, patch, post, put } from '@/lib/api';
import { fail, isAdmin, ok, useApp, type Me } from '@/lib/app';
import { ago, browser, date, dateTime, num, plural, ROLE_LABEL } from '@/lib/format';
import { navigate, setQuery, useLocation } from '@/lib/router';
import { applyTheme, theme, type Theme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ORDER, pill } from '@/components/app/receipt';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, useConfirm } from '@/components/app/states';
import { Otp, PasswordDialog } from '@/pages/login';
import { ApiAccess, MyData } from '@/components/app/account-data';

const TABS: [string, string, boolean][] = [
  ['profile', 'Profile', false], ['security', 'Security', false], ['notifications', 'Notifications', true], ['templates', 'Message templates', true],
  ['guests', 'Saved guests', false], ['orders', 'Orders', false], ['exports', 'Exports', true], ['data', 'My data', false], ['api', 'API access', true],
];

/** The person's own account: who they are, how they sign in, what reaches them and what they keep (SRS account settings). */
export default function Account({ me, framed = false }: { me: Me; framed?: boolean }) {
  const staff = me.role !== 'applicant';
  const { query } = useLocation();
  const tabs = TABS.filter(t => staff || !t[2]);
  const tab = tabs.some(t => t[0] === query.get('tab')) ? query.get('tab')! : 'profile';
  useCrumbs([{ label: 'Account' }]);
  const body = (
    <>
      <PageHeader title="Account" description="Your profile, sign-in and security, notifications and the things you keep for yourself."
        actions={!framed && <Button variant="outline" onClick={() => history.length > 1 ? history.back() : navigate('/')}>Close</Button>} />
      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'profile' ? null : v })}>
        <TabsList className="max-w-full justify-start overflow-x-auto">{tabs.map(t => <TabsTrigger key={t[0]} value={t[0]}>{t[1]}</TabsTrigger>)}</TabsList>
        <TabsContent value="profile"><Profile me={me} /></TabsContent>
        <TabsContent value="security"><Security me={me} /></TabsContent>
        {staff && <TabsContent value="notifications"><Notifications me={me} /></TabsContent>}
        {staff && <TabsContent value="templates"><Templates /></TabsContent>}
        <TabsContent value="guests"><Guests /></TabsContent>
        <TabsContent value="orders"><Orders /></TabsContent>
        {staff && <TabsContent value="exports"><Exports admin={isAdmin(me)} /></TabsContent>}
        <TabsContent value="data"><MyData me={me} /></TabsContent>
        {staff && <TabsContent value="api"><ApiAccess /></TabsContent>}
      </Tabs>
    </>
  );
  return framed ? <div className="flex flex-col gap-6">{body}</div> : <Page>{body}</Page>;
}

// ------------------------------------------------------------------------------------------- profile

const ZONES: string[] = (() => { try { return (Intl as any).supportedValuesOf('timeZone'); } catch { return ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'UTC']; } })();
const zoneLabel = (z: string) => {
  try { const off = new Intl.DateTimeFormat('en', { timeZone: z, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find(p => p.type === 'timeZoneName')?.value; return `${z.replace(/_/g, ' ')} (${off})`; } catch { return z; }
};

function Profile({ me }: { me: Me }) {
  const { refreshMe } = useApp();
  const [name, setName] = useState(me.name);
  const [zone, setZone] = useState(me.time_zone || 'Asia/Kolkata');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Theme>(me.prefs?.theme || theme());
  const changed = name.trim() !== me.name || zone !== (me.time_zone || 'Asia/Kolkata');
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await patch('/api/me', { name: name.trim(), time_zone: zone }); await refreshMe(); ok('Profile saved'); } catch (err) { fail(err); }
    setBusy(false);
  };
  const pickTheme = async (t: Theme) => { setMode(t); applyTheme(t); try { await put('/api/me/prefs', { theme: t }); } catch (err) { fail(err); } };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle className="text-lg">Profile</CardTitle><CardDescription>Your name shows on records you own and changes you make.</CardDescription></CardHeader>
        <CardContent>
          <form onSubmit={save}>
            <FieldGroup>
              <Field><FieldLabel htmlFor="ac-name">Name</FieldLabel><Input id="ac-name" value={name} onChange={e => setName(e.target.value)} maxLength={80} autoComplete="name" /></Field>
              <Field><FieldLabel htmlFor="ac-email">Email</FieldLabel><Input id="ac-email" value={me.email} readOnly disabled /><FieldDescription>Your sign-in address. An administrator can change it.</FieldDescription></Field>
              <Field><FieldLabel>Access</FieldLabel><p className="text-sm">{ROLE_LABEL[me.role]}</p></Field>
              <Field>
                <FieldLabel htmlFor="ac-zone">Time zone</FieldLabel>
                <Popover open={open} onOpenChange={setOpen}>
                  <PopoverTrigger asChild>
                    <Button id="ac-zone" variant="outline" role="combobox" aria-expanded={open} className="justify-between font-normal">{zoneLabel(zone)}<ChevronsUpDown className="opacity-50" /></Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
                    <Command>
                      <CommandInput placeholder="Search a city or region" />
                      <CommandList>
                        <CommandEmpty>No time zone matches.</CommandEmpty>
                        <CommandGroup>{ZONES.map(z => (
                          <CommandItem key={z} value={z.replace(/_/g, ' ')} onSelect={() => { setZone(z); setOpen(false); }}>
                            <Check className={cn(z === zone ? 'opacity-100' : 'opacity-0')} />{z.replace(/_/g, ' ')}
                          </CommandItem>
                        ))}</CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
                <FieldDescription>Times across onenasscom show in this zone. Event times keep the event's own zone.</FieldDescription>
              </Field>
              <div><Button type="submit" disabled={busy || !changed || !name.trim()}>{busy && <Spinner />} Save profile</Button></div>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
      <Card className="h-fit">
        <CardHeader><CardTitle className="text-lg">Appearance</CardTitle><CardDescription>Saved at once, on this account.</CardDescription></CardHeader>
        <CardContent>
          <RadioGroup value={mode} onValueChange={v => pickTheme(v as Theme)} aria-label="Appearance">
            {([['light', 'Light'], ['dark', 'Dark'], ['system', 'Follow this device']] as const).map(([v, l]) => (
              <Field key={v} orientation="horizontal"><RadioGroupItem value={v} id={`th-${v}`} /><FieldLabel htmlFor={`th-${v}`} className="font-normal">{l}</FieldLabel></Field>
            ))}
          </RadioGroup>
        </CardContent>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------------------------------- security

type Session = { id: string; created_at: number; expires_at: number; ip: string | null; ua: string | null; current: boolean };
const METHOD: Record<string, string> = { password: 'Password', email: 'Email code', google: 'Google', microsoft: 'Microsoft', dev: 'Local test' };

function Security({ me }: { me: Me }) {
  const { refreshMe } = useApp();
  const [pw, setPw] = useState(false);
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [logins, setLogins] = useState<{ method: string; ua: string; ip: string; at: number }[] | null>(null);
  const [err, setErr] = useState('');
  const [twoStep, setTwoStep] = useState<'on' | 'off' | 'codes' | null>(null);
  const [confirm, dialog] = useConfirm();
  const load = () => Promise.all([api('/api/me/sessions'), api('/api/me/logins')]).then(([s, l]) => { setSessions(s.rows); setLogins(l.rows); setErr(''); }).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  const end = async (s: Session) => { try { await del(`/api/me/sessions/${s.id}`); ok('Session ended'); load(); } catch (e) { fail(e); } };
  const endOthers = async () => {
    if (!(await confirm({ title: 'Sign out of every other device?', description: 'Every browser signed in to your account, except this one, will need to sign in again.', action: 'Sign out others' }))) return;
    try { const r = await post('/api/me/sessions/end', {}); ok(`${plural(r.ended, 'session')} ended`); load(); } catch (e) { fail(e); }
  };
  const others = sessions?.filter(s => !s.current).length ?? 0;
  if (err) return <LoadError message={err} retry={load} />;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {dialog}
      <PasswordDialog open={pw} onOpenChange={setPw} />
      {twoStep && <TwoStepDialog mode={twoStep} onClose={() => setTwoStep(null)} onDone={() => refreshMe()} />}
      <Card>
        <CardHeader><CardTitle className="text-lg">Password</CardTitle><CardDescription>Changing it signs you out on your other devices.</CardDescription>
          <CardAction><Button variant="outline" onClick={() => setPw(true)}><KeyRound /> Change password</Button></CardAction></CardHeader>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Two-step sign-in</CardTitle>
          <CardDescription>{me.totp_on ? 'On. After your password, email code, Google or Microsoft, you also enter a code from your authenticator app.' : 'Off. Add a code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password and others) to every sign-in.'}</CardDescription>
          <CardAction>{me.totp_on ? <Badge variant="secondary"><ShieldCheck /> On</Badge> : <Button onClick={() => setTwoStep('on')}><ShieldCheck /> Turn on</Button>}</CardAction>
        </CardHeader>
        {me.totp_on && <CardContent className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setTwoStep('codes')}>New recovery codes</Button>
          <Button variant="outline" size="sm" onClick={() => setTwoStep('off')}>Turn off</Button>
        </CardContent>}
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="text-lg">Where you are signed in</CardTitle>
          <CardDescription>Sessions last 12 hours. End any you do not recognise, then change your password.</CardDescription>
          <CardAction><Button variant="outline" size="sm" disabled={!others} onClick={endOthers}><LogOut /> Sign out other devices</Button></CardAction>
        </CardHeader>
        <CardContent>
          {!sessions ? <Skeleton className="h-20" /> : (
            <ItemGroup className="divide-y rounded-lg border">
              {sessions.map(s => (
                <Item key={s.id} size="sm">
                  <MonitorSmartphone className="size-4 shrink-0" />
                  <ItemContent>
                    <ItemTitle>{browser(s.ua || '')}{s.current && <Badge variant="outline" className="font-normal">This device</Badge>}</ItemTitle>
                    <ItemDescription>Signed in {ago(s.created_at)}{s.ip ? `, from ${s.ip}` : ''}</ItemDescription>
                  </ItemContent>
                  {!s.current && <ItemActions><Button variant="ghost" size="sm" onClick={() => end(s)}>End</Button></ItemActions>}
                </Item>
              ))}
            </ItemGroup>
          )}
        </CardContent>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader><CardTitle className="text-lg">Recent sign-ins</CardTitle><CardDescription>Your last 50. A browser not seen in 90 days also sends you a notification.</CardDescription></CardHeader>
        <CardContent>
          {!logins ? <Skeleton className="h-20" /> : !logins.length ? <p className="text-sm text-muted-foreground">No sign-ins recorded yet.</p> : (
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader className="bg-muted"><TableRow><TableHead>When</TableHead><TableHead>How</TableHead><TableHead>Browser</TableHead><TableHead>Address</TableHead></TableRow></TableHeader>
                <TableBody>{logins.map((l, i) => (
                  <TableRow key={i}><TableCell className="tabular-nums">{dateTime(l.at)}</TableCell><TableCell>{METHOD[l.method] ?? l.method}</TableCell><TableCell>{browser(l.ua || '')}</TableCell><TableCell className="tabular-nums text-muted-foreground">{l.ip}</TableCell></TableRow>
                ))}</TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function QrCode({ text }: { text: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { import('qrcode-generator').then(({ default: qr }) => { const q = qr(0, 'M'); q.addData(text); q.make(); setSvg(q.createSvgTag({ cellSize: 4, margin: 2, scalable: true })); }); }, [text]);
  // The library's own SVG markup (rects only), built from our own otpauth text.
  return svg ? <div className="size-44 rounded-md bg-white p-1 text-black [&>svg]:size-full" role="img" aria-label="QR code for your authenticator app" dangerouslySetInnerHTML={{ __html: svg }} /> : <Skeleton className="size-44" />;
}

function RecoveryCodes({ codes }: { codes: string[] }) {
  const text = codes.join('\n');
  const save = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`onenasscom recovery codes\n\n${text}\n`], { type: 'text/plain' })); a.download = 'onenasscom-recovery-codes.txt'; a.click(); URL.revokeObjectURL(a.href); };
  return (
    <div className="flex flex-col gap-3">
      <Alert><AlertTitle>Save these recovery codes now</AlertTitle><AlertDescription>Each signs you in once if you lose your phone. They will not be shown again.</AlertDescription></Alert>
      <ul className="grid grid-cols-2 gap-1 rounded-lg border p-3 font-mono text-sm tabular-nums">{codes.map(c => <li key={c}>{c}</li>)}</ul>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(text).then(() => ok('Codes copied'), fail)}><Copy /> Copy</Button>
        <Button variant="outline" size="sm" onClick={save}><Download /> Download</Button>
      </div>
    </div>
  );
}

function TwoStepDialog({ mode, onClose, onDone }: { mode: 'on' | 'off' | 'codes'; onClose: () => void; onDone: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (mode === 'on') post('/api/me/2fa/start', {}).then(setSetup).catch(e => { fail(e); onClose(); }); }, [mode]);
  const submit = async (value = code) => {
    if (busy) return;
    setBusy(true);
    try {
      if (mode === 'on') { const r = await post('/api/me/2fa/enable', { code: value }); setCodes(r.recovery); onDone(); ok('Two-step sign-in is on'); }
      else if (mode === 'codes') { const r = await post('/api/me/2fa/recovery', { code: value }); setCodes(r.recovery); }
      else { await post('/api/me/2fa/disable', { code: value }); ok('Two-step sign-in is off'); onDone(); onClose(); }
    } catch (e) { setCode(''); fail(e); }
    setBusy(false);
  };
  const title = mode === 'on' ? 'Turn on two-step sign-in' : mode === 'codes' ? 'New recovery codes' : 'Turn off two-step sign-in';
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={title}
      description={codes ? undefined : mode === 'on' ? 'Scan the code with your authenticator app, then enter the six digits it shows.' : mode === 'codes' ? 'Your old recovery codes stop working. Enter the current code from your authenticator app.' : 'Enter a code from your authenticator app, or a recovery code.'}>
      {codes ? <div className="flex flex-col gap-3"><RecoveryCodes codes={codes} /><Button onClick={onClose}>I have saved them</Button></div> : (
        <form className="flex flex-col gap-4" onSubmit={e => { e.preventDefault(); submit(); }}>
          {mode === 'on' && (!setup ? <Skeleton className="h-44" /> : (
            <div className="flex flex-col items-center gap-3">
              <QrCode text={setup.uri} />
              <p className="text-center text-sm text-muted-foreground">Cannot scan? Enter this key in the app: <span className="font-mono text-foreground">{setup.secret}</span></p>
            </div>
          ))}
          <Field>
            <FieldLabel htmlFor="otp">{mode === 'off' ? 'Code' : 'Six-digit code'}</FieldLabel>
            {mode === 'off' ? <Input id="otp" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} placeholder="123456 or abcd-2345" />
              : <Otp value={code} onChange={setCode} onComplete={v => submit(v)} />}
          </Field>
          <Button type="submit" variant={mode === 'off' ? 'destructive' : 'default'} disabled={busy || !code}>{busy && <Spinner />} {mode === 'on' ? 'Turn on' : mode === 'codes' ? 'Make new codes' : 'Turn off'}</Button>
        </form>
      )}
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- notifications

export const NOTE_CATEGORIES: [string, string, string][] = [
  ['applications', 'Applications', 'Applications, evaluations and connects in programmes you work on'],
  ['events', 'Events', 'Registrations, tickets and event changes'],
  ['meetings', 'Meetings', 'Meetings booked with you'],
  ['mentoring', 'Mentoring', 'Mentoring requests and sessions'],
  ['funding', 'Funding', 'Nominations and funding requests'],
  ['learning', 'Learning', 'Course enrolments and completions'],
  ['tasks', 'Tasks', 'Tasks assigned to you'],
  ['directory', 'Directory', 'Followed organisations, sourcing boards, saved searches and requests'],
];

function Notifications({ me }: { me: Me }) {
  const { refreshMe } = useApp();
  const [mute, setMute] = useState<string[]>(me.prefs?.mute ?? []);
  const toggle = async (k: string, on: boolean) => {
    const next = on ? mute.filter(m => m !== k) : [...mute, k];
    setMute(next);
    try { await put('/api/me/prefs', { mute: next }); refreshMe(); } catch (e) { setMute(mute); fail(e); }
  };
  return (
    <Card className="max-w-3xl">
      <CardHeader><CardTitle className="text-lg">In-app notifications</CardTitle><CardDescription>Choose what reaches your bell. Changes save at once. Sign-in and security notices always arrive. onenasscom sends no email notifications.</CardDescription></CardHeader>
      <CardContent>
        <ItemGroup className="divide-y rounded-lg border">
          {NOTE_CATEGORIES.map(([k, label, d]) => (
            <Item key={k} size="sm">
              <ItemContent><ItemTitle><label htmlFor={`n-${k}`}>{label}</label></ItemTitle><ItemDescription>{d}</ItemDescription></ItemContent>
              <ItemActions><Switch id={`n-${k}`} checked={!mute.includes(k)} onCheckedChange={v => toggle(k, v)} /></ItemActions>
            </Item>
          ))}
        </ItemGroup>
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------------------------------------------------- personal message templates

type Tpl = { id: string; name: string; subject: string; body: string; updated_at: number };
export const TEMPLATE_VARS: [string, string][] = [['organisation', 'Organisation name'], ['founders', 'Founders or key people'], ['location', 'City and country'], ['sector', 'Sector'], ['my_name', 'Your name']];

function Templates() {
  const [rows, setRows] = useState<Tpl[] | null>(null);
  const [edit, setEdit] = useState<Partial<Tpl> | null>(null);
  const [confirm, dialog] = useConfirm();
  const load = () => api('/api/me/templates').then(r => setRows(r.rows)).catch(fail);
  useEffect(() => { load(); }, []);
  const remove = async (t: Tpl) => {
    if (!(await confirm({ title: `Delete “${t.name}”?`, action: 'Delete', destructive: true }))) return;
    try { await del(`/api/me/templates/${t.id}`); ok('Template deleted'); load(); } catch (e) { fail(e); }
  };
  return (
    <Card className="max-w-3xl">
      {dialog}
      {edit && <TemplateDialog tpl={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      <CardHeader>
        <CardTitle className="text-lg">Message templates</CardTitle>
        <CardDescription>Your own outreach messages. On an organisation, Write a message fills them in for you to copy or open in your email app; onenasscom does not send them.</CardDescription>
        <CardAction><Button onClick={() => setEdit({ name: '', subject: '', body: '' })}><Plus /> New template</Button></CardAction>
      </CardHeader>
      <CardContent>
        {!rows ? <Skeleton className="h-20" /> : !rows.length ? (
          <Empty className="border"><EmptyHeader><EmptyTitle>No templates yet</EmptyTitle><EmptyDescription>Write an introduction or follow-up once and reuse it with each organisation.</EmptyDescription></EmptyHeader></Empty>
        ) : (
          <ItemGroup className="divide-y rounded-lg border">{rows.map(t => (
            <Item key={t.id} size="sm">
              <ItemContent><ItemTitle>{t.name}</ItemTitle><ItemDescription className="line-clamp-1">{t.subject || t.body}</ItemDescription></ItemContent>
              <ItemActions><Button variant="ghost" size="sm" onClick={() => setEdit(t)}>Edit</Button><Button variant="ghost" size="icon" aria-label={`Delete ${t.name}`} onClick={() => remove(t)}><Trash2 /></Button></ItemActions>
            </Item>
          ))}</ItemGroup>
        )}
      </CardContent>
    </Card>
  );
}

function TemplateDialog({ tpl, onClose, onSaved }: { tpl: Partial<Tpl>; onClose: () => void; onSaved: () => void }) {
  const [t, setT] = useState(tpl);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { tpl.id ? await patch(`/api/me/templates/${tpl.id}`, t) : await post('/api/me/templates', t); ok('Template saved'); onSaved(); } catch (err) { fail(err); }
    setBusy(false);
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={tpl.id ? 'Edit template' : 'New template'} className="sm:max-w-xl">
      <form onSubmit={save}>
        <FieldGroup>
          <Field><FieldLabel htmlFor="tp-name">Name</FieldLabel><Input id="tp-name" value={t.name ?? ''} onChange={e => setT({ ...t, name: e.target.value })} maxLength={80} placeholder="Introduction to a startup" /></Field>
          <Field><FieldLabel htmlFor="tp-subject">Subject</FieldLabel><Input id="tp-subject" value={t.subject ?? ''} onChange={e => setT({ ...t, subject: e.target.value })} maxLength={200} /></Field>
          <Field>
            <FieldLabel htmlFor="tp-body">Message</FieldLabel>
            <Textarea id="tp-body" rows={9} value={t.body ?? ''} onChange={e => setT({ ...t, body: e.target.value })} maxLength={5000} />
            <FieldDescription>Fill-ins: {TEMPLATE_VARS.map(([k, l], i) => <span key={k}>{i > 0 && ', '}<code className="text-foreground">{`{{${k}}}`}</code> ({l.toLowerCase()})</span>)}.</FieldDescription>
          </Field>
          <Button type="submit" disabled={busy || !t.name?.trim() || !t.body?.trim()}>{busy && <Spinner />} Save template</Button>
        </FieldGroup>
      </form>
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- saved guests

export type Guest = { id: string; first_name: string; last_name: string; email: string; phone: string; organization: string; designation: string };

function Guests() {
  const [rows, setRows] = useState<Guest[] | null>(null);
  const [edit, setEdit] = useState<Partial<Guest> | null>(null);
  const [confirm, dialog] = useConfirm();
  const load = () => api('/api/me/guests').then(r => setRows(r.rows)).catch(fail);
  useEffect(() => { load(); }, []);
  const remove = async (g: Guest) => {
    if (!(await confirm({ title: `Delete ${g.first_name} ${g.last_name}?`, description: 'Tickets already booked for them are not affected.', action: 'Delete', destructive: true }))) return;
    try { await del(`/api/me/guests/${g.id}`); ok('Guest deleted'); load(); } catch (e) { fail(e); }
  };
  return (
    <Card className="max-w-4xl">
      {dialog}
      {edit && <GuestDialog guest={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      <CardHeader>
        <CardTitle className="text-lg">Saved guests</CardTitle>
        <CardDescription>People you often book event tickets for. Pick them at checkout instead of typing their details again.</CardDescription>
        <CardAction><Button onClick={() => setEdit({})}><Plus /> Add guest</Button></CardAction>
      </CardHeader>
      <CardContent>
        {!rows ? <Skeleton className="h-20" /> : !rows.length ? <p className="text-sm text-muted-foreground">No saved guests yet.</p> : (
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader className="bg-muted"><TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead className="max-md:hidden">Organisation</TableHead><TableHead className="w-24" /></TableRow></TableHeader>
              <TableBody>{rows.map(g => (
                <TableRow key={g.id}>
                  <TableCell className="font-medium">{g.first_name} {g.last_name}{g.designation && <p className="text-xs font-normal text-muted-foreground">{g.designation}</p>}</TableCell>
                  <TableCell>{g.email}</TableCell>
                  <TableCell className="max-md:hidden">{g.organization}</TableCell>
                  <TableCell className="text-end"><Button variant="ghost" size="sm" onClick={() => setEdit(g)}>Edit</Button><Button variant="ghost" size="icon" aria-label="Delete guest" onClick={() => remove(g)}><Trash2 /></Button></TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function GuestDialog({ guest, onClose, onSaved }: { guest: Partial<Guest>; onClose: () => void; onSaved: () => void }) {
  const [g, setG] = useState<Partial<Guest>>(guest);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Guest) => (e: React.ChangeEvent<HTMLInputElement>) => setG({ ...g, [k]: e.target.value });
  const valid = !!(g.first_name?.trim() && g.last_name?.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.email?.trim() ?? ''));
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { guest.id ? await patch(`/api/me/guests/${guest.id}`, g) : await post('/api/me/guests', g); ok('Guest saved'); onSaved(); } catch (err) { fail(err); }
    setBusy(false);
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={guest.id ? 'Edit guest' : 'Add guest'}>
      <form onSubmit={save}>
        <FieldGroup>
          <div className="grid grid-cols-2 gap-3">
            <Field><FieldLabel htmlFor="g-f">First name</FieldLabel><Input id="g-f" value={g.first_name ?? ''} onChange={set('first_name')} maxLength={60} /></Field>
            <Field><FieldLabel htmlFor="g-l">Last name</FieldLabel><Input id="g-l" value={g.last_name ?? ''} onChange={set('last_name')} maxLength={60} /></Field>
          </div>
          <Field><FieldLabel htmlFor="g-e">Email</FieldLabel><Input id="g-e" type="email" value={g.email ?? ''} onChange={set('email')} maxLength={254} /></Field>
          <Field><FieldLabel htmlFor="g-p">Phone</FieldLabel><Input id="g-p" type="tel" value={g.phone ?? ''} onChange={set('phone')} maxLength={20} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field><FieldLabel htmlFor="g-o">Organisation</FieldLabel><Input id="g-o" value={g.organization ?? ''} onChange={set('organization')} maxLength={120} /></Field>
            <Field><FieldLabel htmlFor="g-d">Designation</FieldLabel><Input id="g-d" value={g.designation ?? ''} onChange={set('designation')} maxLength={120} /></Field>
          </div>
          <Button type="submit" disabled={busy || !valid}>{busy && <Spinner />} Save guest</Button>
        </FieldGroup>
      </form>
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- orders and exports

function Orders() {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { api('/api/portal/orders').then(r => setRows(r.orders.filter((o: any) => o.status !== 'incomplete'))).catch(() => setRows([])); }, []);
  return (
    <Card className="max-w-4xl">
      <CardHeader><CardTitle className="text-lg">Orders and tickets</CardTitle><CardDescription>Event tickets you booked with this account. Open an order for its tickets and printable receipt.</CardDescription></CardHeader>
      <CardContent>
        {!rows ? <Skeleton className="h-20" /> : !rows.length ? <p className="text-sm text-muted-foreground">No orders yet.</p> : (
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader className="bg-muted"><TableRow><TableHead>Event</TableHead><TableHead>Order</TableHead><TableHead className="max-md:hidden">Event date</TableHead><TableHead className="text-end">Tickets</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
              <TableBody>{rows.map(o => (
                <TableRow key={o.id}>
                  <TableCell className="font-medium"><a className="hover:underline" href={`/e/${o.event_id}`}>{o.title}</a></TableCell>
                  <TableCell className="tabular-nums">{o.number}</TableCell>
                  <TableCell className="max-md:hidden">{o.starts_at ? date(o.starts_at) : 'To be announced'}</TableCell>
                  <TableCell className="text-end tabular-nums">{num(o.tickets)}</TableCell>
                  <TableCell>{pill(o.status, ORDER[o.status] ?? o.status)}</TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

type ExportRow = { id: string; label: string; path: string; table_id: string; fields: string[]; rows: number; format: string; scope: string; at: number; user_name: string ; status?: 'preparing' | 'done' | 'failed'; file_id?: string | null };
function Exports({ admin }: { admin: boolean }) {
  const [all, setAll] = useState(false);
  const [rows, setRows] = useState<ExportRow[] | null>(null);
  useEffect(() => { setRows(null); api(`/api/exports${all ? '?all=1' : ''}`).then(r => setRows(r.rows)).catch(fail); }, [all]);
  const again = (e: ExportRow) => { sessionStorage.setItem(`export:${e.table_id}`, JSON.stringify(e.fields)); const u = new URL(e.path, location.origin); u.searchParams.set('export', e.table_id); navigate(u.pathname + u.search); };
  const filters = (path: string) => { const p = new URLSearchParams(path.split('?')[1] ?? ''); p.delete('export'); return [...p].map(([k, v]) => `${k}: ${v}`).join(', ') || 'No filters'; };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Exports</CardTitle>
        <CardDescription>Every export is logged with its filters and fields. Open one again to repeat it with today's data.</CardDescription>
        {admin && <CardAction><Button variant="outline" size="sm" onClick={() => setAll(!all)}>{all ? 'Show only mine' : "Show everyone's"}</Button></CardAction>}
      </CardHeader>
      <CardContent>
        {!rows ? <Skeleton className="h-20" /> : !rows.length ? <p className="text-sm text-muted-foreground">No exports yet.</p> : (
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader className="bg-muted"><TableRow><TableHead>When</TableHead>{all && <TableHead>By</TableHead>}<TableHead>What</TableHead><TableHead className="max-md:hidden">Filters</TableHead><TableHead className="text-end">Rows</TableHead><TableHead className="max-md:hidden">Fields</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>{rows.map(e => (
                <TableRow key={e.id}>
                  <TableCell className="tabular-nums">{dateTime(e.at)}</TableCell>
                  {all && <TableCell>{e.user_name}</TableCell>}
                  <TableCell>{e.label}<p className="text-xs text-muted-foreground">{e.format === 'xlsx' ? 'Excel' : 'CSV'}, {e.scope === 'selected' ? 'selected rows' : 'whole list'}</p></TableCell>
                  <TableCell className="max-w-64 whitespace-normal text-muted-foreground max-md:hidden">{filters(e.path)}</TableCell>
                  <TableCell className="text-end tabular-nums">{num(e.rows)}</TableCell>
                  <TableCell className="max-md:hidden">{e.fields.length}</TableCell>
                  <TableCell className="text-end whitespace-nowrap">{e.status === 'preparing' ? <span className="text-xs text-muted-foreground">Preparing</span> : e.status === 'failed' ? <span className="text-xs text-muted-foreground">Failed</span> : e.file_id ? <Button variant="ghost" size="sm" asChild><a href={`/api/files/${e.file_id}`} download>Download</a></Button> : null}
                    <Button variant="ghost" size="sm" onClick={() => again(e)}>Open again</Button></TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

