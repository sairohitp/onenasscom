import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Download, FileSpreadsheet, Mail, Paperclip, Plus, Send, Users, X } from 'lucide-react';
import { api, post, upload } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { download, readSheet, toCsv } from '@/lib/csv';
import { num, plural } from '@/lib/format';
import { useDebounced } from '@/hooks/use-debounced';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { blankDesign, EmailDesigner, isDesign, renderEmail, type Design } from '@/components/app/email-designer';
import { useConfirm } from '@/components/app/states';

/** Where an announcement starts: a group, a pipeline or list (with its current selection and filters), or nothing (Tools, by role). */
export type Preset =
  | { kind: 'group'; id: string; label: string }
  | { kind: 'space'; id: string; label: string; ids?: string[]; filter?: { stage_id?: string; tag?: string } };
type Audience = Record<string, any>;
type Recipient = { email: string; name: string; unsubscribed: boolean };
type Preview = { label: string; total: number; recipients: Recipient[]; columns: string[] };
const SOURCES: [string, string][] = [['access', 'Everyone with an access level'], ['role', 'Everyone holding a role'], ['group', 'A group'], ['space', 'A pipeline or list'], ['custom', 'People in a spreadsheet']];
const slugKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const STEPS = ['Recipients', 'Review', 'Message'];

/**
 * One composer for every route (SRS 11.1): by role or access level from Tools, by group from a group, by selection, filter or all from a pipeline.
 * Step 1 sets the scope, step 2 the copies, exclusions and data-file values, step 3 the template, subject, attachment and design.
 */
export function Announce({ preset, draftId, onClose, onSent }: { preset?: Preset; draftId?: string; onClose: () => void; onSent?: (id: string) => void }) {
  const [step, setStep] = useState(0);
  const [id, setId] = useState<string | undefined>(draftId);
  const [loading, setLoading] = useState(!!draftId);
  const [meta, setMeta] = useState<{ spaces: { id: string; name: string; section: string }[]; mail: boolean; sender: string } | null>(null);
  const [roles, setRoles] = useState<{ roles: { role: string; count: number }[]; access: { key: string; label: string; count: number }[] } | null>(null);
  const [groups, setGroups] = useState<{ id: string; title: string; members: number }[]>([]);
  const [templates, setTemplates] = useState<{ id: string; title: string; category: string; status: string }[]>([]);

  const [aud, setAud] = useState<Audience>(() => preset?.kind === 'group' ? { kind: 'group', id: preset.id }
    : preset?.kind === 'space' ? { kind: 'space', id: preset.id, scope: preset.ids?.length ? 'selected' : preset.filter && (preset.filter.stage_id || preset.filter.tag) ? 'filter' : 'all', ids: preset.ids, ...preset.filter }
    : { kind: 'role', role: '' });
  const [custom, setCustom] = useState<{ file: string; rows: { email: string; name: string }[] } | null>(null);
  const [exclude, setExclude] = useState<Set<string>>(new Set());
  const [merge, setMerge] = useState<{ file: string; columns: string[]; rows: Record<string, string>[]; column: string; applied: boolean } | null>(null);
  const [cc, setCc] = useState<string[]>([]);
  const [bcc, setBcc] = useState<string[]>([]);
  const [subject, setSubject] = useState('');
  const [design, setDesign] = useState<Design>(blankDesign);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<{ id: string; name: string; size: number } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [confirm, confirmDialog] = useConfirm();

  useEffect(() => {
    api('/api/audiences').then(setMeta).catch(fail);
    if (!preset) { api('/api/roles').then(setRoles).catch(fail); api('/api/groups').then(r => setGroups(r.rows)).catch(fail); }
    api('/api/mail-templates').then(r => setTemplates(r.rows)).catch(fail);
  }, []);
  useEffect(() => {
    if (!draftId) return;
    api(`/api/announcements/${draftId}`).then(({ announcement: a }) => {
      const { exclude: ex = [], merge: mg, label: _l, ...rest } = a.audience || {};
      if (rest.kind) setAud(rest);
      if (rest.kind === 'custom') setCustom({ file: 'Saved list', rows: rest.rows || [] });
      setExclude(new Set(ex)); if (mg?.rows) setMerge({ file: 'Saved data file', columns: Object.keys(mg.rows[0] || {}), rows: mg.rows, column: mg.column, applied: true });
      setCc(a.cc || []); setBcc(a.bcc || []); setSubject(a.subject); if (isDesign(a.design)) setDesign(a.design);
      setTemplateId(a.template_id); if (a.attachment_id) setAttachment({ id: a.attachment_id, name: a.attachment_name, size: a.attachment_size });
    }).catch(fail).finally(() => setLoading(false));
  }, [draftId]);

  const audience = useMemo<Audience | null>(() => {
    if (aud.kind === 'custom') return custom ? { kind: 'custom', rows: custom.rows } : null;
    if (aud.kind === 'role' && !aud.role) return null;
    if ((aud.kind === 'group' || aud.kind === 'space') && !aud.id) return null;
    if (aud.kind === 'access' && !aud.key) return null;
    return aud;
  }, [aud, custom]);
  const key = useDebounced(JSON.stringify(audience), 200);

  // Live counts beside each pipeline scope (FIG. 14).
  useEffect(() => {
    if (preset?.kind !== 'space') return;
    const base = { kind: 'space', id: preset.id };
    const scopes: [string, Audience][] = [['selected', { ...base, scope: 'selected', ids: preset.ids || [] }], ['filter', { ...base, scope: 'filter', ...preset.filter }], ['all', { ...base, scope: 'all' }]];
    for (const [s, a] of scopes) post<Preview>('/api/announcements/preview', { audience: a }).then(p => setCounts(c => ({ ...c, [s]: p.total }))).catch(() => setCounts(c => ({ ...c, [s]: null })));
  }, [preset?.id]);
  useEffect(() => {
    setPreview(null);
    if (!audience) return;
    post<Preview>('/api/announcements/preview', { audience }).then(setPreview).catch(fail);
  }, [key]);

  const kept = preview ? preview.recipients.filter(r => !exclude.has(r.email)) : [];
  const fields = useMemo(() => [...new Set(['name', 'email', ...(preview?.columns || []), ...(merge?.applied ? merge.columns.map(slugKey) : [])])].filter(Boolean), [preview, merge]);
  const body = () => ({
    id, subject, design, html: renderEmail(design), cc, bcc, template_id: templateId, attachment_id: attachment?.id ?? null,
    audience: { ...audience, exclude: [...exclude], ...(merge?.applied ? { merge: { column: slugKey(merge.column), rows: merge.rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [slugKey(k), v]))) } } : {}) },
  });
  const save = async (quiet = false) => {
    setBusy('save');
    try { const r = await post<{ id: string }>('/api/announcements', body()); setId(r.id); if (!quiet) ok('Draft saved'); return r.id; }
    catch (e) { fail(e); return null; } finally { setBusy(null); }
  };
  const send = async () => {
    if (!subject.trim() || subject.trim().toLowerCase() === 'subject') return fail(new Error('Write a subject first'));
    if (!await confirm({ title: `Send to ${plural(kept.length, 'person', 'people')}?`, description: `“${subject}” goes out now${cc.length || bcc.length ? ', with a copy of every message to the CC and BCC addresses' : ''}. This cannot be undone.`, action: 'Send now' })) return;
    const saved = await save(true); if (!saved) return;
    setBusy('send');
    try { await post(`/api/announcements/${saved}/send`, { count: kept.length }); ok('Sending started'); onSent?.(saved); }
    catch (e) { fail(e); } finally { setBusy(null); }
  };
  const pickTemplate = async (tid: string) => {
    try {
      const { template: t } = await api(`/api/mail-templates/${tid}`);
      setTemplateId(tid); if (t.subject) setSubject(t.subject); if (isDesign(t.design)) setDesign(t.design);
    } catch (e) { fail(e); }
  };
  const attach = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 3 * 1024 * 1024) return fail(new Error('Attachments can be up to 3 MB'));
    setBusy('attach');
    try { const r = await upload(f, 'announcement'); setAttachment(r); } catch (e) { fail(e); } finally { setBusy(null); }
  };
  const readCustom = async (f: File | undefined) => {
    if (!f) return;
    try {
      const s = await readSheet(f);
      const ec = s.columns.find(c => /e-?mail/i.test(c)), nc = s.columns.find(c => /name/i.test(c));
      if (!ec) throw new Error('The sheet needs an Email column');
      setCustom({ file: f.name, rows: s.rows.map(r => ({ email: r[ec], name: nc ? r[nc] : '' })) });
    } catch (e) { fail(e); }
  };
  const readMerge = async (f: File | undefined) => {
    if (!f) return;
    try { const s = await readSheet(f); setMerge({ file: f.name, columns: s.columns, rows: s.rows, column: s.columns.find(c => /e-?mail/i.test(c)) || '', applied: false }); }
    catch (e) { fail(e); }
  };
  const matched = merge?.column ? new Set(merge.rows.map(r => String(r[merge.column] || '').toLowerCase())) : null;
  const canNext = step === 0 ? !!preview?.total : step === 1 ? kept.length > 0 : true;
  const shown = q ? (preview?.recipients || []).filter(r => (r.email + ' ' + r.name).toLowerCase().includes(q.toLowerCase())) : preview?.recipients || [];

  if (loading) return <Skeleton className="h-96 w-full" />;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onClose}><ArrowLeft /> Back</Button>
        <h1 className="text-xl font-semibold">Send an announcement{preset ? <span className="font-normal text-muted-foreground"> to {preset.label}</span> : null}</h1>
        <ol className="ms-auto flex items-center gap-2 text-sm" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s} className="flex items-center gap-2">
              {i > 0 && <span className="h-px w-4 bg-border" />}
              <span aria-current={i === step ? 'step' : undefined} className={cn('flex items-center gap-1.5', i === step ? 'font-medium' : 'text-muted-foreground')}>
                <span className={cn('flex size-5 items-center justify-center rounded-full border text-xs tabular-nums', i <= step && 'border-foreground bg-foreground text-background')}>{i + 1}</span>{s}
              </span>
            </li>
          ))}
        </ol>
      </div>
      {meta && !meta.mail && <Alert><Mail /><AlertTitle>Sending is off</AlertTitle><AlertDescription>Announcements can be written and saved as drafts now. They can be sent once the mail sender is connected.</AlertDescription></Alert>}

      {step === 0 && (
        <Card>
          <CardHeader><CardTitle>Who receives it</CardTitle><CardDescription>Each address receives one message, even when it appears more than once.</CardDescription></CardHeader>
          <CardContent className="flex flex-col gap-5">
            {preset?.kind === 'space' ? (
              <RadioGroup value={aud.scope} onValueChange={v => setAud({ kind: 'space', id: preset.id, scope: v, ...(v === 'selected' ? { ids: preset.ids } : v === 'filter' ? preset.filter : {}) })}>
                {([['selected', 'Selected records', 'The rows ticked in the list.'], ['filter', 'Matching the filters', 'Everyone the list shows with its current filters.'], ['all', `All in ${preset.label}`, 'Every record that is not archived.']] as const).map(([v, l, d]) => (
                  <FieldLabel key={v} htmlFor={`sc-${v}`} className={cn(v === 'selected' && !preset.ids?.length && 'pointer-events-none opacity-50')}>
                    <Field orientation="horizontal">
                      <RadioGroupItem value={v} id={`sc-${v}`} disabled={v === 'selected' && !preset.ids?.length} />
                      <div className="flex flex-1 flex-col gap-0.5"><span className="font-medium">{l}</span><FieldDescription>{d}</FieldDescription></div>
                      <Badge variant="secondary" className="tabular-nums">{counts[v] == null ? '' : num(counts[v]!)}</Badge>
                    </Field>
                  </FieldLabel>
                ))}
              </RadioGroup>
            ) : preset?.kind === 'group' ? (
              <p className="text-sm">Every member of <span className="font-medium">{preset.label}</span>.</p>
            ) : (
              <FieldGroup className="gap-4">
                <Field>
                  <FieldLabel>Send to</FieldLabel>
                  <RadioGroup value={aud.kind} onValueChange={v => setAud({ kind: v })} className="grid gap-2 sm:grid-cols-2">
                    {SOURCES.map(([v, l]) => <Label key={v} htmlFor={`src-${v}`} className="flex items-center gap-2 rounded-md border p-3 font-normal has-[[data-state=checked]]:border-foreground"><RadioGroupItem id={`src-${v}`} value={v} />{l}</Label>)}
                  </RadioGroup>
                </Field>
                {aud.kind === 'access' && (
                  <Field><FieldLabel>Access level</FieldLabel>
                    <Select value={aud.key || ''} onValueChange={v => setAud({ kind: 'access', key: v })}><SelectTrigger className="w-full sm:w-80"><SelectValue placeholder="Choose" /></SelectTrigger>
                      <SelectContent>{roles?.access.map(a => <SelectItem key={a.key} value={a.key}>{a.label} ({num(a.count)})</SelectItem>)}</SelectContent></Select></Field>
                )}
                {aud.kind === 'role' && (
                  <Field><FieldLabel>Role of receivers</FieldLabel>
                    <Select value={aud.role || ''} onValueChange={v => setAud({ kind: 'role', role: v })}><SelectTrigger className="w-full sm:w-80"><SelectValue placeholder="Choose a role" /></SelectTrigger>
                      <SelectContent>{roles?.roles.map(r => <SelectItem key={r.role} value={r.role}>{r.role} ({num(r.count)})</SelectItem>)}</SelectContent></Select>
                    <FieldDescription>Roles are set on each person in Access.</FieldDescription></Field>
                )}
                {aud.kind === 'group' && (
                  <Field><FieldLabel>Group</FieldLabel>
                    <Select value={aud.id || ''} onValueChange={v => setAud({ kind: 'group', id: v })}><SelectTrigger className="w-full sm:w-80"><SelectValue placeholder={groups.length ? 'Choose a group' : 'No groups yet'} /></SelectTrigger>
                      <SelectContent>{groups.map(g => <SelectItem key={g.id} value={g.id}>{g.title} ({num(g.members)})</SelectItem>)}</SelectContent></Select></Field>
                )}
                {aud.kind === 'space' && (
                  <Field><FieldLabel>Pipeline or list</FieldLabel>
                    <Select value={aud.id || ''} onValueChange={v => setAud({ kind: 'space', id: v, scope: 'all' })}><SelectTrigger className="w-full sm:w-80"><SelectValue placeholder="Choose" /></SelectTrigger>
                      <SelectContent>{Object.entries((meta?.spaces || []).reduce<Record<string, { id: string; name: string }[]>>((m, s) => ((m[s.section || 'other'] ||= []).push(s), m), {})).map(([sec, list]) => (
                        <SelectGroup key={sec}><SelectLabel className="capitalize">{sec}</SelectLabel>{list!.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectGroup>))}</SelectContent></Select></Field>
                )}
                {aud.kind === 'custom' && (
                  <Field><FieldLabel htmlFor="custom-file">Spreadsheet with Email and Name columns</FieldLabel>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input id="custom-file" type="file" accept=".csv,.xlsx" className="sm:w-80" onChange={e => readCustom(e.target.files?.[0])} />
                      <Button variant="outline" size="sm" onClick={() => download('recipients-template.csv', toCsv([['Name', 'Email']]))}><Download /> Download template</Button>
                    </div>
                    {custom && <FieldDescription>{custom.file}: {plural(custom.rows.length, 'row')}</FieldDescription>}</Field>
                )}
              </FieldGroup>
            )}
            <p className="flex items-center gap-2 text-sm" aria-live="polite"><Users className="size-4" />
              {!audience ? 'Choose who receives it.' : !preview ? <><Spinner /> Counting</> : <><span className="font-medium tabular-nums">{plural(preview.total, 'recipient')}</span>{preview.total > preview.recipients.length && <span className="text-muted-foreground">(the first {num(preview.recipients.length)} are listed for review)</span>}</>}
            </p>
          </CardContent>
        </Card>
      )}

      {step === 1 && preview && (
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <Card>
            <CardHeader><CardTitle>Recipients ({num(kept.length)})</CardTitle><CardDescription>Untick anyone who should not receive it. Unsubscribed addresses are skipped when sending.</CardDescription></CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <Label className="font-normal"><Checkbox checked={!exclude.size ? true : exclude.size === preview.recipients.length ? false : 'indeterminate'} onCheckedChange={v => setExclude(v ? new Set() : new Set(preview.recipients.map(r => r.email)))} /> Select all</Label>
                <Input className="ms-auto h-8 sm:w-64" placeholder="Search recipients" value={q} onChange={e => setQ(e.target.value)} aria-label="Search recipients" />
              </div>
              <ul className="max-h-[420px] divide-y overflow-y-auto rounded-md border">
                {shown.slice(0, 2000).map(r => (
                  <li key={r.email}><Label className="flex items-center gap-3 px-3 py-2 font-normal">
                    <Checkbox checked={!exclude.has(r.email)} onCheckedChange={v => setExclude(s => { const n = new Set(s); v ? n.delete(r.email) : n.add(r.email); return n; })} />
                    <span className="min-w-0 flex-1 truncate">{r.name ? <><span className="font-medium">{r.name}</span> <span className="text-muted-foreground">{r.email}</span></> : r.email}</span>
                    {r.unsubscribed && <Badge variant="outline" className="font-normal">Unsubscribed</Badge>}
                    {matched && merge?.applied && !matched.has(r.email) && <Badge variant="outline" className="font-normal">Not in data file</Badge>}
                  </Label></li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <div className="flex flex-col gap-6">
            <Card>
              <CardHeader><CardTitle>Sender and copies</CardTitle></CardHeader>
              <CardContent className="flex flex-col gap-4">
                <Field><FieldLabel>From</FieldLabel><Input readOnly value={meta?.sender || 'Your mailbox'} /><FieldDescription>Set by the administrator who connects the mail sender.</FieldDescription></Field>
                <EmailList label="CC" value={cc} onChange={setCc} />
                <EmailList label="BCC" value={bcc} onChange={setBcc} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Personalise with a data file</CardTitle><CardDescription>Columns become {'{{fields}}'} in the message, matched to each recipient by email.</CardDescription></CardHeader>
              <CardContent className="flex flex-col gap-3">
                <Button variant="outline" size="sm" className="self-start" onClick={() => download('personalisation-template.csv', toCsv([['Email', 'Name'], ...kept.map(r => [r.email, r.name])]))}><Download /> Download template</Button>
                <Input type="file" accept=".csv,.xlsx" aria-label="Data file" onChange={e => readMerge(e.target.files?.[0])} />
                {merge && <>
                  <Field><FieldLabel>Email column (for matching)</FieldLabel>
                    <Select value={merge.column} onValueChange={v => setMerge({ ...merge, column: v, applied: false })}><SelectTrigger className="w-full"><SelectValue placeholder="Choose a column" /></SelectTrigger>
                      <SelectContent>{merge.columns.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></Field>
                  <div className="flex items-center gap-2">
                    <Button size="sm" disabled={!merge.column} onClick={() => setMerge({ ...merge, applied: true })}><FileSpreadsheet /> Apply variable data</Button>
                    <Button variant="ghost" size="sm" onClick={() => setMerge(null)}>Remove</Button>
                  </div>
                  {merge.applied && matched && <p className="text-sm text-muted-foreground">{num(kept.filter(r => matched.has(r.email)).length)} of {num(kept.length)} recipients matched in {merge.file}.</p>}
                </>}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
            <Field><FieldLabel>Template</FieldLabel>
              <Select value={templateId || ''} onValueChange={pickTemplate}><SelectTrigger className="w-full"><SelectValue placeholder={templates.length ? 'Start from a template (optional)' : 'No templates yet'} /></SelectTrigger>
                <SelectContent>{templates.map(t => <SelectItem key={t.id} value={t.id}>{t.title} <span className="text-muted-foreground">{t.category}</span></SelectItem>)}</SelectContent></Select>
              <FieldDescription>Picking one replaces the subject and message.</FieldDescription></Field>
            <Field><FieldLabel>Attachment (up to 3 MB)</FieldLabel>
              {attachment ? (
                <div className="flex h-9 items-center gap-2 rounded-md border px-3 text-sm"><Paperclip className="size-4" /><span className="truncate">{attachment.name}</span>
                  <Button variant="ghost" size="icon-sm" className="ms-auto" aria-label="Remove attachment" onClick={() => setAttachment(null)}><X /></Button></div>
              ) : <div className="flex items-center gap-2"><Input type="file" aria-label="Attachment" onChange={e => attach(e.target.files?.[0])} disabled={busy === 'attach'} />{busy === 'attach' && <Spinner />}</div>}
            </Field>
          </div>
          <Field><FieldLabel htmlFor="ann-subject">Subject</FieldLabel><Input id="ann-subject" value={subject} maxLength={300} onChange={e => setSubject(e.target.value)} placeholder="What it is about" /></Field>
          <EmailDesigner value={design} onChange={setDesign} fields={fields} />
          <p className="text-sm text-muted-foreground">An unsubscribe link is added to the footer when the message has no {'{{unsubscribe}}'} field.</p>
        </div>
      )}

      <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-2 border-t bg-background px-1 py-3">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        {step > 0 && <Button variant="outline" onClick={() => setStep(step - 1)}>Back</Button>}
        <span className="text-sm text-muted-foreground tabular-nums">{preview ? plural(kept.length, 'recipient') : ''}</span>
        <div className="ms-auto flex gap-2">
          {step === 2 && <Button variant="outline" onClick={() => save()} disabled={!!busy || !audience}>{busy === 'save' ? <Spinner /> : null} Save draft</Button>}
          {step < 2 ? <Button onClick={() => setStep(step + 1)} disabled={!canNext}>Next</Button>
            : <Button onClick={send} disabled={!!busy || !meta?.mail || !kept.length}>{busy === 'send' ? <Spinner /> : <Send />} Send</Button>}
        </div>
      </div>
      {confirmDialog}
    </div>
  );
}

function EmailList({ label, value, onChange }: { label: string; value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState('');
  const add = () => {
    const list = text.split(/[\s,;]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
    const bad = list.filter(e => !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e));
    if (bad.length) return fail(new Error(`Check ${bad[0]}`));
    onChange([...new Set([...value, ...list])]); setText('');
  };
  return (
    <Field>
      <FieldLabel htmlFor={`el-${label}`}>{label}</FieldLabel>
      <InputGroup>
        <InputGroupInput id={`el-${label}`} type="email" placeholder="name@example.com" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), add())} />
        <InputGroupAddon align="inline-end"><InputGroupButton onClick={add} disabled={!text.trim()}><Plus /> Add</InputGroupButton></InputGroupAddon>
      </InputGroup>
      {value.length > 0 && <div className="flex flex-wrap gap-1.5">{value.map(e => (
        <Badge key={e} variant="secondary" className="gap-1 font-normal">{e}<button type="button" aria-label={`Remove ${e}`} onClick={() => onChange(value.filter(x => x !== e))}><X className="size-3" /></button></Badge>
      ))}</div>}
    </Field>
  );
}
