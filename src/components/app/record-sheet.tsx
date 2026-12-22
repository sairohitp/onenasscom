import { useCallback, useEffect, useState } from 'react';
import { Archive, ArchiveRestore, Copy, Trash2 } from 'lucide-react';
import { api, del, patch, put } from '@/lib/api';
import { fail, ok, recordPath, useApp, type Field as F, type Item, type Refs, type Space, type Stage } from '@/lib/app';
import { date, dateTime } from '@/lib/format';
import { linkClick } from '@/lib/router';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSeparator } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Slider } from '@/components/ui/slider';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker, Editor, Value } from '@/components/app/fields';
import { Activity, type HistoryRow } from '@/components/app/profile';
import { restoreRecord } from '@/components/app/recycle-bin';
import { useConfirm } from '@/components/app/states';
import { RecordComments, RecordDocuments, RecordEvaluators, RecordMails, RecordMeetings, RecordStatus, usePipelineDetail } from '@/components/app/pipeline';
import { DocChecklist, Engagements, Milestones, StartupSummary, Tickets, type StartupInfo } from '@/components/app/startups';

type Evaluation = { id: string; user_id: string; user_name: string; stage_id: string; stage_name: string; scores: Record<string, number>; total: number; comment: string; at: number };
type Detail = {
  item: Item; level: 'view' | 'edit' | 'manage'; fields: F[]; stages: Stage[]; history: HistoryRow[]; refs: Refs; evaluations: Evaluation[];
  backlinks: { id: string; title: string; space_id: string; via: string; stage_name: string | null; date: string | null }[];
};
const NONE = '__none';

/** Whether a space's records carry an owner and a follow-up date. Directories and mailing lists hold reference data: neither applies (docs/DESIGN.md 4). */
export const tracksWork = (s: Space) => s.kind === 'tracker';

/**
 * One record in a side sheet (docs/DESIGN.md 5): title, stage, the space's own fields, linked records, evaluation and activity.
 * Text saves on blur, choices at once; every save carries the version shown, so a concurrent edit is reported, not overwritten.
 */
export function RecordSheet({ id, space, version, onClose, onChanged }: { id: string; space: Space; version: number; onClose: () => void; onChanged: (item: Item | null) => void }) {
  const { boot, me } = useApp();
  const [d, setD] = useState<Detail | null>(null);
  const [confirm, dialog] = useConfirm();
  const load = useCallback(() => api<Detail>(`/api/items/${id}`).then(setD).catch(e => { fail(e); onClose(); }), [id]);
  useEffect(() => { setD(null); load(); }, [load]);
  useEffect(() => { if (version) load(); }, [version]);
  const pipeline = space.role === 'campaign', cohort = space.role === 'cohort';
  const [pv, setPv] = useState(0);
  const [pd, reloadPd] = usePipelineDetail(id, pipeline || cohort, version + pv);
  const [st, reloadSt] = useStartupMaybe(id, cohort, version + pv);
  const changed = () => { setPv(v => v + 1); load(); api<Detail>(`/api/items/${id}`).then(f => onChanged(f.item)).catch(() => undefined); };

  const can = d?.level === 'edit' || d?.level === 'manage';
  const save = async (body: Record<string, unknown>) => {
    if (!d) return;
    try {
      await patch(`/api/items/${id}`, body, d.item.updated_at);
      const fresh = await api<Detail>(`/api/items/${id}`);
      setD(fresh); onChanged(fresh.item);
    } catch (e) { fail(e); if ((e as { status?: number }).status === 412) load(); }
  };
  const hideStages = !!space.settings.hideStages;
  const criteria: { key: string; label: string; max: number }[] = space.settings.criteria || [];
  const stageWord = space.role === 'campaign' ? 'Round' : 'Stage';

  const label = (k: string) => ({ stage_id: stageWord, owner_id: 'Owner', due_date: space.role === 'tasks' ? 'Due date' : 'Follow-up date', title: 'Title', archived: 'Archived',
    status: 'Status', tags: 'Tags', evaluators: 'Evaluators', edit_access: 'Edit access', onboarded: 'Onboarded from' } as Record<string, string>)[k]
    ?? d?.fields.find(f => `data.${f.key}` === k)?.label ?? k.replace(/^data\./, '');
  const show = (k: string, raw: string | null) => {
    if (raw == null) return 'empty';
    if (k === 'stage_id') return d?.stages.find(s => s.id === raw)?.name ?? 'a removed stage';
    if (k === 'owner_id') return boot.users.find(u => u.id === raw)?.name ?? 'someone';
    if (k === 'archived') return raw === '1' || raw === 'true' ? 'archived' : 'active';
    const f = d?.fields.find(x => `data.${x.key}` === k);
    let v: unknown = raw; try { v = JSON.parse(raw); } catch { /* plain text */ }
    if (f?.type === 'link') return ((v as string[]) || []).map(x => d?.refs[x]?.title ?? 'a record').join(', ') || 'empty';
    if (f?.type === 'user') return boot.users.find(u => u.id === v)?.name ?? 'someone';
    if (f?.type === 'date') return date(String(v));
    if (Array.isArray(v)) return v.join(', ') || 'empty';
    return String(v).slice(0, 160);
  };

  const remove = async () => {
    if (!d || !await confirm({ title: `Delete "${d.item.title}"?`, description: 'It goes to the recycle bin with its history, where it can be restored for 30 days. Archive keeps it in place instead.', action: 'Delete record', destructive: true })) return;
    try {
      await del(`/api/items/${id}`); onChanged(null); onClose();
      ok('Record deleted', () => restoreRecord(id).then(() => { ok(`${d.item.title} restored`); onChanged(d.item); }).catch(fail));
    } catch (e) { fail(e); }
  };
  const link = `${location.origin}${recordPath({ id, space_id: space.id }, boot.spaces)}`;

  return (
    <Sheet open onOpenChange={o => { if (!o) onClose(); }}>
      <SheetContent className={cn("w-full gap-0 p-0", space.role === "campaign" || space.role === "cohort" ? "sm:max-w-2xl" : "sm:max-w-xl")}>
        {!d ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading record</SheetTitle>
            <Skeleton className="h-4 w-32" /><Skeleton className="h-7 w-3/4" />
            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}
          </div>
        ) : <>
          <SheetHeader className="gap-2 border-b p-4 pe-12">
            <SheetDescription>{space.name}{d.item.archived ? ' (archived)' : ''}</SheetDescription>
            <SheetTitle className="sr-only">{d.item.title}</SheetTitle>
            <Textarea aria-label="Title" defaultValue={d.item.title} key={d.item.updated_at} disabled={!can} rows={1} maxLength={300}
              className="min-h-0 resize-none border-transparent px-0 text-lg font-semibold shadow-none focus-visible:border-input focus-visible:px-2 disabled:opacity-100 md:text-lg"
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
              onBlur={e => { const t = e.currentTarget.value.trim(); if (t && t !== d.item.title) save({ title: t }); }} />
          </SheetHeader>

          <Tabs defaultValue={new URLSearchParams(location.search).get('tab') || 'details'} className="min-h-0 flex-1 gap-0">
            <TabsList className="mx-4 mt-3 max-w-[calc(100%-2rem)] justify-start overflow-x-auto">
              <TabsTrigger value="details">{cohort ? 'Company profile' : 'Details'}</TabsTrigger>
              {cohort && <><TabsTrigger value="docs">Documentation</TabsTrigger>{st?.source && <TabsTrigger value="application">Application</TabsTrigger>}
                <TabsTrigger value="comments">Comments{pd?.comments.length ? ` (${pd.comments.length})` : ''}</TabsTrigger><TabsTrigger value="engagements">Engagements</TabsTrigger>
                <TabsTrigger value="help">Help</TabsTrigger><TabsTrigger value="milestones">Milestones</TabsTrigger><TabsTrigger value="meetings">Meetings</TabsTrigger><TabsTrigger value="mails">Mails</TabsTrigger></>}
              {space.kind === 'program' && criteria.length > 0 && <TabsTrigger value="evaluation">Evaluation</TabsTrigger>}
              {pipeline && <><TabsTrigger value="documents">Documents</TabsTrigger><TabsTrigger value="comments">Comments{pd?.comments.length ? ` (${pd.comments.length})` : ''}</TabsTrigger>
                <TabsTrigger value="mails">Mails</TabsTrigger><TabsTrigger value="meetings">Meetings</TabsTrigger></>}
              <TabsTrigger value="activity">{pipeline ? 'Journey' : cohort ? 'History' : 'Activity'}</TabsTrigger>
            </TabsList>

            <TabsContent value="details" className="min-h-0 overflow-y-auto p-4">
              <FieldGroup className="gap-5">
                {pipeline && pd && <RecordStatus space={space} id={id} d={pd} can={can} onChanged={changed} />}
                {cohort && st && <StartupSummary d={st} id={id} can={can} onChanged={() => { reloadSt(); changed(); }} />}
                {!hideStages && (
                  <Field>
                    <FieldLabel htmlFor="r-stage">{stageWord}</FieldLabel>
                    <Select value={d.item.stage_id ?? undefined} disabled={!can} onValueChange={v => save({ stage_id: v })}>
                      <SelectTrigger id="r-stage" className="w-full"><SelectValue placeholder="Choose a stage" /></SelectTrigger>
                      <SelectContent>{d.stages.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                    </Select>
                  </Field>
                )}
                {tracksWork(space) && <div className="grid gap-5 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="r-owner">Owner</FieldLabel>
                    <Select value={d.item.owner_id ?? NONE} disabled={!can} onValueChange={v => save({ owner_id: v === NONE ? null : v })}>
                      <SelectTrigger id="r-owner" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value={NONE}>Nobody</SelectItem>{boot.users.filter(u => u.role !== 'applicant').map(u => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="r-due">{space.role === 'tasks' ? 'Due date' : 'Follow-up date'}</FieldLabel>
                    <DatePicker id="r-due" value={d.item.due_date} disabled={!can} onChange={v => save({ due_date: v })} />
                  </Field>
                </div>}
                {d.fields.map(f => (
                  <Field key={f.id}>
                    <FieldLabel htmlFor={`f-${f.key}`}>{f.label}{f.public ? <span className="font-normal text-muted-foreground">{space.kind === 'program' ? ' (on the form)' : ' (public)'}</span> : null}</FieldLabel>
                    <Editor f={f} v={d.item.data[f.key]} refs={d.refs} users={boot.users} disabled={!can} onSave={v => save({ data: { [f.key]: v } })} />
                  </Field>
                ))}

                {d.backlinks.length > 0 && <>
                  <FieldSeparator />
                  <section aria-labelledby="r-linked" className="space-y-2">
                    <h3 id="r-linked" className="text-sm font-medium">Linked records</h3>
                    <ul className="divide-y rounded-lg border">
                      {d.backlinks.slice(0, 50).map(b => {
                        const to = recordPath(b, boot.spaces), s = boot.spaces.find(x => x.id === b.space_id);
                        return (
                          <li key={b.id}>
                            <a href={to} onClick={e => linkClick(e, to)} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50">
                              <span className="min-w-0 flex-1 truncate">{b.title}</span>
                              {b.stage_name && <Badge variant="outline" className="font-normal">{b.stage_name}</Badge>}
                              <span className="shrink-0 text-xs text-muted-foreground">{s?.name}</span>
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                </>}
                <FieldDescription>Created {dateTime(d.item.created_at)}. Last changed {dateTime(d.item.updated_at)}.</FieldDescription>
              </FieldGroup>
            </TabsContent>

            {space.kind === 'program' && criteria.length > 0 && (
              <TabsContent value="evaluation" className="min-h-0 overflow-y-auto p-4">
                {pipeline && pd && <div className="mb-6"><RecordEvaluators d={pd} stageId={d.item.stage_id} can={can} id={id} onChanged={reloadPd} /></div>}
                <Scores id={id} criteria={criteria} evals={d.evaluations} stage={d.stages.find(s => s.id === d.item.stage_id)} meId={me.id} can={can && (d.item.status ?? 'active') === 'active'} onSaved={changed} />
              </TabsContent>
            )}

            {cohort && <>
              <TabsContent value="docs" className="min-h-0 overflow-y-auto p-4">{st && <DocChecklist id={id} docTypes={st.docTypes} can={can} />}</TabsContent>
              <TabsContent value="application" className="min-h-0 overflow-y-auto p-4">{st?.source && <SourceApplication source={st.source} />}</TabsContent>
              <TabsContent value="comments" className="min-h-0 overflow-y-auto p-4">{pd && <RecordComments id={id} d={pd} onChanged={reloadPd} />}</TabsContent>
              <TabsContent value="engagements" className="min-h-0 overflow-y-auto p-4">{st && <Engagements d={st} />}</TabsContent>
              <TabsContent value="help" className="min-h-0 overflow-y-auto p-4"><Tickets id={id} /></TabsContent>
              <TabsContent value="milestones" className="min-h-0 overflow-y-auto p-4"><Milestones id={id} can={can} /></TabsContent>
              <TabsContent value="meetings" className="min-h-0 overflow-y-auto p-4">{pd && <RecordMeetings id={id} d={pd} can={can} onChanged={reloadPd} />}</TabsContent>
              <TabsContent value="mails" className="min-h-0 overflow-y-auto p-4">{pd && <RecordMails d={pd} />}</TabsContent>
            </>}
            {pipeline && <>
              <TabsContent value="documents" className="min-h-0 overflow-y-auto p-4">{pd && <RecordDocuments id={id} d={pd} can={can} onChanged={reloadPd} />}</TabsContent>
              <TabsContent value="comments" className="min-h-0 overflow-y-auto p-4">{pd && <RecordComments id={id} d={pd} onChanged={reloadPd} />}</TabsContent>
              <TabsContent value="mails" className="min-h-0 overflow-y-auto p-4">{pd && <RecordMails d={pd} />}</TabsContent>
              <TabsContent value="meetings" className="min-h-0 overflow-y-auto p-4">{pd && <RecordMeetings id={id} d={pd} can={can} onChanged={reloadPd} />}</TabsContent>
            </>}
            <TabsContent value="activity" className="min-h-0 p-4">
              <Activity rows={d.history} label={label} show={show} />
            </TabsContent>
          </Tabs>

          <SheetFooter className="flex-row flex-wrap border-t p-3">
            <Button variant="ghost" size="sm" onClick={() => navigator.clipboard.writeText(link).then(() => ok('Link copied'))}><Copy /> Copy link</Button>
            {can && <Button variant="ghost" size="sm" onClick={() => save({ archived: !d.item.archived }).then(() => ok(d.item.archived ? 'Record restored' : 'Record archived'))}>
              {d.item.archived ? <ArchiveRestore /> : <Archive />}{d.item.archived ? 'Restore' : 'Archive'}</Button>}
            {d.level === 'manage' && <Button variant="ghost" size="sm" className="ms-auto text-destructive hover:text-destructive" onClick={remove}><Trash2 /> Delete</Button>}
          </SheetFooter>
        </>}
        {dialog}
      </SheetContent>
    </Sheet>
  );
}

/** Jury scoring for the record's current round: one slider per criterion, then everyone's totals. */
function Scores({ id, criteria, evals, stage, meId, can, onSaved }: {
  id: string; criteria: { key: string; label: string; max: number }[]; evals: Evaluation[]; stage?: Stage; meId: string; can: boolean; onSaved: () => void;
}) {
  const mine = evals.find(e => e.user_id === meId && e.stage_id === stage?.id);
  const [scores, setScores] = useState<Record<string, number>>(mine?.scores || {});
  const [comment, setComment] = useState(mine?.comment || '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setScores(mine?.scores || {}); setComment(mine?.comment || ''); }, [mine?.id, mine?.at]);
  const max = criteria.reduce((a, c) => a + c.max, 0), total = criteria.reduce((a, c) => a + (scores[c.key] || 0), 0);
  const here = evals.filter(e => e.stage_id === stage?.id);
  const submit = async () => {
    setBusy(true);
    try { await put(`/api/items/${id}/evaluation`, { scores, comment }); ok('Scores saved'); onSaved(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-6">
      <FieldGroup className="gap-5">
        <p className="text-sm text-muted-foreground">Your scores for {stage?.name ?? 'this round'}.</p>
        {criteria.map(c => (
          <Field key={c.key}>
            <div className="flex items-center justify-between gap-3">
              <FieldLabel id={`s-${c.key}`}>{c.label}</FieldLabel>
              <span className="text-sm tabular-nums text-muted-foreground">{scores[c.key] ?? 0} of {c.max}</span>
            </div>
            <Slider aria-labelledby={`s-${c.key}`} min={0} max={c.max} step={0.5} disabled={!can} value={[scores[c.key] ?? 0]} onValueChange={([v]) => setScores({ ...scores, [c.key]: v })} />
          </Field>
        ))}
        <Field>
          <FieldLabel htmlFor="s-comment">Comment <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel>
          <Textarea id="s-comment" rows={3} value={comment} disabled={!can} maxLength={2000} onChange={e => setComment(e.target.value)} />
        </Field>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">Total <b className="tabular-nums">{total}</b> of {max}</span>
          {can && <Button onClick={submit} disabled={busy}>Save scores</Button>}
        </div>
      </FieldGroup>

      <section className="space-y-2" aria-labelledby="s-all">
        <h3 id="s-all" className="text-sm font-medium">All evaluators</h3>
        {!evals.length ? <p className="text-sm text-muted-foreground">No one has scored this application yet.</p> : (
          <div className="rounded-lg border">
            <Table>
              <TableHeader><TableRow><TableHead>Evaluator</TableHead><TableHead>Round</TableHead><TableHead className="text-end">Total</TableHead></TableRow></TableHeader>
              <TableBody>{evals.map(e => (
                <TableRow key={e.id} className={e.stage_id !== stage?.id ? 'text-muted-foreground' : undefined}>
                  <TableCell>{e.user_name}{e.comment && <p className="line-clamp-2 text-xs whitespace-normal text-muted-foreground">{e.comment}</p>}</TableCell>
                  <TableCell>{e.stage_name}</TableCell><TableCell className="text-end tabular-nums">{e.total}</TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        )}
        {here.length > 0 && <p className="text-sm text-muted-foreground">Average this round: <b className="tabular-nums text-foreground">{(here.reduce((a, e) => a + e.total, 0) / here.length).toFixed(1)}</b> from {here.length} evaluator{here.length > 1 ? 's' : ''}.</p>}
      </section>
    </div>
  );
}

function useStartupMaybe(id: string, on: boolean, version: number): [StartupInfo | null, () => void] {
  const [d, setD] = useState<StartupInfo | null>(null);
  const load = useCallback(() => { if (on) api<StartupInfo>(`/api/items/${id}/startup`).then(setD).catch(() => undefined); }, [id, on]);
  useEffect(() => { load(); }, [load, version]);
  return [d, load];
}

/** The answers the startup gave in the application it was onboarded from. */
function SourceApplication({ source }: { source: NonNullable<StartupInfo['source']> }) {
  const { boot } = useApp();
  const [d, setD] = useState<Detail | null>(null);
  useEffect(() => { api<Detail>(`/api/items/${source.id}`).then(setD).catch(() => setD(null)); }, [source.id]);
  const to = `/campaigns/${source.space_id}?item=${source.id}`;
  return (
    <div className="flex flex-col gap-3">
      <p>Onboarded from <a href={to} onClick={e => linkClick(e, to)} className="text-primary underline-offset-4 hover:underline">{source.title} in {source.space_name}</a>.</p>
      {!d ? <Skeleton className="h-40 w-full" /> : (
        <dl className="divide-y rounded-lg border">{d.fields.filter(f => d.item.data[f.key] != null && d.item.data[f.key] !== '').map(f => (
          <div key={f.id} className="grid gap-1 px-3 py-2 sm:grid-cols-3"><dt className="text-muted-foreground">{f.label}</dt><dd className="sm:col-span-2"><Value f={f} v={d.item.data[f.key]} refs={d.refs} users={boot.users} /></dd></div>
        ))}</dl>
      )}
    </div>
  );
}

