import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Mail, Plus, Send } from 'lucide-react';
import { api, post } from '@/lib/api';
import { fail, ok, type Space } from '@/lib/app';
import { dateTime, num, plural } from '@/lib/format';
import { useIsMobile } from '@/hooks/use-mobile';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useConfirm } from '@/components/app/states';
import type { Meta } from '@/components/app/space-view';

type Campaign = { id: string; subject: string; body: string; filter: { tag?: string; stage_id?: string }; status: string; author: string; created_at: number; total: number; sent: number; failed: number };
const STATUS: Record<string, string> = { draft: 'Draft', sending: 'Sending', sent: 'Sent', cancelled: 'Cancelled', failed: 'Failed' };

/** Mass mail to a mailing list: drafts, a live preview for the first recipient, a test to yourself, then send with confirmation. */
export function MailCampaigns({ space, meta, onClose }: { space: Space; meta: Meta; onClose: () => void }) {
  const [list, setList] = useState<Campaign[] | null>(null);
  const [mail, setMail] = useState(false);
  const [editing, setEditing] = useState<Partial<Campaign> | null>(null);
  const load = () => api<{ campaigns: Campaign[]; mail: boolean }>(`/api/spaces/${space.id}/campaigns`).then(r => { setList(r.campaigns); setMail(r.mail); }).catch(fail);
  useEffect(() => { load(); }, [space.id]);
  useEffect(() => { if (list?.some(c => c.status === 'sending')) { const t = setTimeout(load, 15000); return () => clearTimeout(t); } }, [list]);
  const can = meta.level !== 'view';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={editing ? () => setEditing(null) : onClose}><ArrowLeft /> {editing ? 'All emails' : space.name}</Button>
        <h1 className="text-xl font-semibold">{editing ? (editing.id ? 'Edit email' : 'New email') : 'Mail campaigns'}</h1>
        {can && !editing && <Button className="ms-auto" onClick={() => setEditing({ subject: '', body: 'Dear {{name}},\n\n', filter: {} })}><Plus /> New email</Button>}
      </div>
      {!mail && <Alert><Mail /><AlertTitle>Sending is off</AlertTitle><AlertDescription>Emails can be written, previewed and saved now. They can be sent once the mail sender is approved and connected.</AlertDescription></Alert>}
      {editing ? <Composer space={space} meta={meta} initial={editing} mail={mail} onDone={() => { setEditing(null); load(); }} />
        : !list ? <Skeleton className="h-40 w-full" />
        : !list.length ? (
          <Empty className="border">
            <EmptyHeader><EmptyMedia variant="icon"><Mail /></EmptyMedia><EmptyTitle>No emails yet</EmptyTitle>
              <EmptyDescription>Write one email for everyone in {space.name}, or for one group. {'{{name}}'} and the other fields fill in for each person.</EmptyDescription></EmptyHeader>
            {can && <EmptyContent><Button onClick={() => setEditing({ subject: '', body: 'Dear {{name}},\n\n', filter: {} })}><Plus /> New email</Button></EmptyContent>}
          </Empty>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader><TableRow><TableHead>Subject</TableHead><TableHead>Status</TableHead><TableHead className="text-end">Recipients</TableHead><TableHead className="text-end">Sent</TableHead><TableHead className="text-end">Failed</TableHead><TableHead>Created</TableHead></TableRow></TableHeader>
              <TableBody>{list.map(c => (
                <TableRow key={c.id} className={c.status === 'draft' && can ? 'cursor-pointer' : undefined} onClick={() => c.status === 'draft' && can && setEditing(c)}>
                  <TableCell className="font-medium">{c.subject || <span className="text-muted-foreground">No subject</span>}</TableCell>
                  <TableCell><Badge variant={c.status === 'sent' ? 'secondary' : 'outline'} className="font-normal">{STATUS[c.status] ?? c.status}</Badge></TableCell>
                  <TableCell className="text-end tabular-nums">{c.total ? num(c.total) : ''}</TableCell>
                  <TableCell className="text-end tabular-nums">{c.sent ? num(c.sent) : ''}</TableCell>
                  <TableCell className="text-end tabular-nums">{c.failed ? num(c.failed) : ''}</TableCell>
                  <TableCell className="text-muted-foreground">{dateTime(c.created_at)} by {c.author}</TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        )}
    </div>
  );
}

function Composer({ space, meta, initial, mail, onDone }: { space: Space; meta: Meta; initial: Partial<Campaign>; mail: boolean; onDone: () => void }) {
  const [c, setC] = useState({ id: initial.id, subject: initial.subject || '', body: initial.body || '', filter: initial.filter || {} });
  const [preview, setPreview] = useState<{ count: number; sample: { to: string; subject: string; body: string } | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, dialog] = useConfirm();
  const area = useRef<HTMLTextAreaElement>(null);
  const mobile = useIsMobile();
  const groups: string[] = [...new Set(meta.fields.filter(f => f.key === 'tags' || f.key === 'groups').flatMap(f => f.options?.choices || []))];

  const save = async () => { const r = await post<{ id: string }>(`/api/spaces/${space.id}/campaigns`, c); setC(x => ({ ...x, id: r.id })); return r.id; };
  useEffect(() => {
    if (!c.subject.trim()) return;
    const t = setTimeout(async () => { try { const id = await save(); setPreview(await post(`/api/campaigns/${id}/preview`)); } catch (e) { fail(e); } }, 600);
    return () => clearTimeout(t);
  }, [c.subject, c.body, JSON.stringify(c.filter)]);

  const insert = (key: string) => {
    const el = area.current!, tag = `{{${key}}}`, s = el.selectionStart, e = el.selectionEnd;
    setC({ ...c, body: c.body.slice(0, s) + tag + c.body.slice(e) });
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = s + tag.length; });
  };
  const act = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e) { fail(e); } finally { setBusy(false); } };
  const send = () => act(async () => {
    if (!preview?.count || !await confirm({ title: `Send "${c.subject}" to ${plural(preview.count, 'person', 'people')}?`, description: 'Emails go out within a few minutes and cannot be recalled.', action: `Send to ${plural(preview.count, 'person', 'people')}` })) return;
    const id = await save();
    await post(`/api/campaigns/${id}/send`, { count: preview.count });
    ok(`Sending to ${plural(preview.count, 'person', 'people')}`); onDone();
  });
  const filterValue = c.filter.tag ? `t:${c.filter.tag}` : c.filter.stage_id ? `s:${c.filter.stage_id}` : 'all';

  const editor = (
    <FieldGroup className="p-1 pe-4">
      <Field>
        <FieldLabel htmlFor="m-to">Send to</FieldLabel>
        <Select value={filterValue} onValueChange={v => setC({ ...c, filter: v.startsWith('t:') ? { tag: v.slice(2) } : v.startsWith('s:') ? { stage_id: v.slice(2) } : {} })}>
          <SelectTrigger id="m-to" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Everyone in {space.name}</SelectItem>
            {groups.map(t => <SelectItem key={t} value={`t:${t}`}>Group: {t}</SelectItem>)}
            {meta.stages.length > 1 && meta.stages.map(s => <SelectItem key={s.id} value={`s:${s.id}`}>Stage: {s.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      <Field><FieldLabel htmlFor="m-subject">Subject</FieldLabel><Input id="m-subject" value={c.subject} maxLength={300} onChange={e => setC({ ...c, subject: e.target.value })} /></Field>
      <Field>
        <FieldLabel htmlFor="m-body">Message</FieldLabel>
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Insert a field">
          <span className="text-xs text-muted-foreground">Insert</span>
          <Button type="button" variant="outline" size="xs" onClick={() => insert('name')}>{space.settings.titleLabel || 'Name'}</Button>
          {meta.fields.filter(f => ['text', 'email', 'select', 'phone'].includes(f.type)).map(f => <Button type="button" variant="outline" size="xs" key={f.key} onClick={() => insert(f.key)}>{f.label}</Button>)}
        </div>
        <Textarea id="m-body" ref={area} rows={14} value={c.body} onChange={e => setC({ ...c, body: e.target.value })} />
        <FieldDescription>Plain text. An unsubscribe link is added to every email.</FieldDescription>
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={() => act(async () => { await save(); ok('Draft saved'); onDone(); })}>Save draft</Button>
        <Button variant="outline" disabled={busy || !mail || !c.subject.trim()} onClick={() => act(async () => { const id = await save(); await post(`/api/campaigns/${id}/test`); ok('Test sent to your inbox'); })}>Send me a test</Button>
        <Button className="ms-auto" disabled={busy || !mail || !preview?.count} onClick={send}>{busy ? <Spinner /> : <Send />} Send to {preview ? plural(preview.count, 'person', 'people') : 'the list'}</Button>
      </div>
    </FieldGroup>
  );
  const previewPane = (
    <section aria-label="Preview" className="flex h-full flex-col gap-3 p-1 ps-4">
      <h2 className="text-sm font-medium">Preview</h2>
      {!preview ? <p className="text-sm text-muted-foreground">Add a subject to see who receives this and how it reads.</p>
        : !preview.sample ? <p className="text-sm text-muted-foreground">No one matches. Add contacts with an email address first.</p> : (
          <div className="flex-1 space-y-3 rounded-lg border bg-card p-4 text-sm">
            <p><span className="text-muted-foreground">To</span> {preview.sample.to} <span className="text-muted-foreground">and {plural(preview.count - 1, 'other')}</span></p>
            <p className="font-medium">{preview.sample.subject || 'No subject'}</p>
            <div className="whitespace-pre-wrap">{preview.sample.body}</div>
          </div>
        )}
    </section>
  );
  return <>
    {mobile ? <div className="flex flex-col gap-6">{editor}{previewPane}</div> : (
      // Resizable: the writer chooses how much room the preview gets.
      <ResizablePanelGroup orientation="horizontal" className="min-h-[36rem] rounded-lg border p-4">
        <ResizablePanel defaultSize="60%" minSize="40%">{editor}</ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize="40%" minSize="25%">{previewPane}</ResizablePanel>
      </ResizablePanelGroup>
    )}
    {dialog}
  </>;
}
