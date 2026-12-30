import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, FileText, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { api, del, patch, post, upload } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { ago } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ResponsiveDialog } from './responsive-dialog';
import { Page, PageHeader, useCrumbs } from './shell';
import { useConfirm } from './states';

// Shared resources (feature repository: tools.resources): guides, templates and links for staff, founders or both.

type Resource = { id: string; title: string; description: string; category: string; url: string; file_id: string | null; file_name: string | null; audience: 'staff' | 'founders' | 'everyone';
  created_by: string; creator: string | null; updated_at: number };
const AUD = { staff: 'Staff only', founders: 'Founders (portal)', everyone: 'Staff and founders' };

export function Resources() {
  const { me } = useApp();
  const [rows, setRows] = useState<Resource[] | null>(null);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Partial<Resource> | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  useCrumbs([{ label: 'Resources' }]);
  const load = () => api<{ resources: Resource[] }>('/api/resources').then(r => setRows(r.resources)).catch(fail);
  useEffect(() => { load(); }, []);
  const shown = useMemo(() => { const t = q.trim().toLowerCase(); return (rows ?? []).filter(r => !t || `${r.title} ${r.description} ${r.category}`.toLowerCase().includes(t)); }, [rows, q]);
  const categories = [...new Set((rows ?? []).map(r => r.category).filter(Boolean))];
  const mine = (r: Resource) => r.created_by === me.id || isAdmin(me);
  const remove = async (r: Resource) => { if (await confirm({ title: `Delete ${r.title}?`, action: 'Delete', destructive: true })) del(`/api/resources/${r.id}`).then(load).catch(fail); };
  return (
    <Page>
      <PageHeader title="Resources" description="Guides, templates and links for the team and for founders. Founders see theirs in the portal."
        actions={<Button onClick={() => setEditing({ audience: 'staff' })}><Plus /> Add resource</Button>} />
      <InputGroup className="max-w-sm"><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput aria-label="Search resources" placeholder="Search resources" value={q} onChange={x => setQ(x.target.value)} /></InputGroup>
      {rows && !rows.length ? <Empty><EmptyHeader><EmptyTitle>No resources yet</EmptyTitle><EmptyDescription>Add a guide, template or useful link.</EmptyDescription></EmptyHeader></Empty> : rows && (
        <Table><TableHeader><TableRow><TableHead>Title</TableHead><TableHead>Category</TableHead><TableHead>Who sees it</TableHead><TableHead>Updated</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>{shown.map(r => (
            <TableRow key={r.id}>
              <TableCell><a className="inline-flex items-center gap-1.5 font-medium underline-offset-4 hover:underline" href={r.url || `/api/files/${r.file_id}`} target={r.url ? '_blank' : undefined} rel="noopener noreferrer">
                {r.url ? <ExternalLink className="size-4" /> : <FileText className="size-4" />}{r.title}</a>{r.description && <span className="block max-w-md truncate text-xs text-muted-foreground">{r.description}</span>}</TableCell>
              <TableCell>{r.category}</TableCell><TableCell><Badge variant="outline" className="font-normal">{AUD[r.audience]}</Badge></TableCell>
              <TableCell>{ago(r.updated_at)}{r.creator && <span className="block text-xs text-muted-foreground">{r.creator}</span>}</TableCell>
              <TableCell className="text-right whitespace-nowrap">{mine(r) && <><Button variant="ghost" size="icon" className="size-8" aria-label={`Edit ${r.title}`} onClick={() => setEditing(r)}><Pencil /></Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Delete ${r.title}`} onClick={() => remove(r)}><Trash2 /></Button></>}</TableCell>
            </TableRow>
          ))}</TableBody></Table>)}
      {editing && <ResourceDialog r={editing} categories={categories} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {confirmDialog}
    </Page>
  );
}

function ResourceDialog({ r, categories, onClose, onSaved }: { r: Partial<Resource>; categories: string[]; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ title: r.title ?? '', description: r.description ?? '', category: r.category ?? '', url: r.url ?? '', file_id: r.file_id ?? null, file_name: r.file_name ?? '', audience: r.audience ?? 'staff' });
  const save = () => (r.id ? patch(`/api/resources/${r.id}`, v) : post('/api/resources', v)).then(() => { ok('Resource saved'); onSaved(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={r.id ? 'Edit resource' : 'Add resource'} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="rs-t">Title</FieldLabel><Input id="rs-t" maxLength={160} value={v.title} onChange={x => setV({ ...v, title: x.target.value })} /></Field>
        <Field><FieldLabel htmlFor="rs-d">Description</FieldLabel><Textarea id="rs-d" rows={2} maxLength={1000} value={v.description} onChange={x => setV({ ...v, description: x.target.value })} /></Field>
        <Field><FieldLabel htmlFor="rs-c">Category</FieldLabel><Input id="rs-c" list="rs-cats" maxLength={60} value={v.category} onChange={x => setV({ ...v, category: x.target.value })} placeholder="Fundraising" />
          <datalist id="rs-cats">{categories.map(c => <option key={c} value={c} />)}</datalist></Field>
        <Field><FieldLabel htmlFor="rs-u">Link</FieldLabel><Input id="rs-u" type="url" maxLength={800} placeholder="https://" value={v.url} onChange={x => setV({ ...v, url: x.target.value })} /><FieldDescription>Or upload a file instead.</FieldDescription></Field>
        <Field><FieldLabel htmlFor="rs-f">File</FieldLabel><Input id="rs-f" type="file" onChange={async x => {
          const f = x.target.files?.[0]; x.target.value = '';
          if (!f) return;
          try { const up = await upload(f, 'resource'); setV(o => ({ ...o, file_id: up.id, file_name: up.name, url: '' })); ok('File uploaded. Save to keep it.'); } catch (err) { fail(err); }
        }} /><FieldDescription>{v.file_id ? `Attached: ${v.file_name}. ` : ''}Up to 10 MB.</FieldDescription></Field>
        <Field><FieldLabel htmlFor="rs-a">Who sees it</FieldLabel>
          <Select value={v.audience} onValueChange={a => setV({ ...v, audience: a as Resource['audience'] })}><SelectTrigger id="rs-a"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(AUD).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}
