import { useEffect, useState, type ReactNode } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, CalendarPlus, Check, ChevronsUpDown, FileText, Link2, Mail, MoreHorizontal, Paperclip, Printer, Star, Trash2, Upload, X } from 'lucide-react';
import { api, del, patch, post, put, upload } from '@/lib/api';
import { fail, isAdmin, ok, useApp, type RoundMail, type Space, type Stage } from '@/lib/app';
import { ago, dateTime, num, plural } from '@/lib/format';
import { linkClick, navigate } from '@/lib/router';
import { cn } from '@/lib/utils';
import { useDebounced } from '@/hooks/use-debounced';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { DataTable, LoadMore, useCursor } from '@/components/app/data-table';
import { blankDesign, EmailDesigner, isDesign, renderEmail, type Design } from '@/components/app/email-designer';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { StageChart } from '@/components/app/stage-chart';
import { useConfirm } from '@/components/app/states';
import { useAnnColumns, type Ann } from '@/pages/announcements';

/** Application pipelines (SRS 5.2 to 5.5). A round is a stage of a campaign; an application carries a status beside its round. */

export const STATUS_LABEL: Record<string, string> = { active: 'Active', rejected: 'Rejected', withdrawn: 'Withdrawn', onboarded: 'Onboarded' };
export function StatusBadge({ status }: { status?: string }) {
  if (!status || status === 'active') return null;
  return <Badge variant={status === 'onboarded' ? 'secondary' : 'outline'} className="font-normal">{STATUS_LABEL[status] ?? status}</Badge>;
}

const MAIL_KINDS = [
  ['submission', 'Submission', 'When an application form lands in this round.'],
  ['promotion', 'Promotion', 'When an application moves into this round.'],
  ['rejection', 'Rejection', 'When an application in this round is rejected.'],
  ['withdraw', 'Withdrawal', 'When an application in this round is withdrawn.'],
  ['edit_access', 'Edit access', 'When an applicant in this round is allowed to edit.'],
] as const;
type MailKind = typeof MAIL_KINDS[number][0];
const MERGE = ['name', 'title', 'email'];

// ------------------------------------------------------------------------------------------- bulk actions

/** The selection bar's pipeline actions (FR-APP-04, 05): next or previous round, reject, withdraw, restore, tags, evaluators, onboard. */
export function PipelineBulk({ space, ids, clear, onDone }: { space: Space; ids: string[]; clear: () => void; onDone: () => void }) {
  const { me } = useApp();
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
        <DropdownMenuItem onSelect={() => run('demote', {}, { title: `Move ${n} back one round?`, description: 'Only active applications move. No mail is sent.', action: 'Move back' })}><ArrowDown /> Previous round</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => run('reject', {}, { title: `Reject ${n}?`, description: 'They stay in their round, marked rejected. If the round has a rejection mail switched on, it goes out.', action: 'Reject', destructive: true })}>Reject</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => run('withdraw', {}, { title: `Withdraw ${n}?`, description: 'Use this when the applicant asked to leave. A withdrawal mail goes out if the round has one.', action: 'Withdraw' })}>Withdraw</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => run('restore')}>Make active again</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => setDialog('tags')}>Update tags</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setDialog('evaluators')}>Manage evaluators</DropdownMenuItem>
        {isAdmin(me) && <DropdownMenuItem onSelect={() => setDialog('onboard')}>Onboard into a startup pipeline</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
    {dialog === 'tags' && <TagsDialog count={ids.length} busy={busy} onClose={() => setDialog(null)} onSave={(add, remove) => run('tags', { add, remove })} />}
    {dialog === 'evaluators' && <EvaluatorsDialog title={`Evaluators for ${n}`} busy={busy} onClose={() => setDialog(null)} onSave={(user_ids, mode) => run('evaluators', { user_ids, mode })} />}
    {dialog === 'onboard' && <OnboardDialog space={space} count={ids.length} busy={busy} onClose={() => setDialog(null)} onSave={target => run('onboard', { target })} />}
    {confirmDialog}
  </>;
}

const splitTags = (s: string) => [...new Set(s.split(',').map(t => t.trim()).filter(Boolean))];

function TagsDialog({ count, busy, onClose, onSave }: { count: number; busy: boolean; onClose: () => void; onSave: (add: string[], remove: string[]) => void }) {
  const [add, setAdd] = useState(''), [remove, setRemove] = useState('');
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Update tags" description={`For ${plural(count, 'application')}. Separate tags with commas.`} className="sm:max-w-md">
      <FieldGroup className="pb-4 sm:pb-0">
        <Field><FieldLabel htmlFor="t-add">Add tags</FieldLabel><Input id="t-add" value={add} onChange={e => setAdd(e.target.value)} placeholder="Shortlist, Women-led" /></Field>
        <Field><FieldLabel htmlFor="t-rm">Remove tags</FieldLabel><Input id="t-rm" value={remove} onChange={e => setRemove(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || (!add.trim() && !remove.trim())} onClick={() => onSave(splitTags(add), splitTags(remove))}>{busy && <Spinner />} Update tags</Button></div>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

/** Staff checklist; "replace" clears the round's current evaluators first. */
export function EvaluatorsDialog({ title, initial = [], busy, onClose, onSave }: { title: string; initial?: string[]; busy: boolean; onClose: () => void; onSave: (ids: string[], mode: 'add' | 'replace') => void }) {
  const { boot } = useApp();
  const [picked, setPicked] = useState<string[]>(initial);
  const [mode, setMode] = useState<'add' | 'replace'>(initial.length ? 'replace' : 'add');
  const staff = boot.users.filter(u => u.role !== 'applicant');
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={title} description="Evaluators score the application for its current round. They are notified." className="sm:max-w-md">
      <div className="flex flex-col gap-4 pb-4 sm:pb-0">
        <Command className="rounded-lg border">
          <CommandInput placeholder="Search the team" />
          <CommandList className="max-h-64">
            <CommandEmpty>Nobody found.</CommandEmpty>
            <CommandGroup>{staff.map(u => (
              <CommandItem key={u.id} value={`${u.name} ${u.email}`} onSelect={() => setPicked(p => p.includes(u.id) ? p.filter(x => x !== u.id) : [...p, u.id])}>
                <Checkbox checked={picked.includes(u.id)} aria-hidden tabIndex={-1} /><span className="truncate">{u.name}</span><span className="ms-auto truncate text-xs text-muted-foreground">{u.email}</span>
              </CommandItem>
            ))}</CommandGroup>
          </CommandList>
        </Command>
        <ToggleGroup type="single" variant="outline" size="sm" value={mode} onValueChange={v => v && setMode(v as 'add' | 'replace')} aria-label="How to apply">
          <ToggleGroupItem value="add">Add to current evaluators</ToggleGroupItem><ToggleGroupItem value="replace">Replace them</ToggleGroupItem>
        </ToggleGroup>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || (!picked.length && mode === 'add')} onClick={() => onSave(picked, mode)}>{busy && <Spinner />} Save evaluators</Button></div>
      </div>
    </ResponsiveDialog>
  );
}

function OnboardDialog({ space, count, busy, onClose, onSave }: { space: Space; count: number; busy: boolean; onClose: () => void; onSave: (target: string) => void }) {
  const { boot } = useApp();
  const targets = boot.spaces.filter(s => s.id !== space.id && s.role === 'cohort' && s.level !== 'view');
  const [target, setTarget] = useState('');
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Onboard into a startup pipeline" description={`${plural(count, 'application')} are copied with their answers and marked onboarded here. Withdrawn ones are skipped.`} className="sm:max-w-md">
      <FieldGroup className="pb-4 sm:pb-0">
        <Field><FieldLabel htmlFor="ob-t">Pipeline</FieldLabel>
          <Select value={target} onValueChange={setTarget}><SelectTrigger id="ob-t" className="w-full"><SelectValue placeholder="Choose a pipeline" /></SelectTrigger>
            <SelectContent>{targets.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select>
          {!targets.length && <FieldDescription>No startup pipeline exists yet. Open a program and choose Startup pipeline.</FieldDescription>}
        </Field>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy || !target} onClick={() => onSave(target)}>{busy && <Spinner />} Onboard</Button></div>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- change pipeline

type PipelineRow = { id: string; name: string; program: string | null; open: number; favourite: number; total: number; active: number };

/** Change pipeline (FIG. 202): search, open or closed, favourites first; the star keeps a pipeline at the top. */
export function PipelineSwitcher({ current }: { current: Space }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [fav, setFav] = useState(false);
  const [rows, setRows] = useState<PipelineRow[] | null>(null);
  const dq = useDebounced(q);
  const load = () => api<{ rows: PipelineRow[] }>(`/api/pipelines?q=${encodeURIComponent(dq)}&status=${status}&fav=${fav ? 1 : 0}`).then(r => setRows(r.rows)).catch(fail);
  useEffect(() => { if (open) load(); }, [open, dq, status, fav]);
  const star = async (id: string, on: boolean) => { try { await put(`/api/pipelines/${id}/favourite`, { on }); load(); } catch (e) { fail(e); } };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button variant="outline"><ChevronsUpDown /> Change pipeline</Button></PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-0">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Search pipelines" value={q} onValueChange={setQ} />
          <div className="flex items-center gap-2 border-b px-2 py-2">
            <ToggleGroup type="single" variant="outline" size="sm" value={status} onValueChange={v => v && setStatus(v)} aria-label="Status">
              <ToggleGroupItem value="all">All</ToggleGroupItem><ToggleGroupItem value="open">Open</ToggleGroupItem><ToggleGroupItem value="closed">Closed</ToggleGroupItem>
            </ToggleGroup>
            <Button variant={fav ? 'secondary' : 'ghost'} size="sm" className="ms-auto" aria-pressed={fav} onClick={() => setFav(!fav)}><Star /> Favourites</Button>
          </div>
          <CommandList className="max-h-80">
            {rows && <CommandEmpty>No pipeline matches.</CommandEmpty>}
            <CommandGroup>{(rows ?? []).map(r => (
              <CommandItem key={r.id} value={r.id} onSelect={() => { setOpen(false); navigate(`/campaigns/${r.id}`); }} className={cn(r.id === current.id && 'bg-accent')}>
                <div className="min-w-0 flex-1"><p className="truncate">{r.name}</p><p className="truncate text-xs text-muted-foreground">{[r.program, r.open ? 'Open' : 'Closed', plural(r.total, 'application')].filter(Boolean).join(', ')}</p></div>
                <Button variant="ghost" size="icon-xs" aria-label={r.favourite ? 'Remove from favourites' : 'Add to favourites'} onClick={e => { e.stopPropagation(); star(r.id, !r.favourite); }}>
                  <Star className={cn(r.favourite && 'fill-current')} />
                </Button>
              </CommandItem>
            ))}</CommandGroup>
            {!rows && <div className="p-3"><Skeleton className="h-8 w-full" /></div>}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Application link with a marketing source (?ref=), counted under Analytics. */
export function MarketingLink({ base, onClose }: { base: string; onClose: () => void }) {
  const [ref, setRef] = useState('');
  const src = ref.toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 40);
  const link = src ? `${base}${base.includes('?') ? '&' : '?'}ref=${src}` : base;
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Application link" description="Add a source to see how many visits each channel brings, under Analytics." className="sm:max-w-lg">
      <FieldGroup className="pb-4 sm:pb-0">
        <Field><FieldLabel htmlFor="ml-ref">Source <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Input id="ml-ref" value={ref} onChange={e => setRef(e.target.value)} placeholder="linkedin, newsletter, partner-x" /></Field>
        <Field><FieldLabel htmlFor="ml-link">Link</FieldLabel><Input id="ml-link" readOnly value={link} onFocus={e => e.currentTarget.select()} /></Field>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Close</Button>
          <Button onClick={() => navigator.clipboard.writeText(link).then(() => { ok('Link copied'); onClose(); })}><Link2 /> Copy link</Button></div>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- rounds: quick settings and mails

/** Round quick settings (SRS 5.2): switches save at once; each automated mail has its own subject and design. */
export function RoundSettings({ space, stages, onSaved }: { space: Space; stages: Stage[]; onSaved: () => void }) {
  const manage = space.level === 'manage';
  const [editing, setEditing] = useState<{ stage: Stage; kind: MailKind } | null>(null);
  const save = async (stage: Stage, body: Record<string, unknown>, msg = 'Saved') => {
    try { await patch(`/api/stages/${stage.id}/settings`, body); ok(msg); onSaved(); } catch (e) { fail(e); }
  };
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <p className="text-sm text-muted-foreground">New submissions land in the first round with "Add applications" on. Auto-promote moves an application on once every evaluator assigned to it has scored.
        Mails reach the applicant by email once the mail sender is connected, and in their notifications straight away.</p>
      {stages.map(s => {
        const st = s.settings ?? {};
        return (
          <Card key={s.id}>
            <CardHeader className="gap-1">
              <CardTitle className="flex items-center gap-2">{s.name}<span className="text-sm font-normal tabular-nums text-muted-foreground">{plural(s.count ?? 0, 'application')}</span></CardTitle>
              {s.kind === 'closed' && <CardDescription>A closed round: applications here did not go further.</CardDescription>}
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-6">
                <div className="flex items-center gap-2"><Switch id={`add-${s.id}`} checked={!!st.add} disabled={!manage} onCheckedChange={v => save(s, { add: v }, v ? 'New applications land here' : 'Saved')} /><Label htmlFor={`add-${s.id}`}>Add applications</Label></div>
                <div className="flex items-center gap-2"><Switch id={`ap-${s.id}`} checked={!!st.autoPromote} disabled={!manage || s.kind === 'closed'} onCheckedChange={v => save(s, { autoPromote: v })} /><Label htmlFor={`ap-${s.id}`}>Auto-promote after evaluation</Label></div>
              </div>
              <ul className="divide-y rounded-lg border">
                {MAIL_KINDS.map(([k, label, hint]) => {
                  const m = st.mails?.[k];
                  return (
                    <li key={k} className="flex flex-wrap items-center gap-3 px-3 py-2">
                      <Switch aria-label={`${label} mail`} checked={!!m?.on} disabled={!manage || !m?.subject} onCheckedChange={v => save(s, { mails: { [k]: { ...m, on: v } } }, v ? `${label} mail on` : `${label} mail off`)} />
                      <div className="min-w-0 flex-1"><p className="text-sm font-medium">{label} mail</p><p className="truncate text-xs text-muted-foreground">{m?.subject ? m.subject : hint}</p></div>
                      {manage && <Button variant="ghost" size="sm" onClick={() => setEditing({ stage: s, kind: k })}><Mail /> {m?.subject ? 'Edit' : 'Write'}</Button>}
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>
        );
      })}
      {editing && <RoundMailDialog stage={editing.stage} kind={editing.kind} onClose={() => setEditing(null)}
        onSave={m => save(editing.stage, { mails: { [editing.kind]: m } }, 'Mail saved').then(() => setEditing(null))} />}
    </div>
  );
}

const DEFAULTS: Record<MailKind, [string, string]> = {
  submission: ['We received your application to {{title}}', 'Dear {{name}},\n\nThank you for applying. We will write to you once the review moves on.'],
  promotion: ['You have moved to the next round', 'Dear {{name}},\n\nCongratulations. Your application has moved to the next round. We will share the next steps shortly.'],
  rejection: ['An update on your application', 'Dear {{name}},\n\nThank you for your interest. After careful review, we are unable to take your application further this time.'],
  withdraw: ['Your application has been withdrawn', 'Dear {{name}},\n\nAs requested, your application has been withdrawn.'],
  edit_access: ['You can now edit your application', 'Dear {{name}},\n\nYou can now change your answers. Sign in and open My applications.'],
};

function RoundMailDialog({ stage, kind, onClose, onSave }: { stage: Stage; kind: MailKind; onClose: () => void; onSave: (m: RoundMail) => Promise<void> }) {
  const cur = stage.settings?.mails?.[kind];
  const [subject, setSubject] = useState(cur?.subject || DEFAULTS[kind][0]);
  const [design, setDesign] = useState<Design>(() => isDesign(cur?.design) ? cur!.design as Design
    : { ...blankDesign(), blocks: [{ id: crypto.randomUUID(), type: 'text', text: DEFAULTS[kind][1] }] });
  const [busy, setBusy] = useState(false);
  const label = MAIL_KINDS.find(m => m[0] === kind)![1];
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`${label} mail for ${stage.name}`} description="Fields in double braces are filled for each applicant, for example {{name}}." className="sm:max-w-5xl">
      <FieldGroup className="pb-4 sm:pb-0">
        <Field><FieldLabel htmlFor="rm-s">Subject</FieldLabel><Input id="rm-s" value={subject} maxLength={300} onChange={e => setSubject(e.target.value)} /></Field>
        <div className="max-h-[60dvh] overflow-y-auto"><EmailDesigner value={design} onChange={setDesign} fields={MERGE} /></div>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || !subject.trim()} onClick={async () => { setBusy(true); await onSave({ on: cur?.on ?? true, subject: subject.trim(), html: renderEmail(design), design }); setBusy(false); }}>{busy && <Spinner />} Save mail</Button></div>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ------------------------------------------------------------------------------------------- analytics

type Analytics = { rounds: { stage_id: string; status: string; n: number }[]; daily: { day: string; n: number }[]; visits: { source: string; n: number }[]; evaluations: { assigned: number; done: number | null }; tags: { tag: string; n: number }[] };

export function PipelineAnalytics({ space, stages }: { space: Space; stages: Stage[] }) {
  const [a, setA] = useState<Analytics | null>(null);
  useEffect(() => { api<Analytics>(`/api/spaces/${space.id}/analytics`).then(setA).catch(fail); }, [space.id]);
  if (!a) return <Skeleton className="h-72 w-full max-w-5xl" />;
  const by = (st: string) => a.rounds.filter(r => r.status === st).reduce((x, r) => x + r.n, 0);
  const total = a.rounds.reduce((x, r) => x + r.n, 0), visits = a.visits.reduce((x, v) => x + v.n, 0);
  const tiles: [string, number, string?][] = [['Applications', total], ['Active', by('active')], ['Rejected', by('rejected')], ['Withdrawn', by('withdrawn')], ['Onboarded', by('onboarded')],
    ['Link visits', visits, visits ? `${Math.round(total / visits * 100)}% applied` : undefined]];
  const active = stages.map(s => ({ name: s.name, count: a.rounds.filter(r => r.stage_id === s.id && r.status === 'active').reduce((x, r) => x + r.n, 0) }));
  const ev = a.evaluations;
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        {tiles.map(([l, v, sub]) => <Card key={l} className="gap-1 py-4"><CardContent className="px-4"><p className="text-xs text-muted-foreground">{l}</p><p className="text-2xl font-semibold tabular-nums">{num(v)}</p>{sub && <p className="text-xs text-muted-foreground">{sub}</p>}</CardContent></Card>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Active applications by round</CardTitle></CardHeader><CardContent><StageChart stages={active} label="Active applications by round" /></CardContent></Card>
        <Card><CardHeader><CardTitle>Applications in the last 90 days</CardTitle><CardDescription>By the day they were submitted.</CardDescription></CardHeader>
          <CardContent>{!a.daily.length ? <p className="text-sm text-muted-foreground">None in this period.</p> : <StageChart stages={a.daily.slice(-14).map(d => ({ name: d.day, count: d.n }))} label="Applications per day, last 14 days with any" />}</CardContent></Card>
        <Card><CardHeader><CardTitle>Visits by source</CardTitle><CardDescription>From application links with a source. "direct" has none.</CardDescription></CardHeader>
          <CardContent>{!a.visits.length ? <p className="text-sm text-muted-foreground">No visits recorded yet.</p> : <StageChart stages={a.visits.map(v => ({ name: v.source, count: v.n }))} label="Visits by source" />}</CardContent></Card>
        <Card><CardHeader><CardTitle>Evaluation progress</CardTitle><CardDescription>Scores given against evaluators assigned, current rounds.</CardDescription></CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-2xl font-semibold tabular-nums">{num(ev.done ?? 0)} <span className="text-base font-normal text-muted-foreground">of {num(ev.assigned)}</span></p>
            {a.tags.length > 0 && <div className="flex flex-wrap gap-1.5">{a.tags.map(t => <Badge key={t.tag} variant="outline" className="font-normal">{t.tag} <span className="tabular-nums text-muted-foreground">{t.n}</span></Badge>)}</div>}
          </CardContent></Card>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------- meetings, edit requests, mail log

type Meeting = { id: string; item_id: string; item_title?: string; title: string; starts_at: number; minutes: number; link: string; notes: string; user_name: string | null; status?: string };
const MEETING_STATUS: Record<string, string> = { scheduled: 'Scheduled', completed: 'Completed', cancelled: 'Cancelled', not_happened: 'Not happened' };

function MeetingRow({ m, onRemove, onOpen, onStatus }: { m: Meeting; onRemove?: () => void; onOpen?: () => void; onStatus?: (s: string) => void }) {
  return (
    <li className="flex flex-wrap items-start gap-3 px-3 py-2 text-sm">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{m.title}{m.item_title && <> with <button className="underline-offset-4 hover:underline" onClick={onOpen}>{m.item_title}</button></>}</p>
        <p className="text-xs text-muted-foreground">{dateTime(m.starts_at)}, {m.minutes} minutes{m.user_name ? `, set by ${m.user_name}` : ''}</p>
        {m.notes && <p className="mt-1 text-xs whitespace-pre-line text-muted-foreground">{m.notes}</p>}
      </div>
      {onStatus && <Select value={m.status ?? 'scheduled'} onValueChange={onStatus}><SelectTrigger size="sm" className="h-7 w-36" aria-label="Meeting status"><SelectValue /></SelectTrigger>
        <SelectContent>{Object.entries(MEETING_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>}
      {m.link && <Button variant="outline" size="sm" asChild><a href={m.link} target="_blank" rel="noopener noreferrer">Join</a></Button>}
      {onRemove && <Button variant="ghost" size="icon-sm" aria-label="Remove meeting" onClick={onRemove}><Trash2 /></Button>}
    </li>
  );
}

/** Meetings across a pipeline. With `statuses` (startup pipelines) the chips follow the meeting's status and each row can change it. */
export function PipelineMeetings({ space, onOpen, statuses }: { space: Space; onOpen: (itemId: string) => void; statuses?: boolean }) {
  const [when, setWhen] = useState('upcoming');
  const q = when === 'upcoming' || when === 'past' ? `when=${when}` : `status=${when}`;
  const src = useCursor<Meeting>(`/api/spaces/${space.id}/meetings?${q}`, { pageSize: 50 });
  const setStatus = (m: Meeting, s: string) => put(`/api/meetings/${m.id}/status`, { status: s }).then(() => { ok('Meeting updated'); src.reload(); }).catch(fail);
  return (
    <div className="flex max-w-3xl flex-col gap-3">
      <ToggleGroup type="single" variant="outline" size="sm" value={when} onValueChange={v => v && setWhen(v)} aria-label="When" className="self-start">
        <ToggleGroupItem value="upcoming">Upcoming</ToggleGroupItem>
        {statuses ? <><ToggleGroupItem value="completed">Completed</ToggleGroupItem><ToggleGroupItem value="cancelled">Cancelled</ToggleGroupItem><ToggleGroupItem value="not_happened">Not happened</ToggleGroupItem><ToggleGroupItem value="past">All past</ToggleGroupItem></>
          : <ToggleGroupItem value="past">Past</ToggleGroupItem>}
      </ToggleGroup>
      {!src.rows.length && !src.loading ? <Empty className="border"><EmptyHeader><EmptyTitle>No meetings here</EmptyTitle><EmptyDescription>Schedule one from a record's Meetings tab.</EmptyDescription></EmptyHeader></Empty>
        : <ul className="divide-y rounded-lg border">{src.rows.map(m => <MeetingRow key={m.id} m={m} onOpen={() => onOpen(m.item_id)} onStatus={statuses && space.level !== 'view' ? s => setStatus(m, s) : undefined} />)}</ul>}
      <LoadMore source={src} />
    </div>
  );
}

type EditRequest = { id: string; item_id: string; item_title?: string; user_name: string | null; user_email?: string; reason: string; status: string; at: number };

export function EditRequests({ space, onOpen, onChanged }: { space: Space; onOpen: (itemId: string) => void; onChanged?: () => void }) {
  const [status, setStatus] = useState('pending');
  const [rows, setRows] = useState<EditRequest[] | null>(null);
  const load = () => api<{ rows: EditRequest[] }>(`/api/spaces/${space.id}/edit-requests?status=${status}`).then(r => setRows(r.rows)).catch(fail);
  useEffect(() => { load(); }, [status, space.id]);
  return (
    <div className="flex max-w-3xl flex-col gap-3">
      <ToggleGroup type="single" variant="outline" size="sm" value={status} onValueChange={v => v && setStatus(v)} aria-label="Status" className="self-start">
        <ToggleGroupItem value="pending">Waiting</ToggleGroupItem><ToggleGroupItem value="approved">Approved</ToggleGroupItem><ToggleGroupItem value="declined">Declined</ToggleGroupItem>
      </ToggleGroup>
      {!rows ? <Skeleton className="h-24 w-full" /> : !rows.length ? <Empty className="border"><EmptyHeader><EmptyTitle>No requests here</EmptyTitle><EmptyDescription>Applicants ask to edit their answers from My applications.</EmptyDescription></EmptyHeader></Empty> : (
        <ul className="divide-y rounded-lg border">{rows.map(r => <RequestRow key={r.id} r={r} onOpen={() => onOpen(r.item_id)} onDone={() => { load(); onChanged?.(); }} />)}</ul>
      )}
    </div>
  );
}

function RequestRow({ r, onOpen, onDone }: { r: EditRequest; onOpen?: () => void; onDone: () => void }) {
  const [days, setDays] = useState('7');
  const decide = async (decision: 'approve' | 'decline') => {
    try { await post(`/api/edit-requests/${r.id}`, { decision, days: Number(days) }); ok(decision === 'approve' ? 'Editing opened' : 'Request declined'); onDone(); } catch (e) { fail(e); }
  };
  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{r.item_title ? <button className="underline-offset-4 hover:underline" onClick={onOpen}>{r.item_title}</button> : 'Edit request'}</p>
        <p className="text-xs text-muted-foreground">{r.user_name || r.user_email || 'Applicant'}, {ago(r.at)}{r.reason ? `: ${r.reason}` : ''}</p>
      </div>
      {r.status === 'pending' ? <>
        <Select value={days} onValueChange={setDays}><SelectTrigger size="sm" className="w-28" aria-label="Editing open for"><SelectValue /></SelectTrigger>
          <SelectContent>{['1', '3', '7', '14', '30'].map(d => <SelectItem key={d} value={d}>{d} day{d === '1' ? '' : 's'}</SelectItem>)}</SelectContent></Select>
        <Button size="sm" onClick={() => decide('approve')}><Check /> Allow</Button>
        <Button size="sm" variant="outline" onClick={() => decide('decline')}><X /> Decline</Button>
      </> : <Badge variant="outline" className="font-normal capitalize">{r.status}</Badge>}
    </li>
  );
}

/** Every mail this pipeline sent: announcements to it and the rounds' automated mails. */
export function MailLog({ space }: { space: Space }) {
  const cols = useAnnColumns();
  const source = useCursor<Ann>(`/api/announcements?space=${space.id}`, {});
  return <DataTable<Ann> id="pipeline-mails" columns={cols as ColumnDef<Ann, any>[]} source={source} noun={['mail', 'mails']} onOpen={r => navigate(`/announcements/${r.id}`)}
    empty={{ title: 'No mails yet', description: 'Announcements to this pipeline and automated round mails appear here.' }} />;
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
  const [tag, setTag] = useState('');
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
          <AlertDescription><ul className="w-full"><RequestRow r={r} onDone={onChanged} /></ul></AlertDescription></Alert>
      ))}
    </div>
  );
}

export function RecordEvaluators({ d, stageId, can, id, onChanged }: { d: PipelineDetail; stageId: string | null; can: boolean; id: string; onChanged: () => void }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const here = d.evaluators.filter(e => e.stage_id === stageId);
  return (
    <section className="flex flex-col gap-2" aria-labelledby="ev-h">
      <div className="flex items-center gap-2"><h3 id="ev-h" className="text-sm font-medium">Assigned evaluators</h3>{can && <Button variant="ghost" size="sm" className="ms-auto" onClick={() => setOpen(true)}>Manage</Button>}</div>
      {!here.length ? <p className="text-sm text-muted-foreground">Nobody is assigned for this round.</p> : (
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
          <Button size="sm" className="ms-auto" disabled={busy || (!text.trim() && !file)} onClick={send}>{busy && <Spinner />} Comment</Button>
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
  if (!d.email) return <p className="text-sm text-muted-foreground">This application has no email address, so no mail reaches it.</p>;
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

export function RecordMeetings({ id, d, can, onChanged }: { id: string; d: PipelineDetail; can: boolean; onChanged: () => void }) {
  const [adding, setAdding] = useState(false);
  const [confirm, dialog] = useConfirm();
  const remove = async (mid: string) => {
    if (!await confirm({ title: 'Remove this meeting?', action: 'Remove', destructive: true })) return;
    try { await del(`/api/meetings/${mid}`); onChanged(); } catch (e) { fail(e); }
  };
  return (
    <div className="flex flex-col gap-3">
      {can && <Button variant="outline" size="sm" className="self-start" onClick={() => setAdding(true)}><CalendarPlus /> Schedule a meeting</Button>}
      {!d.meetings.length ? <p className="text-sm text-muted-foreground">No meetings yet.</p> : <ul className="divide-y rounded-lg border">{d.meetings.map(m => <MeetingRow key={m.id} m={m} onRemove={can ? () => remove(m.id) : undefined} />)}</ul>}
      {adding && <MeetingDialog id={id} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); onChanged(); }} />}
      {dialog}
    </div>
  );
}

function MeetingDialog({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ title: '', when: '', minutes: '30', link: '', notes: '', share: true });
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await post(`/api/items/${id}/meetings`, { ...f, starts_at: new Date(f.when).getTime(), minutes: Number(f.minutes) }); ok('Meeting scheduled'); onSaved(); }
    catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Schedule a meeting" className="sm:max-w-md">
      <form onSubmit={submit} className="pb-4 sm:pb-0"><FieldGroup>
        <Field><FieldLabel htmlFor="m-t">Title</FieldLabel><Input id="m-t" value={f.title} maxLength={200} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Pitch review" /></Field>
        <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
          <Field><FieldLabel htmlFor="m-w">Date and time</FieldLabel><Input id="m-w" type="datetime-local" required value={f.when} onChange={e => setF({ ...f, when: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="m-d">Minutes</FieldLabel><Input id="m-d" type="number" min={5} max={480} value={f.minutes} onChange={e => setF({ ...f, minutes: e.target.value })} /></Field>
        </div>
        <Field><FieldLabel htmlFor="m-l">Meeting link <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Input id="m-l" type="url" value={f.link} onChange={e => setF({ ...f, link: e.target.value })} placeholder="https://" /></Field>
        <Field><FieldLabel htmlFor="m-n">Notes <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Textarea id="m-n" rows={3} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></Field>
        <div className="flex items-center gap-2"><Checkbox id="m-s" checked={f.share} onCheckedChange={v => setF({ ...f, share: !!v })} /><Label htmlFor="m-s">Notify the applicant</Label></div>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !f.when}>{busy && <Spinner />} Schedule</Button></div>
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

export const tabLabel = (label: string, n: number): ReactNode => n ? <>{label} <Badge variant="secondary" className="ms-1 h-5 px-1.5 tabular-nums">{n}</Badge></> : label;
