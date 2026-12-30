import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Download, ExternalLink, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import { api, del, patch, post, upload } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { download, toCsv } from '@/lib/csv';
import { ago, date, num } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSeparator, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { useConfirm } from '@/components/app/states';

// The event studio: appearance, promotion, previews, the event's team and attendance credits (feature repository:
// events.appearance, events.promotion, events.preview, events.team, events.pd-hours).

export type StudioEvent = { id: string; title: string; status: string; theme?: string; header_file?: string | null; footer_file?: string | null; custom_css?: string; show_speakers?: number;
  page_tabs?: string; landing_tab?: string; chat_on?: number; directory_on?: number; tags?: string; credit_label?: string; credit_rule?: string; credit_rate?: number; certificate_on?: number;
  signatory?: string; starts_at: string | null; ends_at: string | null };
type PageRow = { id: string; title: string; body: string };
const TAB_LABEL: Record<string, string> = { about: 'About', schedule: 'Schedule', speakers: 'Speakers', sponsors: 'Sponsors', people: 'People (attendee list)', chat: 'Chat' };
const BUILT_IN = ['about', 'schedule', 'speakers', 'sponsors', 'people', 'chat'];

function ImagePick({ id, label, hint, value, eventId, disabled, onChange }: { id: string; label: string; hint: string; value: string | null | undefined; eventId: string; disabled: boolean; onChange: (v: string | null) => void }) {
  return (
    <Field><FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex flex-wrap items-center gap-2">
        <Input id={id} type="file" accept="image/png,image/jpeg,image/webp" className="max-w-xs" disabled={disabled} onChange={async x => {
          const f = x.target.files?.[0]; x.target.value = '';
          if (!f) return;
          if (!f.type.startsWith('image/')) return fail(new Error('Choose a PNG, JPEG or WebP image'));
          try { const r = await upload(f, 'event', eventId); onChange(r.id); ok('Image uploaded. Save to keep it.'); } catch (err) { fail(err); }
        }} />
        {value && <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(null)}><Trash2 /> Remove</Button>}
      </div>
      <FieldDescription>{value ? 'An image is set. ' : ''}{hint}</FieldDescription></Field>
  );
}

/** Theme, header and footer images, tab order and landing tab, custom pages, custom CSS and the attendee features. */
export function EventAppearance({ e, admin, onSaved }: { e: StudioEvent; admin: boolean; onSaved: () => void }) {
  const [v, setV] = useState({ theme: e.theme || 'default', header_file: e.header_file ?? null, footer_file: e.footer_file ?? null, custom_css: e.custom_css ?? '', show_speakers: e.show_speakers ?? 1,
    chat_on: e.chat_on ?? 0, directory_on: e.directory_on ?? 0, landing_tab: e.landing_tab || 'about' });
  const [tabs, setTabs] = useState<{ key: string; hidden: boolean }[]>([]);
  const [pages, setPages] = useState<PageRow[]>([]);
  const [editing, setEditing] = useState<Partial<PageRow> | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const set = (x: Partial<typeof v>) => setV(o => ({ ...o, ...x }));
  const loadPages = () => api<{ pages: PageRow[] }>(`/api/events/${e.id}/pages`).then(r => {
    setPages(r.pages);
    const known = [...BUILT_IN, ...r.pages.map(p => `page:${p.id}`)];
    const stored = (JSON.parse(e.page_tabs || '[]') as { key: string; hidden: boolean }[]).filter(t => known.includes(t.key));
    setTabs(t => {
      const base = t.length ? t.filter(x => known.includes(x.key)) : stored;
      return [...base, ...known.filter(k => !base.some(x => x.key === k)).map(key => ({ key, hidden: false }))];
    });
  }).catch(fail);
  useEffect(() => { loadPages(); }, [e.id]);
  const label = (k: string) => TAB_LABEL[k] ?? pages.find(p => `page:${p.id}` === k)?.title ?? 'Page';
  const move = (i: number, d: number) => setTabs(t => { const n = [...t]; const j = i + d; if (j < 0 || j >= n.length) return t; [n[i], n[j]] = [n[j]!, n[i]!]; return n; });
  const save = () => patch(`/api/events/${e.id}`, { ...v, page_tabs: tabs }).then(onSaved).then(() => ok('Appearance saved')).catch(fail);
  const removePage = async (p: PageRow) => {
    if (!await confirm({ title: `Delete the page ${p.title}?`, description: 'Its tab goes from the public page.', action: 'Delete page', destructive: true })) return;
    del(`/api/event-pages/${p.id}`).then(() => { setTabs(t => t.filter(x => x.key !== `page:${p.id}`)); loadPages(); onSaved(); }).catch(fail);
  };
  const off = !admin;
  const visible = tabs.filter(t => !t.hidden && (t.key !== 'people' || v.directory_on) && (t.key !== 'chat' || v.chat_on));
  return (
    <div className="flex flex-col gap-6">
      <Card><CardHeader><CardTitle>Look</CardTitle><CardDescription>How the public event page looks. Preview shows the result before you share it.</CardDescription></CardHeader>
        <CardContent><FieldGroup>
          <FieldSet><FieldLegend variant="label">Theme</FieldLegend>
            <RadioGroup value={v.theme} onValueChange={t => set({ theme: t })} disabled={off} className="grid gap-2 sm:grid-cols-3">
              {([['default', 'Standard', 'Banner on top, then the details.'], ['minimal', 'Minimal', 'Text only: no banner or date tile.'], ['split', 'Split', 'Title beside the banner, on a wider page.']] as const).map(([k, l, d]) => (
                <Field key={k} orientation="horizontal" className="rounded-md border p-3"><RadioGroupItem id={`th-${k}`} value={k} /><FieldContent><FieldLabel htmlFor={`th-${k}`}>{l}</FieldLabel><FieldDescription>{d}</FieldDescription></FieldContent></Field>
              ))}
            </RadioGroup></FieldSet>
          <ImagePick id="ap-head" label="Header image" hint="A logo strip or partner band shown above everything, up to 160 pixels tall." value={v.header_file} eventId={e.id} disabled={off} onChange={x => set({ header_file: x })} />
          <ImagePick id="ap-foot" label="Footer image" hint="Shown at the end of the page, such as sponsor logos." value={v.footer_file} eventId={e.id} disabled={off} onChange={x => set({ footer_file: x })} />
          <Field orientation="horizontal"><Switch id="ap-spk" disabled={off} checked={!!v.show_speakers} onCheckedChange={c => set({ show_speakers: c ? 1 : 0 })} />
            <FieldContent><FieldLabel htmlFor="ap-spk">Show the Speakers tab</FieldLabel><FieldDescription>Switch off while the line-up is not final.</FieldDescription></FieldContent></Field>
        </FieldGroup></CardContent></Card>

      <Card><CardHeader><CardTitle>Attendee features</CardTitle><CardDescription>For registered attendees only. Both are off until you switch them on.</CardDescription></CardHeader>
        <CardContent><FieldGroup>
          <Field orientation="horizontal"><Switch id="ap-dir" disabled={off} checked={!!v.directory_on} onCheckedChange={c => set({ directory_on: c ? 1 : 0 })} />
            <FieldContent><FieldLabel htmlFor="ap-dir">Attendee list</FieldLabel><FieldDescription>Attendees can add a profile and choose to be listed. Nobody is listed unless they opt in, and emails are never shown.</FieldDescription></FieldContent></Field>
          <Field orientation="horizontal"><Switch id="ap-chat" disabled={off} checked={!!v.chat_on} onCheckedChange={c => set({ chat_on: c ? 1 : 0 })} />
            <FieldContent><FieldLabel htmlFor="ap-chat">Attendee chat</FieldLabel><FieldDescription>One shared conversation for attendees and the event's team. The team can remove messages.</FieldDescription></FieldContent></Field>
        </FieldGroup></CardContent></Card>

      <Card><CardHeader><CardTitle>Tabs</CardTitle><CardDescription>Order the tabs and hide the ones you do not need. A tab with nothing in it stays hidden on the public page.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ul className="flex flex-col divide-y rounded-md border">{tabs.map((t, i) => (
            <li key={t.key} className="flex items-center gap-2 px-3 py-1.5">
              <span className={`me-auto ${t.hidden ? 'text-muted-foreground line-through' : ''}`}>{label(t.key)}</span>
              <Button variant="ghost" size="icon" className="size-8" aria-label={`Move ${label(t.key)} up`} disabled={off || i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
              <Button variant="ghost" size="icon" className="size-8" aria-label={`Move ${label(t.key)} down`} disabled={off || i === tabs.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
              <Switch aria-label={`Show ${label(t.key)}`} disabled={off || t.key === 'about'} checked={!t.hidden} onCheckedChange={c => setTabs(x => x.map(y => y.key === t.key ? { ...y, hidden: !c } : y))} />
            </li>
          ))}</ul>
          <Field className="max-w-xs"><FieldLabel htmlFor="ap-land">Opens on</FieldLabel>
            <Select value={visible.some(t => t.key === v.landing_tab) ? v.landing_tab : 'about'} onValueChange={x => set({ landing_tab: x })} disabled={off}>
              <SelectTrigger id="ap-land"><SelectValue /></SelectTrigger>
              <SelectContent>{visible.map(t => <SelectItem key={t.key} value={t.key}>{label(t.key)}</SelectItem>)}</SelectContent></Select></Field>
        </CardContent></Card>

      <Card><CardHeader><CardTitle>Custom pages</CardTitle><CardDescription>Up to three extra tabs, such as Travel, FAQ or Code of conduct.</CardDescription></CardHeader>
        <CardContent>{pages.length ? <ul className="flex flex-col divide-y rounded-md border">{pages.map(p => (
          <li key={p.id} className="flex items-center gap-2 px-3 py-1.5"><span className="me-auto">{p.title}</span>
            <Button variant="ghost" size="sm" disabled={off} onClick={() => setEditing(p)}><Pencil /> Edit</Button>
            <Button variant="ghost" size="sm" disabled={off} onClick={() => removePage(p)}><Trash2 /> Delete</Button></li>
        ))}</ul> : <p className="text-muted-foreground">No custom pages yet.</p>}</CardContent>
        <CardFooter><Button variant="outline" disabled={off || pages.length >= 3} onClick={() => setEditing({})}><Plus /> Add page</Button></CardFooter></Card>

      <Card><CardHeader><CardTitle>Custom CSS</CardTitle><CardDescription>Applies to this event's page only. Imports, external links and scripts are removed when you save.</CardDescription></CardHeader>
        <CardContent><Textarea aria-label="Custom CSS" rows={8} spellCheck={false} className="font-mono text-xs" disabled={off} maxLength={20000} value={v.custom_css} onChange={x => set({ custom_css: x.target.value })}
          placeholder={'h1 { letter-spacing: -0.02em; }\n[role="tablist"] { background: transparent; }'} /></CardContent></Card>

      {admin && <div><Button onClick={save}>Save appearance</Button></div>}
      {editing && <PageDialog eventId={e.id} page={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); loadPages(); onSaved(); }} />}
      {confirmDialog}
    </div>
  );
}

function PageDialog({ eventId, page, onClose, onSaved }: { eventId: string; page: Partial<PageRow>; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(page.title ?? '');
  const [text, setText] = useState(page.body ?? '');
  const save = () => (page.id ? patch(`/api/event-pages/${page.id}`, { title, body: text }) : post(`/api/events/${eventId}/pages`, { title, body: text })).then(() => { ok('Page saved'); onSaved(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={page.id ? 'Edit page' : 'Add page'} description="The title becomes the tab's name."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="pg-t">Title</FieldLabel><Input id="pg-t" maxLength={40} value={title} onChange={x => setTitle(x.target.value)} placeholder="Travel and stay" /></Field>
        <Field><FieldLabel htmlFor="pg-b">Text</FieldLabel><Textarea id="pg-b" rows={10} maxLength={20000} value={text} onChange={x => setText(x.target.value)} /><FieldDescription>Plain text. Line breaks are kept.</FieldDescription></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

type Affiliate = { id: string; name: string; code: string; email: string; visits: number; orders: number; tickets: number; sales: number; created_at: number };
type Source = { source: string; orders: number; sales: number };
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function CopyBox({ label, value }: { label: string; value: string }) {
  return (
    <Field><FieldLabel>{label}</FieldLabel>
      <div className="flex gap-2"><Textarea readOnly rows={value.length > 120 ? 3 : 1} className="font-mono text-xs" value={value} onFocus={x => x.currentTarget.select()} />
        <Button variant="outline" size="icon" aria-label={`Copy ${label}`} onClick={() => navigator.clipboard.writeText(value).then(() => ok('Copied'))}><Copy /></Button></div></Field>
  );
}

/** Embed widget and button, affiliate links with their sales, and where sales came from. */
export function EventPromotion({ e, admin }: { e: StudioEvent; admin: boolean }) {
  const [d, setD] = useState<{ affiliates: Affiliate[]; sources: Source[] } | null>(null);
  const [adding, setAdding] = useState(false);
  const [style, setStyle] = useState<'card' | 'button'>('card');
  const [confirm, confirmDialog] = useConfirm();
  const load = () => api(`/api/events/${e.id}/promotion`).then(setD).catch(fail);
  useEffect(() => { load(); }, [e.id]);
  const origin = location.origin, page = `${origin}/e/${e.id}`;
  const src = `${origin}/w/${e.id}${style === 'button' ? '?style=button' : ''}`;
  const embed = `<iframe src="${src}" title="${e.title.replace(/"/g, '&quot;')}" width="${style === 'button' ? 180 : 360}" height="${style === 'button' ? 60 : 150}" style="border:0" loading="lazy"></iframe>`;
  const remove = async (a: Affiliate) => {
    if (!await confirm({ title: `Remove ${a.name}?`, description: 'Their link stops crediting new orders. Orders already credited stay in the history.', action: 'Remove', destructive: true })) return;
    del(`/api/event-affiliates/${a.id}`).then(load).catch(fail);
  };
  const exportCsv = () => d && download(`${e.title} affiliates.csv`, toCsv([['Affiliate', 'Code', 'Link', 'Visits', 'Orders', 'Tickets', 'Sales (INR)'], ...d.affiliates.map(a => [a.name, a.code, `${page}?ref=${a.code}`, a.visits, a.orders, a.tickets, a.sales])]));
  return (
    <div className="flex flex-col gap-6">
      {e.status === 'draft' && <p className="text-muted-foreground">The widget and links work once registrations open. You can prepare them now.</p>}
      <Card><CardHeader><CardTitle>Embed on another site</CardTitle><CardDescription>Paste this into any web page. Sales through it are recorded under the source "widget".</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ToggleGroup type="single" variant="outline" value={style} onValueChange={x => x && setStyle(x as 'card' | 'button')} aria-label="Widget style">
            <ToggleGroupItem value="card">Event card</ToggleGroupItem><ToggleGroupItem value="button">Register button</ToggleGroupItem></ToggleGroup>
          <CopyBox label="Embed code" value={embed} />
          <div className="rounded-md border border-dashed p-3"><p className="pb-2 text-xs text-muted-foreground">How it looks</p>
            <iframe src={src} title="Widget preview" width={style === 'button' ? 180 : 360} height={style === 'button' ? 60 : 150} className="max-w-full border-0" /></div>
        </CardContent></Card>

      <Card><CardHeader><CardTitle>Affiliates</CardTitle><CardDescription>Give each partner their own link. Orders placed through it are credited to them.</CardDescription></CardHeader>
        <CardContent>{!d ? null : !d.affiliates.length ? <p className="text-muted-foreground">No affiliates yet.</p> : (
          <Table><TableHeader><TableRow><TableHead>Affiliate</TableHead><TableHead>Link</TableHead><TableHead className="text-right">Visits</TableHead><TableHead className="text-right">Orders</TableHead>
            <TableHead className="text-right">Tickets</TableHead><TableHead className="text-right">Sales</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{d.affiliates.map(a => (
              <TableRow key={a.id}><TableCell>{a.name}{a.email && <span className="block text-xs text-muted-foreground">{a.email}</span>}</TableCell>
                <TableCell><Button variant="ghost" size="sm" onClick={() => navigator.clipboard.writeText(`${page}?ref=${a.code}`).then(() => ok('Link copied'))}><Copy /> ?ref={a.code}</Button></TableCell>
                <TableCell className="text-right tabular-nums">{num(a.visits)}</TableCell><TableCell className="text-right tabular-nums">{num(a.orders)}</TableCell>
                <TableCell className="text-right tabular-nums">{num(a.tickets)}</TableCell><TableCell className="text-right tabular-nums">{inr(a.sales)}</TableCell>
                <TableCell className="text-right">{admin && <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove ${a.name}`} onClick={() => remove(a)}><Trash2 /></Button>}</TableCell></TableRow>
            ))}</TableBody></Table>)}</CardContent>
        <CardFooter className="gap-2">{admin && <Button variant="outline" onClick={() => setAdding(true)}><Plus /> Add affiliate</Button>}
          {!!d?.affiliates.length && <Button variant="ghost" onClick={exportCsv}><Download /> Export</Button>}</CardFooter></Card>

      <Card><CardHeader><CardTitle>Where sales came from</CardTitle><CardDescription>Completed orders by source, from utm_source on the link. Complimentary tickets are left out.</CardDescription></CardHeader>
        <CardContent>{!d ? null : !d.sources.length ? <p className="text-muted-foreground">No completed orders yet.</p> : (
          <Table><TableHeader><TableRow><TableHead>Source</TableHead><TableHead className="text-right">Orders</TableHead><TableHead className="text-right">Sales</TableHead></TableRow></TableHeader>
            <TableBody>{d.sources.map(s => <TableRow key={s.source}><TableCell>{s.source}</TableCell><TableCell className="text-right tabular-nums">{num(s.orders)}</TableCell><TableCell className="text-right tabular-nums">{inr(s.sales)}</TableCell></TableRow>)}</TableBody></Table>)}</CardContent>
        <CardFooter><p className="text-xs text-muted-foreground">Tip: add ?utm_source=newsletter (or linkedin, partner and so on) to the event link you share in each place.</p></CardFooter></Card>

      {adding && <AffiliateDialog eventId={e.id} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
      {confirmDialog}
    </div>
  );
}

function AffiliateDialog({ eventId, onClose, onSaved }: { eventId: string; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ name: '', code: '', email: '' });
  const save = () => post(`/api/events/${eventId}/affiliates`, v).then(() => { ok('Affiliate added'); onSaved(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Add affiliate" description="Nothing is emailed to them: copy their link from the table and send it yourself."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Add</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="af-n">Name</FieldLabel><Input id="af-n" maxLength={120} value={v.name} onChange={x => setV({ ...v, name: x.target.value, code: v.code || '' })} placeholder="TiE Bangalore" /></Field>
        <Field><FieldLabel htmlFor="af-c">Code</FieldLabel><Input id="af-c" maxLength={31} value={v.code} onChange={x => setV({ ...v, code: x.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} placeholder="tie-blr" />
          <FieldDescription>Letters, digits and hyphens. Their link ends in ?ref={v.code || 'code'}.</FieldDescription></Field>
        <Field><FieldLabel htmlFor="af-e">Contact email (optional)</FieldLabel><Input id="af-e" type="email" maxLength={200} value={v.email} onChange={x => setV({ ...v, email: x.target.value })} /></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

/** The public page as a phone, as signage and for print, before it is shared. */
export function EventPreview({ e }: { e: StudioEvent }) {
  const [mode, setMode] = useState<'web' | 'mobile' | 'signage' | 'print'>('web');
  const [day, setDay] = useState('');
  const [room, setRoom] = useState('');
  const [rooms, setRooms] = useState<{ id: string; name: string }[]>([]);
  const [days, setDays] = useState<string[]>([]);
  useEffect(() => { api(`/api/events/${e.id}/agenda`).then(r => { setRooms(r.venues ?? []); setDays([...new Set<string>((r.sessions ?? []).map((s: any) => String(s.starts_at).slice(0, 10)))].sort()); }).catch(() => {}); }, [e.id]);
  const printUrl = `/e/${e.id}/print${day || room ? `?${new URLSearchParams({ ...(day ? { day } : {}), ...(room ? { room } : {}) })}` : ''}`;
  const url = mode === 'signage' ? `/e/${e.id}/signage${room ? `?room=${room}` : ''}` : mode === 'print' ? printUrl : `/e/${e.id}`;
  const frame = mode === 'mobile' ? 'mx-auto h-[720px] w-[390px] rounded-xl' : mode === 'signage' ? 'aspect-video w-full' : 'h-[720px] w-full';
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <ToggleGroup type="single" variant="outline" value={mode} onValueChange={x => x && setMode(x as typeof mode)} aria-label="Preview">
          <ToggleGroupItem value="web">Web</ToggleGroupItem><ToggleGroupItem value="mobile">Mobile</ToggleGroupItem><ToggleGroupItem value="signage">Signage</ToggleGroupItem><ToggleGroupItem value="print">Print</ToggleGroupItem></ToggleGroup>
        {(mode === 'print' || mode === 'signage') && rooms.length > 0 && <Select value={room || 'all'} onValueChange={x => setRoom(x === 'all' ? '' : x)}><SelectTrigger aria-label="Room" className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Every room</SelectItem>{rooms.map(r => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}</SelectContent></Select>}
        {mode === 'print' && days.length > 1 && <Select value={day || 'all'} onValueChange={x => setDay(x === 'all' ? '' : x)}><SelectTrigger aria-label="Day" className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Every day</SelectItem>{days.map(d => <SelectItem key={d} value={d}>{date(d)}</SelectItem>)}</SelectContent></Select>}
        <Button variant="outline" asChild className="ms-auto"><a href={url} target="_blank" rel="noopener noreferrer">{mode === 'print' ? <><Printer /> Open to print</> : <><ExternalLink /> Open in a new tab</>}</a></Button>
      </div>
      {e.status === 'draft' && <p className="text-muted-foreground">Previews show what staff see. The public sees the page once registrations open.</p>}
      {mode === 'signage' && <p className="text-muted-foreground">For a screen at the venue: it shows what is on now and next, and refreshes every minute.</p>}
      <iframe key={url} src={url} title={`${mode} preview`} className={`border bg-background ${frame}`} />
    </div>
  );
}

type Admin = { id: string; name: string; email: string; role: string; added_at: number; last_sign_in: number | null; creator: boolean };

/** The event's admins, who manage it alongside site admins, and the team's private tags. */
export function EventTeam({ e, onSaved }: { e: StudioEvent; onSaved: () => void }) {
  const [d, setD] = useState<{ admins: Admin[]; can_manage: boolean } | null>(null);
  const [email, setEmail] = useState('');
  const [tags, setTags] = useState(e.tags ?? '');
  const [confirm, confirmDialog] = useConfirm();
  const load = () => api(`/api/events/${e.id}/team`).then(setD).catch(fail);
  useEffect(() => { load(); }, [e.id]);
  const add = (x: React.FormEvent) => { x.preventDefault(); post(`/api/events/${e.id}/team`, { email }).then(() => { setEmail(''); ok('Admin added'); load(); }).catch(fail); };
  const remove = async (a: Admin) => {
    if (!await confirm({ title: `Remove ${a.name} as an event admin?`, description: 'They keep their staff access but can no longer change this event.', action: 'Remove', destructive: true })) return;
    del(`/api/events/${e.id}/team/${a.id}`).then(load).catch(fail);
  };
  const manage = !!d?.can_manage;
  return (
    <div className="flex flex-col gap-6">
      <Card><CardHeader><CardTitle>Event admins</CardTitle><CardDescription>They can change this event, sell tickets and run the day. Site admins can always manage every event.</CardDescription></CardHeader>
        <CardContent>{d && <Table><TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead>Last sign-in</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>{d.admins.map(a => (
            <TableRow key={a.id}><TableCell>{a.name}{a.creator && <Badge variant="outline" className="ms-2 font-normal">Creator</Badge>}</TableCell><TableCell>{a.email}</TableCell>
              <TableCell>{a.last_sign_in ? ago(a.last_sign_in) : 'Never'}</TableCell>
              <TableCell className="text-right">{manage && d.admins.length > 1 && <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove ${a.name}`} onClick={() => remove(a)}><Trash2 /></Button>}</TableCell></TableRow>
          ))}</TableBody></Table>}</CardContent>
        {manage && <CardFooter><form onSubmit={add} className="flex w-full max-w-md gap-2">
          <Input type="email" aria-label="Colleague's email" placeholder="Colleague's work email" value={email} onChange={x => setEmail(x.target.value)} required />
          <Button type="submit" variant="outline"><Plus /> Add admin</Button></form></CardFooter>}</Card>

      {manage && <Card><CardHeader><CardTitle>Team tags</CardTitle><CardDescription>Private labels for the team, such as flagship or Q3 budget. Only admins of this event and site admins see them.</CardDescription></CardHeader>
        <CardContent><Input aria-label="Tags" maxLength={800} value={tags} onChange={x => setTags(x.target.value)} placeholder="flagship, partner-led" /></CardContent>
        <CardFooter><Button variant="outline" onClick={() => patch(`/api/events/${e.id}`, { tags }).then(onSaved).then(() => ok('Tags saved')).catch(fail)}>Save tags</Button></CardFooter></Card>}
      {confirmDialog}
    </div>
  );
}

type CreditRow = { registration_id: string; name: string; email: string; status: string; hours: number; credits: number };

/** Attendance credits (CPD or PD hours): the rule, each attendee's credits, export and certificates. */
export function EventCredits({ e, admin, onSaved }: { e: StudioEvent; admin: boolean; onSaved: () => void }) {
  const [v, setV] = useState({ credit_label: e.credit_label ?? '', credit_rule: e.credit_rule || 'sessions', credit_rate: e.credit_rate ?? 1, certificate_on: e.certificate_on ?? 0, signatory: e.signatory ?? '' });
  const [rows, setRows] = useState<CreditRow[] | null>(null);
  const load = () => api<{ rows: CreditRow[] }>(`/api/events/${e.id}/credits`).then(r => setRows(r.rows)).catch(fail);
  useEffect(() => { load(); }, [e.id, e.credit_label, e.credit_rule, e.credit_rate]);
  const save = () => patch(`/api/events/${e.id}`, v).then(onSaved).then(() => ok('Credit settings saved')).catch(fail);
  const earned = rows?.filter(r => r.credits > 0) ?? [];
  const exportCsv = () => rows && download(`${e.title} credits.csv`, toCsv([['Name', 'Email', 'Status', 'Hours', e.credit_label || 'Credits'], ...rows.map(r => [r.name, r.email, r.status, r.hours, r.credits])]));
  const off = !admin;
  return (
    <div className="flex flex-col gap-6">
      <Card><CardHeader><CardTitle>Credit rule</CardTitle><CardDescription>Credits come from check-in, so they need no manual entry. Leave the name empty to switch credits off.</CardDescription></CardHeader>
        <CardContent><FieldGroup>
          <Field className="max-w-xs"><FieldLabel htmlFor="cr-l">Name of the credit</FieldLabel><Input id="cr-l" maxLength={40} disabled={off} value={v.credit_label} onChange={x => setV({ ...v, credit_label: x.target.value })} placeholder="CPD hours" /></Field>
          <FieldSet><FieldLegend variant="label">How credits are earned</FieldLegend>
            <RadioGroup value={v.credit_rule} onValueChange={x => setV({ ...v, credit_rule: x })} disabled={off}>
              <Field orientation="horizontal"><RadioGroupItem id="cr-s" value="sessions" /><FieldContent><FieldLabel htmlFor="cr-s">Per hour of sessions attended</FieldLabel><FieldDescription>Each session the attendee was checked in to counts for its length.</FieldDescription></FieldContent></Field>
              <Field orientation="horizontal"><RadioGroupItem id="cr-e" value="event" /><FieldContent><FieldLabel htmlFor="cr-e">A fixed amount for attending</FieldLabel><FieldDescription>Given once the attendee is checked in at the event.</FieldDescription></FieldContent></Field>
            </RadioGroup></FieldSet>
          <Field className="max-w-xs"><FieldLabel htmlFor="cr-r">{v.credit_rule === 'sessions' ? 'Credits per hour' : 'Credits for attending'}</FieldLabel>
            <Input id="cr-r" type="number" min={0} max={100} step={0.25} disabled={off} value={v.credit_rate} onChange={x => setV({ ...v, credit_rate: Number(x.target.value) })} /></Field>
          <FieldSeparator />
          <Field orientation="horizontal"><Switch id="cr-c" disabled={off} checked={!!v.certificate_on} onCheckedChange={c => setV({ ...v, certificate_on: c ? 1 : 0 })} />
            <FieldContent><FieldLabel htmlFor="cr-c">Certificates</FieldLabel><FieldDescription>Attendees with credits can open and print a certificate from their account. Each carries a link anyone can use to verify it. Nothing is emailed.</FieldDescription></FieldContent></Field>
          <Field className="max-w-md"><FieldLabel htmlFor="cr-sig">Signed by</FieldLabel><Input id="cr-sig" maxLength={160} disabled={off || !v.certificate_on} value={v.signatory} onChange={x => setV({ ...v, signatory: x.target.value })} placeholder="Name, Designation" /></Field>
        </FieldGroup></CardContent>
        {admin && <CardFooter><Button onClick={save}>Save</Button></CardFooter>}</Card>

      <Card><CardHeader><CardTitle>Attendee credits</CardTitle><CardDescription>{e.credit_label ? `${num(earned.length)} of ${num(rows?.length ?? 0)} confirmed attendees have earned ${e.credit_label}.` : 'Name the credit above to see each attendee\'s total.'}</CardDescription></CardHeader>
        {!!rows?.length && <CardContent><Table><TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead className="text-right">Hours</TableHead><TableHead className="text-right">{e.credit_label}</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>{rows.map(r => (
            <TableRow key={r.registration_id}><TableCell>{r.name}</TableCell><TableCell>{r.email}</TableCell><TableCell className="text-right tabular-nums">{r.hours}</TableCell><TableCell className="text-right tabular-nums">{r.credits}</TableCell>
              <TableCell className="text-right">{e.certificate_on && r.credits > 0 && <Button variant="ghost" size="sm" asChild><a href={`/certificate/${r.registration_id}`} target="_blank" rel="noopener noreferrer"><Printer /> Certificate</a></Button>}</TableCell></TableRow>
          ))}</TableBody></Table></CardContent>}
        {!!rows?.length && <CardFooter><Button variant="outline" onClick={exportCsv}><Download /> Export</Button></CardFooter>}</Card>
    </div>
  );
}
