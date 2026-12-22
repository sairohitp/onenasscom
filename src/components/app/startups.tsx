import { useEffect, useState } from 'react';
import { ArrowRightLeft, Download, Lock, LockOpen, Plus, Tags, Trash2, Upload } from 'lucide-react';
import { api, del, patch, post, put, upload } from '@/lib/api';
import { fail, ok, useApp, type Space } from '@/lib/app';
import { ago, date, num, plural } from '@/lib/format';
import { linkClick } from '@/lib/router';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { useConfirm } from '@/components/app/states';

export const STARTUP_STATUS: Record<string, string> = { active: 'Active', graduated: 'Graduated', dropped: 'Dropped off', closed: 'Closed' };
const splitTags = (s: string) => s.split(',').map(x => x.trim()).filter(Boolean);
const fileSize = (n: number) => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

/** Status chips above the startups list (FR-STU-02). */
export function StatusChips({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  return (
    <ToggleGroup type="single" variant="outline" size="sm" value={value ?? 'all'} onValueChange={v => v && onChange(v === 'all' ? null : v)} aria-label="Status" className="self-start">
      <ToggleGroupItem value="all">All</ToggleGroupItem>
      {Object.entries(STARTUP_STATUS).map(([k, l]) => <ToggleGroupItem key={k} value={k}>{l}</ToggleGroupItem>)}
    </ToggleGroup>
  );
}

/** Inline status selector (FR-STU-04): saves straight away. */
export function StartupStatusSelect({ id, value, disabled, onChanged }: { id: string; value?: string; disabled?: boolean; onChanged?: (s: string) => void }) {
  const [v, setV] = useState(value || 'active');
  useEffect(() => setV(value || 'active'), [value]);
  const change = (s: string) => { const before = v; setV(s); put(`/api/items/${id}/status`, { status: s }).then(() => { ok(`Status set to ${STARTUP_STATUS[s]}`); onChanged?.(s); }).catch(e => { setV(before); fail(e); }); };
  return (
    <Select value={v} onValueChange={change} disabled={disabled}>
      <SelectTrigger size="sm" className="h-7 w-32" aria-label="Status" onClick={e => e.stopPropagation()}><SelectValue /></SelectTrigger>
      <SelectContent onClick={e => e.stopPropagation()}>{Object.entries(STARTUP_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
    </Select>
  );
}

export function MilestoneProgress({ m }: { m?: { done: number; total: number } }) {
  if (!m?.total) return <span className="text-muted-foreground tabular-nums">0/0</span>;
  return (
    <div className="flex items-center gap-2" title={`${m.done} of ${m.total} milestones done`}>
      <Progress value={(m.done / m.total) * 100} className="h-1.5 w-16" aria-label="Milestones done" />
      <span className="tabular-nums text-muted-foreground">{m.done}/{m.total}</span>
    </div>
  );
}

/** Bulk actions for a startup pipeline (FR-STU-03): status, move to another pipeline, tags, and milestone scope. */
export function CohortBulk({ space, ids, clear, onDone }: { space: Space; ids: string[]; clear: () => void; onDone: () => void }) {
  const { boot } = useApp();
  const [dialog, setDialog] = useState<'move' | 'tags' | null>(null);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState('');
  const [add, setAdd] = useState(''), [remove, setRemove] = useState('');
  const n = plural(ids.length, 'startup');
  const targets = boot.spaces.filter(s => s.role === 'cohort' && s.id !== space.id && s.level !== 'view');
  const run = async (action: string, extra: Record<string, unknown> = {}, done = 'Done') => {
    setBusy(true);
    try { await post(`/api/spaces/${space.id}/bulk`, { ids, action, ...extra }); ok(done); setDialog(null); clear(); onDone(); } catch (e) { fail(e); }
    setBusy(false);
  };
  return <>
    <Select onValueChange={s => run('status', { status: s }, `${n} set to ${STARTUP_STATUS[s]}`)}>
      <SelectTrigger size="sm" className="w-36" aria-label="Set status"><SelectValue placeholder="Set status" /></SelectTrigger>
      <SelectContent>{Object.entries(STARTUP_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
    </Select>
    <Button variant="outline" size="sm" onClick={() => setDialog('move')}><ArrowRightLeft /> Move</Button>
    <Button variant="outline" size="sm" onClick={() => setDialog('tags')}><Tags /> Update tags</Button>
    <Button variant="outline" size="sm" onClick={() => run('freeze', {}, 'Milestones frozen')}><Lock /> Freeze scope</Button>
    <Button variant="outline" size="sm" onClick={() => run('unfreeze', {}, 'Milestones unfrozen')}><LockOpen /> Unfreeze scope</Button>
    {dialog === 'move' && (
      <ResponsiveDialog open onOpenChange={o => !o && setDialog(null)} title="Move to another startup pipeline" description={`${n} move with their milestones, files and history.`} className="sm:max-w-md">
        <FieldGroup className="pb-4 sm:pb-0">
          <Field><FieldLabel htmlFor="mv-t">Pipeline</FieldLabel>
            <Select value={target} onValueChange={setTarget}><SelectTrigger id="mv-t" className="w-full"><SelectValue placeholder="Choose a pipeline" /></SelectTrigger>
              <SelectContent>{targets.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select>
          </Field>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button><Button disabled={busy || !target} onClick={() => run('transfer', { target }, `Moved ${n}`)}>{busy && <Spinner />} Move</Button></div>
        </FieldGroup>
      </ResponsiveDialog>
    )}
    {dialog === 'tags' && (
      <ResponsiveDialog open onOpenChange={o => !o && setDialog(null)} title="Update tags" description={`For ${n}. Separate tags with commas.`} className="sm:max-w-md">
        <FieldGroup className="pb-4 sm:pb-0">
          <Field><FieldLabel htmlFor="ct-add">Add tags</FieldLabel><Input id="ct-add" value={add} onChange={e => setAdd(e.target.value)} /></Field>
          <Field><FieldLabel htmlFor="ct-rm">Remove tags</FieldLabel><Input id="ct-rm" value={remove} onChange={e => setRemove(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
            <Button disabled={busy || (!add.trim() && !remove.trim())} onClick={() => run('tags', { add: splitTags(add), remove: splitTags(remove) }, 'Tags updated')}>{busy && <Spinner />} Update tags</Button></div>
        </FieldGroup>
      </ResponsiveDialog>
    )}
  </>;
}

// ------------------------------------------------------------------------------------------- profile

export type StartupInfo = {
  title: string; space: { id: string; name: string }; status: string; frozen: boolean; founder: boolean;
  completion: { pct: number; remaining: string[] };
  org: { id: string; name: string } | null; source: { id: string; title: string; space_id: string; space_name: string } | null;
  counters: { tickets: number; open_tickets: number; funding: number; mentorings: number; meetings: number; minutes: number; milestones: number; milestones_done: number; announcements: number };
  docTypes: Record<string, string[]>;
};
export function useStartup(id: string, version = 0): [StartupInfo | null, () => void] {
  const [d, setD] = useState<StartupInfo | null>(null);
  const load = () => api<StartupInfo>(`/api/items/${id}/startup`).then(setD).catch(fail);
  useEffect(() => { load(); }, [id, version]);
  return [d, load];
}

/** Completion bar with the remaining tasks, the directory profile and the application it came from (FIG. 24). */
export function StartupSummary({ d, id, can, onChanged }: { d: StartupInfo; id: string; can: boolean; onChanged: () => void }) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-3">
        <StartupStatusSelect id={id} value={d.status} disabled={!can} onChanged={onChanged} />
        {d.frozen && <Badge variant="outline" className="font-normal"><Lock /> Milestones frozen</Badge>}
        {d.org && <a className="text-primary underline-offset-4 hover:underline" href={`/organizations/${d.org.id}`} onClick={e => linkClick(e, `/organizations/${d.org!.id}`)}>Directory profile</a>}
        {d.source && <a className="text-primary underline-offset-4 hover:underline" href={`/campaigns/${d.source.space_id}?item=${d.source.id}`} onClick={e => linkClick(e, `/campaigns/${d.source!.space_id}?item=${d.source!.id}`)}>Application in {d.source.space_name}</a>}
      </div>
      <Collapsible>
        <div className="flex items-center gap-3">
          <Progress value={d.completion.pct} className="h-2 flex-1" aria-label="Profile completion" />
          <span className="tabular-nums">{d.completion.pct}%</span>
          {d.completion.remaining.length > 0 && <CollapsibleTrigger asChild><Button variant="link" className="h-auto p-0">{plural(d.completion.remaining.length, 'task')} remaining</Button></CollapsibleTrigger>}
        </div>
        <CollapsibleContent><ul className="mt-2 list-disc ps-5 text-muted-foreground">{d.completion.remaining.map(r => <li key={r}>{r}</li>)}</ul></CollapsibleContent>
      </Collapsible>
    </div>
  );
}

/** Engagement counters (FIG. 25b). */
export function Engagements({ d }: { d: StartupInfo }) {
  const c = d.counters;
  const tiles: [string, string][] = [
    ['Help tickets', `${num(c.tickets)} (${num(c.open_tickets)} open)`], ['Funding received', `INR ${num(c.funding)}`], ['Mentorings', num(c.mentorings)],
    ['Mentoring meetings held', num(c.meetings)], ['Meeting time', `${num(c.minutes)} minutes`], ['Milestones done', `${num(c.milestones_done)} of ${num(c.milestones)}`], ['Announcements received', num(c.announcements)],
  ];
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {tiles.map(([k, v]) => <div key={k} className="rounded-lg border px-3 py-2"><dt className="text-muted-foreground">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>)}
    </dl>
  );
}

// ------------------------------------------------------------------------------------------- documents

type FileRow = { id: string; name: string; size: number; folder: string; at: number; user_name: string | null };

/** Document checklist by category (FIG. 25a): one upload per document type, kept as the record's files. */
export function DocChecklist({ id, docTypes, can }: { id: string; docTypes: Record<string, string[]>; can: boolean }) {
  const [files, setFiles] = useState<FileRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => api<{ rows: FileRow[] }>(`/api/items/${id}/files`).then(r => setFiles(r.rows)).catch(fail);
  useEffect(() => { load(); }, [id]);
  const add = async (type: string, f?: File) => {
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) return fail(new Error('Files can be up to 10 MB'));
    setBusy(type);
    try { await upload(f, 'item', id, type); ok(`${type} uploaded`); load(); } catch (e) { fail(e); }
    setBusy(null);
  };
  const cats = Object.keys(docTypes);
  const other = files?.filter(f => !Object.values(docTypes).flat().includes(f.folder)) ?? [];
  if (!files) return <Skeleton className="h-48 w-full" />;
  return (
    <Tabs defaultValue={cats[0]} className="gap-3">
      <TabsList className="flex-wrap">{cats.map(c => <TabsTrigger key={c} value={c}>{c}</TabsTrigger>)}{other.length > 0 && <TabsTrigger value="_other">Other files</TabsTrigger>}</TabsList>
      {cats.map(c => (
        <TabsContent key={c} value={c}>
          <Table>
            <TableHeader><TableRow><TableHead>Document type</TableHead><TableHead>Uploaded</TableHead><TableHead className="text-end">Actions</TableHead></TableRow></TableHeader>
            <TableBody>{docTypes[c].map(t => {
              const f = files.find(x => x.folder === t);
              return (
                <TableRow key={t}>
                  <TableCell className="font-medium">{t}</TableCell>
                  <TableCell className="text-muted-foreground">{f ? `${ago(f.at)}${f.user_name ? `, ${f.user_name}` : ''}` : 'Not uploaded'}</TableCell>
                  <TableCell className="text-end">
                    <div className="flex justify-end gap-1">
                      {f && <Button variant="ghost" size="sm" asChild><a href={`/api/files/${f.id}`}><Download /> {fileSize(f.size)}</a></Button>}
                      {can && <Button variant="outline" size="sm" asChild disabled={busy === t}><label className="cursor-pointer">{busy === t ? <Spinner /> : <Upload />} {f ? 'Replace' : 'Upload'}<input type="file" className="sr-only" onChange={e => add(t, e.target.files?.[0])} /></label></Button>}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}</TableBody>
          </Table>
        </TabsContent>
      ))}
      {other.length > 0 && <TabsContent value="_other"><ul className="divide-y rounded-lg border">{other.map(f => <li key={f.id} className="flex items-center gap-3 px-3 py-2"><a href={`/api/files/${f.id}`} className="min-w-0 flex-1 truncate underline-offset-4 hover:underline">{f.name}</a><span className="text-muted-foreground">{ago(f.at)}</span></li>)}</ul></TabsContent>}
    </Tabs>
  );
}

// ------------------------------------------------------------------------------------------- milestones

type Milestone = { id: string; title: string; description: string; due_on: string | null; status: string; user_name?: string | null; at: number };
const MS_LABEL: Record<string, string> = { todo: 'To do', in_progress: 'In progress', done: 'Done' };

/** A startup's milestones; the founder can edit them until the program team freezes the scope. */
export function Milestones({ id, can }: { id: string; can: boolean }) {
  const [rows, setRows] = useState<Milestone[] | null>(null);
  const [frozen, setFrozen] = useState(false);
  const [editing, setEditing] = useState<Milestone | 'new' | null>(null);
  const [confirm, dialog] = useConfirm();
  // The portal has no staff app context: whoever sees this there is the founder.
  const app = useApp() as ReturnType<typeof useApp> | null;
  const load = () => api<{ rows: Milestone[]; frozen: boolean }>(`/api/items/${id}/milestones`).then(r => { setRows(r.rows); setFrozen(r.frozen); }).catch(fail);
  useEffect(() => { load(); }, [id]);
  const founder = !app || app.me.role === 'applicant';
  const editable = can && !(founder && frozen);
  const setStatus = (m: Milestone, status: string) => patch(`/api/milestones/${m.id}`, { status }).then(load).catch(fail);
  const remove = async (m: Milestone) => { if (await confirm({ title: `Delete "${m.title}"?`, action: 'Delete', destructive: true })) del(`/api/milestones/${m.id}`).then(load).catch(fail); };
  if (!rows) return <Skeleton className="h-32 w-full" />;
  const done = rows.filter(r => r.status === 'done').length;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <MilestoneProgress m={{ done, total: rows.length }} />
        {frozen && <Badge variant="outline" className="font-normal"><Lock /> Scope frozen{founder ? ': only the program team can change milestones' : ''}</Badge>}
        {editable && <Button size="sm" className="ms-auto" onClick={() => setEditing('new')}><Plus /> Add milestone</Button>}
      </div>
      {!rows.length ? <Empty className="border"><EmptyHeader><EmptyTitle>No milestones yet</EmptyTitle><EmptyDescription>Milestones set the goals this startup works towards during the program.</EmptyDescription></EmptyHeader></Empty> : (
        <ul className="divide-y rounded-lg border">{rows.map(m => (
          <li key={m.id} className="flex flex-wrap items-start gap-3 px-3 py-2">
            <div className="min-w-0 flex-1">
              <button type="button" className={cn('text-start font-medium underline-offset-4', editable && 'hover:underline', m.status === 'done' && 'text-muted-foreground line-through')} disabled={!editable} onClick={() => setEditing(m)}>{m.title}</button>
              {m.description && <p className="whitespace-pre-line text-muted-foreground">{m.description}</p>}
              {m.due_on && <p className="text-muted-foreground">Due {date(m.due_on)}</p>}
            </div>
            <Select value={m.status} onValueChange={v => setStatus(m, v)} disabled={!editable}>
              <SelectTrigger size="sm" className="h-7 w-36" aria-label="Milestone status"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(MS_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select>
            {editable && <Button variant="ghost" size="icon-sm" aria-label="Delete milestone" onClick={() => remove(m)}><Trash2 /></Button>}
          </li>
        ))}</ul>
      )}
      {editing && <MilestoneDialog id={id} m={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {dialog}
    </div>
  );
}

function MilestoneDialog({ id, m, onClose, onSaved }: { id: string; m: Milestone | null; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ title: m?.title ?? '', description: m?.description ?? '', due_on: m?.due_on ?? '' });
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { if (m) await patch(`/api/milestones/${m.id}`, v); else await post(`/api/items/${id}/milestones`, v); ok('Milestone saved'); onSaved(); } catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={m ? 'Edit milestone' : 'Add milestone'} className="sm:max-w-md">
      <form onSubmit={save} className="flex flex-col gap-3 pb-4 sm:pb-0">
        <Field><FieldLabel htmlFor="ms-t">Title</FieldLabel><Input id="ms-t" required autoFocus maxLength={200} value={v.title} onChange={e => setV({ ...v, title: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="ms-d">Description</FieldLabel><Textarea id="ms-d" rows={3} value={v.description} onChange={e => setV({ ...v, description: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="ms-due">Due on</FieldLabel><Input id="ms-due" type="date" value={v.due_on} onChange={e => setV({ ...v, due_on: e.target.value })} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !v.title.trim()}>{busy && <Spinner />} Save</Button></div>
      </form>
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- help tickets

type Ticket = { id: string; subject: string; body: string; status: string; at: number; user_name: string | null; replies?: number; closed_at?: number | null };
type Reply = { id: string; body: string; at: number; user_name: string | null };

/** Help tickets raised by the startup (FIG. 25c), with a reply thread. */
export function Tickets({ id }: { id: string }) {
  const [rows, setRows] = useState<Ticket[] | null>(null);
  const [filter, setFilter] = useState('all');
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const load = () => api<{ rows: Ticket[] }>(`/api/items/${id}/tickets`).then(r => setRows(r.rows)).catch(fail);
  useEffect(() => { load(); }, [id]);
  if (!rows) return <Skeleton className="h-32 w-full" />;
  const shown = rows.filter(t => filter === 'all' || t.status === filter);
  const openN = rows.filter(t => t.status === 'open').length;
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-3 gap-2">
        {[['Total tickets', rows.length], ['Open', openN], ['Closed', rows.length - openN]].map(([k, v]) => <div key={k} className="rounded-lg border px-3 py-2"><dt className="text-muted-foreground">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>)}
      </dl>
      <div className="flex items-center gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={filter} onValueChange={v => v && setFilter(v)} aria-label="Ticket status">
          <ToggleGroupItem value="all">All</ToggleGroupItem><ToggleGroupItem value="open">Open</ToggleGroupItem><ToggleGroupItem value="closed">Closed</ToggleGroupItem>
        </ToggleGroup>
        <Button size="sm" className="ms-auto" onClick={() => setCreating(true)}><Plus /> Raise a ticket</Button>
      </div>
      {!shown.length ? <p className="text-muted-foreground">No tickets raised.</p> : (
        <ul className="divide-y rounded-lg border">{shown.map(t => (
          <li key={t.id}><button type="button" className="flex w-full items-start gap-3 px-3 py-2 text-start hover:bg-muted/50" onClick={() => setOpen(t.id)}>
            <div className="min-w-0 flex-1"><p className="font-medium">{t.subject}</p><p className="text-muted-foreground">{t.user_name ?? 'Someone'}, {ago(t.at)}{t.replies ? `, ${plural(t.replies, 'reply', 'replies')}` : ''}</p></div>
            <Badge variant={t.status === 'open' ? 'secondary' : 'outline'} className="font-normal capitalize">{t.status}</Badge>
          </button></li>
        ))}</ul>
      )}
      {creating && <NewTicket id={id} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); load(); }} />}
      {open && <TicketThread id={open} onClose={() => { setOpen(null); load(); }} />}
    </div>
  );
}

function NewTicket({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const [subject, setSubject] = useState(''), [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await post(`/api/items/${id}/tickets`, { subject, body: text }); ok('Ticket raised'); onSaved(); } catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Raise a help ticket" description="The program team is notified and replies here." className="sm:max-w-md">
      <form onSubmit={save} className="flex flex-col gap-3 pb-4 sm:pb-0">
        <Field><FieldLabel htmlFor="tk-s">Subject</FieldLabel><Input id="tk-s" required autoFocus maxLength={200} value={subject} onChange={e => setSubject(e.target.value)} /></Field>
        <Field><FieldLabel htmlFor="tk-b">What do you need help with?</FieldLabel><Textarea id="tk-b" required rows={5} value={text} onChange={e => setText(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !subject.trim() || !text.trim()}>{busy && <Spinner />} Raise ticket</Button></div>
      </form>
    </ResponsiveDialog>
  );
}

function TicketThread({ id, onClose }: { id: string; onClose: () => void }) {
  const [d, setD] = useState<{ ticket: Ticket; replies: Reply[] } | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api<{ ticket: Ticket; replies: Reply[] }>(`/api/tickets/${id}`).then(setD).catch(fail);
  useEffect(() => { load(); }, [id]);
  const reply = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await post(`/api/tickets/${id}/replies`, { body: text }); setText(''); load(); } catch (err) { fail(err); }
    setBusy(false);
  };
  const toggle = () => d && post(`/api/tickets/${id}/status`, { status: d.ticket.status === 'open' ? 'closed' : 'open' }).then(load).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={d?.ticket.subject ?? 'Ticket'} description={d ? `${d.ticket.status === 'open' ? 'Open' : 'Closed'}, raised ${ago(d.ticket.at)}` : undefined} className="sm:max-w-lg">
      {!d ? <Skeleton className="h-40 w-full" /> : (
        <div className="flex flex-col gap-3 pb-4 sm:pb-0">
          <div className="rounded-lg border p-3"><p className="text-muted-foreground">{d.ticket.user_name ?? 'Someone'}</p><p className="whitespace-pre-line">{d.ticket.body}</p></div>
          {d.replies.map(r => <div key={r.id} className="rounded-lg bg-muted/50 p-3"><p className="text-muted-foreground">{r.user_name ?? 'Someone'}, {ago(r.at)}</p><p className="whitespace-pre-line">{r.body}</p></div>)}
          <form onSubmit={reply} className="flex flex-col gap-2">
            <Textarea aria-label="Reply" rows={3} value={text} onChange={e => setText(e.target.value)} placeholder="Write a reply" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={toggle}>{d.ticket.status === 'open' ? 'Close ticket' : 'Reopen ticket'}</Button>
              <Button type="submit" disabled={busy || !text.trim()}>{busy && <Spinner />} Reply</Button>
            </div>
          </form>
        </div>
      )}
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- connects (founder side)

export const CONNECT_KINDS: Record<string, string> = { mentor: 'Mentor connect', investor: 'Investor connect', market: 'Market access' };
export function ConnectDialog({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const [kind, setKind] = useState('mentor'), [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await post(`/api/items/${itemId}/connects`, { kind, message }); ok('Request sent to the program team'); onClose(); } catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Request a connect" description="Ask the program team for an introduction." className="sm:max-w-md">
      <form onSubmit={save} className="flex flex-col gap-3 pb-4 sm:pb-0">
        <Field><FieldLabel htmlFor="cn-k">Type</FieldLabel>
          <Select value={kind} onValueChange={setKind}><SelectTrigger id="cn-k" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(CONNECT_KINDS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
        <Field><FieldLabel htmlFor="cn-m">What are you looking for?</FieldLabel><Textarea id="cn-m" required rows={4} value={message} onChange={e => setMessage(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !message.trim()}>{busy && <Spinner />} Send request</Button></div>
      </form>
    </ResponsiveDialog>
  );
}

type FundingRequest = { id: string; fund_id: string | null; fund: string | null; amount: number | null; purpose: string; status: string; response: string; at: number; decided_at: number | null };
type OpenFund = { id: string; name: string; kind: string; description: string; eligibility: string; closes_on: string | null; currency: string };
const REQUEST_STATUS: Record<string, string> = { pending: 'Waiting for a decision', approved: 'Approved', rejected: 'Not approved' };

/** A founder's funding requests (SRS 9.3) and the form to raise one against an open fund. */
export function FundingRequests({ id }: { id: string }) {
  const [rows, setRows] = useState<FundingRequest[] | null>(null);
  const [asking, setAsking] = useState(false);
  const load = () => api<{ rows: FundingRequest[] }>(`/api/items/${id}/funding-requests`).then(r => setRows(r.rows)).catch(fail);
  useEffect(() => { load(); }, [id]);
  if (!rows) return <Skeleton className="h-24 w-full" />;
  return (
    <div className="flex flex-col gap-3">
      {!rows.length ? <p className="text-muted-foreground">No funding requests yet. Ask the program team for funding from one of the open funds.</p> : (
        <ul className="flex flex-col gap-2">{rows.map(r => (
          <li key={r.id} className="rounded-lg border px-3 py-2">
            <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{r.fund ?? 'Any fund'}</span>
              {r.amount != null && <span className="tabular-nums text-muted-foreground">₹{num(r.amount)}</span>}
              <Badge variant={r.status === 'pending' ? 'secondary' : 'outline'} className="ms-auto font-normal">{REQUEST_STATUS[r.status] ?? r.status}</Badge></div>
            <p className="mt-1 whitespace-pre-wrap">{r.purpose}</p>
            {r.response && <p className="mt-1 text-muted-foreground">Reply: {r.response}</p>}
            <p className="mt-1 text-muted-foreground">Asked {date(r.at)}{r.decided_at ? `, decided ${date(r.decided_at)}` : ''}</p>
          </li>
        ))}</ul>
      )}
      <Button variant="outline" size="sm" className="self-start" onClick={() => setAsking(true)}><Plus /> Request funding</Button>
      {asking && <FundingRequestDialog itemId={id} onClose={() => setAsking(false)} onDone={() => { setAsking(false); load(); }} />}
    </div>
  );
}

function FundingRequestDialog({ itemId, onClose, onDone }: { itemId: string; onClose: () => void; onDone: () => void }) {
  const [funds, setFunds] = useState<OpenFund[] | null>(null);
  const [v, setV] = useState({ fund_id: 'any', amount: '', purpose: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ funds: OpenFund[] }>('/api/portal/funds').then(r => setFunds(r.funds)).catch(fail); }, []);
  const fund = funds?.find(f => f.id === v.fund_id);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await post(`/api/items/${itemId}/funding-requests`, { ...v, fund_id: v.fund_id === 'any' ? null : v.fund_id }); ok('Request sent to the program team'); onDone(); }
    catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Request funding" description="The program team reviews the request and replies here." className="sm:max-w-md">
      <form onSubmit={save} className="flex flex-col gap-3 pb-4 sm:pb-0">
        <Field><FieldLabel htmlFor="fr-f">Fund</FieldLabel>
          <Select value={v.fund_id} onValueChange={fund_id => setV({ ...v, fund_id })} disabled={!funds}><SelectTrigger id="fr-f" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="any">Any fund the team suggests</SelectItem>{funds?.map(f => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent></Select></Field>
        {fund && (fund.eligibility || fund.closes_on) && <div className="rounded-lg border px-3 py-2 text-muted-foreground">
          {fund.eligibility && <p className="whitespace-pre-wrap"><span className="font-medium text-foreground">Eligibility: </span>{fund.eligibility}</p>}
          {fund.closes_on && <p>Closes {date(fund.closes_on)}</p>}</div>}
        <Field><FieldLabel htmlFor="fr-a">Amount sought (INR)</FieldLabel><Input id="fr-a" inputMode="decimal" value={v.amount} onChange={e => setV({ ...v, amount: e.target.value.replace(/[^\d.]/g, '') })} /></Field>
        <Field><FieldLabel htmlFor="fr-p">What is the funding for?</FieldLabel><Textarea id="fr-p" required rows={4} maxLength={2000} value={v.purpose} onChange={e => setV({ ...v, purpose: e.target.value })} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !v.purpose.trim()}>{busy && <Spinner />} Send request</Button></div>
      </form>
    </ResponsiveDialog>
  );
}
