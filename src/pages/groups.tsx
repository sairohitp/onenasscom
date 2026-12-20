import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowLeft, Download, Megaphone, Pencil, Plus, Printer, Upload, UsersRound } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { download, readSheet, toCsv } from '@/lib/csv';
import { dateTime, num, plural } from '@/lib/format';
import { navigate } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAnnColumns, type Ann } from '@/pages/announcements';
import { DataTable, useCursor } from '@/components/app/data-table';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, useConfirm } from '@/components/app/states';

type Group = { id: string; title: string; description: string; members: number; author?: string; created_at: number };
type Picked = { id: string; name: string; email: string };

export default function Groups({ path }: { path: string }) {
  const id = path.split('/')[2];
  return id ? <GroupPage id={id} /> : <GroupList />;
}

/** Setup, Groups (SRS 9.2): named sets of people, used as announcement audiences. */
function GroupList() {
  useCrumbs([{ label: 'Communicate' }, { label: 'Groups' }]);
  const [rows, setRows] = useState<Group[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const load = () => api('/api/groups').then(r => setRows(r.rows)).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  const remove = async (g: Group) => {
    if (!await confirm({ title: `Delete ${g.title}?`, description: `${plural(g.members, 'member')} leave the group. Their accounts and past announcements stay.`, action: 'Delete group', destructive: true })) return;
    try { await del(`/api/groups/${g.id}`); ok(`${g.title} deleted`); load(); } catch (e) { fail(e); }
  };
  const shown = (rows || []).filter(g => !q || g.title.toLowerCase().includes(q.toLowerCase()));
  return (
    <Page>
      <PageHeader title="Groups" description="Named sets of people, used to address announcements." actions={<Button onClick={() => setAdding(true)}><Plus /> New group</Button>} />
      {err ? <LoadError message={err} retry={load} /> : !rows ? <Skeleton className="h-64 w-full" /> : !rows.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><UsersRound /></EmptyMedia><EmptyTitle>No groups yet</EmptyTitle>
          <EmptyDescription>Build one from people who already sign in here, or upload a spreadsheet.</EmptyDescription></EmptyHeader>
          <EmptyContent><Button onClick={() => setAdding(true)}><Plus /> New group</Button></EmptyContent></Empty>
      ) : (
        <div className="flex flex-col gap-3">
          <Input className="sm:w-72" placeholder="Search groups" value={q} onChange={e => setQ(e.target.value)} aria-label="Search groups" />
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader><TableRow><TableHead>Title</TableHead><TableHead className="text-end">Members</TableHead><TableHead>Created</TableHead><TableHead className="w-24"><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
              <TableBody>{shown.map(g => (
                <TableRow key={g.id} className="cursor-pointer" onClick={() => navigate(`/groups/${g.id}`)}>
                  <TableCell className="font-medium">{g.title}{g.description && <div className="text-xs font-normal text-muted-foreground">{g.description}</div>}</TableCell>
                  <TableCell className="text-end tabular-nums">{num(g.members)}</TableCell>
                  <TableCell className="text-muted-foreground">{dateTime(g.created_at)}{g.author ? `, ${g.author}` : ''}</TableCell>
                  <TableCell className="text-end"><Button variant="ghost" size="sm" onClick={e => { e.stopPropagation(); remove(g); }}>Delete</Button></TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        </div>
      )}
      {adding && <AddMembers onClose={() => setAdding(false)} onDone={r => { setAdding(false); navigate(`/groups/${r}`); }} />}
      {confirmDialog}
    </Page>
  );
}

/** Add New Group, or Add New Members to one: existing users (search, three characters or more) or a filled spreadsheet template. */
function AddMembers({ group, onClose, onDone }: { group?: Group; onClose: () => void; onDone: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<'existing' | 'new'>('existing');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [hits, setHits] = useState<Picked[]>([]);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [sheet, setSheet] = useState<{ file: string; rows: { name: string; email: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (dq.trim().length >= 3) api(`/api/users/search?q=${encodeURIComponent(dq)}`).then(r => setHits(r.rows)).catch(fail); else setHits([]); }, [dq]);
  const read = async (f?: File) => {
    if (!f) return;
    try {
      const s = await readSheet(f);
      const ec = s.columns.find(c => /e-?mail/i.test(c)), nc = s.columns.find(c => /name/i.test(c));
      if (!ec) throw new Error('The sheet needs an Email column. Use the template.');
      setSheet({ file: f.name, rows: s.rows.map(r => ({ email: r[ec], name: nc ? r[nc] : '' })) });
    } catch (e) { fail(e); }
  };
  const submit = async () => {
    const payload = type === 'existing' ? { user_ids: picked.map(p => p.id) } : { rows: sheet?.rows || [] };
    setBusy(true);
    try {
      const r = group ? await post(`/api/groups/${group.id}/members`, payload) : await post('/api/groups', { title, ...payload });
      ok(`${r.requested ? plural(r.requested, 'member') : 'Group'} added${r.invalid ? `, ${plural(r.invalid, 'row')} skipped for an invalid email` : ''}`);
      onDone(group?.id || r.id);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const ready = (group || title.trim()) && (type === 'existing' ? picked.length > 0 || !group : !!sheet?.rows.length);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={group ? `Add members to ${group.title}` : 'New group'} className="sm:max-w-lg"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={submit} disabled={!ready || busy}>{busy && <Spinner />} {group ? 'Add members' : 'Create group'}</Button></>}>
      <FieldGroup className="gap-4">
        {!group && <Field><FieldLabel htmlFor="g-title">Title</FieldLabel><Input id="g-title" autoFocus maxLength={120} value={title} onChange={e => setTitle(e.target.value)} /></Field>}
        <Field><FieldLabel>Type of user</FieldLabel>
          <RadioGroup value={type} onValueChange={v => setType(v as typeof type)} className="flex gap-4">
            <Label className="font-normal"><RadioGroupItem value="existing" /> Existing platform users</Label>
            <Label className="font-normal"><RadioGroupItem value="new" /> New users from a spreadsheet</Label>
          </RadioGroup></Field>
        {type === 'existing' ? (
          <Field><FieldLabel>Users</FieldLabel>
            <Command shouldFilter={false} className="rounded-md border">
              <CommandInput placeholder="Start typing to search (three characters or more)" value={q} onValueChange={setQ} />
              <CommandList className="max-h-48">
                {dq.trim().length >= 3 && <CommandEmpty>Nobody found.</CommandEmpty>}
                {hits.length > 0 && <CommandGroup>{hits.map(h => (
                  <CommandItem key={h.id} value={h.id} onSelect={() => setPicked(p => p.some(x => x.id === h.id) ? p : [...p, h])}>
                    <span className="truncate">{h.name}</span><span className="ms-auto truncate text-xs text-muted-foreground">{h.email}</span>
                  </CommandItem>))}</CommandGroup>}
              </CommandList>
            </Command>
            {picked.length > 0 && <div className="flex flex-wrap gap-1.5">{picked.map(p => <Badge key={p.id} variant="secondary" className="font-normal">{p.name}<button type="button" className="ms-1" aria-label={`Remove ${p.name}`} onClick={() => setPicked(x => x.filter(y => y.id !== p.id))}>×</button></Badge>)}</div>}
          </Field>
        ) : (
          <Field><FieldLabel htmlFor="g-sheet">Updated spreadsheet</FieldLabel>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => download('group-members-template.csv', toCsv([['Name', 'Email']]))}><Download /> Download template</Button>
              <Input id="g-sheet" type="file" accept=".csv,.xlsx" className="sm:w-64" onChange={e => read(e.target.files?.[0])} />
            </div>
            <FieldDescription>{sheet ? `${sheet.file}: ${plural(sheet.rows.length, 'row')}` : 'Fill in Name and Email, then upload it. People do not get an account until they sign in.'}</FieldDescription></Field>
        )}
      </FieldGroup>
    </ResponsiveDialog>
  );
}

type Member = { id: string; email: string; name: string; user_id: string | null; added_at: number; roles: string[] };

/** Group workspace (FIG. 37): members with selection, add, import, export, print and Send Announcement; the Announcement tab lists what was sent. */
function GroupPage({ id }: { id: string }) {
  const [g, setG] = useState<Group | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [adding, setAdding] = useState(false);
  const [rename, setRename] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  useCrumbs([{ label: 'Communicate' }, { label: 'Groups', to: '/groups' }, { label: g?.title || 'Group' }]);
  const load = () => api(`/api/groups/${id}`).then(r => setG(r.group)).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [id]);
  const raw = useCursor<Member>(`/api/groups/${id}/members?q=${encodeURIComponent(dq)}`);
  const source = useMemo(() => ({ ...raw, rows: raw.rows.map(m => ({ ...m, id: m.email })) }), [raw]);
  const anns = useCursor<Ann>(`/api/announcements?group=${id}`);
  const annColumns = useAnnColumns();
  const columns = useMemo<ColumnDef<Member, any>[]>(() => [
    { accessorKey: 'name', header: 'Name', size: 240, cell: ({ row: { original: m } }) => <span className="font-medium">{m.name || m.email}</span> },
    { accessorKey: 'email', header: 'Email', size: 260 },
    { id: 'roles', header: 'Roles', size: 220, cell: ({ row: { original: m } }) => m.user_id ? m.roles.join(', ') : <span className="text-muted-foreground">No account yet</span> },
    { accessorKey: 'added_at', header: 'Added', size: 170, cell: ({ getValue }) => dateTime(getValue()) },
  ], []);
  if (err) return <Page><LoadError message={err} retry={load} /></Page>;
  if (!g) return <Page><Skeleton className="h-64 w-full" /></Page>;
  const removeMembers = async (emails: string[], clear: () => void) => {
    if (!await confirm({ title: `Remove ${plural(emails.length, 'member')} from ${g.title}?`, action: 'Remove', destructive: true })) return;
    try { await del(`/api/groups/${id}/members?${emails.map(e => `email=${encodeURIComponent(e)}`).join('&')}`); clear(); raw.reload(); load(); ok('Removed'); } catch (e) { fail(e); }
  };
  const saveTitle = async () => { try { await patch(`/api/groups/${id}`, { title: rename, description: g.description }); setRename(null); load(); ok('Renamed'); } catch (e) { fail(e); } };
  const announce = () => navigate(`/announcements/new?group=${id}&label=${encodeURIComponent(g.title)}&back=${encodeURIComponent(`/groups/${id}`)}`);
  return (
    <Page>
      <div><Button variant="ghost" size="sm" onClick={() => navigate('/groups')}><ArrowLeft /> Groups</Button></div>
      <PageHeader title={<span className="flex items-center gap-2">{g.title}<Button variant="ghost" size="icon-sm" aria-label="Rename group" onClick={() => setRename(g.title)}><Pencil /></Button></span>}
        description={plural(g.members, 'member')} actions={<Button onClick={announce}><Megaphone /> Send announcement</Button>} />
      <Tabs defaultValue="members">
        <TabsList><TabsTrigger value="members">Members</TabsTrigger><TabsTrigger value="announcements">Announcement</TabsTrigger></TabsList>
        <TabsContent value="members" className="mt-4">
          <DataTable id="group-members" columns={columns} source={source as any} noun={['member', 'members']} selectable
            search={{ value: q, onChange: setQ, placeholder: 'Search members' }}
            actions={<>
              <Button variant="outline" size="sm" onClick={() => print()}><Printer /> Print</Button>
              <Button variant="outline" size="sm" onClick={() => setAdding(true)}><Upload /> Import or add</Button>
            </>}
            bulk={(ids, clear) => <Button variant="outline" size="sm" onClick={() => removeMembers(ids, clear)}>Remove from group</Button>}
            exportName={`group-${g.title}`} exportRow={m => ({ Name: m.name, Email: m.email, Roles: m.roles.join(', '), Added: dateTime(m.added_at) })}
            empty={{ title: 'No members yet', description: 'Add people who sign in here, or upload a spreadsheet.', action: <Button onClick={() => setAdding(true)}><Plus /> Add members</Button> }} />
        </TabsContent>
        <TabsContent value="announcements" className="mt-4">
          <DataTable id="group-announcements" columns={annColumns} source={anns} noun={['announcement', 'announcements']} onOpen={a => navigate(`/announcements/${a.id}`)}
            empty={{ title: 'Nothing sent to this group yet', description: 'Announcements sent to the group are listed here.', action: <Button onClick={announce}><Megaphone /> Send announcement</Button> }} />
        </TabsContent>
      </Tabs>
      {adding && <AddMembers group={g} onClose={() => setAdding(false)} onDone={() => { setAdding(false); raw.reload(); load(); }} />}
      {rename !== null && (
        <ResponsiveDialog open onOpenChange={o => !o && setRename(null)} title="Rename group" className="sm:max-w-md"
          footer={<><Button variant="outline" onClick={() => setRename(null)}>Cancel</Button><Button onClick={saveTitle} disabled={!rename.trim()}>Save</Button></>}>
          <Input aria-label="Title" autoFocus maxLength={120} value={rename} onChange={e => setRename(e.target.value)} />
        </ResponsiveDialog>
      )}
      {confirmDialog}
    </Page>
  );
}
