import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import { Building2, ListPlus, Plus, Trash2, X } from 'lucide-react';
import { api, post } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { useStaff, useTeams } from '@/lib/directory';
import { date, host, num, PARTNER_STATUS, RELATION } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { safeUrl } from '@/lib/sanitize';
import { useMoney } from '@/lib/money';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Clamp, DataTable, useCursor, useUrlSort } from '@/components/app/data-table';
import { EntityLink, StaffPicker } from '@/components/app/fields';
import { FacetFilter, FilterPanel, type FilterGroup, type FilterValues, type Match } from '@/components/app/filters';
import { EngagementsDialog } from '@/components/app/engagements';
import { ListPicker } from '@/components/app/org-intel';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { RecycleBin } from '@/components/app/recycle-bin';

export type OrgRow = {
  id: string; name: string; kind: string; sector: string; sub_sector: string; website: string; city: string; country: string; relation: string; parent_id: string | null;
  parent_name: string | null; team_id: string | null; team_name: string | null; spoc_id: string | null; spoc_name: string | null; updated_at: number; is_startup: number;
  is_corporate: number; partner_status: string; funding_stage: string | null; people_count: number; entity_count: number; engaged_count: number;
};
const TABS = { startups: ['Startups', 'startup'], corporates: ['Corporates', 'corporate'], all: ['All', ''] } as const;
type Tab = keyof typeof TABS;

const useDebounced = (v: string, ms = 250) => { const [d, set] = useState(v); useEffect(() => { const t = setTimeout(() => set(v), ms); return () => clearTimeout(t); }, [v, ms]); return d; };

export default function Organizations() {
  const admin = isAdmin(useApp().me);
  const [bin, setBin] = useState(false);
  const { query } = useLocation();
  const tab = (query.get('tab') as Tab) in TABS ? query.get('tab') as Tab : 'startups';
  const [q, setQ] = useState(query.get('q') ?? '');
  const dq = useDebounced(q);
  const team = query.get('team'), spoc = query.get('spoc'), status = query.get('status'), sector = query.get('sector'), city = query.get('city'), stage = query.get('stage'), country = query.get('country');
  const match: Match = query.get('match') === 'any' ? 'any' : 'all';
  const facets = useFacets(TABS[tab][1]);
  const [sorting, setSorting] = useUrlSort([{ id: 'name', desc: false }]);
  const [engaged, setEngaged] = useState<OrgRow | null>(null);
  const teams = useTeams(), staff = useStaff();
  useCrumbs([{ label: 'Directory' }, { label: 'Organizations', to: '/organizations' }, { label: TABS[tab][0] }]);
  useEffect(() => { setQuery({ q: dq || null }); }, [dq]);

  const params = new URLSearchParams();
  if (TABS[tab][1]) params.set('kind', TABS[tab][1]);
  if (dq) params.set('q', dq);
  if (team) params.set('team', team);
  if (spoc) params.set('spoc', spoc);
  if (sector) params.set('sector', sector);
  if (city) params.set('city', city);
  if (stage) params.set('stage', stage);
  if (country) params.set('country', country);
  if (status && tab === 'corporates') params.set('partner_status', status);
  if (match === 'any') params.set('match', 'any');
  if (sorting[0]?.id === 'updated_at') params.set('sort', 'updated');
  const source = useCursor<OrgRow>(`/api/organizations?${params}`);

  const columns = useMemo<ColumnDef<OrgRow>[]>(() => {
    const name: ColumnDef<OrgRow> = {
      id: 'name', accessorKey: 'name', header: tab === 'corporates' ? 'Corporate' : 'Organization', size: 260, enableHiding: false, meta: { priority: true },
      cell: ({ row: { original: o } }) => (
        <div className="min-w-0">
          <Clamp lines={1}><EntityLink id={o.id} type="organization">{o.name}</EntityLink></Clamp>
          {o.parent_name && <p className="truncate text-xs text-muted-foreground">{RELATION[o.relation] ?? 'Entity'} of {o.parent_name}</p>}
        </div>
      ),
    };
    const cols: ColumnDef<OrgRow>[] = [name];
    if (tab === 'all') cols.push({ id: 'type', header: 'Type', size: 130, enableSorting: false, cell: ({ row: { original: o } }) => <Clamp lines={1}>{[o.is_startup ? 'Startup' : null, o.is_corporate ? 'Corporate' : null].filter(Boolean).join(', ') || cap(o.kind)}</Clamp> });
    if (tab === 'corporates') cols.push({ id: 'partner_status', header: 'Partner status', size: 150, enableSorting: false, meta: { priority: true },
      cell: ({ row: { original: o } }) => o.partner_status ? <Badge variant={o.partner_status === 'current' ? 'secondary' : 'outline'} className="font-normal">{PARTNER_STATUS[o.partner_status]}</Badge> : null });
    cols.push({ id: 'sector', accessorKey: 'sector', header: 'Sector', size: 200, enableSorting: false, cell: ({ getValue }) => <Clamp>{getValue() as string}</Clamp> });
    if (tab === 'startups') cols.push({ id: 'funding_stage', accessorKey: 'funding_stage', header: 'Funding stage', size: 140, enableSorting: false, cell: ({ getValue }) => <Clamp lines={1}>{getValue() as string}</Clamp> });
    cols.push(
      { id: 'city', accessorFn: o => [o.city, o.country && o.country !== 'India' ? o.country : ''].filter(Boolean).join(', '), header: 'Location', size: 140, enableSorting: false, cell: ({ row: { original: o } }) => <Clamp lines={1}>{[o.city, o.country && o.country !== 'India' ? o.country : ''].filter(Boolean).join(', ')}</Clamp> },
      { id: 'team', accessorKey: 'team_name', header: 'Team', size: 140, enableSorting: false, cell: ({ getValue }) => <Clamp lines={1}>{getValue() as string}</Clamp> },
      { id: 'spoc', accessorKey: 'spoc_name', header: 'SPOC', size: 160, enableSorting: false, cell: ({ row: { original: o } }) => o.spoc_id ? <Clamp lines={1}><EntityLink id={o.spoc_id} type="person" className="font-normal">{o.spoc_name}</EntityLink></Clamp> : null },
      { id: 'people', header: 'People', size: 90, enableSorting: false, meta: { align: 'end' },
        cell: ({ row: { original: o } }) => o.people_count ? <a className="hover:underline" href={`/organizations/${o.id}?tab=people`} onClick={e => linkClick(e, `/organizations/${o.id}?tab=people`)}>{num(o.people_count)}</a> : <span className="text-muted-foreground">0</span> },
    );
    if (tab !== 'startups') cols.push({ id: 'entities', header: 'Entities', size: 90, enableSorting: false, meta: { align: 'end' }, cell: ({ row: { original: o } }) => o.entity_count ? num(o.entity_count) : <span className="text-muted-foreground">0</span> });
    cols.push(
      { id: 'engaged', header: tab === 'startups' ? 'Corporates engaged' : 'Startups engaged', size: 150, enableSorting: false, meta: { align: 'end', priority: true, label: 'Engaged' },
        cell: ({ row: { original: o } }) => o.engaged_count ? <Button variant="link" size="sm" className="h-auto p-0 tabular-nums" onClick={() => setEngaged(o)}>{num(o.engaged_count)}</Button> : <span className="text-muted-foreground">0</span> },
      { id: 'website', accessorKey: 'website', header: 'Website', size: 170, enableSorting: false, cell: ({ row: { original: o } }) => { const u = safeUrl(o.website); return u ? <Clamp lines={1}><a href={u} target="_blank" rel="noopener noreferrer" className="hover:underline">{host(o.website)}</a></Clamp> : null; } },
      { id: 'updated_at', accessorKey: 'updated_at', header: 'Updated', size: 120, sortDescFirst: true, cell: ({ getValue }) => <span className="tabular-nums text-muted-foreground">{date(getValue() as number)}</span> },
    );
    return cols;
  }, [tab]);

  // Applied filters as values, chips and panel groups. Several choices in one filter are joined with "|" in the address.
  const split = (v: string | null) => v ? v.split('|').filter(Boolean) : [];
  const values: FilterValues = { team: split(team), spoc: split(spoc), sector: split(sector), city: split(city), country: split(country), stage: split(stage), ...(tab === 'corporates' ? { status: split(status) } : {}) };
  const LABEL: Record<string, string> = { team: 'Team', spoc: 'SPOC', sector: 'Sector', city: 'City', country: 'Country', stage: 'Stage', status: 'Partner status' };
  const nameOf = (k: string, v: string) => k === 'team' ? teams.find(t => t.id === v)?.name ?? 'Team' : k === 'spoc' ? staff.find(s => s.id === v)?.full_name ?? 'SPOC' : k === 'status' ? PARTNER_STATUS[v] ?? v : v;
  const applied = Object.entries(values).flatMap(([k, vs]) => vs.map(v => ({ key: `${k}:${v}`, label: `${LABEL[k]}: ${nameOf(k, v)}`, onRemove: () => setQuery({ [k]: vs.filter(x => x !== v).join('|') || null }) })));
  const clearAll = () => setQuery({ team: null, spoc: null, status: null, sector: null, city: null, stage: null, country: null, match: null });
  const opt = (rows: { value: string; count: number }[] | undefined) => (rows ?? []).map(r => ({ value: r.value, label: r.value, count: r.count }));
  const groups: FilterGroup[] = [
    { title: 'Ownership', filters: [{ key: 'team', label: 'Team', options: teams.map(t => ({ value: t.id, label: t.name, count: facets ? facets.team.find(x => x.value === t.id)?.count ?? 0 : undefined })).sort((a, b) => (b.count ?? 0) - (a.count ?? 0)) }, { key: 'spoc', label: 'SPOC', options: staff.map(s => ({ value: s.id, label: s.full_name })) }] },
    { title: 'Company', filters: [{ key: 'sector', label: 'Sector', options: opt(facets?.sector) }, ...(tab !== 'corporates' ? [{ key: 'stage', label: 'Funding stage', options: opt(facets?.stage) }] : []),
      ...(tab === 'corporates' ? [{ key: 'status', label: 'Partner status', options: (facets?.partner_status ?? []).map(r => ({ value: r.value, label: PARTNER_STATUS[r.value] ?? r.value, count: r.count })) }] : [])] },
    { title: 'Location', filters: [{ key: 'country', label: 'Country', options: opt(facets?.country), regions: true }, { key: 'city', label: 'City', options: opt(facets?.city) }] },
  ];
  const toQuery = (v: FilterValues, m: Match) => ({ team: v.team?.join('|') || null, spoc: v.spoc?.join('|') || null, sector: v.sector?.join('|') || null, city: v.city?.join('|') || null,
    country: v.country?.join('|') || null, stage: v.stage?.join('|') || null, status: v.status?.join('|') || null, match: m === 'any' ? 'any' : null });
  const countFor = async (v: FilterValues, m: Match) => {
    const c = new URLSearchParams({ limit: '1' });
    if (TABS[tab][1]) c.set('kind', TABS[tab][1]);
    if (dq) c.set('q', dq);
    for (const [k, val] of Object.entries(toQuery(v, m))) if (val) c.set(k === 'status' ? 'partner_status' : k, val);
    return (await api<{ total: number }>(`/api/organizations?${c}`)).total;
  };
  return (
    <Page>
      {bin && <RecycleBin source="/api/directory/trash?kind=organization" what="organizations" onClose={() => setBin(false)} onRestored={() => source.reload()} />}
      <PageHeader title="Organizations" description="Startups, corporates and other organisations Nasscom works with. Each appears once; its people and engagements hang off it."
        actions={<div className="flex items-center gap-2">{admin && <Button variant="outline" onClick={() => setBin(true)}><Trash2 /> Recycle bin</Button>}<Button onClick={() => setQuery({ new: '1' })}><Plus /> New organization</Button></div>} />
      <AskBar onApply={p => setQuery({ tab: p.tab === 'startups' ? null : p.tab ?? null, sector: p.sector ?? null, city: p.city ?? null, stage: p.stage ?? null, status: null })} />
      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'startups' ? null : v, status: null })}>
        <TabsList>{(Object.keys(TABS) as Tab[]).map(k => <TabsTrigger key={k} value={k}>{TABS[k][0]}</TabsTrigger>)}</TabsList>
      </Tabs>
      <DataTable id={`orgs-${tab}`} columns={columns} source={source} noun={['organization', 'organizations']} saved
        search={{ value: q, onChange: setQ, placeholder: `Search ${num(source.total)} ${tab === 'all' ? 'organizations' : TABS[tab][0].toLowerCase()} by name, sector or website` }}
        sort={{ value: sorting, onChange: s => setSorting(s.length ? [{ id: s[0].id === 'updated_at' ? 'updated_at' : 'name', desc: s[0].id === 'updated_at' }] : [{ id: 'name', desc: false }]) }}
        filters={<>
          <FacetFilter title="Team" value={team} onChange={v => setQuery({ team: v })} options={teams.map(t => ({ value: t.id, label: t.name, count: t.organizations }))} />
          <FacetFilter title="SPOC" value={spoc} onChange={v => setQuery({ spoc: v })} options={staff.map(s => ({ value: s.id, label: s.full_name }))} />
          <FilterPanel groups={groups} values={values} match={match} noun={['organization', 'organizations']} count={countFor} onApply={(v, m) => setQuery(toQuery(v, m))} />
        </>}
        applied={applied} onClearAll={clearAll} knownParams={['team', 'spoc', 'status', 'sector', 'city', 'country', 'stage', 'match']}
        preview={{ title: o => o.name, href: o => `/organizations/${o.id}`, body: o => <OrgPreview o={o} /> }}
        guide={{ title: 'Working with this list', body: <>Search by name, sector or website. Filters narrows by team, sector, stage or location, and can match all or any of them. Save a filtered list under Saved to find it on Home and be told when new organizations match. The eye icon previews a row without leaving the list.</> }}
        onOpen={o => navigate(`/organizations/${o.id}`)}
        selectable
        bulk={(ids, clear) => <>
          <ListPicker orgIds={ids} onDone={clear} trigger={<Button size="sm" variant="outline"><ListPlus /> Add to list</Button>} />
          <Button size="sm" variant="outline" disabled={ids.length < 2} onClick={() => navigate(`/directory/compare?ids=${ids.slice(0, 10).join(',')}`)}>Compare{ids.length > 10 ? ' first 10' : ''}</Button>
        </>}
        rowMenu={o => <>
          <ContextMenuItem onSelect={() => navigate(`/organizations/${o.id}`)}>Open profile</ContextMenuItem>
          <ContextMenuItem onSelect={() => navigate(`/organizations/${o.id}?tab=people`)}>People</ContextMenuItem>
          <ContextMenuItem disabled={!o.engaged_count} onSelect={() => setEngaged(o)}>Engagements</ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => navigator.clipboard.writeText(`${location.origin}/organizations/${o.id}`).then(() => ok('Link copied'))}>Copy link</ContextMenuItem>
        </>}
        exportName={`organizations-${tab}`}
        exportRow={o => ({ Name: o.name, Type: [o.is_startup ? 'Startup' : '', o.is_corporate ? 'Corporate' : ''].filter(Boolean).join(', ') || o.kind, 'Partner status': PARTNER_STATUS[o.partner_status] ?? '',
          Sector: o.sector, 'Funding stage': o.funding_stage ?? '', City: o.city, Country: o.country, Website: o.website, Team: o.team_name ?? '', SPOC: o.spoc_name ?? '',
          'Group entity': o.parent_name ?? '', People: o.people_count, Engaged: o.engaged_count })}
        empty={{ title: 'No organizations yet', description: 'Add one, or import a list from Excel.', icon: <Building2 /> }}
      />
      {engaged && <EngagementsDialog kind="organization" id={engaged.id} name={engaged.name} onClose={() => setEngaged(null)} />}
      <NewOrganization open={query.get('new') === '1'} defaultKind={tab === 'corporates' ? 'corporate' : 'startup'} onClose={() => setQuery({ new: null })}
        onCreated={id => navigate(`/organizations/${id}`)} teams={teams} staff={staff} />
    </Page>
  );
}
const cap = (s: string) => s ? s[0].toUpperCase() + s.slice(1) : '';

function NewOrganization({ open, defaultKind, onClose, onCreated, teams, staff }: {
  open: boolean; defaultKind: string; onClose: () => void; onCreated: (id: string) => void; teams: { id: string; name: string }[]; staff: { id: string; full_name: string; team_name?: string }[];
}) {
  const [v, setV] = useState({ name: '', kind: defaultKind, website: '', sector: '', city: '', team_id: '', spoc_id: null as string | null });
  const [err, setErr] = useState<{ name?: string; dup?: string }>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setV(x => ({ ...x, kind: defaultKind })); setErr({}); } }, [open, defaultKind]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.name.trim()) return setErr({ name: 'Enter the organization name' });
    setBusy(true);
    try {
      const r = await post('/api/organizations', { ...v, team_id: v.team_id || null });
      ok(`${v.name.trim()} added`); onCreated(r.id);
      setV({ name: '', kind: defaultKind, website: '', sector: '', city: '', team_id: '', spoc_id: null });
    } catch (x: any) {
      if (x.code === 'duplicate') setErr({ dup: x.data?.id });
      else fail(x);
    } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>New organization</DialogTitle>
            <DialogDescription>Add the details you know now; the rest can wait for the profile page.</DialogDescription>
          </DialogHeader>
          <FieldGroup className="py-5">
            <Field data-invalid={!!(err.name || err.dup)}>
              <FieldLabel htmlFor="org-name">Name</FieldLabel>
              <Input id="org-name" autoFocus value={v.name} aria-invalid={!!(err.name || err.dup)} maxLength={300} onChange={e => { setV({ ...v, name: e.target.value }); setErr({}); }} placeholder="Common name, for example Hindustan Unilever" />
              {err.name && <FieldError>{err.name}</FieldError>}
              {err.dup && <FieldError>This organization is already in the directory. <a className="underline" href={`/organizations/${err.dup}`} onClick={e => { linkClick(e, `/organizations/${err.dup}`); onClose(); }}>Open it</a></FieldError>}
              <FieldDescription>Separate legal entities (an Indian entity and its global parent, say) are added separately and linked as a group on the profile.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel>Type</FieldLabel>
              <RadioGroup value={v.kind} onValueChange={kind => setV({ ...v, kind })} className="flex flex-wrap gap-4">
                {[['startup', 'Startup'], ['corporate', 'Corporate'], ['investor', 'Investor'], ['government', 'Government'], ['academia', 'Academia'], ['other', 'Other']].map(([k, l]) => (
                  <label key={k} className="flex items-center gap-2 text-sm"><RadioGroupItem value={k} /> {l}</label>
                ))}
              </RadioGroup>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field><FieldLabel htmlFor="org-web">Website <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Input id="org-web" value={v.website} onChange={e => setV({ ...v, website: e.target.value })} placeholder="example.com" /></Field>
              <Field><FieldLabel htmlFor="org-city">City <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Input id="org-city" value={v.city} onChange={e => setV({ ...v, city: e.target.value })} /></Field>
              <Field>
                <FieldLabel htmlFor="org-team">Team <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel>
                <Select value={v.team_id || '__none'} onValueChange={x => setV({ ...v, team_id: x === '__none' ? '' : x })}>
                  <SelectTrigger id="org-team" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="__none">No team</SelectItem>{teams.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field><FieldLabel htmlFor="org-spoc">SPOC <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><StaffPicker id="org-spoc" value={v.spoc_id} onChange={spoc_id => setV({ ...v, spoc_id })} staff={staff} /></Field>
            </div>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy && <Spinner />}Add organization</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Plain-language refinement: a sentence becomes the list's own filters, shown as chips that can be removed one by one. */
function AskBar({ onApply }: { onApply: (q: Record<string, string>) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ used: string[]; skipped: string[]; report: string | null } | null>(null);
  const go = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const r = await post<{ query: Record<string, string>; used: string[]; skipped: string[]; report: string | null }>('/api/assistant/refine', { list: 'organizations', text });
      if (Object.keys(r.query).length) onApply(r.query);
      setNote({ used: r.used, skipped: r.skipped, report: r.report });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-1">
      <form onSubmit={e => { e.preventDefault(); go(); }} className="flex gap-2" aria-label="Describe what to show">
        <Input value={text} onChange={e => setText(e.target.value)} placeholder="Describe what to show, for example: fintech startups in Bengaluru at seed stage" maxLength={300} aria-label="Describe what to show" />
        <Button type="submit" variant="outline" disabled={busy || !text.trim()}>Show</Button>
      </form>
      {note && <p className="text-xs text-muted-foreground" aria-live="polite">
        {note.used.length ? `Applied ${note.used.join(', ')}.` : 'No filter matched those words; the list is unchanged.'}
        {note.skipped.length > 0 && ` Not applied here: ${note.skipped.join(', ')}.`}
        {note.report && <> <a href={note.report} onClick={e => linkClick(e, note.report!)} className="underline">Open as a report</a> for the full question.</>}
      </p>}
    </div>
  );
}

type Facet = { value: string; count: number };
type Facets = { team: Facet[]; sector: Facet[]; city: Facet[]; country: Facet[]; stage: Facet[]; partner_status: Facet[] };
/** Filter options with counts for one tab, loaded once per tab. */
function useFacets(kind: string) {
  const [f, setF] = useState<Facets | null>(null);
  useEffect(() => { setF(null); api<Facets>(`/api/organizations/facets?kind=${kind}`).then(setF).catch(() => setF(null)); }, [kind]);
  return f;
}

/** What the preview panel shows without leaving the list. */
function OrgPreview({ o }: { o: OrgRow }) {
  const rows: [string, React.ReactNode][] = [
    ['Type', [o.is_startup ? 'Startup' : '', o.is_corporate ? 'Corporate' : ''].filter(Boolean).join(', ') || cap(o.kind)],
    ['Sector', [o.sector, o.sub_sector].filter(Boolean).join(', ')],
    ['Funding stage', o.funding_stage], ['Partner status', PARTNER_STATUS[o.partner_status]],
    ['Location', [o.city, o.country].filter(Boolean).join(', ')], ['Group entity', o.parent_name],
    ['Team', o.team_name], ['SPOC', o.spoc_name],
    ['Website', safeUrl(o.website) ? <a href={safeUrl(o.website)!} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">{host(o.website)}</a> : null],
    ['People', num(o.people_count)], ['Engaged', num(o.engaged_count)], ['Updated', date(o.updated_at)],
  ];
  return <div className="flex flex-col gap-4">
    <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">{rows.filter(([, v]) => v != null && v !== '').map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}</dl>
    <PreviewMetrics id={o.id} />
  </div>;
}

/** Key metrics of the profile in the list overlay, so the overlay carries the same figures as the page. */
function PreviewMetrics({ id }: { id: string }) {
  const [s, setS] = useState<{ key_metrics: { key: string; label: string; value: number | null; currency?: string; text?: string | null; money?: boolean; ratio?: boolean; estimated?: boolean }[]; standing: { score: number; size: number; ranks: { overall: number } } | null } | null>(null);
  const { fmt } = useMoney();
  useEffect(() => { setS(null); api<NonNullable<typeof s>>(`/api/organizations/${id}/profile`).then(setS).catch(() => setS(null)); }, [id]);
  if (!s) return null;
  const rows = s.key_metrics.filter(m => m.value != null || m.text);
  if (!rows.length && !s.standing) return null;
  return <div className="flex flex-col gap-2 border-t pt-3">
    <h3 className="text-sm font-medium">Key metrics</h3>
    {s.standing && <p className="text-sm">Score {s.standing.score}, {s.standing.ranks.overall} of {s.standing.size} among competitors</p>}
    <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">{rows.map(m => <div key={m.key} className="contents"><dt className="text-muted-foreground">{m.label}</dt><dd className="tabular-nums">{m.value == null ? m.text : m.money ? fmt(m.value, m.currency ?? 'INR').text : m.ratio ? `${m.value.toFixed(1)}x` : num(m.value)}{m.value != null && m.text ? ` (${m.text})` : ''}{m.estimated ? ' est.' : ''}</dd></div>)}</dl>
  </div>;
}
