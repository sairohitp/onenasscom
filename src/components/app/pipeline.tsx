import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, CalendarPlus, FileText, Link2, MoreHorizontal, Paperclip, Plus, Printer, Trash2, Upload, X } from 'lucide-react';
import { api, del, post, put, upload } from '@/lib/api';
import { fail, isAdmin, ok, useApp, type RoundMail, type Space, type Stage } from '@/lib/app';
import { ago, dateTime, lastPeriods, num, plural } from '@/lib/format';
import { linkClick, navigate, setQuery } from '@/lib/router';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { DataTable, useCursor } from '@/components/app/data-table';
import { blankDesign, EmailDesigner, isDesign, renderEmail, type Design } from '@/components/app/email-designer';
import { useRows } from '@/hooks/use-rows';
import { CellSelect } from '@/components/app/cell-select';
import { DateTimePicker, LengthSelect } from '@/components/app/fields';
import { Figures } from '@/components/app/figures';
import { PeopleField, PipelineField, StartupField, type Person } from '@/components/app/picker';
import { RowsTable, type Cols } from '@/components/app/rows-table';
import { DialogActions, ResponsiveDialog } from '@/components/app/responsive-dialog';
import { ChartCard, StageChart, TimeChart } from '@/components/app/stage-chart';
import { BlockSkeleton, LoadError, useConfirm } from '@/components/app/states';
import { useAnnColumns, type Ann } from '@/pages/announcements';

/** Application pipelines (SRS 5.2 to 5.5). A round is a stage of a campaign; an application carries a status beside its round. */

export const STATUS_LABEL: Record<string, string> = { active: 'Active', rejected: 'Rejected', withdrawn: 'Withdrawn', onboarded: 'Onboarded' };
export function StatusBadge({ status }: { status?: string }) {
  if (!status || status === 'active') return null;
  return <Badge variant={status === 'onboarded' ? 'secondary' : 'outline'} className="font-normal">{STATUS_LABEL[status] ?? status}</Badge>;
}

const MAIL_LABEL = { submission: 'Submission', promotion: 'Promotion', rejection: 'Rejection', withdraw: 'Withdrawal', edit_access: 'Edit access', onboarding: 'Onboarding' };
export type MailKind = keyof typeof MAIL_LABEL;
const MERGE = ['name', 'title', 'email'];

// ------------------------------------------------------------------------------------------- bulk actions

/** The selection bar's pipeline actions (FR-APP-04, 05): next or previous round, reject, withdraw, restore, tags, evaluators, onboard. */
export function PipelineBulk({ space, ids, clear, onDone }: { space: Space; ids: string[]; clear: () => void; onDone: () => void }) {
  const { me, mail } = useApp();
  const [dialog, setDialog] = useState<'tags' | 'evaluators' | 'onboard' | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const n = plural(ids.length, 'application');
  const run = async (action: string, extra: Record<string, unknown> = {}, ask?: { title: string; description: string; action: string; destructive?: boolean }) => {
    if (ask && !await confirm(ask)) return;
    setBusy(true);
    try {
      const r = await post<{ changed?: number; skipped?: number; target?: string }>(`/api/spaces/${space.id}/bulk`, { ids, action, ...extra });
      ok(`${plural(r.changed ?? 0, 'application')} updated${r.skipped ? `; ${num(r.skipped)} skipped` : ''}${r.target ? ` into ${r.target}` : ''}`);
      clear(); onDone(); setDialog(null);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return <>
    <Button variant="outline" size="sm" disabled={busy} onClick={() => run('next')}><ArrowUp /> Next round</Button>
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="outline" size="sm" disabled={busy}><MoreHorizontal /> More actions</Button></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuItem onSelect={() => run('demote', {}, { title: `Move ${n} back one round?`, description: 'Only active applications move.', action: 'Move back' })}><ArrowDown /> Previous round</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => run('reject', {}, { title: `Reject ${n}?`, description: `They stay in their round, marked rejected.${mail ? ' Applicants get the round\'s rejection mail if it is on.' : ''}`, action: 'Reject', destructive: true })}>Reject</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => run('withdraw', {}, { title: `Withdraw ${n}?`, description: `They stay in their round, marked withdrawn.${mail ? ' Applicants get the round\'s withdrawal mail if it is on.' : ''}`, action: 'Withdraw' })}>Withdraw</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => run('restore')}>Make active again</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => setDialog('tags')}>Update tags</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setDialog('evaluators')}>Manage evaluators</DropdownMenuItem>
        {isAdmin(me) && <DropdownMenuItem onSelect={() => setDialog('onboard')}>Onboard into a startup pipeline</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
    {dialog === 'tags' && <TagsDialog count={ids.length} busy={busy} onClose={() => setDialog(null)} onSave={(add, remove) => run('tags', { add, remove })} />}
    {dialog === 'evaluators' && <EvaluatorsDialog title={`Evaluators for ${n}`} busy={busy} onClose={() => setDialog(null)} onSave={(user_ids, mode) => run('evaluators', { user_ids, mode })} />}
    {dialog === 'onboard' && <OnboardDialog count={ids.length} busy={busy} onClose={() => setDialog(null)} onSave={target => run('onboard', { target })} />}
    {confirmDialog}
  </>;
}

const splitTags = (s: string) => [...new Set(s.split(',').map(t => t.trim()).filter(Boolean))];

function TagsDialog({ count, busy, onClose, onSave }: { count: number; busy: boolean; onClose: () => void; onSave: (add: string[], remove: string[]) => void }) {
  const [add, setAdd] = useState(''), [remove, setRemove] = useState('');
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Update tags" description={plural(count, 'application')} className="sm:max-w-md">
      <FieldGroup>
        <Field><FieldLabel htmlFor="t-add">Add tags</FieldLabel><Input id="t-add" value={add} onChange={e => setAdd(e.target.value)} placeholder="Shortlist, Women-led" /></Field>
        <Field><FieldLabel htmlFor="t-rm">Remove tags</FieldLabel><Input id="t-rm" value={remove} onChange={e => setRemove(e.target.value)} /></Field>
        <DialogActions><Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || (!add.trim() && !remove.trim())} onClick={() => onSave(splitTags(add), splitTags(remove))}>{busy && <Spinner over />} Update tags</Button></DialogActions>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

/** Staff who score a round. For one application this is the whole set; for several, new ones can join or take over from those already there. */
export function EvaluatorsDialog({ title, initial, busy, onClose, onSave }: { title: string; initial?: string[]; busy: boolean; onClose: () => void; onSave: (ids: string[], mode: 'add' | 'replace') => void }) {
  const { boot } = useApp();
  const [picked, setPicked] = useState<Person[]>(() => boot.users.filter(u => initial?.includes(u.id)));
  const [mode, setMode] = useState<'add' | 'replace'>(initial ? 'replace' : 'add');
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={title} className="sm:max-w-md">
      <FieldGroup>
        <Field><FieldLabel htmlFor="ev-who">Evaluators</FieldLabel><PeopleField id="ev-who" staff add="Add evaluators" value={picked} onChange={setPicked} /></Field>
        {!initial && <ToggleGroup type="single" variant="outline" size="sm" value={mode} onValueChange={v => v && setMode(v as 'add' | 'replace')} aria-label="How to apply">
          <ToggleGroupItem value="add">Add to current evaluators</ToggleGroupItem><ToggleGroupItem value="replace">Replace them</ToggleGroupItem>
        </ToggleGroup>}
        <DialogActions><Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || (!picked.length && mode === 'add')} onClick={() => onSave(picked.map(u => u.id), mode)}>{busy && <Spinner over />} Save evaluators</Button></DialogActions>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

function OnboardDialog({ count, busy, onClose, onSave }: { count: number; busy: boolean; onClose: () => void; onSave: (target: string) => void }) {
  const [target, setTarget] = useState<string | null>(null);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Onboard into a startup pipeline" description={`${plural(count, 'application')}, withdrawn ones skipped`} className="sm:max-w-md">
      <FieldGroup>
        <Field><FieldLabel htmlFor="ob-t">Startup pipeline</FieldLabel><PipelineField id="ob-t" required value={target} onChange={setTarget} /></Field>
        <DialogActions><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy || !target} onClick={() => onSave(target!)}>{busy && <Spinner over />} Onboard</Button></DialogActions>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- application link

/** Application link with a marketing source (?ref=), counted under Analytics. */
export function MarketingLink({ base, onClose }: { base: string; onClose: () => void }) {
  const [ref, setRef] = useState('');
  const src = ref.toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 40);
  const link = src ? `${base}${base.includes('?') ? '&' : '?'}ref=${src}` : base;
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Application link" className="sm:max-w-lg">
      <FieldGroup>
        <Field><FieldLabel htmlFor="ml-ref">Source</FieldLabel><Input id="ml-ref" value={ref} onChange={e => setRef(e.target.value)} placeholder="linkedin, newsletter, partner-x" /></Field>
        <Field><FieldLabel htmlFor="ml-link">Link</FieldLabel><Input id="ml-link" readOnly value={link} onFocus={e => e.currentTarget.select()} /></Field>
        <DialogActions><Button variant="outline" onClick={onClose}>Close</Button>
          <Button onClick={() => navigator.clipboard.writeText(link).then(() => { ok('Link copied'); onClose(); })}><Link2 /> Copy link</Button></DialogActions>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- a round's automated mails

const DEFAULTS: Record<MailKind, [string, string]> = {
  onboarding: ['Welcome to {{title}}', 'Dear {{name}},\n\nCongratulations. You have been selected and onboarded. We will share the next steps shortly.'],
  submission: ['We received your application to {{title}}', 'Dear {{name}},\n\nThank you for applying. We will write to you once the review moves on.'],
  promotion: ['You have moved to the next round', 'Dear {{name}},\n\nCongratulations. Your application has moved to the next round. We will share the next steps shortly.'],
  rejection: ['An update on your application', 'Dear {{name}},\n\nThank you for your interest. After careful review, we are unable to take your application further this time.'],
  withdraw: ['Your application has been withdrawn', 'Dear {{name}},\n\nAs requested, your application has been withdrawn.'],
  edit_access: ['You can now edit your application', 'Dear {{name}},\n\nYou can now change your answers. Sign in and open My applications.'],
};

export function RoundMailDialog({ stage, kind, onClose, onSave }: { stage: Stage; kind: MailKind; onClose: () => void; onSave: (m: RoundMail) => Promise<void> }) {
  const cur = stage.settings?.mails?.[kind];
  const [subject, setSubject] = useState(cur?.subject || DEFAULTS[kind][0]);
  const [design, setDesign] = useState<Design>(() => isDesign(cur?.design) ? cur!.design as Design
    : { ...blankDesign(), blocks: [{ id: crypto.randomUUID(), type: 'text', text: DEFAULTS[kind][1] }] });
  const [busy, setBusy] = useState(false);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`${MAIL_LABEL[kind]} mail for ${stage.name}`} className="sm:max-w-5xl">
      <FieldGroup>
        <Field><FieldLabel htmlFor="rm-s">Subject</FieldLabel><Input id="rm-s" value={subject} maxLength={300} onChange={e => setSubject(e.target.value)} /></Field>
        <div className="max-h-[60dvh] overflow-y-auto"><EmailDesigner value={design} onChange={setDesign} fields={MERGE} /></div>
        <DialogActions><Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || !subject.trim()} onClick={async () => { setBusy(true); await onSave({ on: cur?.on ?? true, subject: subject.trim(), html: renderEmail(design), design }); setBusy(false); }}>{busy && <Spinner over />} Save mail</Button></DialogActions>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- analytics

type Analytics = { rounds: { stage_id: string; status: string; n: number }[]; daily: { day: string; n: number }[]; visits: { source: string; n: number }[]; evaluations: { assigned: number; done: number | null }; tags: { tag: string; n: number }[] };

export function PipelineAnalytics({ space, stages }: { space: Space; stages: Stage[] }) {
  const { data: a, error, reload } = useRows<never, Analytics>(`/api/spaces/${space.id}/analytics`);
  if (error) return <LoadError message={error} retry={reload} />;
  if (!a) return <BlockSkeleton />;
  const by = (st: string) => a.rounds.filter(r => r.status === st).reduce((x, r) => x + r.n, 0);
  const total = a.rounds.reduce((x, r) => x + r.n, 0), visits = a.visits.reduce((x, v) => x + v.n, 0), ev = a.evaluations;
  const active = stages.map(s => ({ name: s.name, count: a.rounds.filter(r => r.stage_id === s.id && r.status === 'active').reduce((x, r) => x + r.n, 0) }));
  return (
    <div className="flex flex-col gap-4">
      <Figures label="Applications" items={[['Applications', total], ['Active', by('active')], ['Rejected', by('rejected')], ['Withdrawn', by('withdrawn')], ['Onboarded', by('onboarded')],
        ['Link visits', visits], !!visits && ['Visits that applied', `${Math.round(total / visits * 100)}%`], !!ev.assigned && ['Evaluations done', `${num(ev.done ?? 0)} of ${num(ev.assigned)}`]]} />
      <div className="grid gap-3 lg:grid-cols-2 min-[1700px]:grid-cols-4">
        <ChartCard title="Active applications by round" empty={!by('active')}><StageChart stages={active} label="Active applications by round" /></ChartCard>
        <ChartCard title="Applications a day, last 90 days" empty={!a.daily.length}><TimeChart points={lastPeriods(a.daily.map(d => ({ at: d.day, n: d.n })), 'day', 90)} label="Applications a day, last 90 days" /></ChartCard>
        <ChartCard title="Link visits by source" empty={!visits}><StageChart stages={a.visits.slice(0, 12).map(v => ({ name: v.source, count: v.n }))} label="Link visits by source" /></ChartCard>
        <ChartCard title="Most used tags" empty={!a.tags.length}><StageChart stages={a.tags.slice(0, 12).map(t => ({ name: t.tag, count: t.n }))} label="Most used tags" /></ChartCard>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------- meetings, edit requests, mail log

type Meeting = { id: string; item_id: string; item_title?: string; title: string; starts_at: number; minutes: number; link: string; notes: string; user_name: string | null; status?: string };
const MEETING_STATUS: Record<string, string> = { scheduled: 'Scheduled', completed: 'Completed', cancelled: 'Cancelled', not_happened: 'Not happened' };
export const JoinLink = ({ to }: { to: string }) => to ? <a href={to} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline" onClick={e => e.stopPropagation()}>Join</a> : null;
/** What is still to come, soonest first, then what is past, latest first. */
export const comingFirst = <T extends { starts_at: number | null }>(rows: T[], t = Date.now()) => {
  const at = (r: T) => r.starts_at ?? 0;
  return [...rows.filter(r => at(r) >= t).sort((a, b) => at(a) - at(b)), ...rows.filter(r => at(r) < t).sort((a, b) => at(b) - at(a))];
};

/** Meetings across a pipeline, by day. */
export function PipelineMeetings({ space, onOpen }: { space: Space; onOpen: (itemId: string) => void }) {
  const { rows, error, reload } = useRows<Meeting>(`/api/spaces/${space.id}/meetings?all=1`);
  const [confirm, dialog] = useConfirm(), [adding, setAdding] = useState(false);
  const can = space.level !== 'view', record = space.role === 'cohort' ? 'Startup' : 'Application';
  const list = useMemo(() => rows && comingFirst(rows), [rows]);
  const cols = useMemo<Cols<Meeting>>(() => [
    { id: 'title', label: 'Meeting', value: m => m.title },
    { id: 'record', label: record, value: m => m.item_title, cell: m => <button type="button" className="max-w-full truncate hover:underline" onClick={() => onOpen(m.item_id)}>{m.item_title}</button> },
    { id: 'when', label: 'When', kind: 'date', size: 160, priority: true, value: m => m.starts_at },
    { id: 'minutes', label: 'Minutes', kind: 'number', size: 90, value: m => m.minutes },
    { id: 'status', label: 'Status', kind: 'choice', names: MEETING_STATUS, size: 140, value: m => m.status ?? 'scheduled', cell: m => <CellSelect disabled={!can} label={`Status of ${m.title}`} value={m.status ?? 'scheduled'} names={MEETING_STATUS}
      onChange={status => put(`/api/meetings/${m.id}/status`, { status }).then(() => { ok('Meeting updated'); reload(); }).catch(fail)} /> },
    { id: 'link', label: 'Link', size: 70, value: m => m.link, cell: m => <JoinLink to={m.link} /> },
    { id: 'by', label: 'Set by', kind: 'choice', value: m => m.user_name },
    { id: 'notes', label: 'Notes', value: m => m.notes },
  ], [can, record]); // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async (m: Meeting) => { if (await confirm({ title: `Remove “${m.title}”?`, action: 'Remove', destructive: true })) del(`/api/meetings/${m.id}`).then(reload).catch(fail); };
  const add = can && <Button size="sm" onClick={() => setAdding(true)}><Plus /> Schedule a meeting</Button>;
  return <>
    <RowsTable<Meeting> id="pipeline-meetings" scope="meetings" rows={list} cols={cols} noun={['meeting', 'meetings']} error={error} reload={reload} sort="" group="when" actions={add} empty={{ title: 'No meetings yet', action: add }}
      onOpen={m => onOpen(m.item_id)} rowActions={m => [
        m.link && { label: 'Join', run: () => { window.open(m.link, '_blank', 'noopener'); } }, { label: `Open ${record.toLowerCase()}`, run: () => onOpen(m.item_id) },
        can && { label: 'Remove', run: () => remove(m), destructive: true }]} />
    {adding && <MeetingDialog space={space} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    {dialog}
  </>;
}

type EditRequest = { id: string; item_id: string; item_title?: string; user_name: string | null; user_email?: string; reason: string; status: string; at: number };
const REQUEST: Record<string, string> = { pending: 'Waiting', approved: 'Allowed', declined: 'Declined' };
const asker = (r: EditRequest) => r.user_name || r.user_email || 'Applicant';

function DaysOpen({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return <Select value={value} onValueChange={onChange}><SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger><SelectContent>{[1, 3, 7, 14, 30].map(d => <SelectItem key={d} value={String(d)}>{plural(d, 'day')}</SelectItem>)}</SelectContent></Select>;
}

/** An applicant's wish to change a sent application: the reason, and how long editing opens for. */
function EditRequestDialog({ r, can, onClose, onDone, onOpen }: { r: EditRequest; can: boolean; onClose: () => void; onDone: () => void; onOpen?: () => void }) {
  const [days, setDays] = useState('7'), [busy, setBusy] = useState(false);
  const decide = async (decision: 'approve' | 'decline') => {
    setBusy(true);
    try { await post(`/api/edit-requests/${r.id}`, { decision, days: Number(days) }); ok(decision === 'approve' ? `Editing open for ${plural(Number(days), 'day')}` : 'Request declined'); onDone(); } catch (e) { fail(e); setBusy(false); }
  };
  const open = can && r.status === 'pending';
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={r.item_title ?? 'Request to edit answers'} description={`Asked by ${asker(r)}, ${dateTime(r.at)}${open ? '' : `. ${REQUEST[r.status]}`}`} className="sm:max-w-md"
      footer={open ? <><Button variant="outline" disabled={busy} onClick={() => decide('decline')}>Decline</Button><Button disabled={busy} onClick={() => decide('approve')}>{busy && <Spinner over />} Allow editing</Button></>
        : <>{onOpen && <Button variant="outline" onClick={onOpen}>Open application</Button>}<Button onClick={onClose}>Done</Button></>}>
      <p className="break-words whitespace-pre-line">{r.reason || <span className="text-muted-foreground">No reason given</span>}</p>
      {open && <Field><FieldLabel htmlFor="er-days">Editing open for</FieldLabel><DaysOpen id="er-days" value={days} onChange={setDays} /></Field>}
    </ResponsiveDialog>
  );
}

export function EditRequests({ space, onOpen, onChanged }: { space: Space; onOpen: (itemId: string) => void; onChanged?: () => void }) {
  const { rows, error, reload } = useRows<EditRequest>(`/api/spaces/${space.id}/edit-requests?status=all`);
  const [open, setOpen] = useState<EditRequest | null>(null);
  const can = space.level !== 'view';
  const cols = useMemo<Cols<EditRequest>>(() => [
    { id: 'record', label: 'Application', value: r => r.item_title },
    { id: 'reason', label: 'Reason', size: 320, value: r => r.reason },
    { id: 'by', label: 'Asked by', value: asker },
    { id: 'status', label: 'Status', kind: 'choice', names: REQUEST, size: 110, priority: true, value: r => r.status },
    { id: 'at', label: 'Asked', kind: 'moment', value: r => r.at },
  ], []);
  return <>
    <RowsTable<EditRequest> id="edit-requests" scope="requests" rows={rows} cols={cols} noun={['request', 'requests']} error={error} reload={reload} sort="status" onOpen={setOpen} empty={{ title: 'No requests to edit' }}
      rowActions={r => [{ label: can && r.status === 'pending' ? 'Review' : 'View request', run: () => setOpen(r) }, { label: 'Open application', run: () => onOpen(r.item_id) }]} />
    {open && <EditRequestDialog r={open} can={can} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); onChanged?.(); }} onOpen={() => onOpen(open.item_id)} />}
  </>;
}

/** Every mail this pipeline sent: announcements to it and the rounds' automated mails. */
export function MailLog({ space }: { space: Space }) {
  const cols = useAnnColumns();
  const source = useCursor<Ann>(`/api/announcements?space=${space.id}`, {});
  const send = space.level !== 'view' && <Button size="sm" onClick={() => setQuery({ tab: null, panel: 'announce' })}>Send announcement</Button>;
  return <DataTable<Ann> id="pipeline-mails" columns={cols as ColumnDef<Ann, any>[]} source={source} noun={['mail', 'mails']} onOpen={r => navigate(`/announcements/${r.id}`)} actions={send} empty={{ title: 'No mails yet', action: send }} />;
}

// ------------------------------------------------------------------------------------------- the application record

export type PipelineDetail = {
  status: string; tags: string[]; edit_until: number | null; email: string;
  evaluators: { user_id: string; stage_id: string; name: string; done: number }[];
  comments: { id: string; body: string; visibility: string; at: number; user_id: string; user_name: string | null; file_id: string | null; file_name: string | null }[];
  files: { id: string; name: string; size: number; folder: string; at: number; user_name: string | null }[];
  mails: { id: string; subject: string; kind: string; status: string; sent_at: number | null; opened_at: number | null; clicked_at: number | null }[];
  meetings: Meeting[]; requests: EditRequest[];
};

export function usePipelineDetail(id: string, enabled: boolean, version: number) {
  const [d, setD] = useState<PipelineDetail | null>(null);
  const load = () => api<PipelineDetail>(`/api/items/${id}/pipeline`).then(setD).catch(fail);
  useEffect(() => { if (enabled) load(); }, [id, enabled, version]);
  return [d, load] as const;
}

/** Status, tags, edit access and waiting edit requests, at the top of the Details tab. */
export function RecordStatus({ space, id, d, can, onChanged }: { space: Space; id: string; d: PipelineDetail; can: boolean; onChanged: () => void }) {
  const [tag, setTag] = useState(''), [asked, setAsked] = useState<EditRequest | null>(null);
  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    try { await post(`/api/spaces/${space.id}/bulk`, { ids: [id], action, ...extra }); onChanged(); } catch (e) { fail(e); }
  };
  const pending = d.requests.filter(r => r.status === 'pending');
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={d.status === 'active' ? 'secondary' : 'outline'} className="font-normal">{STATUS_LABEL[d.status]}</Badge>
        {d.edit_until && d.edit_until > Date.now() && <Badge variant="outline" className="font-normal">Applicant can edit until {dateTime(d.edit_until)}</Badge>}
        {can && <div className="ms-auto flex gap-1">
          {d.status === 'active' ? <>
            <Button variant="ghost" size="sm" onClick={() => act('reject')}>Reject</Button>
            <Button variant="ghost" size="sm" onClick={() => act('withdraw')}>Withdraw</Button>
          </> : <Button variant="ghost" size="sm" onClick={() => act('restore')}>Make active again</Button>}
        </div>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5" aria-label="Tags">
        {d.tags.map(t => <Badge key={t} variant="outline" className="gap-1 font-normal">{t}{can && <button aria-label={`Remove ${t}`} onClick={() => act('tags', { remove: [t] })}><X className="size-3" /></button>}</Badge>)}
        {can && <form className="flex" onSubmit={e => { e.preventDefault(); const t = splitTags(tag); if (t.length) act('tags', { add: t }).then(() => setTag('')); }}>
          <Input value={tag} onChange={e => setTag(e.target.value)} placeholder="Add a tag" aria-label="Add a tag" className="h-7 w-32 text-xs" />
        </form>}
      </div>
      {pending.map(r => (
        <Alert key={r.id}><AlertTitle>The applicant asks to edit their answers</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-2">{r.reason && <p className="line-clamp-2 min-w-0 flex-1 basis-60">{r.reason}</p>}{can && <Button variant="outline" size="sm" onClick={() => setAsked(r)}>Review</Button>}</AlertDescription></Alert>
      ))}
      {asked && <EditRequestDialog r={asked} can={can} onClose={() => setAsked(null)} onDone={() => { setAsked(null); onChanged(); }} />}
    </div>
  );
}

export function RecordEvaluators({ d, stageId, can, id, onChanged }: { d: PipelineDetail; stageId: string | null; can: boolean; id: string; onChanged: () => void }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const here = d.evaluators.filter(e => e.stage_id === stageId);
  return (
    <section className="flex flex-col gap-2" aria-labelledby="ev-h">
      <div className="flex items-center gap-2"><h3 id="ev-h" className="text-sm font-medium">Assigned evaluators</h3>{can && <Button variant="ghost" size="sm" className="ms-auto" onClick={() => setOpen(true)}>Manage</Button>}</div>
      {!here.length ? <p className="text-sm text-muted-foreground">No evaluators assigned to this round</p> : (
        <ul className="flex flex-wrap gap-1.5">{here.map(e => <Badge key={e.user_id} variant={e.done ? 'secondary' : 'outline'} className="font-normal">{e.name}{e.done ? ', scored' : ', waiting'}</Badge>)}</ul>
      )}
      {open && <EvaluatorsDialog title="Evaluators for this round" initial={here.map(e => e.user_id)} busy={busy} onClose={() => setOpen(false)}
        onSave={async ids => { setBusy(true); try { await put(`/api/items/${id}/evaluators`, { user_ids: ids }); ok('Evaluators saved'); setOpen(false); onChanged(); } catch (e) { fail(e); } finally { setBusy(false); } }} />}
    </section>
  );
}

const size = (b: number) => b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`;

/** Documents: files on the application, plus documents built from a template and the application's answers. */
export function RecordDocuments({ id, d, can, onChanged }: { id: string; d: PipelineDetail; can: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [tpls, setTpls] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => { api<{ rows: { id: string; title: string; status: string }[] }>('/api/mail-templates').then(r => setTpls(r.rows)).catch(() => undefined); }, []);
  const add = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try { await upload(f, 'item', id); ok('File added'); onChanged(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const build = async (tpl: string) => {
    const w = window.open('', '_blank');
    try {
      const r = await api<{ title: string; html: string }>(`/api/items/${id}/document?template=${tpl}`);
      if (!w) throw new Error('Allow pop-ups to open the document');
      w.document.write(`<!doctype html><title>${r.title.replace(/</g, '&lt;')}</title>${r.html}<script>onload=()=>print()</script>`);
      w.document.close();
    } catch (e) { w?.close(); fail(e); }
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        {can && <Button variant="outline" size="sm" asChild disabled={busy}><label className="cursor-pointer">{busy ? <Spinner /> : <Upload />} Upload a file<input type="file" className="sr-only" onChange={e => add(e.target.files?.[0])} /></label></Button>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="outline" size="sm" disabled={!tpls.length}><Printer /> Build a document</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="start">{tpls.map(t => <DropdownMenuItem key={t.id} onSelect={() => build(t.id)}><FileText /> {t.title}</DropdownMenuItem>)}</DropdownMenuContent>
        </DropdownMenu>
      </div>
      {!tpls.length && <p className="text-xs text-muted-foreground">Documents are built from <a href="/mail-templates" onClick={e => linkClick(e, '/mail-templates')} className="underline underline-offset-4">Mail templates</a>, filled with this application's answers, then printed or saved as PDF.</p>}
      {!d.files.length ? <p className="text-sm text-muted-foreground">No files yet.</p> : (
        <ul className="divide-y rounded-lg border">{d.files.map(f => (
          <li key={f.id} className="flex items-center gap-3 px-3 py-2 text-sm">
            <Paperclip className="size-4 shrink-0 text-muted-foreground" />
            <a href={`/api/files/${f.id}`} className="min-w-0 flex-1 truncate underline-offset-4 hover:underline">{f.name}</a>
            <span className="shrink-0 text-xs text-muted-foreground">{size(f.size)}, {f.user_name ?? 'someone'}, {ago(f.at)}</span>
          </li>
        ))}</ul>
      )}
    </div>
  );
}

const VIS: Record<string, string> = { staff: 'Team', admins: 'Admins only', applicant: 'Shared with the applicant' };

/** Comments (FR-REC-05): each one says who sees it; "Shared with the applicant" appears in their My applications. */
export function RecordComments({ id, d, onChanged }: { id: string; d: PipelineDetail; onChanged: () => void }) {
  const { me } = useApp();
  const [text, setText] = useState(''), [vis, setVis] = useState('staff'), [busy, setBusy] = useState(false), [file, setFile] = useState<File | null>(null);
  const [confirm, dialog] = useConfirm();
  const send = async () => {
    setBusy(true);
    try {
      const f = file ? await upload(file, 'comment', id) : null;
      await post(`/api/items/${id}/comments`, { body: text, visibility: vis, file_id: f?.id });
      setText(''); setFile(null); onChanged();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const remove = async (cid: string) => {
    if (!await confirm({ title: 'Delete this comment?', action: 'Delete', destructive: true })) return;
    try { await del(`/api/comments/${cid}`); onChanged(); } catch (e) { fail(e); }
  };
  return (
    <div className="flex flex-col gap-4">
      <FieldGroup className="gap-3">
        <Textarea aria-label="Comment" rows={3} value={text} maxLength={4000} onChange={e => setText(e.target.value)} placeholder="Write a comment" />
        <div className="flex flex-wrap items-center gap-2">
          <Select value={vis} onValueChange={setVis}><SelectTrigger size="sm" className="w-56" aria-label="Who sees it"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(VIS).filter(([k]) => k !== 'admins' || isAdmin(me)).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
          <Button variant="ghost" size="sm" asChild><label className="cursor-pointer"><Paperclip /> {file ? file.name.slice(0, 24) : 'Attach'}<input type="file" className="sr-only" onChange={e => setFile(e.target.files?.[0] ?? null)} /></label></Button>
          <Button size="sm" className="ms-auto" disabled={busy || (!text.trim() && !file)} onClick={send}>{busy && <Spinner over />} Comment</Button>
        </div>
      </FieldGroup>
      {!d.comments.length ? <p className="text-sm text-muted-foreground">No comments yet.</p> : (
        <ul className="flex flex-col gap-3">{d.comments.map(c => (
          <li key={c.id} className="rounded-lg border p-3 text-sm">
            <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{c.user_name ?? 'Someone'}</span><span>{ago(c.at)}</span>
              <Badge variant="outline" className="font-normal">{VIS[c.visibility]}</Badge>
              {(c.user_id === me.id || isAdmin(me)) && <Button variant="ghost" size="icon-xs" className="ms-auto" aria-label="Delete comment" onClick={() => remove(c.id)}><Trash2 /></Button>}
            </div>
            {c.body && <p className="whitespace-pre-line">{c.body}</p>}
            {c.file_id && <a href={`/api/files/${c.file_id}`} className="mt-1 inline-flex items-center gap-1 text-xs underline underline-offset-4"><Paperclip className="size-3" />{c.file_name}</a>}
          </li>
        ))}</ul>
      )}
      {dialog}
    </div>
  );
}

const MAIL_STATUS: Record<string, string> = { pending: 'Queued', sent: 'Delivered', failed: 'Failed', suppressed: 'Not sent (unsubscribed)' };
export function RecordMails({ d }: { d: PipelineDetail }) {
  if (!d.email) return <p className="text-sm text-muted-foreground">No email address on this application</p>;
  return !d.mails.length ? <p className="text-sm text-muted-foreground">No mail has gone to {d.email} yet.</p> : (
    <div className="rounded-lg border">
      <Table>
        <TableHeader><TableRow><TableHead>Subject</TableHead><TableHead>Status</TableHead><TableHead>Sent</TableHead></TableRow></TableHeader>
        <TableBody>{d.mails.map(m => (
          <TableRow key={m.id}>
            <TableCell className="whitespace-normal"><a href={`/announcements/${m.id}`} onClick={e => linkClick(e, `/announcements/${m.id}`)} className="underline-offset-4 hover:underline">{m.subject || 'No subject'}</a>
              {m.kind !== 'manual' && <span className="block text-xs text-muted-foreground">Automated</span>}</TableCell>
            <TableCell>{m.clicked_at ? 'Clicked' : m.opened_at ? 'Opened' : MAIL_STATUS[m.status] ?? m.status}</TableCell>
            <TableCell className="tabular-nums">{m.sent_at ? dateTime(m.sent_at) : ''}</TableCell>
          </TableRow>
        ))}</TableBody>
      </Table>
    </div>
  );
}

export function RecordMeetings({ id, d, can, founder, onChanged }: { id: string; d: PipelineDetail; can: boolean; founder?: boolean; onChanged: () => void }) {
  const [adding, setAdding] = useState(false);
  const [confirm, dialog] = useConfirm();
  const remove = async (mid: string) => {
    if (!await confirm({ title: 'Remove this meeting?', action: 'Remove', destructive: true })) return;
    try { await del(`/api/meetings/${mid}`); onChanged(); } catch (e) { fail(e); }
  };
  return (
    <div className="flex flex-col gap-3">
      {can && <Button variant="outline" size="sm" className="self-start" onClick={() => setAdding(true)}><CalendarPlus /> Schedule a meeting</Button>}
      {!d.meetings.length ? <p className="text-sm text-muted-foreground">No meetings yet.</p> : <ul className="divide-y rounded-lg border">{comingFirst(d.meetings).map(m => (
        <li key={m.id} className="flex flex-wrap items-start gap-3 px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="font-medium">{m.title}</p>
            <p className="text-muted-foreground">{[dateTime(m.starts_at), plural(m.minutes, 'minute'), m.status && m.status !== 'scheduled' && MEETING_STATUS[m.status], m.user_name && `set by ${m.user_name}`].filter(Boolean).join(', ')}</p>
            {m.notes && <p className="mt-1 whitespace-pre-line text-muted-foreground">{m.notes}</p>}
          </div>
          {m.link && <Button variant="outline" size="sm" asChild><a href={m.link} target="_blank" rel="noopener noreferrer">Join</a></Button>}
          {can && <Button variant="ghost" size="icon-sm" aria-label={`Remove ${m.title}`} onClick={() => remove(m.id)}><Trash2 /></Button>}
        </li>
      ))}</ul>}
      {adding && <MeetingDialog id={id} founder={founder} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); onChanged(); }} />}
      {dialog}
    </div>
  );
}

function MeetingDialog({ id, space, founder = space?.role === 'cohort', onClose, onSaved }: { id?: string; space?: Space; founder?: boolean; onClose: () => void; onSaved: () => void }) {
  const [item, setItem] = useState<{ id: string; title: string } | null>(id ? { id, title: '' } : null);
  const [f, setF] = useState({ title: '', when: '', minutes: 30, link: '', notes: '', share: true });
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await post(`/api/items/${item!.id}/meetings`, { ...f, starts_at: new Date(f.when).getTime() }); ok('Meeting scheduled'); onSaved(); }
    catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Schedule a meeting" className="sm:max-w-md">
      <form onSubmit={submit}><FieldGroup>
        {space && <Field><FieldLabel htmlFor="m-i">{space.role === 'cohort' ? 'Startup' : 'Application'}</FieldLabel><StartupField id="m-i" space={space} required value={item} onChange={setItem} /></Field>}
        <Field><FieldLabel htmlFor="m-t">Title</FieldLabel><Input id="m-t" value={f.title} maxLength={200} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Pitch review" /></Field>
        <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
          <Field><FieldLabel htmlFor="m-w">Date and time</FieldLabel><DateTimePicker id="m-w" required value={f.when} onChange={when => setF({ ...f, when })} /></Field>
          <Field><FieldLabel htmlFor="m-d">Length</FieldLabel><LengthSelect id="m-d" value={f.minutes} onChange={minutes => setF({ ...f, minutes })} /></Field>
        </div>
        <Field><FieldLabel htmlFor="m-l">Meeting link</FieldLabel><Input id="m-l" type="url" value={f.link} onChange={e => setF({ ...f, link: e.target.value })} placeholder="https://" /></Field>
        <Field><FieldLabel htmlFor="m-n">Notes</FieldLabel><Textarea id="m-n" rows={3} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></Field>
        <div className="flex items-center gap-2"><Checkbox id="m-s" checked={f.share} onCheckedChange={v => setF({ ...f, share: !!v })} /><Label htmlFor="m-s">{founder ? 'Notify the founder' : 'Notify the applicant'}</Label></div>
        <DialogActions><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !f.when || !item}>{busy && <Spinner over />} Schedule</Button></DialogActions>
      </FieldGroup></form>
    </ResponsiveDialog>
  );
}

/** A small "n waiting" count for tab labels. */
export function useCount(url: string | null, key = 'rows'): [number, () => void] {
  const [n, setN] = useState(0);
  const load = () => { if (url) api<Record<string, unknown[]>>(url).then(r => setN((r[key] ?? []).length)).catch(() => undefined); };
  useEffect(load, [url]);
  return [n, load];
}
