import { useEffect, useState } from 'react';
import { FilePlus2, FileText, Link2, Plus, Search, Settings2 } from 'lucide-react';
import { api, post } from '@/lib/api';
import { fail, isAdmin, ok, useApp, type Space, type Stage } from '@/lib/app';
import { num, plural } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { cn } from '@/lib/utils';
import { useDebounced } from '@/hooks/use-debounced';
import { useLive } from '@/hooks/use-live';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CampaignTable } from '@/components/app/campaign-table';
import { FacetFilter, ResetFilters } from '@/components/app/filters';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { SpaceView } from '@/components/app/space-view';
import { StageChart } from '@/components/app/stage-chart';
import { NotFound } from '@/components/app/states';
import { EditRequests, MailLog, MarketingLink, PipelineAnalytics, PipelineMeetings, tabLabel, useCount } from '@/components/app/pipeline';
import { CampaignSettings } from '@/components/app/campaign-settings';
import { EntityIcon } from '@/components/app/entity-icon';
import { PickerTitle, PipelinePicker } from '@/components/app/picker';

type FormRow = { id: string; title: string; type: string; status: string; space_id: string | null; responses: number };

export default function Campaigns({ path }: { path: string }) {
  const id = path.match(/^\/campaigns\/([^/]+)/)?.[1];
  return id ? <CampaignPage key={id} id={id} /> : <CampaignList />;
}

function CampaignList() {
  const { boot, me, reload } = useApp();
  const { query } = useLocation();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const dq = useDebounced(q, 150).toLowerCase();
  const prog = query.get('program'), status = query.get('status');
  useCrumbs([{ label: 'Work' }, { label: 'Campaigns' }]);
  const all = boot.spaces.filter(s => s.role === 'campaign');
  const list = all.filter(s => (!prog || s.program_id === prog) && (!status || (status === 'open') === !!s.settings.open) && (!dq || s.name.toLowerCase().includes(dq)));
  return (
    <Page>
      <PageHeader title="Campaigns" actions={isAdmin(me) && <Button size="sm" onClick={() => setAdding(true)}><Plus /> New campaign</Button>} />
      <div className="flex flex-wrap items-center gap-2">
        <InputGroup className="h-8 w-full sm:w-72">
          <InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${plural(all.length, 'campaign')}`} aria-label="Search campaigns" />
        </InputGroup>
        <FacetFilter title="Program" value={prog} onChange={v => setQuery({ program: v })}
          options={boot.programs.map(p => ({ value: p.id, label: p.short, count: all.filter(s => s.program_id === p.id).length }))} />
        <FacetFilter title="Applications" value={status} onChange={v => setQuery({ status: v })}
          options={[{ value: 'open', label: 'Open', count: all.filter(s => s.settings.open).length }, { value: 'closed', label: 'Closed', count: all.filter(s => !s.settings.open).length }]} />
        <ResetFilters show={!!(prog || status)} onClick={() => setQuery({ program: null, status: null })} />
      </div>
      {!list.length ? (
        <Empty className="border"><EmptyHeader><EmptyTitle>{all.length ? 'No campaigns match' : 'No campaigns'}</EmptyTitle></EmptyHeader></Empty>
      ) : <CampaignTable list={list} />}
      {adding && <NewCampaign programId={prog} onClose={() => setAdding(false)} onCreated={async nid => { await reload(); navigate(`/campaigns/${nid}?settings=1`); }} />}
    </Page>
  );
}

/** One campaign: rounds with their counts across the top, then applications, the funnel, and its forms. */
function CampaignPage({ id }: { id: string }) {
  const { boot, me, reload } = useApp();
  const { query } = useLocation();
  const space = boot.spaces.find(s => s.id === id && s.role === 'campaign');
  const program = boot.programs.find(p => p.id === space?.program_id);
  const [stages, setStages] = useState<Stage[] | null>(null);
  const [forms, setForms] = useState<FormRow[] | null>(null);
  const [linking, setLinking] = useState(false);
  const [picking, setPicking] = useState(false);
  const settingsOpen = query.get('settings') === '1';
  const [requests, reloadRequests] = useCount(`/api/spaces/${id}/edit-requests?status=pending`);
  const tab = query.get('tab') ?? 'applications', round = query.get('stage');
  const loadStages = () => api<{ stages: Stage[] }>(`/api/spaces/${id}/meta`).then(m => setStages(m.stages)).catch(fail);
  const loadForms = () => api<{ forms: FormRow[] }>('/api/forms').then(r => setForms(r.forms.filter(f => f.space_id === id))).catch(fail);
  useEffect(() => { loadStages(); loadForms(); }, [id]);
  useLive(space ? id : null, m => { if (m.t !== 'item' || !m.id) loadStages(); else reloadRequests(); });
  useCrumbs(space ? [{ label: 'Campaigns', to: '/campaigns' }, ...(program ? [{ label: program.short, to: `/programs/${program.id}?tab=campaigns` }] : []), { label: space.name }] : [{ label: 'Not found' }]);
  if (!space) return <NotFound what="campaign" />;

  const manage = space.level === 'manage', admin = isAdmin(me);
  const total = stages?.reduce((a, s) => a + (s.count ?? 0), 0) ?? 0;
  const appForm = forms?.find(f => f.type === 'application' && f.id === space.settings.appForm) ?? forms?.find(f => f.type === 'application');
  const applyLink = appForm ? `${location.origin}/f/${appForm.id}` : `${location.origin}/apply/${space.key}`;
  const createForm = async (type: 'application' | 'evaluation') => {
    try {
      const r = await post<{ id: string }>('/api/forms', { type, space_id: id, program_id: space.program_id, title: `${space.name}: ${type === 'application' ? 'Application' : 'Evaluation'}` });
      navigate(`/forms/${r.id}`);
    } catch (e) { fail(e); }
  };

  const rounds = (
    <ScrollArea className="w-full">
      <div className="flex gap-2 pb-1.5" role="group" aria-label="Filter by round">
        <RoundCard label="All applications" count={total} active={!round} onClick={() => setQuery({ stage: null })} />
        {stages ? stages.map(s => <RoundCard key={s.id} label={s.name} count={s.count ?? 0} active={round === s.id} onClick={() => setQuery({ stage: round === s.id ? null : s.id })} />)
          : Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[72px] w-40 shrink-0" />)}
      </div>
      <ScrollBar orientation="horizontal" />
    </ScrollArea>
  );

  return (
    <Page>
      <PageHeader
        title={<span className="flex min-w-0 items-center gap-2">
          <EntityIcon name={space.settings.icon} className="size-4 shrink-0" />
          <PickerTitle label="Change campaign" onClick={() => setPicking(true)}>{space.name}</PickerTitle>
          <Badge variant={space.settings.open ? 'secondary' : 'outline'} className="font-normal">{space.settings.open ? 'Accepting applications' : 'Closed'}</Badge>
        </span>}
        actions={<div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setLinking(true)}><Link2 /> Application link</Button>
          {manage && <Button variant="outline" size="sm" onClick={() => setQuery({ settings: '1' })}><Settings2 /> Settings</Button>}
        </div>} />

      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'applications' ? null : v, item: null, panel: null })} className="gap-3">
        <div className="overflow-x-auto overflow-y-hidden"><TabsList className="w-max">
          <TabsTrigger value="applications">Applications</TabsTrigger><TabsTrigger value="analytics">Analytics</TabsTrigger>
          <TabsTrigger value="meetings">Meetings</TabsTrigger><TabsTrigger value="requests">{tabLabel('Edit requests', requests)}</TabsTrigger><TabsTrigger value="mails">Mail log</TabsTrigger>
          <TabsTrigger value="forms">Forms{forms?.length ? ` (${forms.length})` : ''}</TabsTrigger>
        </TabsList></div>
        <TabsContent value="applications" className="min-w-0"><SpaceView space={space} embedded intro={rounds} /></TabsContent>
        <TabsContent value="analytics">
          {!stages ? <Skeleton className="h-56 w-full max-w-5xl" /> : <PipelineAnalytics space={space} stages={stages} />}
          <Card className="mt-4 max-w-5xl">
            <CardHeader><CardTitle>Applications in each round</CardTitle><CardDescription>{plural(total, 'application')}</CardDescription></CardHeader>
            <CardContent>{!stages ? <Skeleton className="h-56 w-full" /> : <StageChart stages={stages} label="Applications in each round" />}</CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="meetings"><PipelineMeetings space={space} onOpen={item => setQuery({ tab: null, item })} /></TabsContent>
        <TabsContent value="requests"><EditRequests space={space} onOpen={item => setQuery({ tab: null, item })} onChanged={reloadRequests} /></TabsContent>
        <TabsContent value="mails" className="min-w-0"><MailLog space={space} /></TabsContent>
        <TabsContent value="forms" className="flex max-w-3xl flex-col gap-4">
          {!forms ? <Skeleton className="h-24 w-full" /> : !forms.length ? (
            <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><FileText /></EmptyMedia><EmptyTitle>No forms for this campaign</EmptyTitle><EmptyDescription>Create the application form first; applicants use it from the application link.</EmptyDescription></EmptyHeader>
              {admin && <EmptyContent><div className="flex gap-2"><Button onClick={() => createForm('application')}><FilePlus2 /> Application form</Button><Button variant="outline" onClick={() => createForm('evaluation')}>Evaluation form</Button></div></EmptyContent>}</Empty>
          ) : <>
            <ItemGroup className="gap-2">{forms.map(f => (
              <Item key={f.id} variant="outline" asChild><a href={`/forms/${f.id}`} onClick={e => linkClick(e, `/forms/${f.id}`)}>
                <ItemMedia variant="icon"><FileText /></ItemMedia>
                <ItemContent><ItemTitle>{f.title}</ItemTitle><ItemDescription className="capitalize">{f.type} form, {f.status}</ItemDescription></ItemContent>
                <ItemActions><span className="text-sm tabular-nums text-muted-foreground">{plural(f.responses, 'response')}</span></ItemActions>
              </a></Item>
            ))}</ItemGroup>
            {admin && <div className="flex gap-2">
              {!appForm && <Button variant="outline" onClick={() => createForm('application')}><Plus /> Application form</Button>}
              <Button variant="outline" onClick={() => createForm('evaluation')}><Plus /> Evaluation form</Button>
            </div>}
          </>}
        </TabsContent>
      </Tabs>

      {linking && <MarketingLink base={applyLink} onClose={() => setLinking(false)} />}
      <PipelinePicker open={picking} onOpenChange={setPicking} currentId={space.id} />
      {settingsOpen && manage && stages && forms && <CampaignSettings space={space} stages={stages} forms={forms} applyLink={applyLink}
        onClose={() => setQuery({ settings: null })} onStagesSaved={loadStages} onFormsChanged={loadForms}
        onAdvanced={() => setQuery({ settings: null, tab: null, panel: 'settings' })} />}
    </Page>
  );
}

function RoundCard({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick}
      className={cn('flex w-36 shrink-0 flex-col items-start gap-0.5 rounded-lg border bg-card px-3 py-2 text-start outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50',
        active && 'border-foreground/30 bg-muted')}>
      <span className="line-clamp-1 text-xs text-muted-foreground">{label}</span>
      <span className="text-base font-semibold tabular-nums">{num(count)}</span>
    </button>
  );
}

/**
 * New campaign: choose the program, name it, and start from the standard rounds or from an earlier campaign's rounds,
 * fields, scoring and mails (applications are never copied). It starts closed; its settings open next.
 */
export function NewCampaign({ programId, onClose, onCreated }: { programId?: string | null; onClose: () => void; onCreated: (id: string) => void }) {
  const { boot } = useApp();
  const campaigns = boot.spaces.filter(s => s.role === 'campaign');
  const [program, setProgram] = useState(programId || boot.programs[0]?.id || '');
  const [name, setName] = useState('');
  const [from, setFrom] = useState('standard');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      const r = from === 'standard'
        ? await post<{ id: string }>(`/api/programs/${program}/spaces`, { name: name.trim(), role: 'campaign' })
        : await post<{ id: string }>(`/api/spaces/${from}/duplicate`, { name: name.trim(), program_id: program });
      ok('Campaign created'); onCreated(r.id);
    } catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => { if (!o) onClose(); }} title="New campaign" className="sm:max-w-lg">
      <form onSubmit={submit} className="pb-4 sm:pb-0">
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="nc-program">Program</FieldLabel>
            <Select value={program} onValueChange={setProgram} required>
              <SelectTrigger id="nc-program" className="w-full"><SelectValue placeholder="Choose a program" /></SelectTrigger>
              <SelectContent>{boot.programs.map(p => <SelectItem key={p.id} value={p.id}>{p.short} · {p.name}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="nc-name">Name</FieldLabel>
            <Input id="nc-name" autoFocus required maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Retail Innovation Challenge 2027" />
          </Field>
          <Field>
            <FieldLabel htmlFor="nc-from">Rounds and fields</FieldLabel>
            <Select value={from} onValueChange={v => { setFrom(v); const c = campaigns.find(x => x.id === v); if (c && !name) setName(c.name.replace(/20\d\d/, y => String(+y + 1))); }}>
              <SelectTrigger id="nc-from" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="standard">Standard rounds</SelectItem>
                {campaigns.length > 0 && <SelectGroup><SelectLabel>Copy from a campaign</SelectLabel>{campaigns.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectGroup>}
              </SelectContent>
            </Select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !name.trim() || !program}>{busy && <Spinner />} Create</Button>
          </div>
        </FieldGroup>
      </form>
    </ResponsiveDialog>
  );
}
