import { Fragment, useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, Copy, FilePlus2, Mail, Pencil, Settings2 } from 'lucide-react';
import { api, patch, post } from '@/lib/api';
import { fail, ok, useApp, type Space, type Stage, type StageSettings } from '@/lib/app';
import { plural } from '@/lib/format';
import { navigate } from '@/lib/router';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldContent, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { ENTITY_ICONS } from '@/components/app/entity-icon';
import { RoundMailDialog, type MailKind } from '@/components/app/pipeline';

type FormRow = { id: string; title: string; type: string; status: string; space_id: string | null; responses: number };
type Save = (fn: () => Promise<unknown>) => Promise<void>;

/**
 * A campaign's settings in one centred sheet, saved as you go (SRS 5.2, quick settings): the campaign itself (name, icon,
 * accepting applications, link), then each round in order with its Form, Form design and Communications.
 */
export function CampaignSettings({ space, stages, forms, applyLink, onClose, onStagesSaved, onFormsChanged, onAdvanced }: {
  space: Space; stages: Stage[]; forms: FormRow[]; applyLink: string; onClose: () => void;
  onStagesSaved: () => void; onFormsChanged: () => void; onAdvanced: () => void;
}) {
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [tab, setTab] = useState('general');
  const save: Save = async fn => {
    setState('saving');
    try { await fn(); setState('saved'); } catch (e) { setState('idle'); fail(e); }
  };
  const title = (
    <span className="flex items-center gap-3">Settings
      <span className="text-xs font-normal text-muted-foreground" aria-live="polite">
        {state === 'saving' ? <span className="inline-flex items-center gap-1"><Spinner className="size-3" /> Saving</span> : state === 'saved' ? <span className="inline-flex items-center gap-1"><Check className="size-3" /> Saved</span> : null}
      </span>
    </span>
  );
  const footer = (
    <div className="flex justify-between gap-2">
      <Button variant="outline" onClick={onAdvanced}><Settings2 /> Advanced settings</Button>
      <Button onClick={onClose}>Close</Button>
    </div>
  );
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={title} className="sm:max-w-4xl">
      <Tabs value={tab} onValueChange={setTab} className="gap-3">
        <div className="overflow-x-auto overflow-y-hidden">
          <TabsList className="h-auto w-max flex-nowrap">
            <TabsTrigger value="general">Campaign</TabsTrigger>
            {stages.map(s => (
              <Fragment key={s.id}>
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <TabsTrigger value={s.id}>{s.name}</TabsTrigger>
              </Fragment>
            ))}
          </TabsList>
        </div>
        <div className="max-h-[min(560px,62dvh)] min-h-72 overflow-y-auto pe-1">
          <TabsContent value="general"><General space={space} applyLink={applyLink} save={save} /></TabsContent>
          {stages.map(s => (
            <TabsContent key={s.id} value={s.id}>
              <Round space={space} stage={s} forms={forms} applyLink={applyLink} save={save} onStagesSaved={onStagesSaved} onFormsChanged={onFormsChanged} />
            </TabsContent>
          ))}
        </div>
      </Tabs>
      <div className="border-t pt-3 pb-4 sm:pb-0">{footer}</div>
    </ResponsiveDialog>
  );
}

function CopyField({ id, value }: { id: string; value: string }) {
  return (
    <InputGroup>
      <InputGroupInput id={id} readOnly value={value} onFocus={e => e.currentTarget.select()} />
      <InputGroupAddon align="inline-end">
        <InputGroupButton size="icon-xs" aria-label="Copy link" onClick={() => navigator.clipboard.writeText(value).then(() => ok('Link copied'), fail)}><Copy /></InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
}

function General({ space, applyLink, save }: { space: Space; applyLink: string; save: Save }) {
  const { reload } = useApp();
  const [name, setName] = useState(space.name);
  const settings = (s: Record<string, unknown>) => save(() => patch(`/api/spaces/${space.id}`, { settings: s }).then(reload));
  const icon: string | undefined = space.settings.icon;
  return (
    <FieldGroup className="gap-5">
      <Field>
        <FieldLabel htmlFor="cs-name">Name</FieldLabel>
        <Input id="cs-name" value={name} maxLength={80} onChange={e => setName(e.target.value)}
          onBlur={() => { const n = name.trim(); if (n && n !== space.name) save(() => patch(`/api/spaces/${space.id}`, { name: n }).then(reload)); else setName(space.name); }} />
      </Field>
      <Field orientation="horizontal">
        <Switch id="cs-open" checked={!!space.settings.open} onCheckedChange={v => settings({ open: v })} />
        <FieldLabel htmlFor="cs-open">Accepting applications</FieldLabel>
      </Field>
      <Field>
        <FieldLabel htmlFor="cs-link">Application link</FieldLabel>
        <CopyField id="cs-link" value={applyLink} />
      </Field>
      <Field>
        <FieldLabel id="cs-icon">Icon</FieldLabel>
        <div role="radiogroup" aria-labelledby="cs-icon" className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-1.5">
          <IconChoice label="None" active={!icon} onClick={() => settings({ icon: '' })} />
          {Object.entries(ENTITY_ICONS).map(([k, [label, I]]) => <IconChoice key={k} label={label} active={icon === k} onClick={() => settings({ icon: k })}><I /></IconChoice>)}
        </div>
      </Field>
    </FieldGroup>
  );
}

function IconChoice({ label, active, onClick, children }: { label: string; active: boolean; onClick: () => void; children?: React.ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={active} onClick={onClick}
      className={cn('flex min-w-0 flex-col items-center gap-1 rounded-md border px-1 py-2 text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 [&_svg]:size-4', active && 'border-foreground/40 bg-muted font-medium')}>
      {children ?? <span className="h-4" aria-hidden />}<span className="w-full truncate text-center">{label}</span>
    </button>
  );
}

function Round({ space, stage, forms, applyLink, save, onStagesSaved, onFormsChanged }: {
  space: Space; stage: Stage; forms: FormRow[]; applyLink: string; save: Save; onStagesSaved: () => void; onFormsChanged: () => void;
}) {
  const [st, setSt] = useState<StageSettings>(stage.settings ?? {});
  useEffect(() => setSt(stage.settings ?? {}), [stage]);
  const manage = space.level === 'manage';
  // Optimistic: the control changes at once; the server's answer replaces it.
  const set = (b: Partial<StageSettings>) => {
    setSt(cur => ({ ...cur, ...b }));
    return save(() => patch<{ settings: StageSettings }>(`/api/stages/${stage.id}/settings`, b).then(r => { setSt(r.settings); onStagesSaved(); }));
  };
  return (
    <Tabs defaultValue="form" className="gap-4">
      <TabsList variant="line" className="w-full justify-start">
        <TabsTrigger value="form">Form</TabsTrigger><TabsTrigger value="design">Form design</TabsTrigger><TabsTrigger value="comms">Communications</TabsTrigger>
      </TabsList>
      <TabsContent value="form"><RoundForm space={space} stage={stage} st={st} set={set} manage={manage} forms={forms} applyLink={applyLink} onFormsChanged={onFormsChanged} /></TabsContent>
      <TabsContent value="design"><FormDesign space={space} forms={forms} onFormsChanged={onFormsChanged} /></TabsContent>
      <TabsContent value="comms"><Communications stage={{ ...stage, settings: st }} manage={manage} set={set} /></TabsContent>
    </Tabs>
  );
}

function Toggle({ id, label, checked, disabled, onChange }: { id: string; label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <Field orientation="horizontal">
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
    </Field>
  );
}

function RoundForm({ space, stage, st, set, manage, forms, applyLink, onFormsChanged }: {
  space: Space; stage: Stage; st: StageSettings; set: (b: Partial<StageSettings>) => Promise<void>; manage: boolean; forms: FormRow[]; applyLink: string; onFormsChanged: () => void;
}) {
  const id = stage.id;
  const appForms = forms.filter(f => f.type === 'application');
  const [wait, setWait] = useState(String(st.reapplyDays ?? 0));
  useEffect(() => setWait(String(st.reapplyDays ?? 0)), [st.reapplyDays]);
  const closed = stage.kind === 'closed';
  return (
    <FieldGroup className="gap-5">
      {st.add && <Field><FieldLabel htmlFor={`url-${id}`}>Application URL</FieldLabel><CopyField id={`url-${id}`} value={applyLink} /></Field>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`op-${id}`}>Start date</FieldLabel>
          <Input id={`op-${id}`} type="date" value={st.opens ?? ''} disabled={!manage} onChange={e => set({ opens: e.target.value })} />
        </Field>
        <Field>
          <FieldLabel htmlFor={`cl-${id}`}>End date</FieldLabel>
          <Input id={`cl-${id}`} type="date" value={st.noEnd ? '' : st.closes ?? ''} min={st.opens} disabled={!manage || !!st.noEnd} onChange={e => set({ closes: e.target.value })} />
        </Field>
      </div>
      <Field orientation="horizontal">
        <Checkbox id={`ne-${id}`} checked={!!st.noEnd} disabled={!manage} onCheckedChange={v => set({ noEnd: !!v })} />
        <FieldLabel htmlFor={`ne-${id}`} className="font-normal">This form has no end date</FieldLabel>
      </Field>

      <div className="flex flex-col gap-3 rounded-lg border p-3">
        <Toggle id={`add-${id}`} label="Add applications" checked={!!st.add} disabled={!manage || closed} onChange={v => set({ add: v })} />
        {st.add && <ApplicationTemplate space={space} forms={appForms} manage={manage} onChanged={onFormsChanged} />}
      </div>
      <Toggle id={`mv-${id}`} label="Auto move application" checked={!!st.autoMove} disabled={!manage || closed} onChange={v => set({ autoMove: v })} />
      <Toggle id={`ap-${id}`} label="Application auto promote" checked={!!st.autoPromote} disabled={!manage || closed} onChange={v => set({ autoPromote: v })} />
      <Toggle id={`ma-${id}`} label="Allow multiple applications" checked={!!st.multiApply} disabled={!manage} onChange={v => set({ multiApply: v })} />
      <Field className="max-w-xs">
        <FieldLabel htmlFor={`rw-${id}`}>Reapplication waiting period (days)</FieldLabel>
        <Input id={`rw-${id}`} type="number" inputMode="numeric" min={0} max={3650} value={wait} disabled={!manage}
          onChange={e => setWait(e.target.value)} onBlur={() => { const n = Math.max(0, Math.min(3650, Math.floor(Number(wait) || 0))); setWait(String(n)); if (n !== (st.reapplyDays ?? 0)) set({ reapplyDays: n }); }} />
      </Field>
    </FieldGroup>
  );
}

/** The application form behind "Add applications": edit it, switch to another of the campaign's forms, or create one. */
function ApplicationTemplate({ space, forms, manage, onChanged }: { space: Space; forms: FormRow[]; manage: boolean; onChanged: () => void }) {
  const { reload } = useApp();
  const chosen = forms.find(f => f.id === space.settings.appForm) ?? forms[0];
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const r = await post<{ id: string }>('/api/forms', { type: 'application', space_id: space.id, program_id: space.program_id, title: `${space.name}: Application` });
      navigate(`/forms/${r.id}`);
    } catch (e) { fail(e); setBusy(false); }
  };
  if (!chosen) return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">No application form</span>
      {manage && <Button size="sm" variant="outline" disabled={busy} onClick={create}>{busy ? <Spinner /> : <FilePlus2 />} Create</Button>}
    </div>
  );
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="min-w-0 flex-1 truncate">{chosen.title}<span className="text-muted-foreground"> · {chosen.status} · {plural(chosen.responses, 'response')}</span></span>
      {changing ? (
        <Select value={chosen.id} onValueChange={v => patch(`/api/spaces/${space.id}`, { settings: { appForm: v } }).then(reload).then(() => { setChanging(false); onChanged(); ok('Application form changed'); }).catch(fail)}>
          <SelectTrigger size="sm" className="w-56" aria-label="Application form"><SelectValue /></SelectTrigger>
          <SelectContent>{forms.map(f => <SelectItem key={f.id} value={f.id}>{f.title}</SelectItem>)}</SelectContent>
        </Select>
      ) : <>
        <Button size="sm" variant="outline" onClick={() => navigate(`/forms/${chosen.id}`)}><Pencil /> Edit</Button>
        {manage && forms.length > 1 && <Button size="sm" variant="outline" onClick={() => setChanging(true)}>Change</Button>}
        {manage && forms.length < 2 && <Button size="sm" variant="ghost" disabled={busy} onClick={create}>{busy ? <Spinner /> : <FilePlus2 />} New</Button>}
      </>}
    </div>
  );
}

type Question = { id: string; type: string; label?: string; title?: string };

/** The application form's layout at a glance, with the designer one click away. */
function FormDesign({ space, forms, onFormsChanged }: { space: Space; forms: FormRow[]; onFormsChanged: () => void }) {
  const appForms = forms.filter(f => f.type === 'application');
  const chosen = appForms.find(f => f.id === space.settings.appForm) ?? appForms[0];
  const [qs, setQs] = useState<Question[] | null>(null);
  const loaded = useRef('');
  useEffect(() => {
    if (!chosen || loaded.current === chosen.id) return;
    loaded.current = chosen.id;
    api<{ form: { questions: Question[] } }>(`/api/forms/${chosen.id}`).then(r => setQs(r.form.questions || [])).catch(() => setQs([]));
  }, [chosen?.id]);
  if (!chosen) return <ApplicationTemplate space={space} forms={appForms} manage={space.level === 'manage'} onChanged={onFormsChanged} />;
  const sections = qs?.filter(q => q.type === 'section').length ?? 0;
  const asked = qs?.filter(q => q.type !== 'section' && q.type !== 'text').length ?? 0;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{chosen.title}</p>
        <Button size="sm" onClick={() => navigate(`/forms/${chosen.id}`)}><Pencil /> Open designer</Button>
      </div>
      {!qs ? <Spinner /> : !qs.length ? <p className="text-sm text-muted-foreground">No questions yet</p> : <>
        <p className="text-xs text-muted-foreground tabular-nums">{plural(asked, 'question')}{sections ? ` · ${plural(sections, 'section')}` : ''}</p>
        <ol className="divide-y rounded-lg border text-sm">
          {qs.map((q, i) => (
            <li key={q.id} className={cn('flex items-center gap-3 px-3 py-1.5', q.type === 'section' && 'bg-muted/50 font-medium')}>
              <span className="w-6 shrink-0 text-xs text-muted-foreground tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate">{q.label || q.title || 'Untitled'}</span>
              <span className="shrink-0 text-xs text-muted-foreground capitalize">{q.type.replace(/_/g, ' ')}</span>
            </li>
          ))}
        </ol>
      </>}
    </div>
  );
}

/** The round's mails, in Accubate's order, each with its template. Email leaves only when outgoing email is on. */
function Communications({ stage, manage, set }: { stage: Stage; manage: boolean; set: (b: Partial<StageSettings>) => Promise<void> }) {
  const { mail } = useApp();
  const [editing, setEditing] = useState<MailKind | null>(null);
  const order: MailKind[] = ['promotion', 'rejection', 'withdraw', 'edit_access', 'onboarding', 'submission'];
  const label = (k: MailKind) => ({ promotion: 'Promotional email', rejection: 'Rejection email', withdraw: 'Withdraw email', edit_access: 'Edit application access email', onboarding: 'Onboarding email', submission: 'Submission email' })[k];
  return (
    <div className="flex flex-col gap-3">
      {!mail && <p className="text-xs text-muted-foreground">Outgoing email is switched off: applicants get these as in-app notifications only.</p>}
      <ul className="divide-y rounded-lg border">
        {order.map(k => {
          const m = stage.settings?.mails?.[k];
          return (
            <li key={k} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <Switch aria-label={label(k)} checked={!!m?.on} disabled={!manage || !m?.subject} onCheckedChange={v => set({ mails: { [k]: { ...m!, on: v } } })} />
              <FieldContent className="min-w-0 flex-1 gap-0"><p className="text-sm font-medium">{label(k)}</p>{m?.subject && <p className="truncate text-xs text-muted-foreground">{m.subject}</p>}</FieldContent>
              {manage && <Button variant="ghost" size="sm" onClick={() => setEditing(k)}><Mail /> {m?.subject ? 'Edit template' : 'Write template'}</Button>}
            </li>
          );
        })}
        <li className="flex items-center gap-3 px-3 py-2">
          <Switch aria-label="Onboarding SMS" checked={false} disabled />
          <div className="min-w-0 flex-1"><p className="text-sm font-medium">Onboarding SMS</p><p className="text-xs text-muted-foreground">No SMS provider connected</p></div>
        </li>
      </ul>
      {editing && <RoundMailDialog stage={stage} kind={editing} onClose={() => setEditing(null)}
        onSave={m => set({ mails: { [editing]: m } }).then(() => setEditing(null))} />}
    </div>
  );
}

