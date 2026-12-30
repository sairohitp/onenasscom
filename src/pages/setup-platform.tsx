import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, ok, useApp } from '@/lib/app';
import { ago, date } from '@/lib/format';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { useConfirm } from '@/components/app/states';

// Setup pages of wave 6 (feature repository: setup.domains, setup.api, account.privacy).

const copy = (v: string) => navigator.clipboard.writeText(v).then(() => ok('Copied'));
const when = (ms: number) => date(new Date(ms).toISOString().slice(0, 10));

/** Asks for the item's name to be typed before a delete that cannot be undone. */
function TypedConfirm({ title, word, action, onClose, onConfirm }: { title: string; word: string; action: string; onClose: () => void; onConfirm: (typed: string) => void }) {
  const [typed, setTyped] = useState('');
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={title} description={<>Type <span className="font-medium text-foreground">{word}</span> to confirm.</>}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="destructive" disabled={typed !== word} onClick={() => onConfirm(typed)}>{action}</Button></>}>
      <Input aria-label="Confirmation" value={typed} onChange={x => setTyped(x.target.value)} autoFocus />
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- domains

type Domain = { id: string; hostname: string; title: string; status: 'pending' | 'verified' | 'failed'; is_primary: number; checked_at: number | null; verified_at: number | null;
  record: { type: string; name: string; value: string }; target: string };
const DSTATUS = { pending: 'Not checked yet', verified: 'Verified', failed: 'Record not found' };

export function SetupDomains() {
  const { me } = useApp();
  const owner = me.role === 'owner';
  const [rows, setRows] = useState<Domain[] | null>(null);
  const [host, setHost] = useState('');
  const [removing, setRemoving] = useState<Domain | null>(null);
  useCrumbs([{ label: 'Setup', to: '/setup' }, { label: 'Domains' }]);
  const load = () => api<{ domains: Domain[] }>('/api/settings/domains').then(r => setRows(r.domains)).catch(fail);
  useEffect(() => { load(); }, []);
  const add = (x: React.FormEvent) => { x.preventDefault(); post('/api/settings/domains', { hostname: host }).then(() => { setHost(''); load(); }).catch(fail); };
  const verify = (d: Domain) => post<{ verified: boolean }>(`/api/settings/domains/${d.id}/verify`).then(r => { r.verified ? ok(`${d.hostname} is verified`) : fail(new Error('The TXT record was not found yet. DNS changes can take up to an hour.')); load(); }).catch(fail);
  return (
    <Page>
      <PageHeader title="Domains" description="Prove you own a domain before it is used for the public site. Only the superadmin can add or remove domains." />
      <Alert><AlertTitle>Serving the site on a domain needs one step in Cloudflare</AlertTitle>
        <AlertDescription>Verification here proves ownership. To serve onenasscom on the domain, it is added as a custom domain of the Worker in Cloudflare (or through Cloudflare for SaaS when the domain is on another provider), which issues its certificate.</AlertDescription></Alert>
      <Card><CardHeader><CardTitle>Domains</CardTitle><CardDescription>Add a CNAME from the domain to {rows?.[0]?.target ?? location.host}, and the TXT record shown, at your DNS provider.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-4">
          {rows && !rows.length && <p className="text-muted-foreground">No extra domains. The site runs on {location.host}.</p>}
          {rows?.map(d => (
            <div key={d.id} className="flex flex-col gap-2 rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-2"><span className="me-auto font-medium">{d.hostname}</span>
                {!!d.is_primary && <Badge variant="outline" className="font-normal">Primary</Badge>}
                <Badge variant="outline" className="font-normal">{DSTATUS[d.status]}</Badge>
                {owner && <Button variant="outline" size="sm" onClick={() => verify(d)}>Check now</Button>}
                {owner && d.status === 'verified' && !d.is_primary && <Button variant="ghost" size="sm" onClick={() => patch(`/api/settings/domains/${d.id}`, { is_primary: true }).then(load).catch(fail)}>Make primary</Button>}
                {owner && <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove ${d.hostname}`} onClick={() => setRemoving(d)}><Trash2 /></Button>}</div>
              {d.status !== 'verified' && <Table><TableHeader><TableRow><TableHead>Type</TableHead><TableHead>Name</TableHead><TableHead>Value</TableHead></TableRow></TableHeader>
                <TableBody><TableRow><TableCell>{d.record.type}</TableCell>
                  <TableCell><Button variant="ghost" size="sm" className="font-mono text-xs" onClick={() => copy(d.record.name)}><Copy /> {d.record.name}</Button></TableCell>
                  <TableCell><Button variant="ghost" size="sm" className="font-mono text-xs" onClick={() => copy(d.record.value)}><Copy /> {d.record.value}</Button></TableCell></TableRow></TableBody></Table>}
              <p className="text-xs text-muted-foreground">{d.verified_at ? `Verified ${when(d.verified_at)}` : d.checked_at ? `Last checked ${ago(d.checked_at)}` : 'Add the record, then choose Check now.'}</p>
            </div>
          ))}
        </CardContent>
        {owner && <CardFooter><form onSubmit={add} className="flex w-full max-w-md gap-2"><Input aria-label="Domain" placeholder="events.example.org" value={host} onChange={x => setHost(x.target.value)} required />
          <Button type="submit" variant="outline"><Plus /> Add domain</Button></form></CardFooter>}</Card>
      {removing && <TypedConfirm title={`Remove ${removing.hostname}?`} word={removing.hostname} action="Remove domain" onClose={() => setRemoving(null)}
        onConfirm={t => api(`/api/settings/domains/${removing.id}`, { method: 'DELETE', body: { confirm: t } }).then(() => { setRemoving(null); load(); }).catch(fail)} />}
    </Page>
  );
}

// ---------------------------------------------------------------------------------------------- public site: menu and content pages

type MenuItem = { id: string; title: string; kind: 'link' | 'page'; url: string; page: string };
type Menu = { sections: Record<string, boolean>; items: MenuItem[] };
type SitePage = { id: string; slug: string; title: string; body: string; updated_at: number };
const SECTIONS: [string, string][] = [['repositories', 'Repositories'], ['calls', 'Open calls'], ['events', 'Upcoming events'], ['calendar', 'Public calendar link'], ['directories', 'Public directories']];

export function SetupPublicSite() {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [pages, setPages] = useState<SitePage[]>([]);
  const [editing, setEditing] = useState<Partial<SitePage> | null>(null);
  const [removing, setRemoving] = useState<SitePage | null>(null);
  useCrumbs([{ label: 'Setup', to: '/setup' }, { label: 'Public site' }]);
  const load = () => Promise.all([api('/api/settings'), api<{ pages: SitePage[] }>('/api/settings/pages')]).then(([s, p]) => { setMenu(s.settings.public_menu); setPages(p.pages); }).catch(fail);
  useEffect(() => { load(); }, []);
  if (!menu) return <Page><PageHeader title="Public site" /></Page>;
  const setItems = (items: MenuItem[]) => setMenu({ ...menu, items });
  const move = (i: number, d: number) => { const n = [...menu.items]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j]!, n[i]!]; setItems(n); };
  const save = () => patch('/api/settings', { public_menu: menu }).then(r => { setMenu(r.settings.public_menu); ok('Menu saved'); }).catch(fail);
  return (
    <Page>
      <PageHeader title="Public site" description="What visitors see on the public pages: the home sections, the menu, and your own content pages." />
      <Card><CardHeader><CardTitle>Home sections</CardTitle><CardDescription>Switch off a section to hide it from the home page and menu.</CardDescription></CardHeader>
        <CardContent><FieldGroup>{SECTIONS.map(([k, l]) => (
          <Field key={k} orientation="horizontal"><Switch id={`sec-${k}`} checked={menu.sections[k] !== false} onCheckedChange={c => setMenu({ ...menu, sections: { ...menu.sections, [k]: c } })} />
            <FieldContent><FieldLabel htmlFor={`sec-${k}`}>{l}</FieldLabel></FieldContent></Field>
        ))}</FieldGroup></CardContent></Card>
      <Card><CardHeader><CardTitle>Menu items</CardTitle><CardDescription>Up to eight, shown in the header and footer. Each opens a content page or a link.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-2">
          {!menu.items.length && <p className="text-muted-foreground">No extra items.</p>}
          {menu.items.map((it, i) => (
            <div key={it.id} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
              <Input aria-label="Title" className="w-44" maxLength={30} value={it.title} onChange={x => setItems(menu.items.map(y => y.id === it.id ? { ...y, title: x.target.value } : y))} />
              <Select value={it.kind} onValueChange={k => setItems(menu.items.map(y => y.id === it.id ? { ...y, kind: k as MenuItem['kind'] } : y))}><SelectTrigger aria-label="Opens" className="w-36"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="page">Content page</SelectItem><SelectItem value="link">Link</SelectItem></SelectContent></Select>
              {it.kind === 'page' ? <Select value={it.page || undefined} onValueChange={p => setItems(menu.items.map(y => y.id === it.id ? { ...y, page: p } : y))}>
                <SelectTrigger aria-label="Page" className="w-48"><SelectValue placeholder="Choose a page" /></SelectTrigger>
                <SelectContent>{pages.map(p => <SelectItem key={p.id} value={p.slug}>{p.title}</SelectItem>)}</SelectContent></Select>
                : <Input aria-label="Link" className="min-w-56 flex-1" type="url" placeholder="https://" value={it.url} onChange={x => setItems(menu.items.map(y => y.id === it.id ? { ...y, url: x.target.value } : y))} />}
              <div className="ms-auto flex">
                <Button variant="ghost" size="icon" className="size-8" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label="Move down" disabled={i === menu.items.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove ${it.title}`} onClick={() => setItems(menu.items.filter(y => y.id !== it.id))}><Trash2 /></Button></div>
            </div>
          ))}
        </CardContent>
        <CardFooter className="gap-2"><Button variant="outline" disabled={menu.items.length >= 8} onClick={() => setItems([...menu.items, { id: crypto.randomUUID(), title: '', kind: pages.length ? 'page' : 'link', url: '', page: '' }])}><Plus /> Add item</Button>
          <Button onClick={save}>Save menu and sections</Button></CardFooter></Card>
      <Card><CardHeader><CardTitle>Content pages</CardTitle><CardDescription>Plain pages at {location.host}/p/address, such as About, Privacy or Contact.</CardDescription></CardHeader>
        <CardContent>{pages.length ? <ul className="flex flex-col divide-y rounded-md border">{pages.map(p => (
          <li key={p.id} className="flex items-center gap-2 px-3 py-1.5"><span className="me-auto">{p.title} <span className="text-muted-foreground">/p/{p.slug}</span></span>
            <Button variant="ghost" size="sm" onClick={() => setEditing(p)}><Pencil /> Edit</Button>
            <Button variant="ghost" size="icon" className="size-8" aria-label={`Delete ${p.title}`} onClick={() => setRemoving(p)}><Trash2 /></Button></li>
        ))}</ul> : <p className="text-muted-foreground">No content pages yet.</p>}</CardContent>
        <CardFooter><Button variant="outline" onClick={() => setEditing({})}><Plus /> Add page</Button></CardFooter></Card>
      {editing && <SitePageDialog page={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {removing && <TypedConfirm title={`Delete the page ${removing.title}?`} word={removing.title} action="Delete page" onClose={() => setRemoving(null)}
        onConfirm={t => api(`/api/settings/pages/${removing.id}`, { method: 'DELETE', body: { confirm: t } }).then(() => { setRemoving(null); load(); }).catch(fail)} />}
    </Page>
  );
}

function SitePageDialog({ page, onClose, onSaved }: { page: Partial<SitePage>; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ title: page.title ?? '', slug: page.slug ?? '', body: page.body ?? '' });
  const save = () => (page.id ? patch(`/api/settings/pages/${page.id}`, v) : post('/api/settings/pages', v)).then(() => { ok('Page saved'); onSaved(); }).catch(fail);
  const auto = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={page.id ? 'Edit page' : 'Add page'} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="sp-t">Title</FieldLabel><Input id="sp-t" maxLength={30} value={v.title} onChange={x => setV({ ...v, title: x.target.value, slug: page.id || v.slug !== auto(v.title) ? v.slug : auto(x.target.value) })} /></Field>
        <Field><FieldLabel htmlFor="sp-s">Address</FieldLabel><Input id="sp-s" maxLength={60} value={v.slug} onChange={x => setV({ ...v, slug: x.target.value.toLowerCase() })} /><FieldDescription>{location.host}/p/{v.slug || 'address'}</FieldDescription></Field>
        <Field><FieldLabel htmlFor="sp-b">Text</FieldLabel><Textarea id="sp-b" rows={12} maxLength={50000} value={v.body} onChange={x => setV({ ...v, body: x.target.value })} /><FieldDescription>Plain text. Line breaks are kept.</FieldDescription></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- developers: apps and webhooks

type App = { id: string; name: string; callback_url: string; logo_url: string; description: string; creator: string; created_at: number };
type Hook = { id: string; url: string; event_id: string | null; event: string | null; active: number; created_at: number; last_status: number | null; last_at: number | null; failures: number };
type Delivery = { webhook_id: string; topic: string; status: number | null; error: string; at: number };

export function SetupDevelopers() {
  const [apps, setApps] = useState<App[]>([]);
  const [hooks, setHooks] = useState<{ webhooks: Hook[]; deliveries: Delivery[] } | null>(null);
  const [events, setEvents] = useState<{ id: string; title: string }[]>([]);
  const [editing, setEditing] = useState<Partial<App> | null>(null);
  const [hookUrl, setHookUrl] = useState('');
  const [hookEvent, setHookEvent] = useState('all');
  const [secret, setSecret] = useState('');
  const [confirm, confirmDialog] = useConfirm();
  useCrumbs([{ label: 'Setup', to: '/setup' }, { label: 'Developers' }]);
  const load = () => Promise.all([api<{ apps: App[] }>('/api/settings/apps'), api('/api/settings/webhooks')]).then(([a, h]) => { setApps(a.apps); setHooks(h); }).catch(fail);
  useEffect(() => { load(); api<{ events: { id: string; title: string }[] }>('/api/events').then(r => setEvents(r.events)).catch(() => {}); }, []);
  const addHook = (x: React.FormEvent) => { x.preventDefault(); post<{ secret: string }>('/api/settings/webhooks', { url: hookUrl, event_id: hookEvent === 'all' ? '' : hookEvent }).then(r => { setSecret(r.secret); setHookUrl(''); load(); }).catch(fail); };
  const test = (h: Hook) => post<{ ok: boolean; status: number | null }>(`/api/settings/webhooks/${h.id}/test`).then(r => { r.ok ? ok(`Delivered (${r.status})`) : fail(new Error(`Not delivered${r.status ? ` (${r.status})` : ''}`)); load(); }).catch(fail);
  const removeHook = async (h: Hook) => { if (await confirm({ title: 'Remove this webhook?', description: h.url, action: 'Remove', destructive: true })) del(`/api/settings/webhooks/${h.id}`).then(load).catch(fail); };
  const removeApp = async (a: App) => { if (await confirm({ title: `Remove ${a.name}?`, action: 'Remove', destructive: true })) del(`/api/settings/apps/${a.id}`).then(load).catch(fail); };
  return (
    <Page>
      <PageHeader title="Developers" description="Connect other systems: registered apps, webhooks for new registrations, and personal API tokens under Account, API access." />
      {secret && <Alert><AlertTitle>Copy the signing secret now</AlertTitle><AlertDescription className="flex flex-col gap-2">It is shown once. The receiving system checks the x-onenasscom-signature header: sha256= followed by the HMAC-SHA256 of the request body with this secret.
        <div className="flex gap-2"><Input readOnly value={secret} className="font-mono text-xs" onFocus={x => x.currentTarget.select()} /><Button variant="outline" size="icon" aria-label="Copy secret" onClick={() => copy(secret)}><Copy /></Button></div></AlertDescription></Alert>}
      <Card><CardHeader><CardTitle>Webhooks</CardTitle><CardDescription>onenasscom posts JSON to these addresses when a registration is created (topic registration.created). A webhook switches off after 20 failed deliveries in a row.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-4">
          {hooks && !hooks.webhooks.length && <p className="text-muted-foreground">No webhooks yet.</p>}
          {!!hooks?.webhooks.length && <Table><TableHeader><TableRow><TableHead>Address</TableHead><TableHead>Events</TableHead><TableHead>Last delivery</TableHead><TableHead>On</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{hooks.webhooks.map(h => (
              <TableRow key={h.id}><TableCell className="max-w-72 truncate font-mono text-xs">{h.url}</TableCell><TableCell>{h.event ?? 'Every event'}</TableCell>
                <TableCell>{h.last_at ? `${h.last_status ?? 'No answer'}, ${ago(h.last_at)}` : 'None yet'}{h.failures > 0 && <span className="block text-xs text-muted-foreground">{h.failures} failed in a row</span>}</TableCell>
                <TableCell><Switch aria-label="Webhook on" checked={!!h.active} onCheckedChange={c => patch(`/api/settings/webhooks/${h.id}`, { active: c }).then(load).catch(fail)} /></TableCell>
                <TableCell className="text-right whitespace-nowrap"><Button variant="ghost" size="sm" onClick={() => test(h)}><Send /> Test</Button>
                  <Button variant="ghost" size="icon" className="size-8" aria-label="Remove webhook" onClick={() => removeHook(h)}><Trash2 /></Button></TableCell></TableRow>
            ))}</TableBody></Table>}
          <form onSubmit={addHook} className="flex flex-wrap gap-2">
            <Input aria-label="Webhook address" type="url" className="min-w-64 flex-1" placeholder="https://example.org/hooks/onenasscom" value={hookUrl} onChange={x => setHookUrl(x.target.value)} required />
            <Select value={hookEvent} onValueChange={setHookEvent}><SelectTrigger aria-label="For" className="w-56"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Every event</SelectItem>{events.map(e => <SelectItem key={e.id} value={e.id}>{e.title}</SelectItem>)}</SelectContent></Select>
            <Button type="submit" variant="outline"><Plus /> Add webhook</Button>
          </form>
        </CardContent></Card>
      {!!hooks?.deliveries.length && <Card><CardHeader><CardTitle>Recent deliveries</CardTitle></CardHeader>
        <CardContent><Table><TableHeader><TableRow><TableHead>When</TableHead><TableHead>Topic</TableHead><TableHead>Answer</TableHead><TableHead>Address</TableHead></TableRow></TableHeader>
          <TableBody>{hooks.deliveries.map((d, i) => <TableRow key={i}><TableCell>{ago(d.at)}</TableCell><TableCell>{d.topic}</TableCell><TableCell>{d.status ?? d.error ?? 'No answer'}</TableCell>
            <TableCell className="max-w-64 truncate font-mono text-xs">{hooks.webhooks.find(h => h.id === d.webhook_id)?.url ?? 'Removed'}</TableCell></TableRow>)}</TableBody></Table></CardContent></Card>}
      <Card><CardHeader><CardTitle>Registered apps</CardTitle><CardDescription>Systems that use the API on behalf of staff, listed so everyone knows what is connected and where it sends people back to.</CardDescription></CardHeader>
        <CardContent>{apps.length ? <ul className="flex flex-col divide-y rounded-md border">{apps.map(a => (
          <li key={a.id} className="flex items-center gap-2 px-3 py-2"><div className="me-auto min-w-0"><p className="font-medium">{a.name}</p><p className="truncate text-xs text-muted-foreground">{a.callback_url}{a.creator ? `. Added by ${a.creator}` : ''}</p></div>
            <Button variant="ghost" size="sm" onClick={() => setEditing(a)}><Pencil /> Edit</Button>
            <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove ${a.name}`} onClick={() => removeApp(a)}><Trash2 /></Button></li>
        ))}</ul> : <p className="text-muted-foreground">No apps registered.</p>}</CardContent>
        <CardFooter><Button variant="outline" onClick={() => setEditing({})}><Plus /> Register app</Button></CardFooter></Card>
      {editing && <AppDialog app={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {confirmDialog}
    </Page>
  );
}

function AppDialog({ app, onClose, onSaved }: { app: Partial<App>; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ name: app.name ?? '', callback_url: app.callback_url ?? '', logo_url: app.logo_url ?? '', description: app.description ?? '' });
  const save = () => (app.id ? patch(`/api/settings/apps/${app.id}`, v) : post('/api/settings/apps', v)).then(() => { ok('App saved'); onSaved(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={app.id ? 'Edit app' : 'Register app'} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="ap-n">Name</FieldLabel><Input id="ap-n" maxLength={80} value={v.name} onChange={x => setV({ ...v, name: x.target.value })} /></Field>
        <Field><FieldLabel htmlFor="ap-c">Callback address</FieldLabel><Input id="ap-c" type="url" maxLength={500} placeholder="https://" value={v.callback_url} onChange={x => setV({ ...v, callback_url: x.target.value })} /></Field>
        <Field><FieldLabel htmlFor="ap-l">Logo link (optional)</FieldLabel><Input id="ap-l" type="url" maxLength={500} placeholder="https://" value={v.logo_url} onChange={x => setV({ ...v, logo_url: x.target.value })} /></Field>
        <Field><FieldLabel htmlFor="ap-d">What it does</FieldLabel><Textarea id="ap-d" rows={3} maxLength={500} value={v.description} onChange={x => setV({ ...v, description: x.target.value })} /></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- privacy

type Req = { id: string; user_id: string; email: string; name: string; reason: string; status: string; note: string; requested_at: number; decided_at: number | null; decider: string | null };
type Retention = { sign_ins: number; notifications: number; audit: number; event_chat: number };

export function SetupPrivacy() {
  const [rows, setRows] = useState<Req[] | null>(null);
  const [ret, setRet] = useState<Retention | null>(null);
  const [acting, setActing] = useState<{ r: Req; action: 'approve' | 'decline' } | null>(null);
  useCrumbs([{ label: 'Setup', to: '/setup' }, { label: 'Privacy' }]);
  const load = () => Promise.all([api<{ requests: Req[] }>('/api/settings/deletion-requests'), api('/api/settings')]).then(([a, s]) => { setRows(a.requests); setRet(s.settings.retention); }).catch(fail);
  useEffect(() => { load(); }, []);
  const saveRet = () => patch('/api/settings', { retention: ret }).then(r => { setRet(r.settings.retention); ok('Retention saved. It applies from tonight\'s run at 03:00 IST.'); }).catch(fail);
  return (
    <Page>
      <PageHeader title="Privacy" description="Account deletion requests, and how long records are kept. People download their own data from Account, My data." />
      <Card><CardHeader><CardTitle>Deletion requests</CardTitle><CardDescription>Carrying out a request signs the person out, removes their personal details and switches the account off. Paid orders keep the buyer's name and email for tax records.</CardDescription></CardHeader>
        <CardContent>{rows && !rows.length ? <p className="text-muted-foreground">No requests.</p> : rows && <Table><TableHeader><TableRow><TableHead>Person</TableHead><TableHead>Reason</TableHead><TableHead>Asked</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>{rows.map(r => (
            <TableRow key={r.id}><TableCell>{r.name}<span className="block text-xs text-muted-foreground">{r.email}</span></TableCell><TableCell className="max-w-64 whitespace-pre-line">{r.reason || 'None given'}</TableCell>
              <TableCell>{when(r.requested_at)}</TableCell><TableCell>{r.status === 'requested' ? 'Waiting' : `${r.status[0]!.toUpperCase()}${r.status.slice(1)}${r.decider ? ` by ${r.decider}` : ''}`}{r.note && <span className="block text-xs text-muted-foreground">{r.note}</span>}</TableCell>
              <TableCell className="text-right whitespace-nowrap">{r.status === 'requested' && <><Button variant="ghost" size="sm" onClick={() => setActing({ r, action: 'decline' })}>Decline</Button>
                <Button variant="destructive" size="sm" onClick={() => setActing({ r, action: 'approve' })}>Delete account</Button></>}</TableCell></TableRow>
          ))}</TableBody></Table>}</CardContent></Card>
      {ret && <Card><CardHeader><CardTitle>Retention</CardTitle><CardDescription>Records older than these are removed once a day at 03:00 IST. People see these periods on My data.</CardDescription></CardHeader>
        <CardContent><FieldGroup className="grid gap-4 sm:grid-cols-2">{([['sign_ins', 'Sign-in history', 30], ['notifications', 'Notifications', 30], ['event_chat', 'Event chat messages', 30], ['audit', 'Security audit log', 365]] as [keyof Retention, string, number][]).map(([k, l, min]) => (
          <Field key={k}><FieldLabel htmlFor={`rt-${k}`}>{l} (days)</FieldLabel><Input id={`rt-${k}`} type="number" min={min} max={3650} value={ret[k]} onChange={x => setRet({ ...ret, [k]: Number(x.target.value) })} /><FieldDescription>{min} to 3650 days.</FieldDescription></Field>
        ))}</FieldGroup></CardContent>
        <CardFooter><Button onClick={saveRet}>Save retention</Button></CardFooter></Card>}
      {acting && <DecideDialog {...acting} onClose={() => setActing(null)} onDone={() => { setActing(null); load(); }} />}
    </Page>
  );
}

function DecideDialog({ r, action, onClose, onDone }: { r: Req; action: 'approve' | 'decline'; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [typed, setTyped] = useState('');
  const go = () => post(`/api/settings/deletion-requests/${r.id}`, { action, note }).then(() => { ok(action === 'approve' ? 'Account deleted' : 'Request declined'); onDone(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={action === 'approve' ? `Delete ${r.name}'s account?` : `Decline ${r.name}'s request?`}
      description={action === 'approve' ? <>This cannot be undone. Type <span className="font-medium text-foreground">{r.email}</span> to confirm.</> : 'They see your reason on My data.'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant={action === 'approve' ? 'destructive' : 'default'} disabled={action === 'approve' ? typed !== r.email : !note.trim()} onClick={go}>{action === 'approve' ? 'Delete account' : 'Decline'}</Button></>}>
      <FieldGroup>
        {action === 'approve' && <Input aria-label="Confirmation" value={typed} onChange={x => setTyped(x.target.value)} />}
        <Field><FieldLabel htmlFor="dd-n">{action === 'approve' ? 'Note (optional)' : 'Reason'}</FieldLabel><Textarea id="dd-n" rows={2} maxLength={1000} value={note} onChange={x => setNote(x.target.value)} /></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}
