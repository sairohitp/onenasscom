import { useEffect, useState } from 'react';
import { Copy, FilePlus2, FileText, Link2, Plus, Search, Trophy } from 'lucide-react';
import { api, patch, post } from '@/lib/api';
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
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Label } from '@/components/ui/label';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CampaignTable } from '@/components/app/campaign-table';
import { FacetFilter, ResetFilters } from '@/components/app/filters';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { SpaceView } from '@/components/app/space-view';
import { StageChart } from '@/components/app/stage-chart';
import { NotFound } from '@/components/app/states';
import { EditRequests, MailLog, MarketingLink, PipelineAnalytics, PipelineMeetings, PipelineSwitcher, RoundSettings, tabLabel, useCount } from '@/components/app/pipeline';

type FormRow = { id: string; title: string; type: string; status: string; space_id: string | null; responses: number };

export default function Campaigns({ path }: { path: string }) {
  const id = path.match(/^\/campaigns\/([^/]+)/)?.[1];
  return id ? <CampaignPage key={id} id={id} /> : <CampaignList />;
}

function CampaignList() {
  const { boot } = useApp();
  const { query } = useLocation();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 150).toLowerCase();
  const prog = query.get('program'), status = query.get('status');
  useCrumbs([{ label: 'Work' }, { label: 'Campaigns' }]);
  const all = boot.spaces.filter(s => s.role === 'campaign');
  const list = all.filter(s => (!prog || s.program_id === prog) && (!status || (status === 'open') === !!s.settings.open) && (!dq || s.name.toLowerCase().includes(dq)));
  return (
    <Page>
      <PageHeader title="Campaigns" description="Challenges, cohorts and calls for applications across programs. Start a new one from its program." />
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
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Trophy /></EmptyMedia><EmptyTitle>No campaigns match</EmptyTitle>
          <EmptyDescription>{all.length ? 'Clear the search or filters.' : 'Open a program and choose New campaign.'}</EmptyDescription></EmptyHeader></Empty>
      ) : <CampaignTable list={list} />}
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
  const [copying, setCopying] = useState(false);
  const [linking, setLinking] = useState(false);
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
  const appForm = forms?.find(f => f.type === 'application');
  const applyLink = appForm ? `${location.origin}/f/${appForm.id}` : `${location.origin}/apply/${space.key}`;
  const toggleOpen = (open: boolean) => patch(`/api/spaces/${id}`, { settings: { open } }).then(reload).then(() => ok(open ? 'Applications open' : 'Applications closed')).catch(fail);
  const createForm = async (type: 'application' | 'evaluation') => {
    try {
      const r = await post<{ id: string }>('/api/forms', { type, space_id: id, program_id: space.program_id, title: `${space.name}: ${type === 'application' ? 'Application' : 'Evaluation'}` });
      navigate(`/forms/${r.id}`);
    } catch (e) { fail(e); }
  };

  const rounds = (
    <ScrollArea className="w-full">
      <div className="flex gap-3 pb-2" role="group" aria-label="Filter by round">
        <RoundCard label="All applications" count={total} active={!round} onClick={() => setQuery({ stage: null })} />
        {stages ? stages.map(s => <RoundCard key={s.id} label={s.name} count={s.count ?? 0} active={round === s.id} onClick={() => setQuery({ stage: round === s.id ? null : s.id })} />)
          : Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[72px] w-40 shrink-0" />)}
      </div>
      <ScrollBar orientation="horizontal" />
    </ScrollArea>
  );

  return (
    <Page>
      <PageHeader title={space.name} description={program ? `${program.short} campaign` : undefined}
        actions={<div className="flex flex-wrap items-center gap-3">
          {manage && <div className="flex items-center gap-2"><Switch id="c-open" checked={!!space.settings.open} onCheckedChange={toggleOpen} /><Label htmlFor="c-open">Accepting applications</Label></div>}
          {!manage && <Badge variant={space.settings.open ? 'secondary' : 'outline'} className="font-normal">{space.settings.open ? 'Open' : 'Closed'}</Badge>}
          <Button variant="outline" onClick={() => setLinking(true)}><Link2 /> Application link</Button>
          {admin && <Button variant="outline" onClick={() => setCopying(true)}><Copy /> Next edition</Button>}
          <PipelineSwitcher current={space} />
        </div>} />

      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'applications' ? null : v, item: null, panel: null })} className="gap-4">
        <ScrollArea className="w-full"><TabsList>
          <TabsTrigger value="applications">Applications</TabsTrigger><TabsTrigger value="analytics">Analytics</TabsTrigger><TabsTrigger value="rounds">Rounds and mails</TabsTrigger>
          <TabsTrigger value="meetings">Meetings</TabsTrigger><TabsTrigger value="requests">{tabLabel('Edit requests', requests)}</TabsTrigger><TabsTrigger value="mails">Mail log</TabsTrigger>
          <TabsTrigger value="forms">Forms{forms?.length ? ` (${forms.length})` : ''}</TabsTrigger>
        </TabsList><ScrollBar orientation="horizontal" /></ScrollArea>
        <TabsContent value="applications" className="min-w-0"><SpaceView space={space} embedded intro={rounds} /></TabsContent>
        <TabsContent value="analytics">
          {!stages ? <Skeleton className="h-56 w-full max-w-5xl" /> : <PipelineAnalytics space={space} stages={stages} />}
          <Card className="mt-4 max-w-5xl">
            <CardHeader><CardTitle>Applications in each round</CardTitle><CardDescription>{plural(total, 'application')} in all, whatever their status. Rounds marked closed hold those who did not go further.</CardDescription></CardHeader>
            <CardContent>{!stages ? <Skeleton className="h-56 w-full" /> : <StageChart stages={stages} label="Applications in each round" />}</CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="rounds">{!stages ? <Skeleton className="h-56 w-full max-w-4xl" /> : <RoundSettings space={space} stages={stages} onSaved={loadStages} />}</TabsContent>
        <TabsContent value="meetings"><PipelineMeetings space={space} onOpen={item => setQuery({ tab: null, item })} /></TabsContent>
        <TabsContent value="requests"><EditRequests space={space} onOpen={item => setQuery({ tab: null, item })} onChanged={reloadRequests} /></TabsContent>
        <TabsContent value="mails" className="min-w-0"><MailLog space={space} /></TabsContent>
        <TabsContent value="forms" className="flex max-w-3xl flex-col gap-4">
          <p className="text-sm text-muted-foreground">An application form adds a record here for each submission. An evaluation form gives the jury its scoring sheet.</p>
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
      {copying && <NextEdition space={space} onClose={() => setCopying(false)} onDone={async nid => { await reload(); navigate(`/campaigns/${nid}`); }} />}
    </Page>
  );
}

function RoundCard({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick}
      className={cn('flex w-40 shrink-0 flex-col items-start gap-1 rounded-lg border bg-card px-4 py-3 text-start outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50',
        active && 'border-foreground/30 bg-muted')}>
      <span className="line-clamp-1 text-xs text-muted-foreground">{label}</span>
      <span className="text-xl font-semibold tabular-nums">{num(count)}</span>
    </button>
  );
}

/** Copies rounds, fields and settings (not applications) into a new campaign, closed until opened. */
function NextEdition({ space, onClose, onDone }: { space: Space; onClose: () => void; onDone: (id: string) => void }) {
  const [name, setName] = useState(space.name.replace(/20\d\d/, y => String(+y + 1)));
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { const r = await post<{ id: string }>(`/api/spaces/${space.id}/duplicate`, { name: name.trim() }); ok('Campaign created with the same rounds and fields'); onDone(r.id); }
    catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => { if (!o) onClose(); }} title="Next edition" description="Rounds, fields and scoring criteria are copied; applications are not. It starts closed." className="sm:max-w-md">
      <form onSubmit={submit} className="space-y-4 pb-4 sm:pb-0">
        <Field><FieldLabel htmlFor="ne-name">Name</FieldLabel><Input id="ne-name" autoFocus required maxLength={80} value={name} onChange={e => setName(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !name.trim()}>{busy && <Spinner />} Create</Button></div>
      </form>
    </ResponsiveDialog>
  );
}
