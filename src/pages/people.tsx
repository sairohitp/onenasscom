import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Mic, Plus, Trash2, UserRound } from 'lucide-react';
import { patch, post } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { loadStaff, useStaff, useTeams } from '@/lib/directory';
import { num } from '@/lib/format';
import { linkClick, navigate, setQuery, useLocation } from '@/lib/router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Clamp, DataTable, useCursor } from '@/components/app/data-table';
import { DirectoryPicker, EntityLink, StaffPicker } from '@/components/app/fields';
import { FacetFilter, ToggleFilter } from '@/components/app/filters';
import { EngagementsDialog } from '@/components/app/engagements';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { RecycleBin } from '@/components/app/recycle-bin';

export type PersonRow = {
  id: string; full_name: string; designation: string; organization_id: string | null; organization_name: string | null; organization_kind: string | null; email: string | null;
  phone: string | null; linkedin: string; location: string; team_id: string | null; team_name: string | null; spoc_id: string | null; spoc_name: string | null;
  is_speaker: number; is_signatory: number; updated_at: number; engagements: number;
};
const useDebounced = (v: string, ms = 250) => { const [d, set] = useState(v); useEffect(() => { const t = setTimeout(() => set(v), ms); return () => clearTimeout(t); }, [v, ms]); return d; };

/** People: one row per person; the email is the alternate key, the organisation and team are references (docs/SCHEMA.md). */
export default function People() {
  const admin = isAdmin(useApp().me);
  const [bin, setBin] = useState(false);
  const { query } = useLocation();
  const [q, setQ] = useState(query.get('q') ?? '');
  const dq = useDebounced(q);
  const team = query.get('team'), spoc = query.get('spoc'), who = query.get('who') ?? 'external', speaker = query.get('speaker') === '1';
  const [engaged, setEngaged] = useState<PersonRow | null>(null);
  const teams = useTeams(), staff = useStaff();
  useCrumbs([{ label: 'Directory' }, { label: 'People' }]);
  useEffect(() => { setQuery({ q: dq || null }); }, [dq]);

  const params = new URLSearchParams();
  if (dq) params.set('q', dq);
  if (team) params.set('team', team);
  if (spoc) params.set('spoc', spoc);
  if (who === 'external') params.set('staff', '0'); else if (who === 'staff') params.set('staff', '1');
  if (speaker) params.set('speaker', '1');
  const source = useCursor<PersonRow>(`/api/people?${params}`);

  const columns = useMemo<ColumnDef<PersonRow>[]>(() => [
    { id: 'name', header: 'Name', size: 210, enableHiding: false, meta: { priority: true },
      cell: ({ row: { original: p } }) => <Clamp lines={1}><EntityLink id={p.id} type="person">{p.full_name}</EntityLink>{!!p.is_speaker && <Badge variant="outline" className="ms-1.5 font-normal">Speaker</Badge>}</Clamp> },
    { id: 'designation', accessorKey: 'designation', header: 'Designation', size: 200, cell: ({ getValue }) => <Clamp>{getValue() as string}</Clamp> },
    { id: 'organization', header: 'Organization', size: 220, meta: { priority: true },
      cell: ({ row: { original: p } }) => p.organization_id ? <Clamp><EntityLink id={p.organization_id} type="organization" className="font-normal">{p.organization_name}</EntityLink></Clamp> : null },
    { id: 'email', header: 'Email', size: 230, cell: ({ row: { original: p } }) => p.email ? <Clamp lines={1}><a className="hover:underline" href={`mailto:${p.email}`}>{p.email}</a></Clamp> : null },
    { id: 'phone', accessorKey: 'phone', header: 'Phone', size: 140, cell: ({ getValue }) => <span className="tabular-nums">{getValue() as string}</span> },
    { id: 'team', accessorKey: 'team_name', header: 'Nasscom team', size: 140, meta: { label: 'Nasscom team' }, cell: ({ getValue }) => <Clamp lines={1}>{getValue() as string}</Clamp> },
    { id: 'spoc', header: 'Nasscom SPOC', size: 160, meta: { label: 'Nasscom SPOC' }, cell: ({ row: { original: p } }) => p.spoc_id ? <Clamp lines={1}><EntityLink id={p.spoc_id} type="person" className="font-normal">{p.spoc_name}</EntityLink></Clamp> : null },
    { id: 'engagements', header: 'Engagements', size: 120, meta: { align: 'end', priority: true },
      cell: ({ row: { original: p } }) => p.engagements ? <Button variant="link" size="sm" className="h-auto p-0 tabular-nums" onClick={() => setEngaged(p)} aria-label={`${p.engagements} startups engaged by ${p.full_name}`}>{num(p.engagements)}</Button> : <span className="text-muted-foreground">0</span> },
  ], []);

  return (
    <Page>
      {bin && <RecycleBin source="/api/directory/trash?kind=person" what="people" onClose={() => setBin(false)} onRestored={() => source.reload()} />}
      <PageHeader title="People" description="Everyone Nasscom works with, at startups, corporates and elsewhere, and the Nasscom team. Engagements counts the startups a person has worked with."
        actions={<div className="flex items-center gap-2">{admin && <Button variant="outline" onClick={() => setBin(true)}><Trash2 /> Recycle bin</Button>}<Button onClick={() => setQuery({ new: '1' })}><Plus /> New person</Button></div>} />
      <DataTable id={`people-${who}`} columns={columns} source={source} noun={['person', 'people']} saved
        search={{ value: q, onChange: setQ, placeholder: `Search ${num(source.total)} people by name, email, organization or designation` }}
        filters={<>
          <ToggleGroup type="single" variant="outline" size="sm" value={who} onValueChange={v => v && setQuery({ who: v === 'external' ? null : v })} aria-label="Whose contacts">
            <ToggleGroupItem value="external">Contacts</ToggleGroupItem>
            <ToggleGroupItem value="staff">Nasscom team</ToggleGroupItem>
            <ToggleGroupItem value="all">All</ToggleGroupItem>
          </ToggleGroup>
          <FacetFilter title="Team" value={team} onChange={v => setQuery({ team: v })} options={teams.map(t => ({ value: t.id, label: t.name, count: t.contacts }))} />
          <FacetFilter title="SPOC" value={spoc} onChange={v => setQuery({ spoc: v })} options={staff.map(s => ({ value: s.id, label: s.full_name }))} />
          <ToggleFilter label="Speakers" icon={<Mic />} pressed={speaker} onChange={v => setQuery({ speaker: v ? '1' : null })} />
        </>}
        applied={[
          ...(team ? [{ key: 'team', label: `Team: ${teams.find(t => t.id === team)?.name ?? 'Team'}`, onRemove: () => setQuery({ team: null }) }] : []),
          ...(spoc ? [{ key: 'spoc', label: `SPOC: ${staff.find(x => x.id === spoc)?.full_name ?? 'SPOC'}`, onRemove: () => setQuery({ spoc: null }) }] : []),
          ...(speaker ? [{ key: 'speaker', label: 'Speakers only', onRemove: () => setQuery({ speaker: null }) }] : []),
        ]}
        onClearAll={() => setQuery({ team: null, spoc: null, speaker: null })}
        knownParams={['team', 'spoc', 'speaker', 'who', 'org']}
        preview={{ title: p => p.full_name, href: p => `/people/${p.id}`, body: p => (
          <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">{([
            ['Designation', p.designation], ['Organization', p.organization_name], ['Email', p.email], ['Phone', p.phone], ['Location', p.location],
            ['Team', p.team_name], ['SPOC', p.spoc_name], ['Speaker', p.is_speaker ? 'Yes' : null], ['Signatory', p.is_signatory ? 'Yes' : null], ['Engagements', p.engagements ? String(p.engagements) : null],
          ] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}</dl>
        ) }}
        onOpen={p => navigate(`/people/${p.id}`)}
        rowMenu={p => <>
          <ContextMenuItem onSelect={() => navigate(`/people/${p.id}`)}>Open profile</ContextMenuItem>
          {p.organization_id && <ContextMenuItem onSelect={() => navigate(`/organizations/${p.organization_id}`)}>Open organization</ContextMenuItem>}
          {p.email && <ContextMenuItem onSelect={() => navigator.clipboard.writeText(p.email!).then(() => ok('Email copied'))}>Copy email</ContextMenuItem>}
          <ContextMenuSeparator />
          <ContextMenuItem disabled={!p.engagements} onSelect={() => setEngaged(p)}>Engagements</ContextMenuItem>
        </>}
        selectable
        bulk={(ids, clear) => <BulkAssign ids={ids} onDone={() => { clear(); source.reload(); }} />}
        exportName="people"
        exportRow={p => ({ Name: p.full_name, Designation: p.designation, Organization: p.organization_name ?? '', Email: p.email ?? '', Phone: p.phone ?? '', 'Nasscom team': p.team_name ?? '', 'Nasscom SPOC': p.spoc_name ?? '', Engagements: p.engagements })}
        empty={{ title: 'No people yet', description: 'Add a person, or add them from an organisation profile.', icon: <UserRound /> }}
      />
      {engaged && <EngagementsDialog kind="person" id={engaged.id} name={engaged.full_name} onClose={() => setEngaged(null)} />}
      <PersonForm open={query.get('new') === '1'} onClose={() => setQuery({ new: null })} onSaved={id => navigate(`/people/${id}`)} />
    </Page>
  );
}

/** Assign a team or SPOC to many people at once. */
function BulkAssign({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const teams = useTeams(), staff = useStaff();
  const [busy, setBusy] = useState(false);
  const run = async (body: Record<string, unknown>, label: string) => {
    setBusy(true);
    try { for (const id of ids) await patch(`/api/people/${id}`, body); ok(`${label} for ${num(ids.length)} people`); onDone(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {busy && <Spinner />}
      <Select onValueChange={v => run({ team_id: v }, 'Team set')} disabled={busy}><SelectTrigger size="sm" className="w-40"><SelectValue placeholder="Set team" /></SelectTrigger>
        <SelectContent>{teams.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent></Select>
      <Select onValueChange={v => run({ spoc_id: v }, 'SPOC set')} disabled={busy}><SelectTrigger size="sm" className="w-44"><SelectValue placeholder="Set SPOC" /></SelectTrigger>
        <SelectContent>{staff.map(s => <SelectItem key={s.id} value={s.id}>{s.full_name}</SelectItem>)}</SelectContent></Select>
    </div>
  );
}

/** Add a person. Top-aligned labels, one column, optional fields marked (docs/DESIGN.md 5). */
export function PersonForm({ open, onClose, onSaved, org }: { open: boolean; onClose: () => void; onSaved: (id: string) => void; org?: { id: string; name: string } }) {
  const teams = useTeams(), staff = useStaff();
  const blank = { full_name: '', designation: '', email: '', phone: '', organization_id: org?.id ?? '', team_id: '', spoc_id: null as string | null, is_speaker: false, staff: false };
  const [v, setV] = useState(blank);
  const [refs] = useState<Record<string, { title: string; type?: 'organization' | 'person' }>>(org ? { [org.id]: { title: org.name, type: 'organization' } } : {});
  const [err, setErr] = useState<Record<string, string>>({});
  const [dup, setDup] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setV(blank); setErr({}); setDup(null); } }, [open]);
  const check = (k: string, val: string) => {
    if (k === 'full_name' && !val.trim()) return "Enter the person's name";
    if (k === 'email' && val && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) return 'Enter an email address like name@company.com';
    return '';
  };
  const blur = (k: string) => setErr(e => ({ ...e, [k]: check(k, (v as any)[k]) }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = { full_name: check('full_name', v.full_name), email: check('email', v.email) };
    setErr(errs);
    if (Object.values(errs).some(Boolean)) return;
    setBusy(true);
    try {
      const { staff: isStaff, ...body } = v;
      const r = await post('/api/people', { ...body, team_id: v.team_id || null, organization_id: isStaff ? 'nasscom' : v.organization_id || null });
      ok(`${v.full_name.trim()} added`);
      if (isStaff) loadStaff(true);
      onSaved(r.id);
    } catch (x: any) {
      if (x.code === 'duplicate') setDup(x.data?.id ?? null); else fail(x);
    } finally { setBusy(false); }
  };
  return (
    <ResponsiveDialog open={open} onOpenChange={o => !o && onClose()} title={org ? `Add a person at ${org.name}` : 'New person'} description="Email is the key: one person, one record, wherever they appear." className="sm:max-w-lg"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="person-form" disabled={busy}>{busy && <Spinner />}Add person</Button></>}>
      <form id="person-form" onSubmit={submit} noValidate>
        <FieldGroup className="gap-4 pb-2">
          {dup && <FieldError>This person is already in the directory. <a className="underline" href={`/people/${dup}`} onClick={e => { linkClick(e, `/people/${dup}`); onClose(); }}>Open their record</a></FieldError>}
          <Field data-invalid={!!err.full_name}>
            <FieldLabel htmlFor="pf-name">Full name</FieldLabel>
            <Input id="pf-name" autoFocus value={v.full_name} aria-invalid={!!err.full_name} onBlur={() => blur('full_name')} onChange={e => setV({ ...v, full_name: e.target.value })} maxLength={200} />
            {err.full_name && <FieldError>{err.full_name}</FieldError>}
          </Field>
          <Field><FieldLabel htmlFor="pf-des">Designation <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Input id="pf-des" value={v.designation} onChange={e => setV({ ...v, designation: e.target.value })} maxLength={200} /></Field>
          {!org && <Field orientation="horizontal"><Checkbox id="pf-staff" checked={v.staff} onCheckedChange={c => setV({ ...v, staff: !!c })} /><Label htmlFor="pf-staff" className="font-normal">On the Nasscom team</Label></Field>}
          {!org && !v.staff && <Field><FieldLabel htmlFor="pf-org">Organization <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel>
            <DirectoryPicker id="pf-org" target="organizations" value={v.organization_id ? [v.organization_id] : []} refs={refs} onChange={ids => setV({ ...v, organization_id: ids[0] ?? '' })} />
            <FieldDescription>Pick the exact entity, for example Hindustan Unilever rather than Unilever.</FieldDescription></Field>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={!!err.email}><FieldLabel htmlFor="pf-email">Email <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel>
              <Input id="pf-email" type="email" value={v.email} aria-invalid={!!err.email} onBlur={() => blur('email')} onChange={e => setV({ ...v, email: e.target.value })} />
              {err.email && <FieldError>{err.email}</FieldError>}</Field>
            <Field><FieldLabel htmlFor="pf-phone">Phone <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Input id="pf-phone" type="tel" value={v.phone} onChange={e => setV({ ...v, phone: e.target.value })} /></Field>
            <Field><FieldLabel htmlFor="pf-team">Nasscom team <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel>
              <Select value={v.team_id || '__none'} onValueChange={x => setV({ ...v, team_id: x === '__none' ? '' : x })}>
                <SelectTrigger id="pf-team" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="__none">No team</SelectItem>{teams.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
              </Select></Field>
            {!v.staff && <Field><FieldLabel htmlFor="pf-spoc">Nasscom SPOC <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><StaffPicker id="pf-spoc" value={v.spoc_id} onChange={spoc_id => setV({ ...v, spoc_id })} staff={staff} /></Field>}
          </div>
          <Field orientation="horizontal"><Checkbox id="pf-speaker" checked={v.is_speaker} onCheckedChange={c => setV({ ...v, is_speaker: !!c })} /><Label htmlFor="pf-speaker" className="font-normal">Speaker (add to the speaker list)</Label></Field>
        </FieldGroup>
      </form>
    </ResponsiveDialog>
  );
}
