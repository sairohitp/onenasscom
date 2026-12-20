import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, Copy, ExternalLink, FileText, Link2, Plus, Search, Trash2 } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { ago, date, dateTime, num, plural } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { useIsMobile } from '@/hooks/use-mobile';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Menubar, MenubarContent, MenubarItem, MenubarMenu, MenubarSeparator, MenubarShortcut, MenubarTrigger } from '@/components/ui/menubar';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Clamp, DataTable, useCursor } from '@/components/app/data-table';
import { DatePicker } from '@/components/app/fields';
import { FacetFilter, ResetFilters } from '@/components/app/filters';
import { FormFill, type Question } from '@/components/app/form-fill';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, useConfirm } from '@/components/app/states';

export const FORM_TYPE: Record<string, string> = { application: 'Application', evaluation: 'Evaluation', survey: 'Survey', registration: 'Registration', feedback: 'Feedback', general: 'General' };
const STATUS: Record<string, string> = { draft: 'Draft', open: 'Open', closed: 'Closed' };
const Q_TYPE: Record<string, string> = {
  short: 'Short answer', long: 'Paragraph', single: 'One choice', multi: 'Several choices', dropdown: 'Dropdown', yesno: 'Yes or no',
  email: 'Email', phone: 'Phone', url: 'Web link', number: 'Number', date: 'Date', rating: 'Rating 1 to 5', score: 'Jury score', section: 'Section heading',
};
const HAS_OPTIONS = ['single', 'multi', 'dropdown'];
type FormRow = { id: string; title: string; type: string; status: string; program_id: string | null; space_id: string | null; responses: number; updated_at: number };
type Form = FormRow & { description: string; questions: Question[]; settings: Record<string, any> };

export default function Forms({ path }: { path: string }) {
  const id = path.match(/^\/forms\/([^/]+)/)?.[1];
  return id ? <FormPage key={id} id={id} /> : <FormList />;
}

const StatusBadge = ({ s }: { s: string }) => <Badge variant={s === 'open' ? 'secondary' : 'outline'} className="font-normal">{STATUS[s] ?? s}</Badge>;

// ---------------------------------------------------------------------------------------------- list

function FormList() {
  const { boot, me } = useApp();
  const { query } = useLocation();
  const [forms, setForms] = useState<FormRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const dq = useDebounced(q, 150).toLowerCase();
  const type = query.get('type'), status = query.get('status'), prog = query.get('program');
  useCrumbs([{ label: 'Work' }, { label: 'Forms' }]);
  const load = () => api('/api/forms').then(r => setForms(r.forms)).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  const all = forms ?? [];
  const list = all.filter(f => (!type || f.type === type) && (!status || f.status === status) && (!prog || f.program_id === prog) && (!dq || f.title.toLowerCase().includes(dq)));
  const count = (k: keyof FormRow, v: string) => all.filter(f => f[k] === v).length;

  return (
    <Page>
      <PageHeader title="Forms" description="Applications, jury evaluations, surveys, registrations and feedback. Application forms add a record to their campaign."
        actions={isAdmin(me) && <Button onClick={() => setAdding(true)}><Plus /> New form</Button>} />
      <div className="flex flex-wrap items-center gap-2">
        <InputGroup className="h-8 w-full sm:w-72">
          <InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${plural(all.length, 'form')}`} aria-label="Search forms" />
        </InputGroup>
        <FacetFilter title="Type" value={type} onChange={v => setQuery({ type: v })} options={Object.entries(FORM_TYPE).map(([value, label]) => ({ value, label, count: count('type', value) }))} />
        <FacetFilter title="Status" value={status} onChange={v => setQuery({ status: v })} options={Object.entries(STATUS).map(([value, label]) => ({ value, label, count: count('status', value) }))} />
        <FacetFilter title="Program" value={prog} onChange={v => setQuery({ program: v })} options={boot.programs.map(p => ({ value: p.id, label: p.short, count: count('program_id', p.id) }))} />
        <ResetFilters show={!!(type || status || prog)} onClick={() => setQuery({ type: null, status: null, program: null })} />
      </div>
      {err ? <LoadError message={err} retry={load} /> : !forms ? <Skeleton className="h-64 w-full" /> : !list.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><FileText /></EmptyMedia><EmptyTitle>{all.length ? 'No forms match' : 'No forms yet'}</EmptyTitle>
          <EmptyDescription>{all.length ? 'Clear the search or filters.' : 'Create a survey, registration or feedback form, or an application form from a campaign.'}</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader className="bg-muted/50"><TableRow>
              <TableHead className="ps-4">Form</TableHead><TableHead>Type</TableHead><TableHead className="hidden md:table-cell">Program</TableHead>
              <TableHead className="hidden lg:table-cell">Campaign</TableHead><TableHead>Status</TableHead><TableHead className="text-end">Responses</TableHead>
              <TableHead className="hidden pe-4 md:table-cell">Changed</TableHead>
            </TableRow></TableHeader>
            <TableBody>{list.map(f => (
              <TableRow key={f.id}>
                <TableCell className="ps-4 font-medium"><a href={`/forms/${f.id}`} onClick={e => linkClick(e, `/forms/${f.id}`)} className="hover:underline">{f.title}</a></TableCell>
                <TableCell>{FORM_TYPE[f.type]}</TableCell>
                <TableCell className="hidden md:table-cell">{boot.programs.find(p => p.id === f.program_id)?.short ?? ''}</TableCell>
                <TableCell className="hidden max-w-64 truncate lg:table-cell">{boot.spaces.find(s => s.id === f.space_id)?.name ?? ''}</TableCell>
                <TableCell><StatusBadge s={f.status} /></TableCell>
                <TableCell className="text-end tabular-nums">{num(f.responses)}</TableCell>
                <TableCell className="hidden pe-4 text-muted-foreground md:table-cell">{ago(f.updated_at)}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
      <NewForm open={adding} onClose={() => setAdding(false)} />
    </Page>
  );
}

function NewForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { boot } = useApp();
  const [v, setV] = useState({ title: '', type: 'survey', program_id: '', space_id: '' });
  const [busy, setBusy] = useState(false);
  const linked = v.type === 'application' || v.type === 'evaluation';
  const campaigns = boot.spaces.filter(s => s.role === 'campaign' && (!v.program_id || s.program_id === v.program_id));
  const create = async () => {
    if (!v.title.trim() || (linked && !v.space_id)) return;
    setBusy(true);
    try { const r = await post('/api/forms', { ...v, space_id: linked ? v.space_id : '' }); navigate(`/forms/${r.id}`); } catch (e) { fail(e); setBusy(false); }
  };
  return (
    <ResponsiveDialog open={open} onOpenChange={o => !o && onClose()} title="New form" description="You can change the questions and settings next. It stays a draft until you open it."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={create} disabled={busy || !v.title.trim() || (linked && !v.space_id)}>Create form</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="nf-title">Title</FieldLabel><Input id="nf-title" autoFocus maxLength={200} value={v.title} onChange={e => setV({ ...v, title: e.target.value })} onKeyDown={e => e.key === 'Enter' && create()} /></Field>
        <Field><FieldLabel htmlFor="nf-type">Type</FieldLabel>
          <Select value={v.type} onValueChange={type => setV({ ...v, type })}><SelectTrigger id="nf-type" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(FORM_TYPE).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
        <Field><FieldLabel htmlFor="nf-prog">Program</FieldLabel>
          <Select value={v.program_id || 'none'} onValueChange={p => setV({ ...v, program_id: p === 'none' ? '' : p, space_id: '' })}><SelectTrigger id="nf-prog" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="none">None</SelectItem>{boot.programs.map(p => <SelectItem key={p.id} value={p.id}>{p.short}</SelectItem>)}</SelectContent></Select></Field>
        {linked && <Field><FieldLabel htmlFor="nf-camp">Campaign</FieldLabel>
          <Select value={v.space_id} onValueChange={space_id => setV({ ...v, space_id })}><SelectTrigger id="nf-camp" className="w-full"><SelectValue placeholder="Choose a campaign" /></SelectTrigger>
            <SelectContent>{campaigns.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select>
          <FieldDescription>{v.type === 'application' ? 'Each submission adds an application to this campaign.' : 'Its score questions become the jury criteria for this campaign.'}</FieldDescription></Field>}
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- one form

function FormPage({ id }: { id: string }) {
  const { boot, me } = useApp();
  const { query } = useLocation();
  const mobile = useIsMobile();
  const [f, setF] = useState<Form | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [open, setOpen] = useState<string>('');
  const [mapFields, setMapFields] = useState<{ key: string; label: string; type: string }[]>([]);
  const [confirm, confirmDialog] = useConfirm();
  const tab = query.get('tab') || 'questions';
  const admin = isAdmin(me);
  const space = boot.spaces.find(s => s.id === f?.space_id);
  useCrumbs([{ label: 'Forms', to: '/forms' }, ...(space ? [{ label: space.name, to: `/campaigns/${space.id}` }] : []), { label: f?.title ?? 'Form' }]);
  const load = () => api(`/api/forms/${id}`).then(r => { setF(r.form); setDirty(false); }).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [id]);
  useEffect(() => { if (f?.space_id && f.type === 'application') api(`/api/spaces/${f.space_id}/meta`).then(r => setMapFields(r.fields)).catch(() => setMapFields([])); }, [f?.space_id, f?.type]);
  // Unsaved questions are easy to lose: warn before the tab closes.
  useEffect(() => { if (!dirty) return; const h = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', h); return () => removeEventListener('beforeunload', h); }, [dirty]);

  if (err) return <Page><LoadError message={err} retry={load} /></Page>;
  if (!f) return <Page><Skeleton className="h-10 w-80" /><Skeleton className="h-96 w-full" /></Page>;

  const set = (p: Partial<Form>) => { setF({ ...f, ...p }); setDirty(true); };
  const setS = (p: Record<string, any>) => set({ settings: { ...f.settings, ...p } });
  const setQ = (i: number, p: Partial<Question>) => set({ questions: f.questions.map((x, j) => j === i ? { ...x, ...p } : x) });
  const move = (i: number, d: number) => { const a = [...f.questions], j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j]!, a[i]!]; set({ questions: a }); };
  const addQ = (type: string) => {
    const q: Question = { id: `q${Date.now().toString(36)}`, type, label: '', required: false, ...(type === 'score' ? { max: 10 } : {}), ...(HAS_OPTIONS.includes(type) ? { options: ['Option 1', 'Option 2'] } : {}) };
    set({ questions: [...f.questions, q] }); setOpen(q.id); setQuery({ tab: null });
  };
  const save = async (extra: Record<string, unknown> = {}) => {
    try {
      await patch(`/api/forms/${id}`, { title: f.title, type: f.type, description: f.description, questions: f.questions, settings: f.settings, program_id: f.program_id, space_id: f.space_id, ...extra });
      ok(extra.status === 'open' ? 'Form is open for responses' : extra.status === 'closed' ? 'Form closed' : 'Saved'); load();
    } catch (e) { fail(e); }
  };
  const duplicate = async () => { try { const r = await post(`/api/forms/${id}/duplicate`); navigate(`/forms/${r.id}`); } catch (e) { fail(e); } };
  const remove = async () => {
    if (!await confirm({ title: `Delete ${f.title}?`, description: `${plural(f.responses ?? 0, 'response')} are deleted with it. Applications it created stay in their campaign.`, action: 'Delete form', destructive: true })) return;
    try { await del(`/api/forms/${id}`); ok('Form deleted'); navigate('/forms'); } catch (e) { fail(e); }
  };
  const link = `${location.origin}/f/${id}`;
  const types = Object.keys(Q_TYPE).filter(k => k !== 'score' || f.type === 'evaluation');

  const menu = admin && (
    <Menubar className="w-fit">
      <MenubarMenu><MenubarTrigger>Add question</MenubarTrigger>
        <MenubarContent>{types.map(t => <MenubarItem key={t} onSelect={() => addQ(t)}>{Q_TYPE[t]}</MenubarItem>)}</MenubarContent></MenubarMenu>
      <MenubarMenu><MenubarTrigger>Form</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onSelect={() => save()} disabled={!dirty}>Save<MenubarShortcut>Ctrl S</MenubarShortcut></MenubarItem>
          <MenubarItem onSelect={() => window.open(`/f/${id}`, '_blank', 'noopener')}><ExternalLink /> Open the public page</MenubarItem>
          <MenubarItem onSelect={duplicate}><Copy /> Duplicate</MenubarItem>
          <MenubarSeparator />
          <MenubarItem variant="destructive" onSelect={remove}><Trash2 /> Delete</MenubarItem>
        </MenubarContent></MenubarMenu>
      <MenubarMenu><MenubarTrigger>Share</MenubarTrigger>
        <MenubarContent>
          <MenubarItem disabled={f.status !== 'open'} onSelect={() => navigator.clipboard.writeText(link).then(() => ok('Link copied'))}><Link2 /> Copy link</MenubarItem>
          {f.status !== 'open' && <MenubarItem disabled>Open the form to share it</MenubarItem>}
        </MenubarContent></MenubarMenu>
    </Menubar>
  );

  const editor = (
    <div className="flex flex-col gap-4">
      <Field><FieldLabel htmlFor="fm-title">Title</FieldLabel><Input id="fm-title" maxLength={200} value={f.title} disabled={!admin} onChange={e => set({ title: e.target.value })} /></Field>
      <Field><FieldLabel htmlFor="fm-intro">Introduction</FieldLabel><Textarea id="fm-intro" rows={3} maxLength={4000} value={f.description} disabled={!admin} onChange={e => set({ description: e.target.value })} />
        <FieldDescription>Shown above the first question.</FieldDescription></Field>
      {!f.questions.length ? <p className="text-sm text-muted-foreground">No questions yet. Use Add question.</p> : (
        <Accordion type="single" collapsible value={open} onValueChange={setOpen} className="rounded-lg border">
          {f.questions.map((q, i) => (
            <AccordionItem key={q.id} value={q.id} className="px-4">
              <AccordionTrigger className="gap-3 hover:no-underline">
                <span className="flex min-w-0 flex-1 items-baseline gap-2">
                  <span className="w-6 shrink-0 text-xs text-muted-foreground tabular-nums">{q.type === 'section' ? '' : f.questions.slice(0, i + 1).filter(x => x.type !== 'section').length}</span>
                  <span className={q.type === 'section' ? 'truncate font-semibold' : 'truncate'}>{q.label || <span className="text-muted-foreground">Untitled</span>}</span>
                </span>
                <span className="shrink-0 text-xs font-normal text-muted-foreground">{Q_TYPE[q.type]}{q.required ? ', required' : ''}</span>
              </AccordionTrigger>
              <AccordionContent><QuestionEditor q={q} i={i} n={f.questions.length} types={types} disabled={!admin} mapFields={f.type === 'application' ? mapFields : []}
                onChange={p => setQ(i, p)} onMove={d => move(i, d)} onRemove={() => { set({ questions: f.questions.filter((_, j) => j !== i) }); }} /></AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      )}
    </div>
  );
  const preview = (
    <div className="flex flex-col gap-4">
      <p className="text-xs font-medium text-muted-foreground">Preview</p>
      <div><h2 className="text-lg font-semibold">{f.title}</h2>{f.description && <p className="mt-1 text-sm whitespace-pre-line text-muted-foreground">{f.description}</p>}</div>
      <FormFill key={f.questions.length} questions={f.questions} disabled />
    </div>
  );

  return (
    <Page>
      <PageHeader title={f.title} description={<>{FORM_TYPE[f.type]} form{space ? ` for ${space.name}` : ''}, {plural(f.responses ?? 0, 'response')}</>}
        actions={<>
          <StatusBadge s={f.status} />
          {admin && dirty && <Button variant="outline" onClick={() => save()}>Save</Button>}
          {admin && (f.status !== 'open' ? <Button onClick={() => save({ status: 'open' })}>{dirty ? 'Save and open' : 'Open for responses'}</Button>
            : <Button variant="outline" onClick={() => save({ status: 'closed' })}>Close form</Button>)}
        </>} />
      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'questions' ? null : v })} className="gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList><TabsTrigger value="questions">Questions</TabsTrigger><TabsTrigger value="settings">Settings</TabsTrigger><TabsTrigger value="responses">Responses</TabsTrigger></TabsList>
          {tab === 'questions' && menu}
        </div>
        <TabsContent value="questions" onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); if (dirty) save(); } }}>
          {mobile ? editor : (
            <ResizablePanelGroup orientation="horizontal" className="min-h-[36rem] rounded-lg border">
              <ResizablePanel defaultSize="55%" minSize="35%"><ScrollArea className="h-[calc(100svh-15rem)] min-h-[36rem]"><div className="p-4">{editor}</div></ScrollArea></ResizablePanel>
              <ResizableHandle withHandle />
              <ResizablePanel defaultSize="45%" minSize="30%"><ScrollArea className="h-[calc(100svh-15rem)] min-h-[36rem]"><div className="p-6">{preview}</div></ScrollArea></ResizablePanel>
            </ResizablePanelGroup>
          )}
        </TabsContent>
        <TabsContent value="settings"><Settings f={f} admin={admin} set={set} setS={setS} save={() => save()} dirty={dirty} /></TabsContent>
        <TabsContent value="responses" className="min-w-0">{tab === 'responses' && <Responses form={f} />}</TabsContent>
      </Tabs>
      {confirmDialog}
    </Page>
  );
}

function QuestionEditor({ q, i, n, types, disabled, mapFields, onChange, onMove, onRemove }: {
  q: Question; i: number; n: number; types: string[]; disabled: boolean; mapFields: { key: string; label: string; type: string }[];
  onChange: (p: Partial<Question>) => void; onMove: (d: number) => void; onRemove: () => void;
}) {
  const id = `q-${q.id}`;
  return (
    <FieldGroup className="gap-4 pb-2">
      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <Field><FieldLabel htmlFor={`${id}-label`}>{q.type === 'section' ? 'Heading' : 'Question'}</FieldLabel>
          <Input id={`${id}-label`} maxLength={300} value={q.label} disabled={disabled} onChange={e => onChange({ label: e.target.value })} autoFocus={!q.label} /></Field>
        <Field><FieldLabel htmlFor={`${id}-type`}>Type</FieldLabel>
          <Select value={q.type} disabled={disabled} onValueChange={type => onChange({ type, ...(HAS_OPTIONS.includes(type) && !q.options ? { options: ['Option 1'] } : {}), ...(type === 'score' && !q.max ? { max: 10 } : {}) })}>
            <SelectTrigger id={`${id}-type`} className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{types.map(t => <SelectItem key={t} value={t}>{Q_TYPE[t]}</SelectItem>)}</SelectContent></Select></Field>
      </div>
      <Field><FieldLabel htmlFor={`${id}-help`}>Help text</FieldLabel><Input id={`${id}-help`} maxLength={600} value={q.help ?? ''} disabled={disabled} placeholder="Optional" onChange={e => onChange({ help: e.target.value })} /></Field>
      {HAS_OPTIONS.includes(q.type) && <Field><FieldLabel htmlFor={`${id}-opts`}>Choices</FieldLabel>
        <Textarea id={`${id}-opts`} rows={Math.min(8, (q.options?.length ?? 1) + 1)} disabled={disabled} value={(q.options ?? []).join('\n')}
          onChange={e => onChange({ options: e.target.value.split('\n') })} onBlur={() => onChange({ options: (q.options ?? []).map(o => o.trim()).filter(Boolean) })} />
        <FieldDescription>One per line.</FieldDescription></Field>}
      {q.type === 'score' && <Field className="w-40"><FieldLabel htmlFor={`${id}-max`}>Highest score</FieldLabel>
        <Input id={`${id}-max`} type="number" min={1} max={100} disabled={disabled} value={q.max ?? 10} onChange={e => onChange({ max: Number(e.target.value) })} /></Field>}
      {mapFields.length > 0 && q.type !== 'section' && <Field><FieldLabel htmlFor={`${id}-map`}>Saves into the application</FieldLabel>
        <Select value={q.map ?? 'none'} disabled={disabled} onValueChange={m => onChange({ map: m === 'none' ? undefined : m })}>
          <SelectTrigger id={`${id}-map`} className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="none">Only in the response</SelectItem>{mapFields.filter(x => x.type !== 'link' && x.type !== 'user').map(x => <SelectItem key={x.key} value={x.key}>{x.label}</SelectItem>)}</SelectContent></Select>
        <FieldDescription>The campaign keeps the answer in this field, so it shows in its table.</FieldDescription></Field>}
      <div className="flex flex-wrap items-center gap-2">
        {q.type !== 'section' && <div className="flex items-center gap-2"><Switch id={`${id}-req`} checked={!!q.required} disabled={disabled} onCheckedChange={required => onChange({ required })} /><FieldLabel htmlFor={`${id}-req`}>Required</FieldLabel></div>}
        {!disabled && <div className="ms-auto flex gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="Move up" disabled={i === 0} onClick={() => onMove(-1)}><ArrowUp /></Button>
          <Button variant="ghost" size="icon-sm" aria-label="Move down" disabled={i === n - 1} onClick={() => onMove(1)}><ArrowDown /></Button>
          <Button variant="ghost" size="sm" onClick={onRemove}><Trash2 /> Remove</Button>
        </div>}
      </div>
    </FieldGroup>
  );
}

function Settings({ f, admin, set, setS, save, dirty }: { f: Form; admin: boolean; set: (p: Partial<Form>) => void; setS: (p: Record<string, any>) => void; save: () => void; dirty: boolean }) {
  const { boot } = useApp();
  const linked = f.type === 'application' || f.type === 'evaluation';
  const s = f.settings;
  return (
    <Card className="max-w-2xl">
      <CardHeader><CardTitle>Settings</CardTitle><CardDescription>Who can respond, and when.</CardDescription></CardHeader>
      <CardContent>
        <FieldGroup>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field><FieldLabel htmlFor="fs-type">Type</FieldLabel>
              <Select value={f.type} disabled={!admin} onValueChange={type => set({ type })}><SelectTrigger id="fs-type" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(FORM_TYPE).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
            <Field><FieldLabel htmlFor="fs-prog">Program</FieldLabel>
              <Select value={f.program_id ?? 'none'} disabled={!admin} onValueChange={p => set({ program_id: p === 'none' ? null : p })}><SelectTrigger id="fs-prog" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">None</SelectItem>{boot.programs.map(p => <SelectItem key={p.id} value={p.id}>{p.short}</SelectItem>)}</SelectContent></Select></Field>
          </div>
          {linked && <Field><FieldLabel htmlFor="fs-camp">Campaign</FieldLabel>
            <Select value={f.space_id ?? 'none'} disabled={!admin} onValueChange={v => set({ space_id: v === 'none' ? null : v })}><SelectTrigger id="fs-camp" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="none">None</SelectItem>{boot.spaces.filter(x => x.role === 'campaign').map(x => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent></Select></Field>}
          <Separator />
          <Field orientation="horizontal"><Switch id="fs-login" checked={linked || !!s.login_required} disabled={!admin || linked} onCheckedChange={v => setS({ login_required: v })} />
            <div><FieldLabel htmlFor="fs-login">People sign in to respond</FieldLabel>{linked && <FieldDescription>Always on for applications and evaluations, so each one is tied to a person.</FieldDescription>}</div></Field>
          <Field orientation="horizontal"><Switch id="fs-one" checked={!!s.one_response} disabled={!admin} onCheckedChange={v => setS({ one_response: v })} />
            <div><FieldLabel htmlFor="fs-one">One response per person</FieldLabel><FieldDescription>Needs sign-in to tell people apart.</FieldDescription></div></Field>
          <Separator />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field><FieldLabel htmlFor="fs-opens">Opens on</FieldLabel><DatePicker id="fs-opens" value={s.opens_at ?? null} disabled={!admin} placeholder="When opened" onChange={v => setS({ opens_at: v })} /></Field>
            <Field><FieldLabel htmlFor="fs-closes">Closes after</FieldLabel><DatePicker id="fs-closes" value={s.closes_at ?? null} disabled={!admin} placeholder="When closed" onChange={v => setS({ closes_at: v })} /></Field>
          </div>
          <Field className="sm:w-1/2"><FieldLabel htmlFor="fs-limit">Most responses</FieldLabel><Input id="fs-limit" type="number" min={0} placeholder="No limit" disabled={!admin} value={s.limit ?? ''} onChange={e => setS({ limit: Number(e.target.value) || null })} /></Field>
          <Field><FieldLabel htmlFor="fs-done">Message after submitting</FieldLabel><Textarea id="fs-done" rows={2} maxLength={1000} disabled={!admin} value={s.confirmation ?? ''} onChange={e => setS({ confirmation: e.target.value })} /></Field>
        </FieldGroup>
      </CardContent>
      {admin && <CardFooter className="justify-end"><Button onClick={save} disabled={!dirty}>Save</Button></CardFooter>}
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------- responses

type Resp = { id: string; created_at: number; email: string | null; user_name: string | null; item_id: string | null; data: Record<string, unknown> };
const show = (v: unknown) => Array.isArray(v) ? v.join(', ') : v === true ? 'Yes' : v === false ? 'No' : v == null ? '' : String(v);

function Responses({ form }: { form: Form }) {
  const { boot } = useApp();
  const source = useCursor<Resp>(`/api/forms/${form.id}/responses`);
  const [open, setOpen] = useState<Resp | null>(null);
  const qs = form.questions.filter(q => q.type !== 'section');
  const columns = useMemo<ColumnDef<Resp>[]>(() => [
    { id: 'from', header: 'From', size: 220, enableHiding: false, meta: { priority: true }, cell: ({ row: { original: r } }) => <Clamp lines={1}>{r.user_name || r.email || 'Anonymous'}</Clamp> },
    { id: 'submitted', header: 'Submitted', size: 150, cell: ({ row: { original: r } }) => <span className="text-muted-foreground tabular-nums">{date(r.created_at)}</span> },
    ...qs.slice(0, 12).map<ColumnDef<Resp>>(q => ({ id: q.id, header: q.label, size: 200, meta: { label: q.label }, cell: ({ row: { original: r } }) => <Clamp>{show(r.data[q.id])}</Clamp> })),
  ], [form.questions]);
  return (
    <>
      <DataTable id={`responses-${form.id}`} columns={columns} source={source} noun={['response', 'responses']} onOpen={setOpen} activeId={open?.id}
        exportName={form.title.replace(/[^\w]+/g, '-')} exportRow={r => ({ Submitted: new Date(r.created_at).toISOString(), From: r.user_name ?? '', Email: r.email ?? '', ...Object.fromEntries(qs.map(q => [q.label, show(r.data[q.id])])) })}
        empty={{ title: 'No responses yet', description: form.status === 'open' ? 'Share the link from the Questions tab.' : 'Open the form to start collecting responses.', icon: <FileText /> }} />
      <Sheet open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <SheetContent className="w-full sm:max-w-lg">
          <SheetHeader><SheetTitle>{open?.user_name || open?.email || 'Anonymous'}</SheetTitle><SheetDescription>{open && `Submitted ${dateTime(open.created_at)}`}</SheetDescription></SheetHeader>
          <ScrollArea className="min-h-0 flex-1"><dl className="flex flex-col gap-4 px-4 pb-6">
            {open && form.questions.map(q => q.type === 'section' ? <h3 key={q.id} className="pt-2 text-sm font-semibold">{q.label}</h3> : (
              <div key={q.id}><dt className="text-xs text-muted-foreground">{q.label}</dt><dd className="text-sm whitespace-pre-line">{show(open.data[q.id]) || <span className="text-muted-foreground">No answer</span>}</dd></div>
            ))}
            {open?.item_id && form.space_id && <a className="text-sm text-primary hover:underline" href={`/campaigns/${form.space_id}?item=${open.item_id}`} onClick={e => linkClick(e, `/campaigns/${form.space_id}?item=${open.item_id}`)}>
              Open the application in {boot.spaces.find(s => s.id === form.space_id)?.name ?? 'its campaign'}</a>}
          </dl></ScrollArea>
        </SheetContent>
      </Sheet>
    </>
  );
}
