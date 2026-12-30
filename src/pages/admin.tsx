import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Copy, Merge, Search, ShieldCheck, UserPlus } from 'lucide-react';
import { api, patch, post } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { ago, date, dateTime, num, plural, ROLE_LABEL } from '@/lib/format';
import { linkClick, setQuery, useLocation } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { CodeBlock, CodeBlockContent, CodeBlockCopyButton, CodeBlockHeader, CodeBlockTitle, CodeBlockActions } from '@/components/ui/code-block';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldLabel } from '@/components/ui/field';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Clamp, DataTable, useCursor } from '@/components/app/data-table';
import { FacetFilter } from '@/components/app/filters';
import { MultiChoice } from '@/components/app/fields';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, NoAccess, NotFound, useConfirm } from '@/components/app/states';

export default function Admin({ path }: { path: string }) {
  const me = useApp().me;
  if (!isAdmin(me)) return <NoAccess what={path === '/admin/audit' ? 'The audit log' : path === '/admin/duplicates' ? 'Duplicates' : 'Access'} />;
  if (path === '/admin/access') return <Access />;
  if (path === '/admin/duplicates') return <Duplicates />;
  if (path === '/admin/audit') return <Audit />;
  return <NotFound />;
}

// ---------------------------------------------------------------------------------------------- access

const ROLE_HELP: Record<string, string> = {
  applicant: 'Public pages, forms, applications and their status. Everyone starts here.',
  admin: 'The nasscom team: every program, the directory, imports, mailings and evaluations.',
  owner: 'Everything, including roles, publishing and archiving.',
};
type U = { id: string; email: string; name: string; role: string; roles: string[]; disabled: number; created_at: number; last_login: number | null; totp_on?: number };

function Access() {
  const { me, reload } = useApp();
  const { query } = useLocation();
  const [users, setUsers] = useState<U[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [inv, setInv] = useState({ email: '', name: '', role: 'admin' });
  const [confirm, confirmDialog] = useConfirm();
  const dq = useDebounced(q, 150).toLowerCase();
  const show = query.get('show') === 'users' ? 'users' : 'team';
  const superadmin = me.role === 'owner';
  useCrumbs([{ label: 'Manage' }, { label: 'Access' }]);
  const [roleList, setRoleList] = useState<string[]>([]);
  const [roleFilter, setRoleFilter] = useState<string | null>(null);
  const load = () => api('/api/users').then(r => setUsers(r.users)).catch(e => setErr(e.message));
  useEffect(() => { load(); api('/api/roles').then(r => setRoleList(r.roles.map((x: { role: string }) => x.role))).catch(() => {}); }, []);
  const setRoles = async (u: U, roles: string[]) => {
    setUsers(list => list && list.map(x => x.id === u.id ? { ...x, roles } : x));
    try { await patch(`/api/users/${u.id}`, { roles }); ok('Roles saved'); } catch (e) { fail(e); load(); }
  };
  const update = async (u: U, body: { role?: string; disabled?: boolean }, what: string) => {
    if (!await confirm({ title: what, description: `${u.name || u.email} is signed out everywhere and signs in again with the new access.`, action: 'Change access', destructive: body.disabled === true })) return;
    try { await patch(`/api/users/${u.id}`, body); await load(); reload(); ok('Access changed'); } catch (e) { fail(e); }
  };
  const resetTwoStep = async (u: U) => {
    if (!await confirm({ title: `Turn off two-step sign-in for ${u.name || u.email}?`, description: 'Only for someone who lost their phone and recovery codes, after you confirm it is them. They are signed out everywhere and can turn it on again under Account.', action: 'Turn off two-step', destructive: true })) return;
    try { await post(`/api/users/${u.id}/2fa-reset`, {}); await load(); ok('Two-step sign-in turned off'); } catch (e) { fail(e); }
  };
  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await post('/api/users', inv); setInv({ email: '', name: '', role: 'admin' }); await load(); reload(); ok('Added. They sign in with Microsoft, Google or an email code.'); } catch (err) { fail(err); }
  };
  const all = users ?? [];
  const rows = all.filter(u => (u.role === 'applicant') === (show === 'users') && (!roleFilter || (u.roles || []).includes(roleFilter)) && (!dq || `${u.name} ${u.email}`.toLowerCase().includes(dq)));

  return (
    <Page>
      <PageHeader title="Access" description={<>Everyone who signs up starts as a User with front-facing access only. {superadmin ? 'Change a role here to give someone Admin access.' : 'Only the superadmin changes roles.'}</>} />
      {superadmin && <Card>
        <CardHeader><CardTitle>Add a team member</CardTitle><CardDescription>They get access the first time they sign in with this email.</CardDescription></CardHeader>
        <CardContent>
          <form onSubmit={invite} className="grid items-end gap-4 md:grid-cols-[2fr_1.5fr_1fr_auto]">
            <Field><FieldLabel htmlFor="inv-email">Email</FieldLabel><Input id="inv-email" type="email" required value={inv.email} placeholder="name@nasscom.in" onChange={e => setInv({ ...inv, email: e.target.value })} /></Field>
            <Field><FieldLabel htmlFor="inv-name">Name</FieldLabel><Input id="inv-name" value={inv.name} onChange={e => setInv({ ...inv, name: e.target.value })} /></Field>
            <Field><FieldLabel htmlFor="inv-role">Role</FieldLabel><RoleSelect id="inv-role" size="default" value={inv.role} onChange={role => setInv({ ...inv, role })} /></Field>
            <Button type="submit"><UserPlus /> Add</Button>
          </form>
        </CardContent>
      </Card>}
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={show} onValueChange={v => v && setQuery({ show: v === 'team' ? null : v })} aria-label="Who">
          <ToggleGroupItem value="team">Team ({num(all.filter(u => u.role !== 'applicant').length)})</ToggleGroupItem>
          <ToggleGroupItem value="users">Users ({num(all.filter(u => u.role === 'applicant').length)})</ToggleGroupItem>
        </ToggleGroup>
        <InputGroup className="h-8 w-full sm:w-72"><InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder="Search by name or email" aria-label="Search people" /></InputGroup>
        <FacetFilter title="Role" value={roleFilter} onChange={setRoleFilter}
          options={roleList.map(r => ({ value: r, label: r, count: all.filter(u => (u.role === 'applicant') === (show === 'users') && (u.roles || []).includes(r)).length }))} />
      </div>
      {err ? <LoadError message={err} retry={load} /> : !users ? <Skeleton className="h-64 w-full" /> : !rows.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><ShieldCheck /></EmptyMedia><EmptyTitle>{q ? 'Nobody matches' : show === 'team' ? 'No team members yet' : 'No one has signed up yet'}</EmptyTitle>
          <EmptyDescription>{q ? 'Try another name or email.' : 'People appear here after they first sign in.'}</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader className="bg-muted/50"><TableRow><TableHead className="ps-4">Person</TableHead><TableHead className="w-44">Access</TableHead><TableHead className="hidden lg:table-cell">Roles</TableHead>
              <TableHead className="hidden md:table-cell">Joined</TableHead><TableHead className="hidden md:table-cell">Last sign-in</TableHead><TableHead className="pe-4 text-end">Sign-in</TableHead></TableRow></TableHeader>
            <TableBody>{rows.map(u => {
              const locked = !superadmin || u.id === me.id;
              return (
                <TableRow key={u.id} className={u.disabled ? 'text-muted-foreground' : ''}>
                  <TableCell className="ps-4"><div className="font-medium">{u.name || u.email}</div><div className="text-xs text-muted-foreground">{u.email}{!!u.totp_on && ', two-step on'}</div></TableCell>
                  <TableCell>{locked ? <Badge variant="outline" className="font-normal">{ROLE_LABEL[u.role]}</Badge>
                    : <RoleSelect id={`role-${u.id}`} label={`Role for ${u.name || u.email}`} value={u.role} onChange={role => update(u, { role }, `Make ${u.name || u.email} ${ROLE_LABEL[role]}?`)} />}</TableCell>
                  <TableCell className="hidden max-w-72 lg:table-cell"><MultiChoice value={u.roles || []} choices={roleList} onChange={v => setRoles(u, v)} placeholder="Add role" /></TableCell>
                  <TableCell className="hidden md:table-cell">{date(u.created_at)}</TableCell>
                  <TableCell className="hidden md:table-cell">{u.last_login ? ago(u.last_login) : 'Never'}</TableCell>
                  <TableCell className="pe-4 text-end">{u.disabled ? <Button variant="outline" size="sm" disabled={locked} onClick={() => update(u, { disabled: false }, `Turn ${u.name || u.email} back on?`)}>Turn on</Button>
                    : <Button variant="ghost" size="sm" disabled={locked} onClick={() => update(u, { disabled: true }, `Turn off ${u.name || u.email}?`)}>Turn off</Button>}
                    {!!u.totp_on && superadmin && u.id !== me.id && <Button variant="ghost" size="sm" onClick={() => resetTwoStep(u)}>Reset two-step</Button>}</TableCell>
                </TableRow>
              );
            })}</TableBody>
          </Table>
        </div>
      )}
      <p className="text-sm text-muted-foreground">Access decides what someone can open. Roles (Mentor, Evaluator, Startup owner and others) do not change access; they address announcements and assignments.</p>
      <dl className="grid gap-3 text-sm sm:grid-cols-3">{Object.entries(ROLE_HELP).map(([k, v]) => <div key={k}><dt className="font-medium">{ROLE_LABEL[k]}</dt><dd className="text-muted-foreground">{v}</dd></div>)}</dl>
      {confirmDialog}
    </Page>
  );
}

function RoleSelect({ id, value, onChange, label, size = 'sm' }: { id: string; value: string; onChange: (v: string) => void; label?: string; size?: 'sm' | 'default' }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} size={size} className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent>{Object.keys(ROLE_HELP).map(r => <SelectItem key={r} value={r}>{ROLE_LABEL[r]}</SelectItem>)}</SelectContent>
    </Select>
  );
}

// ---------------------------------------------------------------------------------------------- duplicates

type DupOrg = { id: string; name: string; website: string; is_startup: number; is_corporate: number; records: number; people: number; updated_at: number };
type DupPerson = { id: string; full_name: string; email: string; phone: string; designation: string; organization_name: string; records: number; updated_at: number };
type Group<T> = { reason: string; rows: T[] };

/** Groups that look like one real organisation or person: pick the record to keep, and the rest merge into it. */
function Duplicates() {
  const { query } = useLocation();
  const target = query.get('of') === 'people' ? 'people' : 'organizations';
  const [groups, setGroups] = useState<Group<DupOrg | DupPerson>[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useCrumbs([{ label: 'Manage' }, { label: 'Duplicates' }]);
  const load = () => { setGroups(null); api(`/api/${target}/duplicates`).then(r => setGroups(r.groups)).catch(e => setErr(e.message)); };
  useEffect(() => { load(); }, [target]);
  return (
    <Page>
      <PageHeader title="Duplicates" description="Records that look like the same organisation or person: the same name apart from legal suffixes, the same website, or the same phone. Parent companies and their Indian entities or GCCs are separate organisations; link them instead of merging." />
      <ToggleGroup type="single" variant="outline" size="sm" className="w-fit" value={target} onValueChange={v => v && setQuery({ of: v === 'organizations' ? null : v })} aria-label="Which directory">
        <ToggleGroupItem value="organizations">Organizations</ToggleGroupItem><ToggleGroupItem value="people">People</ToggleGroupItem>
      </ToggleGroup>
      {err ? <LoadError message={err} retry={load} /> : !groups ? <div className="grid gap-4 lg:grid-cols-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-48" />)}</div> : !groups.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Copy /></EmptyMedia><EmptyTitle>No likely duplicates</EmptyTitle><EmptyDescription>Nothing to tidy up here.</EmptyDescription></EmptyHeader></Empty>
      ) : <>
        <p className="text-sm text-muted-foreground">{plural(groups.length, 'group')} to review.</p>
        <div className="grid gap-4 lg:grid-cols-2">{groups.map(g => <DupGroup key={g.rows.map(r => r.id).join()} g={g} target={target} onMerged={load} />)}</div>
      </>}
    </Page>
  );
}

function DupGroup({ g, target, onMerged }: { g: Group<DupOrg | DupPerson>; target: 'organizations' | 'people'; onMerged: () => void }) {
  const best = [...g.rows].sort((a, b) => b.records - a.records || b.updated_at - a.updated_at)[0]!;
  const [keep, setKeep] = useState(best.id);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const name = (r: DupOrg | DupPerson) => 'name' in r ? r.name : r.full_name;
  const kept = g.rows.find(r => r.id === keep)!;
  const merge = async () => {
    const from = g.rows.filter(r => r.id !== keep).map(r => r.id);
    if (!await confirm({ title: `Merge ${plural(from.length, 'record')} into ${name(kept)}?`, description: `Their ${target === 'organizations' ? 'people, ' : ''}links and history move to ${name(kept)}, empty fields are filled from them, and the duplicates are removed. This cannot be undone.`, action: 'Merge', destructive: true })) return;
    setBusy(true);
    try { const r = await post(`/api/${target}/${keep}/merge`, { from }); ok(`Merged ${r.merged ?? from.length} into ${name(kept)}`); onMerged(); } catch (e) { fail(e); setBusy(false); }
  };
  const path = (id: string) => `/${target}/${id}`;
  return (
    <Card className="gap-4">
      <CardHeader><CardTitle className="text-sm font-medium">{g.reason}</CardTitle><CardDescription>Choose the record to keep.</CardDescription></CardHeader>
      <CardContent>
        <RadioGroup value={keep} onValueChange={setKeep} className="gap-2">
          {g.rows.map(r => (
            <FieldLabel key={r.id} htmlFor={`k-${r.id}`} className="w-full items-start gap-3 rounded-md border p-3 font-normal has-data-[state=checked]:border-foreground/40 has-data-[state=checked]:bg-muted/50">
              <RadioGroupItem id={`k-${r.id}`} value={r.id} className="mt-0.5" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <HoverCard openDelay={300}><HoverCardTrigger asChild>
                  <a href={path(r.id)} onClick={e => linkClick(e as any, path(r.id))} className="w-fit font-medium hover:underline">{name(r)}</a>
                </HoverCardTrigger><HoverCardContent className="w-72 text-sm">
                  {'name' in r ? <dl className="grid gap-1"><dt className="text-xs text-muted-foreground">Website</dt><dd className="truncate">{r.website || 'Not set'}</dd>
                    <dt className="text-xs text-muted-foreground">Kind</dt><dd>{[r.is_startup && 'Startup', r.is_corporate && 'Corporate'].filter(Boolean).join(', ') || 'Other'}</dd></dl>
                    : <dl className="grid gap-1"><dt className="text-xs text-muted-foreground">Email</dt><dd className="truncate">{r.email || 'Not set'}</dd><dt className="text-xs text-muted-foreground">Phone</dt><dd>{r.phone || 'Not set'}</dd></dl>}
                </HoverCardContent></HoverCard>
                <span className="text-xs text-muted-foreground">
                  {'name' in r ? `${plural(r.people, 'person', 'people')}, ${plural(r.records, 'linked record')}` : `${[r.designation, r.organization_name].filter(Boolean).join(', ') || 'No organisation'}; ${plural(r.records, 'linked record')}`}
                  {`; changed ${ago(r.updated_at)}`}
                </span>
              </div>
            </FieldLabel>
          ))}
        </RadioGroup>
      </CardContent>
      <CardFooter className="justify-end"><Button variant="outline" size="sm" onClick={merge} disabled={busy}><Merge /> Merge {g.rows.length - 1} into the one kept</Button></CardFooter>
      {confirmDialog}
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------- audit

type Entry = { id: string; at: number; user_name: string | null; user_email: string | null; action: string; target: string | null; detail: string | null; ip: string | null };
const ACTIONS = [['auth.', 'Sign-ins'], ['user.', 'Access changes'], ['program.', 'Programs'], ['space.', 'Trackers'], ['item.', 'Records'], ['organization.', 'Organizations'], ['person.', 'People'], ['team.', 'Teams'], ['form.', 'Forms'], ['event.', 'Events'], ['registration.', 'Registrations'], ['campaign.', 'Mail'], ['settings.', 'Settings']] as const;
const pretty = (s: string | null) => { if (!s) return ''; try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; } };

function Audit() {
  const { query } = useLocation();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Entry | null>(null);
  const dq = useDebounced(q, 300);
  const action = query.get('action');
  useCrumbs([{ label: 'Manage' }, { label: 'Audit log' }]);
  const url = `/api/audit?${new URLSearchParams({ ...(dq ? { q: dq } : {}), ...(action ? { action } : {}) })}`;
  const source = useCursor<Entry>(url);
  const columns = useMemo<ColumnDef<Entry>[]>(() => [
    { id: 'at', header: 'When', size: 170, enableHiding: false, meta: { priority: true }, cell: ({ row: { original: r } }) => <span className="tabular-nums">{dateTime(r.at)}</span> },
    { id: 'who', header: 'Who', size: 180, cell: ({ row: { original: r } }) => <Clamp lines={1}>{r.user_name || r.user_email || <span className="text-muted-foreground">System</span>}</Clamp> },
    { id: 'action', header: 'What', size: 160, meta: { priority: true }, cell: ({ row: { original: r } }) => <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{r.action}</code> },
    { id: 'target', header: 'Target', size: 240, cell: ({ row: { original: r } }) => <Clamp>{r.target}</Clamp> },
    { id: 'detail', header: 'Detail', size: 240, cell: ({ row: { original: r } }) => <Clamp lines={1} className="font-mono text-xs text-muted-foreground">{r.detail}</Clamp> },
    { id: 'ip', header: 'IP', size: 130, cell: ({ row: { original: r } }) => <span className="font-mono text-xs text-muted-foreground">{r.ip}</span> },
  ], []);
  return (
    <Page>
      <PageHeader title="Audit log" description="Sign-ins, access changes, imports, exports, merges, deletions and email sends. Entries cannot be changed from the app." />
      <DataTable id="audit" columns={columns} source={source} noun={['entry', 'entries']} onOpen={setOpen} activeId={open?.id}
        search={{ value: q, onChange: setQ, placeholder: 'Search actions and targets' }}
        filters={<FacetFilter title="Kind" value={action} onChange={v => setQuery({ action: v })} options={ACTIONS.map(([value, label]) => ({ value, label }))} />}
        exportName="audit-log" exportRow={r => ({ When: new Date(r.at).toISOString(), Who: r.user_email ?? '', Action: r.action, Target: r.target ?? '', Detail: r.detail ?? '', IP: r.ip ?? '' })}
        empty={{ title: 'No entries', description: 'Nothing matches the search or filter.', icon: <ShieldCheck /> }} />
      <Sheet open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <SheetContent className="w-full sm:max-w-lg">
          <SheetHeader><SheetTitle className="font-mono text-base">{open?.action}</SheetTitle><SheetDescription>{open && `${dateTime(open.at)} by ${open.user_name || open.user_email || 'the system'}`}</SheetDescription></SheetHeader>
          {open && <div className="flex flex-col gap-4 px-4 pb-6">
            <dl className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Target</dt><dd className="break-words">{open.target || 'None'}</dd>
              <dt className="text-muted-foreground">IP address</dt><dd className="font-mono">{open.ip || 'Not recorded'}</dd>
            </dl>
            {open.detail ? <CodeBlock>
              <CodeBlockHeader><CodeBlockTitle>Detail</CodeBlockTitle><CodeBlockActions><CodeBlockCopyButton value={pretty(open.detail)} /></CodeBlockActions></CodeBlockHeader>
              <CodeBlockContent wrap lineNumbers>{pretty(open.detail)}</CodeBlockContent>
            </CodeBlock> : <Alert><AlertDescription>No further detail was recorded for this entry.</AlertDescription></Alert>}
          </div>}
        </SheetContent>
      </Sheet>
    </Page>
  );
}
