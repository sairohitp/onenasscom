import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, Megaphone, Plus } from 'lucide-react';
import { del, patch, post } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { download, readSheet, toCsv } from '@/lib/csv';
import { ago, dateTime, plural, ROLE_LABEL } from '@/lib/format';
import { navigate, setQuery, useLocation } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { useRows } from '@/hooks/use-rows';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Spinner } from '@/components/ui/spinner';
import { useAnnColumns, type Ann } from '@/pages/announcements';
import { Count, DataTable, useCursor } from '@/components/app/data-table';
import { PeopleField, type Person } from '@/components/app/picker';
import { DialogActions, ResponsiveDialog } from '@/components/app/responsive-dialog';
import { RowsTable, type Cols } from '@/components/app/rows-table';
import { MoreMenu, Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { BlockSkeleton, LoadError, useConfirm } from '@/components/app/states';

type Group = { id: string; title: string; description: string; members: number; author?: string; created_at: number };

export default function Groups({ path }: { path: string }) {
  const id = path.split('/')[2];
  return id ? <GroupPage id={id} /> : <GroupList />;
}

const announceTo = (g: { id: string; title: string }) => navigate(`/announcements/new?group=${g.id}&label=${encodeURIComponent(g.title)}&back=${encodeURIComponent(`/groups/${g.id}`)}`);
/** Deletes a group after asking; the caller decides where to go next. */
function useDelete(done: () => void) {
  const [confirm, dialog] = useConfirm();
  const remove = async (g: Group) => {
    if (!await confirm({ title: `Delete ${g.title}?`, description: `${plural(g.members, 'member')} leave the group. Their accounts and past announcements stay.`, action: 'Delete group', destructive: true })) return;
    try { await del(`/api/groups/${g.id}`); ok(`${g.title} deleted`); done(); } catch (e) { fail(e); }
  };
  return [remove, dialog] as const;
}

/** Setup, Groups (SRS 9.2): named sets of people, used as announcement audiences. */
function GroupList() {
  useCrumbs([{ label: 'Communicate' }, { label: 'Groups' }]);
  const { query } = useLocation();
  const { rows, error, reload } = useRows<Group>('/api/groups');
  const [remove, dialog] = useDelete(reload);
  const cols = useMemo<Cols<Group>>(() => [
    { id: 'title', label: 'Group', value: g => g.title },
    { id: 'description', label: 'Description', size: 360, value: g => g.description },
    { id: 'members', label: 'Members', kind: 'number', value: g => g.members, cell: g => <Count n={g.members} to={`/groups/${g.id}`} /> },
    { id: 'author', label: 'Created by', kind: 'choice', value: g => g.author },
    { id: 'created', label: 'Created', kind: 'moment', value: g => g.created_at },
  ], []);
  const add = <Button onClick={() => setQuery({ new: '1' })}><Plus /> New group</Button>;
  return (
    <Page>
      <PageHeader title="Groups" actions={add} />
      <RowsTable<Group> id="groups" rows={rows} cols={cols} noun={['group', 'groups']} error={error} reload={reload} href={g => `/groups/${g.id}`} empty={{ title: 'No groups yet', action: add }}
        rowActions={g => [{ label: 'Open', run: () => navigate(`/groups/${g.id}`) }, { label: 'Send announcement', run: () => announceTo(g) }, { label: 'Delete', run: () => remove(g), destructive: true }]} />
      {query.get('new') === '1' && <AddMembers onClose={() => setQuery({ new: null })} onDone={id => navigate(`/groups/${id}`)} />}
      {dialog}
    </Page>
  );
}

/** Add New Group, or Add New Members to one: existing users (search, three characters or more) or a filled spreadsheet template. */
function AddMembers({ group, onClose, onDone }: { group?: Group; onClose: () => void; onDone: (id: string) => void }) {
  const [title, setTitle] = useState(''), [description, setDescription] = useState('');
  const [type, setType] = useState<'existing' | 'new'>('existing');
  const [picked, setPicked] = useState<Person[]>([]);
  const [sheet, setSheet] = useState<{ file: string; rows: { name: string; email: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const read = async (f?: File) => {
    if (!f) return;
    try {
      const s = await readSheet(f);
      const ec = s.columns.find(c => /e-?mail/i.test(c)), nc = s.columns.find(c => /name/i.test(c));
      if (!ec) throw new Error('The sheet needs an Email column. Use the template.');
      setSheet({ file: f.name, rows: s.rows.map(r => ({ email: r[ec], name: nc ? r[nc] : '' })) });
    } catch (e) { fail(e); }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = type === 'existing' ? { user_ids: picked.map(p => p.id) } : { rows: sheet?.rows || [] };
    setBusy(true);
    try {
      const r = group ? await post(`/api/groups/${group.id}/members`, payload) : await post('/api/groups', { title, description, ...payload });
      ok(`${group || r.requested ? plural(r.requested ?? 0, 'member') : 'Group'} added${r.invalid ? `, ${plural(r.invalid, 'row')} skipped for an invalid email` : ''}`);
      onDone(group?.id || r.id);
    } catch (err) { fail(err); setBusy(false); }
  };
  const ready = (group || title.trim()) && (type === 'existing' ? picked.length > 0 || !group : !!sheet?.rows.length);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={group ? `Add members to ${group.title}` : 'New group'} className="sm:max-w-lg">
      <form onSubmit={submit}><FieldGroup>
        {!group && <Field><FieldLabel htmlFor="g-title">Title</FieldLabel><Input id="g-title" required autoFocus maxLength={120} value={title} onChange={e => setTitle(e.target.value)} /></Field>}
        {!group && <Field><FieldLabel htmlFor="g-desc">Description</FieldLabel><Input id="g-desc" maxLength={500} value={description} onChange={e => setDescription(e.target.value)} /></Field>}
        <Field><FieldLabel id="g-from">Members</FieldLabel>
          <RadioGroup value={type} onValueChange={v => setType(v as typeof type)} className="flex flex-wrap gap-x-4 gap-y-2" aria-labelledby="g-from">
            <Label className="font-normal"><RadioGroupItem value="existing" /> People with an account</Label>
            <Label className="font-normal"><RadioGroupItem value="new" /> From a spreadsheet</Label>
          </RadioGroup>
          {type === 'existing' ? <PeopleField id="g-people" value={picked} onChange={setPicked} /> : <>
            <div className="flex flex-wrap gap-2">
              <Input id="g-sheet" type="file" accept=".csv,.xlsx" aria-label="Spreadsheet" className="min-w-0 flex-1" onChange={e => read(e.target.files?.[0])} />
              <Button type="button" variant="outline" onClick={() => download('group-members-template.csv', toCsv([['Name', 'Email']]))}><Download /> Template</Button>
            </div>
            {sheet && <p className="text-muted-foreground">{sheet.file}: {plural(sheet.rows.length, 'row')}</p>}
          </>}
        </Field>
        <DialogActions><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!ready || busy}>{busy && <Spinner over />} {group ? 'Add members' : 'Create group'}</Button></DialogActions>
      </FieldGroup></form>
    </ResponsiveDialog>
  );
}

/** Renames a group or changes its description. */
function EditGroup({ group, onClose, onSaved }: { group: Group; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ title: group.title, description: group.description }), [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); try { await patch(`/api/groups/${group.id}`, v); ok('Group saved'); onSaved(); } catch (err) { fail(err); setBusy(false); } };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Edit group" className="sm:max-w-md">
      <form onSubmit={save}><FieldGroup>
        <Field><FieldLabel htmlFor="ge-t">Title</FieldLabel><Input id="ge-t" required autoFocus maxLength={120} value={v.title} onChange={e => setV({ ...v, title: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="ge-d">Description</FieldLabel><Input id="ge-d" maxLength={500} value={v.description} onChange={e => setV({ ...v, description: e.target.value })} /></Field>
        <DialogActions><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !v.title.trim()}>{busy && <Spinner over />} Save</Button></DialogActions>
      </FieldGroup></form>
    </ResponsiveDialog>
  );
}

type Member = { id: string; email: string; name: string; user_id: string | null; added_at: number; role: string | null; roles: string[] };
const rolesOf = (m: Member) => m.user_id ? [m.role && m.role !== 'applicant' && ROLE_LABEL[m.role], ...m.roles].filter(Boolean).join(', ') || 'User' : 'No account yet';

/** Group workspace (FIG. 37): members with selection, add, import, export, print and Send Announcement; the Announcements tab lists what was sent. */
function GroupPage({ id }: { id: string }) {
  const { query } = useLocation();
  const { data, error, reload } = useRows<never, { group: Group }>(`/api/groups/${id}`), g = data?.group;
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [adding, setAdding] = useState(false), [editing, setEditing] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const [remove, dialog] = useDelete(() => navigate('/groups'));
  const tab = query.get('tab') === 'announcements' ? 'announcements' : 'members';
  useCrumbs([{ label: 'Communicate' }, { label: 'Groups', to: '/groups' }, { label: g?.title || 'Group' }]);
  const raw = useCursor<Member>(`/api/groups/${id}/members?q=${encodeURIComponent(dq)}`);
  const source = useMemo(() => ({ ...raw, rows: raw.rows.map(m => ({ ...m, id: m.email })) }), [raw]);
  const anns = useCursor<Ann>(`/api/announcements?group=${id}`);
  const annColumns = useAnnColumns();
  const columns = useMemo<ColumnDef<Member, any>[]>(() => [
    { id: 'name', accessorKey: 'name', header: 'Name', size: 240, enableHiding: false, meta: { priority: true }, cell: ({ row: { original: m } }) => <span className="font-medium">{m.name || m.email}</span> },
    { id: 'email', accessorKey: 'email', header: 'Email', size: 260 },
    { id: 'roles', accessorFn: rolesOf, header: 'Roles', size: 220 },
    { id: 'added_at', accessorKey: 'added_at', header: 'Added', size: 120, cell: ({ getValue }) => <time title={dateTime(getValue())} className="tabular-nums text-muted-foreground">{ago(getValue())}</time> },
  ], []);
  if (error) return <Page><LoadError message={error} retry={reload} /></Page>;
  if (!g) return <Page><BlockSkeleton /></Page>;
  const removeMembers = async (emails: string[], clear: () => void) => {
    if (!await confirm({ title: `Remove ${plural(emails.length, 'member')} from ${g.title}?`, action: 'Remove', destructive: true })) return;
    try { await del(`/api/groups/${id}/members?${emails.map(e => `email=${encodeURIComponent(e)}`).join('&')}`); clear(); raw.reload(); reload(); ok(`${plural(emails.length, 'member')} removed`); } catch (e) { fail(e); }
  };
  const add = <Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus /> Add members</Button>, announce = <Button onClick={() => announceTo(g)}><Megaphone /> Send announcement</Button>;
  return (
    <Page>
      <PageHeader title={g.title} meta={g.description} tabs={{ value: tab, onChange: v => setQuery({ tab: v === 'members' ? null : v }), items: [['members', 'Members', g.members], ['announcements', 'Announcements', anns.total ?? undefined]] }}
        actions={<><MoreMenu><DropdownMenuItem onSelect={() => setEditing(true)}>Edit group</DropdownMenuItem><DropdownMenuItem onSelect={() => setTimeout(() => print())}>Print</DropdownMenuItem>
          <DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={() => remove(g)}>Delete group</DropdownMenuItem></MoreMenu>{announce}</>} />
      {tab === 'members' ? <DataTable<Member> id="group-members" columns={columns} source={source} noun={['member', 'members']} selectable search={{ value: q, onChange: setQ }} actions={add}
          bulk={(ids, clear) => <Button variant="outline" size="sm" onClick={() => removeMembers(ids, clear)}>Remove from group</Button>} rowActions={m => [{ label: 'Remove from group', run: () => { removeMembers([m.email], () => {}); }, destructive: true }]}
          exportName={`group-${g.title}`} exportRow={m => ({ Name: m.name, Email: m.email, Roles: rolesOf(m), Added: dateTime(m.added_at) })} empty={{ title: 'No members yet', action: add }} />
        : <DataTable<Ann> id="group-announcements" columns={annColumns} source={anns} noun={['announcement', 'announcements']} onOpen={a => navigate(`/announcements/${a.id}`)} empty={{ title: 'Nothing sent to this group yet', action: announce }} />}
      {adding && <AddMembers group={g} onClose={() => setAdding(false)} onDone={() => { setAdding(false); raw.reload(); reload(); }} />}
      {editing && <EditGroup group={g} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
      {confirmDialog}{dialog}
    </Page>
  );
}
