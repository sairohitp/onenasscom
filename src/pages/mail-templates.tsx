import { useEffect, useState } from 'react';
import { ArrowLeft, Mail, Plus } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { dateTime } from '@/lib/format';
import { navigate } from '@/lib/router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { blankDesign, EmailDesigner, isDesign, renderEmail, type Design } from '@/components/app/email-designer';
import { FacetFilter } from '@/components/app/filters';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, useConfirm } from '@/components/app/states';

type Tpl = { id: string; title: string; category: string; subject: string; status: string; updated_at: number; author: string };

export default function MailTemplates({ path }: { path: string }) {
  const id = path.split('/')[2];
  return id ? <Editor id={id} /> : <List />;
}

/** Setup, Mail (SRS 9.5): templates behind announcements and automated mail, with category, author, status, Edit, Duplicate and Delete. */
function List() {
  useCrumbs([{ label: 'Communicate' }, { label: 'Mail templates' }]);
  const [rows, setRows] = useState<Tpl[] | null>(null);
  const [cats, setCats] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const load = () => api('/api/mail-templates').then(r => { setRows(r.rows); setCats(r.categories); }).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  const create = async () => { try { const r = await post('/api/mail-templates', { title: 'Untitled template', design: blankDesign(), html: renderEmail(blankDesign()) }); navigate(`/mail-templates/${r.id}`); } catch (e) { fail(e); } };
  const dup = async (t: Tpl) => { try { const r = await post(`/api/mail-templates/${t.id}/duplicate`); ok('Duplicated'); navigate(`/mail-templates/${r.id}`); } catch (e) { fail(e); } };
  const remove = async (t: Tpl) => {
    if (!await confirm({ title: `Delete ${t.title}?`, description: 'Announcements already sent keep their message.', action: 'Delete template', destructive: true })) return;
    try { await del(`/api/mail-templates/${t.id}`); ok('Deleted'); load(); } catch (e) { fail(e); }
  };
  const shown = (rows || []).filter(t => (!q || t.title.toLowerCase().includes(q.toLowerCase())) && (!cat || t.category === cat));
  return (
    <Page>
      <PageHeader title="Mail templates" description="Reusable messages for announcements, round mails and event mails." actions={<Button onClick={create}><Plus /> New template</Button>} />
      {err ? <LoadError message={err} retry={load} /> : !rows ? <Skeleton className="h-64 w-full" /> : !rows.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Mail /></EmptyMedia><EmptyTitle>No templates yet</EmptyTitle><EmptyDescription>Write a message once and start announcements from it.</EmptyDescription></EmptyHeader>
          <EmptyContent><Button onClick={create}><Plus /> New template</Button></EmptyContent></Empty>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Input className="h-8 sm:w-64" placeholder="Search templates" value={q} onChange={e => setQ(e.target.value)} aria-label="Search templates" />
            <FacetFilter title="Category" value={cat} onChange={setCat} options={cats.map(c => ({ value: c, label: c, count: rows.filter(r => r.category === c).length })).filter(o => o.count)} />
          </div>
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader><TableRow><TableHead>Title</TableHead><TableHead>Category</TableHead><TableHead>Created by</TableHead><TableHead>Status</TableHead><TableHead>Updated</TableHead><TableHead className="w-56"><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
              <TableBody>{shown.map(t => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium">{t.title}</TableCell>
                  <TableCell>{t.category}</TableCell>
                  <TableCell>{t.author}</TableCell>
                  <TableCell><Badge variant={t.status === 'active' ? 'secondary' : 'outline'} className="font-normal">{t.status === 'active' ? 'Active' : 'Draft'}</Badge></TableCell>
                  <TableCell className="text-muted-foreground">{dateTime(t.updated_at)}</TableCell>
                  <TableCell className="text-end">
                    <Button variant="ghost" size="sm" onClick={() => navigate(`/mail-templates/${t.id}`)}>Edit</Button>
                    <Button variant="ghost" size="sm" onClick={() => dup(t)}>Duplicate</Button>
                    <Button variant="ghost" size="sm" onClick={() => remove(t)}>Delete</Button>
                  </TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        </div>
      )}
      {confirmDialog}
    </Page>
  );
}

function Editor({ id }: { id: string }) {
  const [t, setT] = useState<(Tpl & { design: Design }) | null>(null);
  const [cats, setCats] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  useCrumbs([{ label: 'Communicate' }, { label: 'Mail templates', to: '/mail-templates' }, { label: t?.title || 'Template' }]);
  useEffect(() => {
    api(`/api/mail-templates/${id}`).then(r => setT({ ...r.template, design: isDesign(r.template.design) ? r.template.design : blankDesign() })).catch(e => setErr(e.message));
    api('/api/mail-templates').then(r => setCats(r.categories)).catch(() => {});
  }, [id]);
  useEffect(() => { if (!dirty) return; const h = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', h); return () => removeEventListener('beforeunload', h); }, [dirty]);
  if (err) return <Page><LoadError message={err} /></Page>;
  if (!t) return <Page><Skeleton className="h-96 w-full" /></Page>;
  const set = (p: Partial<typeof t>) => { setT({ ...t, ...p }); setDirty(true); };
  const save = async () => { try { await patch(`/api/mail-templates/${id}`, { ...t, html: renderEmail(t.design) }); setDirty(false); ok('Template saved'); } catch (e) { fail(e); } };
  return (
    <Page>
      <div><Button variant="ghost" size="sm" onClick={() => navigate('/mail-templates')}><ArrowLeft /> Mail templates</Button></div>
      <PageHeader title={t.title} actions={<Button onClick={save} disabled={!dirty}>Save template</Button>} />
      <div className="grid gap-4 md:grid-cols-[2fr_1fr_auto]">
        <Field><FieldLabel htmlFor="tp-title">Title</FieldLabel><Input id="tp-title" value={t.title} maxLength={120} onChange={e => set({ title: e.target.value })} /></Field>
        <Field><FieldLabel>Category</FieldLabel>
          <Select value={t.category} onValueChange={v => set({ category: v })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{cats.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></Field>
        <Field orientation="horizontal" className="self-end pb-2"><Switch id="tp-active" checked={t.status === 'active'} onCheckedChange={v => set({ status: v ? 'active' : 'draft' })} /><FieldLabel htmlFor="tp-active">Active</FieldLabel></Field>
      </div>
      <Field><FieldLabel htmlFor="tp-subject">Subject</FieldLabel><Input id="tp-subject" value={t.subject} maxLength={300} onChange={e => set({ subject: e.target.value })} /></Field>
      <EmailDesigner value={t.design} onChange={d => set({ design: d })} fields={['name', 'email']} />
    </Page>
  );
}
