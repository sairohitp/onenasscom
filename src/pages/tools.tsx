import { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { AUDIENCE, date, num, plural } from '@/lib/format';
import { setQuery, useLocation } from '@/lib/router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { TwoPart } from '@/components/app/data-table';
import { RowsTable, type Col } from '@/components/app/rows-table';
import { NoticeTitle, type Notice } from '@/components/app/notices';
import { DialogActions, ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { useConfirm } from '@/components/app/states';
import { ISSUE, NewTicketDialog, StatusBadge, TICKET_KIND, TicketThread, type Ticket } from '@/components/app/tickets';
import { Resources } from '@/components/app/resources';

export default function Tools({ path }: { path: string }) {
  return path.startsWith('/noticeboard') ? <NoticeboardPage /> : path === '/resources' ? <Resources /> : <Grievances />;
}

// ---------------------------------------------------------------------------------------------- grievances

const typeOf = (t: Ticket) => t.source === 'public' ? 'public' : t.kind;
const GRIEVANCE_TABS = [['open', 'Open'], ['closed', 'Closed'], ['all', 'All']] as const;

function Grievances() {
  const { me, boot } = useApp();
  const { query } = useLocation();
  const [d, setD] = useState<{ rows: Ticket[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [raising, setRaising] = useState(false);
  const status = query.get('status') ?? 'open', open = query.get('ticket');
  const staff = useMemo(() => boot.users.filter(u => u.role !== 'applicant').sort((a, b) => a.name.localeCompare(b.name)), [boot.users]);
  useCrumbs([{ label: 'Tools' }, { label: 'Grievances' }]);
  const load = () => { setErr(null); api<NonNullable<typeof d>>('/api/grievances').then(setD).catch(e => setErr(e.message)); };
  useEffect(() => { load(); }, []);

  const rows = useMemo(() => d && d.rows.filter(t => status === 'all' || t.status === status), [d, status]);
  const count = (s: string) => d ? ` (${num(d.rows.filter(t => s === 'all' || t.status === s).length)})` : '';
  const assignMe = async (ids: string[]) => {
    try { for (const id of ids) await post(`/api/tickets/${id}/assign`, { assignee_id: 'me' }); ok(ids.length > 1 ? `${plural(ids.length, 'ticket')} assigned to you` : 'Assigned to you'); load(); } catch (e) { fail(e); }
  };
  const cols = useMemo<Col<Ticket>[]>(() => [
    { id: 'subject', label: 'Ticket', value: t => t.subject, cell: t => <TwoPart main={t.subject} sub={t.body} /> },
    { id: 'type', label: 'Type', kind: 'choice', value: typeOf, names: { ...TICKET_KIND, public: 'Support form' } },
    { id: 'issue', label: 'Issue', kind: 'choice', value: t => t.issue_type, names: ISSUE },
    { id: 'raised_by', label: 'Raised by', value: t => t.user_name ?? t.name ?? t.email },
    { id: 'startup', label: 'Startup', value: t => t.startup },
    { id: 'pipeline', label: 'Pipeline', kind: 'choice', value: t => t.pipeline, hidden: true },
    { id: 'assignee', label: 'Assigned to', kind: 'choice', value: t => t.assignee_name,
      cell: t => t.assignee_name ?? (t.status === 'open' ? <Button variant="outline" size="xs" onClick={e => { e.stopPropagation(); assignMe([t.id]); }}>Assign to me</Button> : null) },
    { id: 'replies', label: 'Replies', kind: 'number', value: t => t.replies ?? 0 },
    { id: 'status', label: 'Status', kind: 'choice', value: t => t.status, names: { open: 'Open', closed: 'Closed' }, cell: t => <StatusBadge s={t.status} />, hidden: status !== 'all' },
    { id: 'raised', label: 'Raised', kind: 'moment', value: t => t.at },
    { id: 'updated', label: 'Last update', kind: 'moment', value: t => t.updated_at ?? t.at },
  ], [status]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Page>
      <PageHeader title="Grievances" actions={<Button onClick={() => setRaising(true)}><Plus /> New ticket</Button>}
        tabs={<Tabs value={status} onValueChange={v => setQuery({ status: v === 'open' ? null : v })}>
          <TabsList>{GRIEVANCE_TABS.map(([k, l]) => <TabsTrigger key={k} value={k}>{l}{count(k)}</TabsTrigger>)}</TabsList>
        </Tabs>} />
      <RowsTable key={status} id="grievances" rows={rows} cols={cols} noun={['ticket', 'tickets']} error={err} reload={load} sort="-updated" saved text={t => `${t.body} ${t.email ?? ''}`}
        onOpen={t => setQuery({ ticket: t.id })} activeId={open} empty={{ title: status === 'open' ? 'No open tickets' : status === 'closed' ? 'No closed tickets' : 'No tickets yet' }}
        selectable bulk={(ids, clear) => <Button size="sm" variant="outline" onClick={() => assignMe(ids).then(clear)}>Assign to me</Button>}
        rowActions={t => [{ label: 'Open', run: () => setQuery({ ticket: t.id }) }, t.status === 'open' && t.assignee_id !== me.id && { label: 'Assign to me', run: () => assignMe([t.id]) },
          t.email && { label: 'Copy email', run: () => navigator.clipboard.writeText(t.email!).then(() => ok('Email copied')) }]} />
      {raising && <NewTicketDialog endpoint="/api/grievances" title="New ticket" extra={{ assign_me: true }}
        onClose={() => setRaising(false)} onSaved={() => { setRaising(false); load(); }} />}
      {open && <TicketThread key={open} id={open} staff={staff} onClose={() => { setQuery({ ticket: null }); load(); }} />}
    </Page>
  );
}

// ---------------------------------------------------------------------------------------------- noticeboard

type NoticeRow = Notice & { active: number; user_name: string | null; updated_at: number };

function NoticeboardPage() {
  const { me, boot } = useApp();
  const [d, setD] = useState<{ notices: NoticeRow[]; today: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<NoticeRow | 'new' | null>(null);
  const [confirm, dialog] = useConfirm();
  const admin = isAdmin(me);
  useCrumbs([{ label: 'Tools' }, { label: 'Noticeboard' }]);
  const load = () => { setErr(null); api<NonNullable<typeof d>>('/api/notices?all=1').then(setD).catch(e => setErr(e.message)); };
  useEffect(() => { load(); }, []);
  const toggle = (n: NoticeRow, active: boolean) => {
    setD(cur => cur && { ...cur, notices: cur.notices.map(x => x.id === n.id ? { ...x, active: active ? 1 : 0 } : x) });
    patch(`/api/notices/${n.id}`, { active }).then(() => ok(active ? 'Notice shown' : 'Notice hidden')).catch(e => { fail(e); load(); });
  };
  const remove = async (n: NoticeRow) => {
    if (await confirm({ title: `Delete "${n.title}"?`, action: 'Delete', destructive: true }))
      del(`/api/notices/${n.id}`).then(() => { ok('Notice deleted'); load(); }).catch(fail);
  };
  const today = d?.today ?? '';
  const cols = useMemo<Col<NoticeRow>[]>(() => [
    { id: 'title', label: 'Notice', value: n => n.title, cell: n => <TwoPart main={<NoticeTitle n={n} />} sub={n.body} /> },
    { id: 'category', label: 'Category', kind: 'choice', value: n => n.category },
    { id: 'audience', label: 'Shown to', kind: 'choice', value: n => n.audience, names: AUDIENCE },
    { id: 'until', label: 'Until', kind: 'date', value: n => n.ends_on, cell: n => n.ends_on ? <span className="inline-flex items-center gap-2">{date(n.ends_on)}{n.ends_on < today && <Badge variant="outline" className="font-normal">Ended</Badge>}</span> : null },
    { id: 'by', label: 'Posted by', kind: 'choice', value: n => n.user_name },
    { id: 'posted', label: 'Posted', kind: 'moment', value: n => n.at },
    { id: 'active', label: 'Shown', kind: 'bool', value: n => !!n.active, priority: true, cell: n => <Switch checked={!!n.active} disabled={!admin} onCheckedChange={v => toggle(n, v)} aria-label={`Show ${n.title}`} /> },
  ], [admin, today]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Page>
      <PageHeader title="Noticeboard"
        actions={admin && <Button onClick={() => setEditing('new')}><Plus /> New notice</Button>} />
      <RowsTable id="notices" rows={d && d.notices} cols={cols} noun={['notice', 'notices']} error={err} reload={load} sort="-posted" onOpen={admin ? n => setEditing(n) : undefined}
        rowActions={admin ? n => [{ label: 'Edit', run: () => setEditing(n) }, { label: 'Delete', run: () => remove(n), destructive: true }] : undefined} />
      {editing && <NoticeDialog notice={editing === 'new' ? undefined : editing} categories={[...new Set([...(boot.settings?.notice_categories ?? ['Promotion', 'Event', 'Deadline', 'Others']), ...(d?.notices ?? []).map(n => n.category)])]}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {dialog}
    </Page>
  );
}

function NoticeDialog({ notice, categories, onClose, onSaved }: { notice?: NoticeRow; categories: string[]; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ title: notice?.title ?? '', category: notice?.category ?? 'Others', url: notice?.url ?? '', body: notice?.body ?? '', audience: notice?.audience ?? 'all', ends_on: notice?.ends_on ?? '' });
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { if (notice) await patch(`/api/notices/${notice.id}`, v); else await post('/api/notices', v); ok(notice ? 'Notice saved' : 'Notice posted'); onSaved(); }
    catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={notice ? 'Edit notice' : 'New notice'} className="sm:max-w-lg">
      <form onSubmit={save} className="flex flex-col gap-3">
        <Field><FieldLabel htmlFor="nb-t">Title</FieldLabel><Input id="nb-t" required autoFocus maxLength={200} value={v.title} onChange={e => setV({ ...v, title: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="nb-c">Category</FieldLabel><Input id="nb-c" list="nb-cats" maxLength={60} value={v.category} onChange={e => setV({ ...v, category: e.target.value })} />
            <datalist id="nb-cats">{categories.map(c => <option key={c} value={c} />)}</datalist></Field>
          <Field><FieldLabel htmlFor="nb-a">Shown to</FieldLabel>
            <Select value={v.audience} onValueChange={audience => setV({ ...v, audience })}><SelectTrigger id="nb-a" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(AUDIENCE).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
        </div>
        <Field><FieldLabel htmlFor="nb-u">Link</FieldLabel><Input id="nb-u" maxLength={500} placeholder="https://... or a page in onenasscom, such as /events" value={v.url} onChange={e => setV({ ...v, url: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="nb-b">Description</FieldLabel><Textarea id="nb-b" rows={3} maxLength={2000} value={v.body} onChange={e => setV({ ...v, body: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="nb-e">Show until</FieldLabel><Input id="nb-e" type="date" value={v.ends_on} onChange={e => setV({ ...v, ends_on: e.target.value })} />
          </Field>
        <DialogActions><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !v.title.trim()}>{busy && <Spinner over />} {notice ? 'Save' : 'Post notice'}</Button></DialogActions>
      </form>
    </ResponsiveDialog>
  );
}
