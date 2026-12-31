import { useEffect, useMemo, useState } from 'react';
import { Link2, Plus, Settings2 } from 'lucide-react';
import { api, post } from '@/lib/api';
import { fail, isAdmin, ok, useApp, type Stage } from '@/lib/app';
import { num } from '@/lib/format';
import { navigate, setQuery, useLocation } from '@/lib/router';
import { cn } from '@/lib/utils';
import { useLive } from '@/hooks/use-live';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { CampaignTable } from '@/components/app/campaign-table';
import { DialogActions, ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { SpaceView } from '@/components/app/space-view';
import { BlockSkeleton, NotFound } from '@/components/app/states';
import { FormTable, type FormRow } from '@/components/app/form-table';
import { EditRequests, MailLog, MarketingLink, PipelineAnalytics, PipelineMeetings, useCount } from '@/components/app/pipeline';
import { CampaignSettings } from '@/components/app/campaign-settings';
import { EntityIcon } from '@/components/app/entity-icon';
import { CampaignField, PickerTitle, PipelinePicker, ProgramField } from '@/components/app/picker';

export default function Campaigns({ path }: { path: string }) {
  const id = path.match(/^\/campaigns\/([^/]+)/)?.[1];
  return id ? <CampaignPage key={id} id={id} /> : <CampaignList />;
}

function CampaignList() {
  const { boot, me, reload } = useApp();
  const { query } = useLocation();
  useCrumbs([{ label: 'Work' }, { label: 'Campaigns' }]);
  const list = useMemo(() => boot.spaces.filter(s => s.role === 'campaign'), [boot.spaces]);
  return (
    <Page>
      <PageHeader title="Campaigns" actions={isAdmin(me) && <Button onClick={() => setQuery({ new: '1' })}><Plus /> New campaign</Button>} />
      <CampaignTable list={list} />
      {query.get('new') === '1' && <NewCampaign programId={query.get('program')} onClose={() => setQuery({ new: null })} onCreated={async nid => { await reload(); navigate(`/campaigns/${nid}?settings=1`); }} />}
    </Page>
  );
}

/** One campaign: rounds with their counts across the top, then applications, the funnel, and its forms. */
function CampaignPage({ id }: { id: string }) {
  const { boot, me } = useApp();
  const { query } = useLocation();
  const space = boot.spaces.find(s => s.id === id && s.role === 'campaign');
  const program = boot.programs.find(p => p.id === space?.program_id);
  const [stages, setStages] = useState<Stage[] | null>(null);
  const [forms, setForms] = useState<FormRow[] | null>(null);
  const [linking, setLinking] = useState(false);
  const [picking, setPicking] = useState(false);
  const settingsOpen = query.get('settings') === '1';
  const [requests, reloadRequests] = useCount(`/api/spaces/${id}/edit-requests?status=pending`);
  const tab = ['analytics', 'meetings', 'requests', 'mails', 'forms'].find(k => k === query.get('tab')) ?? 'applications', round = query.get('stage');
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

  const openItem = (item: string) => setQuery({ tab: null, item });
  const addForms = admin && <>
    {!appForm && <Button size="sm" onClick={() => createForm('application')}><Plus /> Application form</Button>}
    <Button size="sm" variant="outline" onClick={() => createForm('evaluation')}><Plus /> Evaluation form</Button>
  </>;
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
        tabs={{ value: tab, onChange: v => setQuery({ tab: v === 'applications' ? null : v, item: null, panel: null }),
          items: [['applications', 'Applications'], ['analytics', 'Analytics'], ['meetings', 'Meetings'], ['requests', 'Edit requests', requests], ['mails', 'Mail log'], ['forms', 'Forms', forms?.length]] }}
        actions={<>
          <Button variant="outline" onClick={() => setLinking(true)}><Link2 /> Application link</Button>
          {manage && <Button variant="outline" onClick={() => setQuery({ settings: '1' })}><Settings2 /> Settings</Button>}
        </>} />

      {tab === 'analytics' ? (stages ? <PipelineAnalytics space={space} stages={stages} /> : <BlockSkeleton />)
        : tab === 'meetings' ? <PipelineMeetings space={space} onOpen={openItem} />
        : tab === 'requests' ? <EditRequests space={space} onOpen={openItem} onChanged={reloadRequests} />
        : tab === 'mails' ? <MailLog space={space} />
        : tab === 'forms' ? <FormTable id="campaign-forms" scope="forms" within rows={forms} reload={loadForms} actions={addForms} empty={{ title: 'No forms for this campaign yet', action: addForms }} />
        : <SpaceView space={space} embedded intro={rounds} />}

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
  const [program, setProgram] = useState(programId || (boot.programs.length === 1 ? boot.programs[0]!.id : ''));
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
      <form onSubmit={submit}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="nc-program">Program</FieldLabel>
            <ProgramField id="nc-program" required value={program} onChange={p => setProgram(p ?? '')} />
          </Field>
          <Field>
            <FieldLabel htmlFor="nc-name">Name</FieldLabel>
            <Input id="nc-name" autoFocus required maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Retail Innovation Challenge 2027" />
          </Field>
          <Field>
            <FieldLabel htmlFor="nc-from">Rounds and fields</FieldLabel>
            <CampaignField id="nc-from" value={from === 'standard' ? null : from} none="Standard rounds" title="Copy from a campaign"
              onChange={(c, picked) => { setFrom(c ?? 'standard'); if (picked && !name) setName(picked.replace(/20\d\d/, y => String(+y + 1))); }} />
          </Field>
          <DialogActions>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !name.trim() || !program}>{busy && <Spinner over />} Create campaign</Button>
          </DialogActions>
        </FieldGroup>
      </form>
    </ResponsiveDialog>
  );
}
