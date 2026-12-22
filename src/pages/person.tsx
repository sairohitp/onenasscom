import { useState } from 'react';
import { Mail, Merge, MoreHorizontal, Phone, Trash2 } from 'lucide-react';
import { del } from '@/lib/api';
import { fail, isAdmin, ok, recordPath, useApp } from '@/lib/app';
import { useStaff, useTeams } from '@/lib/directory';
import { date, initials, num } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { restoreRecord } from '@/components/app/recycle-bin';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Clamp } from '@/components/app/data-table';
import { DirectoryPicker, EntityLink, StaffPicker } from '@/components/app/fields';
import { EngagementsDialog } from '@/components/app/engagements';
import { Activity, Prop, useRecord, type HistoryRow } from '@/components/app/profile';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, NotFound, useConfirm } from '@/components/app/states';
import { MergeDialog } from './organization';

type Detail = {
  person: any;
  records: { id: string; title: string; space_id: string; space_name: string; stage_name: string; date: string | null; updated_at: number; parties: { id: string; name: string; type: 'organization' | 'person' }[] }[];
  handles: { type: 'organization' | 'person'; id: string; name: string }[];
  history: HistoryRow[];
  colleagues: { id: string; full_name: string; designation: string }[];
};
const NONE = '__none';

export default function Person({ id }: { id: string }) {
  const { me, boot } = useApp();
  const { query } = useLocation();
  const { d, err, load, save } = useRecord<Detail>(`/api/people/${id}`, x => x.person.updated_at);
  const teams = useTeams(), staff = useStaff();
  const [engaged, setEngaged] = useState(false);
  const [merging, setMerging] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const p = d?.person;
  useCrumbs([{ label: 'Directory' }, { label: 'People', to: '/people' }, { label: p?.full_name ?? 'Person' }]);

  if (err) return err.includes('not found') ? <NotFound what="person" /> : <Page><LoadError message={err} retry={load} /></Page>;
  if (!d || !p) return <Page><Skeleton className="h-7 w-72" /><Skeleton className="h-4 w-96" /><Skeleton className="h-64 w-full" /></Page>;
  const tab = query.get('tab') || 'overview';
  const set = (k: string) => (v: string) => save({ [k]: v });
  const staffMember = p.organization_kind === 'nasscom';
  const orgRefs = p.organization_id ? { [p.organization_id]: { title: p.organization_name, type: 'organization' as const } } : {};
  const remove = async () => {
    if (!await confirm({ title: `Delete ${p.full_name}?`, description: `They go to the recycle bin with their links from ${num(d.records.length)} records, where an admin can restore them for 30 days. Merge instead if this is a duplicate.`, action: 'Delete person', destructive: true })) return;
    try { await del(`/api/people/${id}`); navigate('/people'); ok(`${p.full_name} deleted`, () => restoreRecord(id).then(() => { ok(`${p.full_name} restored`); navigate(`/people/${id}`); }).catch(fail)); } catch (e) { fail(e); }
  };

  return (
    <Page>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3">
          <Avatar className="size-10"><AvatarFallback>{initials(p.full_name)}</AvatarFallback></Avatar>{p.full_name}
          {staffMember && <Badge variant="secondary" className="font-normal">Nasscom team</Badge>}
          {!!p.is_signatory && <Badge variant="outline" className="font-normal">Signatory</Badge>}{!!p.is_speaker && <Badge variant="outline" className="font-normal">Speaker</Badge>}
        </span>}
        description={<>{p.designation}{p.designation && p.organization_id ? ', ' : ''}{p.organization_id && <EntityLink id={p.organization_id} type="organization" className="font-normal text-foreground">{p.organization_name}</EntityLink>}</>}
        actions={<>
          {p.email && <Button variant="outline" size="sm" asChild><a href={`mailto:${p.email}`}><Mail /> Email</a></Button>}
          {p.phone && <Button variant="outline" size="sm" asChild><a href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}><Phone /> Call</a></Button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon-sm" aria-label="More actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => navigator.clipboard.writeText(location.href.split('?')[0]).then(() => ok('Link copied'))}>Copy link</DropdownMenuItem>
              {isAdmin(me) && <><DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setMerging(true)}><Merge /> Merge a duplicate into this</DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={remove}><Trash2 /> Delete</DropdownMenuItem></>}
            </DropdownMenuContent>
          </DropdownMenu>
        </>}>
        <p className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-sm text-muted-foreground">
          {p.team_name && <span>Nasscom team <span className="text-foreground">{p.team_name}</span></span>}
          {p.spoc_id && <span>SPOC <EntityLink id={p.spoc_id} type="person" className="font-normal text-foreground">{p.spoc_name}</EntityLink></span>}
          <Button variant="link" className="h-auto p-0 font-normal tabular-nums" disabled={!p.engagements} onClick={() => setEngaged(true)}>{num(p.engagements)} startups engaged</Button>
          {staffMember && d.handles.length > 0 && <span className="tabular-nums">SPOC for {num(d.handles.length)}</span>}
        </p>
      </PageHeader>

      <Tabs value={tab} onValueChange={v => setQuery({ tab: v === 'overview' ? null : v })}>
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="records">Records <span className="text-muted-foreground tabular-nums">{num(d.records.length)}</span></TabsTrigger>
          {staffMember && <TabsTrigger value="handles">SPOC for <span className="text-muted-foreground tabular-nums">{num(d.handles.length)}</span></TabsTrigger>}
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4 grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card>
            <CardHeader><CardTitle className="text-lg">Details</CardTitle><CardDescription>Changes save when you leave a field.</CardDescription></CardHeader>
            <CardContent>
              <FieldGroup className="grid gap-4 sm:grid-cols-2">
                <Prop label="Full name" value={p.full_name} onSave={set('full_name')} />
                <Prop label="Designation" value={p.designation} onSave={set('designation')} />
                <Prop label="Organization" long><DirectoryPicker id="p-organization" target="organizations" value={p.organization_id ? [p.organization_id] : []} refs={orgRefs} onChange={ids => save({ organization_id: ids[0] ?? null })} /></Prop>
                <Prop label="Email" value={p.email} onSave={set('email')} type="email" />
                <Prop label="Phone" value={p.phone} onSave={set('phone')} type="tel" />
                <Prop label="Other phone" value={p.phone_alt} onSave={set('phone_alt')} type="tel" />
                <Prop label="LinkedIn" value={p.linkedin} onSave={set('linkedin')} type="url" />
                <Prop label="Location" value={p.location} onSave={set('location')} />
                <Prop label="Nasscom team">
                  <Select value={p.team_id || NONE} onValueChange={v => save({ team_id: v === NONE ? null : v })}>
                    <SelectTrigger id="p-nasscom-team" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value={NONE}>No team</SelectItem>{teams.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
                  </Select>
                </Prop>
                {!staffMember && <Prop label="Nasscom SPOC"><StaffPicker id="p-nasscom-spoc" value={p.spoc_id} onChange={v => save({ spoc_id: v })} staff={staff} /></Prop>}
                <Prop label="Expertise" value={p.expertise} onSave={set('expertise')} long />
                <Field orientation="horizontal"><Switch id="p-speaker" checked={!!p.is_speaker} onCheckedChange={v => save({ is_speaker: v })} /><FieldLabel htmlFor="p-speaker" className="font-normal">Speaker</FieldLabel></Field>
                <Field orientation="horizontal"><Switch id="p-sign" checked={!!p.is_signatory} onCheckedChange={v => save({ is_signatory: v })} /><FieldLabel htmlFor="p-sign" className="font-normal">Agreement signatory</FieldLabel></Field>
                <Prop label="Notes" value={p.notes} onSave={set('notes')} long />
              </FieldGroup>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-lg">Colleagues at {p.organization_name ?? 'the same organisation'}</CardTitle></CardHeader>
            <CardContent>
              {!d.colleagues.length ? <p className="text-sm text-muted-foreground">No one else from this organisation yet.</p> : (
                <ItemGroup>{d.colleagues.map(c => <Item key={c.id} size="sm" className="px-0"><ItemContent><ItemTitle><EntityLink id={c.id} type="person">{c.full_name}</EntityLink></ItemTitle><ItemDescription>{c.designation}</ItemDescription></ItemContent></Item>)}</ItemGroup>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="records" className="mt-4">
          {!d.records.length ? <p className="text-sm text-muted-foreground">No records name {p.full_name} yet.</p> : (
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader className="bg-muted"><TableRow><TableHead className="w-[40%]">Record</TableHead><TableHead>Where</TableHead><TableHead>With</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
                <TableBody>{d.records.map(r => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => navigate(recordPath(r, boot.spaces))}>
                    <TableCell className="whitespace-normal"><Clamp><a href={recordPath(r, boot.spaces)} onClick={e => linkClick(e, recordPath(r, boot.spaces))} className="font-medium hover:underline">{r.title}</a></Clamp></TableCell>
                    <TableCell className="whitespace-normal text-muted-foreground"><Clamp>{r.space_name}</Clamp></TableCell>
                    <TableCell className="whitespace-normal"><Clamp>{r.parties.slice(0, 3).map((x, i) => <span key={x.id}>{i > 0 && ', '}<EntityLink id={x.id} type={x.type} className="font-normal">{x.name}</EntityLink></span>)}</Clamp></TableCell>
                    <TableCell className="tabular-nums text-muted-foreground">{date(r.date || r.updated_at)}</TableCell>
                  </TableRow>
                ))}</TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {staffMember && <TabsContent value="handles" className="mt-4">
          <Card><CardContent>
            {!d.handles.length ? <p className="text-sm text-muted-foreground">Not the SPOC for anyone yet.</p> : (
              <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">{d.handles.map(h => <li key={h.id} className="min-w-0 truncate text-sm"><EntityLink id={h.id} type={h.type} className="font-normal">{h.name}</EntityLink><span className="text-muted-foreground"> · {h.type === 'organization' ? 'Organization' : 'Person'}</span></li>)}</ul>
            )}
          </CardContent></Card>
        </TabsContent>}

        <TabsContent value="activity" className="mt-4"><Activity rows={d.history} label={k => k.replace(/_id$/, '').replace(/_/g, ' ')} /></TabsContent>
      </Tabs>

      {engaged && <EngagementsDialog kind="person" id={id} name={p.full_name} onClose={() => setEngaged(false)} />}
      {merging && <MergeDialog target="people" into={id} name={p.full_name} onClose={() => setMerging(false)} onDone={() => { setMerging(false); load(); }} />}
      {confirmDialog}
    </Page>
  );
}
