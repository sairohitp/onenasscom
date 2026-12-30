import { useEffect, useRef, useState } from 'react';
import { Building2, ExternalLink, Merge, MoreHorizontal, Plus, Trash2, UserRound } from 'lucide-react';
import { api, del, post, put } from '@/lib/api';
import { fail, isAdmin, ok, recordPath, useApp } from '@/lib/app';
import { useStaff, useTeams } from '@/lib/directory';
import { date, host, initials, num, PARTNER_STATUS, RELATION } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { safeUrl } from '@/lib/sanitize';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { restoreRecord } from '@/components/app/recycle-bin';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemSeparator, ItemTitle } from '@/components/ui/item';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Clamp } from '@/components/app/data-table';
import { DirectoryPicker, EntityLink, MultiChoice, StaffPicker } from '@/components/app/fields';
import { EngagementsDialog } from '@/components/app/engagements';
import { NotesPanel, ProfileActions, ProfileSheet, RelationshipCard, useIntel, ViewedBy } from '@/components/app/org-intel';
import { LandscapeTab, MetricsTab, PrintSummary, ProfileActivity, ProfileNavigator, ReportsTab, ScoreRing, ShareTab, useProfile } from '@/components/app/org-profile';
import { Activity, Prop, useRecord, type HistoryRow } from '@/components/app/profile';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, NotFound, useConfirm } from '@/components/app/states';
import { PersonForm } from './people';

type Detail = {
  organization: any; startup: any | null; corporate: any | null; entities: { id: string; name: string; relation: string; kind: string }[];
  people: { id: string; full_name: string; designation: string; email: string; phone: string; is_signatory: number; is_speaker: number; team_name: string; spoc_name: string }[];
  records: { id: string; title: string; space_id: string; space_name: string; role: string; stage_name: string; via: string; date: string | null; updated_at: number; parties: { id: string; name: string; type: 'organization' | 'person' }[] }[];
  history: HistoryRow[];
};
const NONE = '__none';
const LABELS: Record<string, string> = { 'funding round': 'funding round', 'pipeline stage': 'pipeline stage', membership: 'membership', name: 'name', legal_name: 'legal name', team_id: 'team', spoc_id: 'SPOC', parent_id: 'group entity', partner_status: 'partner status' };

export default function Organization({ id }: { id: string }) {
  const { me, boot } = useApp();
  const { query } = useLocation();
  const { d, err, load, save } = useRecord<Detail>(`/api/organizations/${id}`, x => x.organization.updated_at);
  const teams = useTeams(), staff = useStaff();
  const { intel, reload: reloadIntel } = useIntel(id);
  const { s, reload: reloadProfile, version } = useProfile(id);
  const [engaged, setEngaged] = useState(false);
  const [merging, setMerging] = useState(false);
  const [addPerson, setAddPerson] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const [compact, setCompact] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const o = d?.organization;
  useCrumbs([{ label: 'Directory' }, { label: 'Organizations', to: '/organizations' }, { label: o?.name ?? 'Organization' }]);
  useEffect(() => {
    const el = sentinel.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => setCompact(!e.isIntersecting), { rootMargin: '-56px 0px 0px 0px' });
    io.observe(el); return () => io.disconnect();
  }, [!!o]);

  if (err) return err.includes('not found') ? <NotFound what="organization" /> : <Page><LoadError message={err} retry={load} /></Page>;
  if (!d || !o) return <Page><Skeleton className="h-7 w-72" /><Skeleton className="h-4 w-96" /><Skeleton className="h-64 w-full" /></Page>;

  const raw = query.get('tab') || 'profile';
  const tab = raw === 'overview' || raw === 'people' || raw === 'group' ? (raw === 'group' ? 'details' : 'profile') : raw === 'notes' ? 'mine' : raw;
  const set = (k: string) => (v: string) => save({ [k]: v });
  const setStartup = (k: string) => (v: unknown) => save({ startup: { [k]: v } });
  const setCorp = (k: string) => (v: unknown) => save({ corporate: { [k]: v } });
  const web = safeUrl(o.website);
  const reloadAll = () => { reloadProfile(); load(); reloadIntel(); };
  const ctx = { id, name: o.name, s: s!, version, reloadAll, onAddPerson: () => setAddPerson(true) };
  const remove = async () => {
    if (!await confirm({ title: `Delete ${o.name}?`, description: `It goes to the recycle bin with its links from ${num(d.records.length)} records, where an admin can restore it for 30 days; its people stay in the directory meanwhile. Merge it into another record instead if it is a duplicate.`, action: 'Delete organization', destructive: true })) return;
    try { await del(`/api/organizations/${id}`); navigate('/organizations'); ok(`${o.name} deleted`, () => restoreRecord(id).then(() => { ok(`${o.name} restored`); navigate(`/organizations/${id}`); }).catch(fail)); } catch (e) { fail(e); }
  };
  const stage = d.startup?.funding_stage || s?.key_metrics.find(m => m.key === 'latest_round')?.text?.split(',')[0];
  const tags = [d.startup?.founded_year ? `Founded ${d.startup.founded_year}` : null, [o.city, o.country].filter(Boolean).join(', ') || null, stage || null, s?.facts?.status && s.facts.status !== 'active' ? STATUS_LABEL[s.facts.status] : null].filter(Boolean) as string[];
  const actions = <>
    <ProfileActions id={id} name={o.name} intel={intel} reload={reloadIntel} onPrint={() => window.print()} context={{ sector: o.sector, city: o.city, country: o.country, people: d.people }} />
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="outline" size="icon-sm" aria-label="More actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {web && <DropdownMenuItem asChild><a href={web} target="_blank" rel="noopener noreferrer"><ExternalLink /> Open {host(o.website)}</a></DropdownMenuItem>}
        <DropdownMenuItem onSelect={() => setAddPerson(true)}><Plus /> Add person</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigator.clipboard.writeText(location.href.split('?')[0]).then(() => ok('Link copied'))}>Copy link</DropdownMenuItem>
        {isAdmin(me) && <><DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setMerging(true)}><Merge /> Merge a duplicate into this</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={remove}><Trash2 /> Delete</DropdownMenuItem></>}
      </DropdownMenuContent>
    </DropdownMenu>
  </>;

  return (
    <Page>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Avatar className="size-12 rounded-lg"><AvatarFallback className="rounded-lg">{initials(o.name)}</AvatarFallback></Avatar>
          <div className="min-w-0 space-y-1">
            <h1 className="flex flex-wrap items-center gap-2 text-xl leading-7 font-semibold tracking-tight">{o.name}{!!o.is_startup && <Badge variant="outline" className="font-normal">Startup</Badge>}{!!o.is_corporate && <Badge variant="outline" className="font-normal">Corporate</Badge>}{o.partner_status && <Badge variant="secondary" className="font-normal">{PARTNER_STATUS[o.partner_status]}</Badge>}</h1>
            {tags.length > 0 && <p className="text-sm text-muted-foreground">{tags.join(' | ')}</p>}
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {o.team_name && <span>Team <span className="text-foreground">{o.team_name}</span></span>}
              {o.spoc_id && <span>SPOC <EntityLink id={o.spoc_id} type="person" className="font-normal text-foreground">{o.spoc_name}</EntityLink></span>}
              {o.parent_id && <span>{RELATION[o.relation] ?? 'Entity'} of <EntityLink id={o.parent_id} type="organization" className="font-normal text-foreground">{o.parent_name}</EntityLink></span>}
              <span><Button variant="link" className="h-auto p-0 font-normal tabular-nums" disabled={!o.engaged_count} onClick={() => setEngaged(true)}>{num(o.engaged_count)} {o.is_corporate ? 'startups' : 'organizations'} engaged</Button></span>
              {intel && intel.visits.length > 0 && <span>Viewed by {intel.visits.slice(0, 3).map(v => v.name.split(' ')[0]).join(', ')}{intel.visits.length > 3 ? ` and ${intel.visits.length - 3} more` : ''}</span>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">{s && <ScoreRing standing={s.standing} />}{actions}</div>
      </div>
      <div ref={sentinel} aria-hidden />
      {compact && <div className="sticky top-14 z-10 -mx-4 -mt-6 flex items-center justify-between gap-2 border-b bg-background/95 px-4 py-2 backdrop-blur md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
        <span className="flex min-w-0 items-center gap-2"><span className="truncate font-semibold">{o.name}</span>{tags[0] && <span className="hidden truncate text-sm text-muted-foreground md:inline">{tags.join(' | ')}</span>}</span>
        <span className="flex shrink-0 items-center gap-2">{s && <ScoreRing standing={s.standing} size={32} />}<span className="hidden gap-2 md:flex">{actions}</span></span>
      </div>}

      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'profile' ? null : v })}>
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="landscape">Competitive landscape</TabsTrigger>
          <TabsTrigger value="share">Market share and retention</TabsTrigger>
          <TabsTrigger value="reports">All reports</TabsTrigger>
          <TabsTrigger value="metrics">Metrics</TabsTrigger>
          <TabsTrigger value="records">Records <span className="text-muted-foreground tabular-nums">{num(d.records.length)}</span></TabsTrigger>
          <TabsTrigger value="mine">My activity</TabsTrigger>
          <TabsTrigger value="details">Edit details</TabsTrigger>
          <TabsTrigger value="activity">Change log</TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="mt-4">{s ? <ProfileNavigator {...ctx} /> : <Skeleton className="h-96 w-full" />}</TabsContent>
        <TabsContent value="landscape" className="mt-4">{s && tab === 'landscape' && <LandscapeTab {...ctx} />}</TabsContent>
        <TabsContent value="share" className="mt-4">{s && tab === 'share' && <ShareTab {...ctx} />}</TabsContent>
        <TabsContent value="reports" className="mt-4">{s && tab === 'reports' && <ReportsTab {...ctx} />}</TabsContent>
        <TabsContent value="metrics" className="mt-4">{s && tab === 'metrics' && <MetricsTab {...ctx} />}</TabsContent>

        <TabsContent value="details" className="mt-4 grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-6">
            <Card>
              <CardHeader><CardTitle className="text-lg">Details</CardTitle><CardDescription>Changes save when you leave a field.</CardDescription></CardHeader>
              <CardContent>
                <FieldGroup className="grid gap-4 sm:grid-cols-2">
                  <Prop label="Name" value={o.name} onSave={set('name')} />
                  <Prop label="Legal name" value={o.legal_name} onSave={set('legal_name')} />
                  <Prop label="Sector" value={o.sector} onSave={set('sector')} />
                  <Prop label="Sub-sector" value={o.sub_sector} onSave={set('sub_sector')} />
                  <Prop label="Website" value={o.website} onSave={set('website')} type="url" />
                  <Prop label="LinkedIn" value={o.linkedin} onSave={set('linkedin')} type="url" />
                  <Prop label="City" value={o.city} onSave={set('city')} />
                  <Prop label="Country" value={o.country} onSave={set('country')} />
                  <Prop label="Team">
                    <Select value={o.team_id || NONE} onValueChange={v => save({ team_id: v === NONE ? null : v })}>
                      <SelectTrigger id="p-team" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value={NONE}>No team</SelectItem>{teams.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
                    </Select>
                  </Prop>
                  <Prop label="SPOC"><StaffPicker id="p-spoc" value={o.spoc_id} onChange={v => save({ spoc_id: v })} staff={staff} /></Prop>
                  <Prop label="Tags" long><MultiChoice id="p-tags" value={o.tags || []} choices={[]} onChange={v => save({ tags: v })} placeholder="Type a tag and press Enter" /></Prop>
                  <Prop label="About" value={o.description} onSave={set('description')} long />
                </FieldGroup>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Startup profile</CardTitle>
                <CardDescription>{d.startup ? 'Funding and product details. Rounds, valuations and statements are kept in their profile sections.' : 'Turn on if this organisation is a startup.'}</CardDescription>
                <CardAction><Switch aria-label="Startup profile" checked={!!d.startup} onCheckedChange={v => save({ startup: v ? {} : false }, v ? 'Startup profile added' : 'Startup profile removed')} /></CardAction>
              </CardHeader>
              {d.startup && <CardContent>
                <FieldGroup className="grid gap-4 sm:grid-cols-2">
                  <Prop label="Founded" value={d.startup.founded_year} onSave={setStartup('founded_year')} type="number" />
                  <Prop label="Business model" value={d.startup.business_model} onSave={setStartup('business_model')} placeholder="B2B, B2C, B2B2C" />
                  <Prop label="Funding stage" value={d.startup.funding_stage} onSave={setStartup('funding_stage')} />
                  <Prop label="Total funding (as reported)" value={d.startup.total_funding} onSave={setStartup('total_funding')} />
                  <Prop label="Last round" value={d.startup.last_round} onSave={setStartup('last_round')} />
                  <Prop label="Last round date" value={d.startup.last_round_date} onSave={setStartup('last_round_date')} type="date" />
                  <Prop label="Employees (as reported)" value={d.startup.employees} onSave={setStartup('employees')} />
                  <Prop label="Annual revenue (as reported)" value={d.startup.annual_revenue} onSave={setStartup('annual_revenue')} />
                  <Prop label="Investors" value={d.startup.investors} onSave={setStartup('investors')} long />
                  <Prop label="Technology" long><MultiChoice id="p-tech" value={d.startup.technology || []} choices={TECH} onChange={setStartup('technology')} /></Prop>
                  <Field orientation="horizontal" className="sm:col-span-2"><Switch id="p-dpiit" checked={!!d.startup.dpiit} onCheckedChange={setStartup('dpiit')} /><FieldLabel htmlFor="p-dpiit" className="font-normal">DPIIT recognised</FieldLabel></Field>
                  <PublicListing orgId={id} name={o.name} />
                </FieldGroup>
              </CardContent>}
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Corporate profile</CardTitle>
                <CardDescription>{d.corporate ? 'Partnership with Nasscom and where the company sits.' : 'Turn on if this organisation is a corporate.'}</CardDescription>
                <CardAction><Switch aria-label="Corporate profile" checked={!!d.corporate} onCheckedChange={v => save({ corporate: v ? {} : false }, v ? 'Corporate profile added' : 'Corporate profile removed')} /></CardAction>
              </CardHeader>
              {d.corporate && <CardContent>
                <FieldGroup className="grid gap-4 sm:grid-cols-2">
                  <Prop label="Partner status">
                    <Select value={d.corporate.partner_status || NONE} onValueChange={v => setCorp('partner_status')(v === NONE ? '' : v)}>
                      <SelectTrigger id="p-partner-status" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value={NONE}>Not a partner</SelectItem>{Object.entries(PARTNER_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
                    </Select>
                  </Prop>
                  <Prop label="Partnership term" value={d.corporate.partnership_term} onSave={setCorp('partnership_term')} placeholder="Apr 2025 to Mar 2026" />
                  <Prop label="Global headquarters" value={d.corporate.global_hq} onSave={setCorp('global_hq')} />
                  <Prop label="India headquarters" value={d.corporate.india_hq} onSave={setCorp('india_hq')} />
                  <Prop label="Focus areas" value={d.corporate.focus} onSave={setCorp('focus')} long />
                </FieldGroup>
              </CardContent>}
            </Card>
            <GroupTab d={d} save={save} />
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            {intel && <RelationshipCard intel={intel} />}
            <Card>
              <CardHeader><CardTitle className="text-lg">Background</CardTitle><CardDescription>Standing context on the record, visible to Nasscom staff. Dated notes go under My activity.</CardDescription></CardHeader>
              <CardContent><Prop label="Notes" value={o.notes} onSave={set('notes')} long /></CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="records" className="mt-4">
          {!d.records.length ? <p className="text-sm text-muted-foreground">No records point at {o.name} yet.</p> : (
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader className="bg-muted"><TableRow><TableHead className="w-[40%]">Record</TableHead><TableHead>Where</TableHead><TableHead>With</TableHead><TableHead>Stage</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
                <TableBody>
                  {d.records.map(r => (
                    <TableRow key={r.id} className="cursor-pointer" onClick={() => navigate(recordPath(r, boot.spaces))}>
                      <TableCell className="whitespace-normal"><Clamp><a href={recordPath(r, boot.spaces)} onClick={e => linkClick(e, recordPath(r, boot.spaces))} className="font-medium hover:underline">{r.title}</a></Clamp></TableCell>
                      <TableCell className="whitespace-normal text-muted-foreground"><Clamp>{r.space_name}</Clamp></TableCell>
                      <TableCell className="whitespace-normal"><Clamp>{r.parties.slice(0, 3).map((p, i) => <span key={p.id}>{i > 0 && ', '}<EntityLink id={p.id} type={p.type} className="font-normal">{p.name}</EntityLink></span>)}</Clamp></TableCell>
                      <TableCell>{r.stage_name && <Badge variant="outline" className="font-normal">{r.stage_name}</Badge>}</TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">{date(r.date || r.updated_at)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="mine" className="mt-4 grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-6">
            {intel && <NotesPanel orgId={id} notes={intel.notes} reload={reloadIntel} />}
            {tab === 'mine' && <ProfileActivity id={id} version={version} />}
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            {intel && <RelationshipCard intel={intel} />}
            {intel && <ViewedBy intel={intel} />}
          </div>
        </TabsContent>

        <TabsContent value="activity" className="mt-4">
          <Activity rows={d.history} label={k => LABELS[k] ?? (k === 'startup' || k === 'corporate' ? `${k} profile` : k.replace(/^(startup|corporate)\./, '').replace(/_/g, ' '))} />
        </TabsContent>
      </Tabs>

      {engaged && <EngagementsDialog kind="organization" id={id} name={o.name} onClose={() => setEngaged(false)} />}
      {merging && <MergeDialog into={id} name={o.name} onClose={() => setMerging(false)} onDone={() => { setMerging(false); load(); }} />}
      <PersonForm open={addPerson} onClose={() => setAddPerson(false)} org={{ id, name: o.name }} onSaved={() => { setAddPerson(false); reloadAll(); }} />
      {confirmDialog}
      <ProfileSheet d={d} intel={intel} />
      <PrintSummary s={s} />
    </Page>
  );
}

const STATUS_LABEL: Record<string, string> = { acquired: 'Acquired', acqui_hired: 'Acqui-hired', deadpooled: 'Deadpooled', public: 'Public' };
const TECH = ['AI / ML', 'Generative AI', 'IoT', 'Cybersecurity', 'Cloud / SaaS', 'Blockchain', 'AR / VR', 'Robotics', 'Drones', 'Semiconductors', 'Quantum', 'Biotech', 'Cleantech', 'Space tech', 'Data analytics', 'Computer vision'];

function PeopleList({ people }: { people: Detail['people'] }) {
  if (!people.length) return <p className="text-sm text-muted-foreground">No people yet.</p>;
  return (
    <ItemGroup>
      {people.map((p, i) => (
        <div key={p.id}>
          {i > 0 && <ItemSeparator />}
          <Item size="sm" className="px-0">
            <ItemMedia><Avatar className="size-8"><AvatarFallback className="text-xs">{initials(p.full_name)}</AvatarFallback></Avatar></ItemMedia>
            <ItemContent className="min-w-0">
              <ItemTitle><EntityLink id={p.id} type="person">{p.full_name}</EntityLink>{!!p.is_signatory && <Badge variant="outline" className="font-normal">Signatory</Badge>}{!!p.is_speaker && <Badge variant="outline" className="font-normal">Speaker</Badge>}</ItemTitle>
              <ItemDescription className="line-clamp-1">{[p.designation, p.email, p.phone].filter(Boolean).join(' · ')}</ItemDescription>
            </ItemContent>
            {p.team_name && <ItemActions className="hidden text-xs text-muted-foreground sm:flex">{p.team_name}</ItemActions>}
          </Item>
        </div>
      ))}
    </ItemGroup>
  );
}

/** Unary relationship: an organisation can belong to a group (Hindustan Unilever is the Indian entity of Unilever). */
function GroupTab({ d, save }: { d: Detail; save: (b: Record<string, unknown>, done?: string) => Promise<boolean> }) {
  const o = d.organization;
  const refs = o.parent_id ? { [o.parent_id]: { title: o.parent_name, type: 'organization' as const } } : {};
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle className="text-lg">Part of a group</CardTitle><CardDescription>Link this entity to its parent, for example a GCC to its global company.</CardDescription></CardHeader>
        <CardContent>
          <FieldGroup>
            <Field><FieldLabel htmlFor="g-parent">Group entity</FieldLabel>
              <DirectoryPicker id="g-parent" target="organizations" value={o.parent_id ? [o.parent_id] : []} refs={refs} onChange={ids => save({ parent_id: ids[0] ?? null }, ids[0] ? 'Linked to group' : 'Group link removed')} />
            </Field>
            {o.parent_id && <Field><FieldLabel htmlFor="g-rel">This entity is the group's</FieldLabel>
              <Select value={o.relation || NONE} onValueChange={v => save({ relation: v === NONE ? '' : v })}>
                <SelectTrigger id="g-rel" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={NONE}>Entity</SelectItem>{Object.entries(RELATION).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
              </Select>
              <FieldDescription>Entities stay separate records with their own people and engagements.</FieldDescription>
            </Field>}
          </FieldGroup>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-lg">Entities in this group</CardTitle><CardDescription>Organisations that name {o.name} as their group.</CardDescription></CardHeader>
        <CardContent>
          {!d.entities.length ? <p className="text-sm text-muted-foreground">None. Open an entity's profile and link it to {o.name}.</p> : (
            <ItemGroup>{d.entities.map(e => <Item key={e.id} size="sm" className="px-0"><ItemMedia variant="icon"><Building2 /></ItemMedia><ItemContent><ItemTitle><EntityLink id={e.id} type="organization">{e.name}</EntityLink></ItemTitle><ItemDescription>{RELATION[e.relation] ?? 'Entity'}</ItemDescription></ItemContent></Item>)}</ItemGroup>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** Merge (docs/ENGINEERING.md D11): the duplicate's people, links and history move here; blanks here are filled from it. */
export function MergeDialog({ into, name, onClose, onDone, target = 'organizations' }: { into: string; name: string; onClose: () => void; onDone: () => void; target?: 'organizations' | 'people' }) {
  const [from, setFrom] = useState<string[]>([]);
  const [refs] = useState<Record<string, { title: string; type?: 'organization' | 'person' }>>({});
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { const r = await post(`/api/${target}/${into}/merge`, { from }); ok(`Merged ${r.merged} into ${name}`); onDone(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`Merge into ${name}`}
      description={`Pick the duplicate ${target === 'organizations' ? 'organisations' : 'people'}. Their ${target === 'organizations' ? 'people, entities, ' : ''}links and history move to ${name}; empty fields here are filled from them; then the duplicates are removed.`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={run} disabled={!from.length || busy}><Merge /> Merge {from.length || ''}</Button></>}>
      <Field>
        <FieldLabel htmlFor="merge-from">Duplicates</FieldLabel>
        <DirectoryPicker id="merge-from" target={target} value={from} refs={refs} multiple onChange={ids => setFrom(ids.filter(x => x !== into))} />
      </Field>
    </ResponsiveDialog>
  );
}

/** The startup's place in the public startup directory. Staff record the startup's agreement before listing it. */
function PublicListing({ orgId, name }: { orgId: string; name: string }) {
  const [d, setD] = useState<{ startup: boolean; listed?: boolean; listed_at?: number | null; listed_by_name?: string | null; by_founder?: boolean; on?: boolean } | null>(null);
  const [asking, setAsking] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const load = () => api<NonNullable<typeof d>>(`/api/organizations/${orgId}/public-listing`).then(setD).catch(() => setD(null));
  useEffect(() => { load(); }, [orgId]);
  if (!d?.startup) return null;
  const set = async (listed: boolean) => {
    try { await put(`/api/organizations/${orgId}/public-listing`, { listed, consent: listed ? agreed : undefined }); ok(listed ? 'Listed in the public startup directory' : 'Removed from the public startup directory'); setAsking(false); setAgreed(false); load(); } catch (e) { fail(e); }
  };
  return (
    <Field orientation="horizontal" className="sm:col-span-2">
      <Switch id="p-public" checked={!!d.listed} onCheckedChange={v => v ? setAsking(true) : set(false)} />
      <div><FieldLabel htmlFor="p-public" className="font-normal">In the public startup directory</FieldLabel>
        <FieldDescription>{d.listed ? `Listed ${d.listed_at ? date(new Date(d.listed_at).toISOString()) : ''} by ${d.by_founder ? 'the founder' : d.listed_by_name ?? 'staff'}.` : 'Not listed.'}{!d.on && ' The directory is not published yet; Setup, Site settings, Directories switches it on.'}</FieldDescription></div>
      <ResponsiveDialog open={asking} onOpenChange={setAsking} title={`List ${name} publicly?`} description="The directory shows the name, sector, city, stage, website, description and nasscom programmes, with no contact details. List a startup only with its agreement."
        footer={<><Button variant="outline" onClick={() => setAsking(false)}>Cancel</Button><Button disabled={!agreed} onClick={() => set(true)}>List publicly</Button></>}>
        <Field orientation="horizontal"><Switch id="p-agree" checked={agreed} onCheckedChange={setAgreed} /><FieldLabel htmlFor="p-agree" className="font-normal">{name} agreed to be listed in the public directory.</FieldLabel></Field>
      </ResponsiveDialog>
    </Field>
  );
}
