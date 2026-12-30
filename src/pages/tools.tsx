import { useEffect, useState } from 'react';
import { Download, MessageSquareWarning, Pencil, Pin, Plus, Search, Trash2 } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { download, toCsv } from '@/lib/csv';
import { AUDIENCE, ago, date, dateTime, num, plural } from '@/lib/format';
import { setQuery, useLocation } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { FacetFilter, ResetFilters } from '@/components/app/filters';
import { NoticeTitle, type Notice } from '@/components/app/notices';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, useConfirm } from '@/components/app/states';
import { ISSUE, NewTicketDialog, StatusBadge, TICKET_KIND, TicketThread, type Ticket } from '@/components/app/tickets';
import { Resources } from '@/components/app/resources';

export default function Tools({ path }: { path: string }) {
  return path.startsWith('/noticeboard') ? <NoticeboardPage /> : path === '/resources' ? <Resources /> : <Grievances />;
}

// ---------------------------------------------------------------------------------------------- grievances

const SOURCE = (t: Ticket) => t.source === 'public' ? 'Support form' : TICKET_KIND[t.kind] ?? 'Ticket';

function Grievances() {
  const { me, boot } = useApp();
  const { query } = useLocation();
  const [d, setD] = useState<{ rows: Ticket[]; counts: { all: number; open: number; closed: number } } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [raising, setRaising] = useState(false);
  const dq = useDebounced(q, 150).toLowerCase();
  const status = query.get('status') ?? 'open', type = query.get('type'), issue = query.get('issue'), who = query.get('assignee'), open = query.get('ticket');
  const staff = boot.users.filter(u => u.role !== 'applicant').sort((a, b) => a.name.localeCompare(b.name));
  useCrumbs([{ label: 'Tools' }, { label: 'Grievances' }]);
  const load = () => { setErr(null); api<NonNullable<typeof d>>('/api/grievances').then(setD).catch(e => setErr(e.message)); };
  useEffect(() => { load(); }, []);

  const all = d?.rows ?? [];
  const typeOf = (t: Ticket) => t.source === 'public' ? 'public' : t.kind;
  const base = all.filter(t => (!type || typeOf(t) === type) && (!issue || t.issue_type === issue)
    && (!who || (who === 'me' ? t.assignee_id === me.id : who === 'none' ? !t.assignee_id : t.assignee_id === who))
    && (!dq || `${t.subject} ${t.body} ${t.user_name ?? ''} ${t.email ?? ''} ${t.startup ?? ''}`.toLowerCase().includes(dq)));
  const list = base.filter(t => status === 'all' || t.status === status);
  const assignMe = (t: Ticket) => post(`/api/tickets/${t.id}/assign`, { assignee_id: 'me' }).then(() => { ok('Assigned to you'); load(); }).catch(fail);
  const exportCsv = () => download(`grievances-${new Date().toISOString().slice(0, 10)}.csv`, toCsv([
    ['Subject', 'Type', 'Issue', 'Status', 'Raised by', 'Email', 'Startup', 'Pipeline', 'Assigned to', 'Raised', 'Last update', 'Replies', 'Description'],
    ...list.map(t => [t.subject, SOURCE(t), ISSUE[t.issue_type] ?? t.issue_type, t.status, t.user_name ?? '', t.email ?? '', t.startup ?? '', t.pipeline ?? '', t.assignee_name ?? '',
      dateTime(t.at), dateTime(t.updated_at ?? t.at), t.replies ?? 0, t.body]),
  ]));

  return (
    <Page>
      <PageHeader title="Grievances" description="Help requests, grievances and support-form requests from every pipeline, in one list."
        actions={<div className="flex gap-2">
          <Button variant="outline" onClick={exportCsv} disabled={!list.length}><Download /> Export</Button>
          <Button onClick={() => setRaising(true)}><Plus /> Raise a ticket</Button>
        </div>} />
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={status} onValueChange={v => v && setQuery({ status: v === 'open' ? null : v })} aria-label="Status">
          <ToggleGroupItem value="open">Open {d ? num(base.filter(t => t.status === 'open').length) : ''}</ToggleGroupItem>
          <ToggleGroupItem value="closed">Closed {d ? num(base.filter(t => t.status === 'closed').length) : ''}</ToggleGroupItem>
          <ToggleGroupItem value="all">All {d ? num(base.length) : ''}</ToggleGroupItem>
        </ToggleGroup>
        <InputGroup className="h-8 w-full sm:w-64">
          <InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${plural(all.length, 'ticket')}`} aria-label="Search tickets" />
        </InputGroup>
        <FacetFilter title="Type" value={type} onChange={v => setQuery({ type: v })} options={[['grievance', 'Grievance'], ['help', 'Help request'], ['public', 'Support form']].map(([value, label]) => ({ value: value!, label: label!, count: all.filter(t => typeOf(t) === value).length }))} />
        <FacetFilter title="Issue" value={issue} onChange={v => setQuery({ issue: v })} options={Object.entries(ISSUE).map(([value, label]) => ({ value, label, count: all.filter(t => t.issue_type === value).length }))} />
        <FacetFilter title="Assigned to" value={who} onChange={v => setQuery({ assignee: v })} options={[
          { value: 'me', label: 'Me', count: all.filter(t => t.assignee_id === me.id).length }, { value: 'none', label: 'Nobody', count: all.filter(t => !t.assignee_id).length },
          ...staff.filter(u => u.id !== me.id && all.some(t => t.assignee_id === u.id)).map(u => ({ value: u.id, label: u.name, count: all.filter(t => t.assignee_id === u.id).length })),
        ]} />
        <ResetFilters show={!!(type || issue || who)} onClick={() => setQuery({ type: null, issue: null, assignee: null })} />
      </div>
      {err ? <LoadError message={err} retry={load} /> : !d ? <Skeleton className="h-64 w-full" /> : !list.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><MessageSquareWarning /></EmptyMedia>
          <EmptyTitle>{all.length ? (status === 'open' ? 'No open tickets match' : 'No tickets match') : 'No tickets yet'}</EmptyTitle>
          <EmptyDescription>{all.length ? 'Change the status, search or filters.' : 'Tickets raised by founders, users and the public support form appear here.'}</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader className="bg-muted/50"><TableRow>
              <TableHead className="ps-4">Ticket</TableHead><TableHead className="hidden md:table-cell">Raised by</TableHead><TableHead className="hidden lg:table-cell">Issue</TableHead>
              <TableHead className="hidden sm:table-cell">Assigned to</TableHead><TableHead className="hidden md:table-cell">Last update</TableHead><TableHead>Status</TableHead><TableHead className="pe-4" />
            </TableRow></TableHeader>
            <TableBody>{list.map(t => (
              <TableRow key={t.id} className="cursor-pointer align-top" onClick={() => setQuery({ ticket: t.id })}>
                <TableCell className="max-w-md ps-4">
                  <button type="button" className="text-start font-medium hover:underline" onClick={e => { e.stopPropagation(); setQuery({ ticket: t.id }); }}>{t.subject}</button>
                  <p className="line-clamp-1 text-muted-foreground">{SOURCE(t)}{t.replies ? `, ${plural(t.replies, 'reply', 'replies')}` : ''}: {t.body}</p>
                </TableCell>
                <TableCell className="hidden md:table-cell">{t.user_name ?? 'Unknown'}{(t.startup || t.pipeline) && <p className="text-muted-foreground">{t.startup ?? t.pipeline}</p>}</TableCell>
                <TableCell className="hidden lg:table-cell">{ISSUE[t.issue_type] ?? 'Other'}</TableCell>
                <TableCell className="hidden sm:table-cell">{t.assignee_name ?? <span className="text-muted-foreground">Nobody</span>}</TableCell>
                <TableCell className="hidden whitespace-nowrap md:table-cell">{ago(t.updated_at ?? t.at)}</TableCell>
                <TableCell><StatusBadge s={t.status} /></TableCell>
                <TableCell className="pe-4 text-end">{t.status === 'open' && t.assignee_id !== me.id &&
                  <Button variant="outline" size="sm" onClick={e => { e.stopPropagation(); assignMe(t); }}>Assign to me</Button>}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
      {raising && <NewTicketDialog endpoint="/api/grievances" title="Raise a ticket" description="Record a request that reached you another way, such as by phone." extra={{ assign_me: true }}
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
    if (await confirm({ title: `Delete "${n.title}"?`, description: 'To hide it for now, switch it off instead.', action: 'Delete', destructive: true }))
      del(`/api/notices/${n.id}`).then(() => { ok('Notice deleted'); load(); }).catch(fail);
  };
  const expired = (n: NoticeRow) => !!(d && n.ends_on && n.ends_on < d.today);

  return (
    <Page>
      <PageHeader title="Noticeboard" description="Notices pinned on Home for staff and in the portal for users. Switch one off to hide it without deleting it."
        actions={admin && <Button onClick={() => setEditing('new')}><Plus /> New notice</Button>} />
      {err ? <LoadError message={err} retry={load} /> : !d ? <Skeleton className="h-64 w-full" /> : !d.notices.length ? (
        <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Pin /></EmptyMedia><EmptyTitle>No notices yet</EmptyTitle>
          <EmptyDescription>Post a notice to show it on Home, in the portal, or both.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader className="bg-muted/50"><TableRow>
              <TableHead className="ps-4">Notice</TableHead><TableHead className="hidden sm:table-cell">Category</TableHead><TableHead className="hidden md:table-cell">Shown to</TableHead>
              <TableHead className="hidden lg:table-cell">Until</TableHead><TableHead>Active</TableHead><TableHead className="pe-4" />
            </TableRow></TableHeader>
            <TableBody>{d.notices.map(n => (
              <TableRow key={n.id} className="align-top">
                <TableCell className="max-w-lg ps-4"><span className="font-medium"><NoticeTitle n={n} /></span>
                  {n.body && <p className="line-clamp-2 text-muted-foreground">{n.body}</p>}
                  <p className="text-muted-foreground">{n.user_name ?? 'Someone'}, {date(n.at)}</p></TableCell>
                <TableCell className="hidden sm:table-cell">{n.category}</TableCell>
                <TableCell className="hidden md:table-cell">{AUDIENCE[n.audience]}</TableCell>
                <TableCell className="hidden whitespace-nowrap lg:table-cell">{n.ends_on ? <>{date(n.ends_on)}{expired(n) && <Badge variant="outline" className="ms-2 font-normal">Ended</Badge>}</> : 'Until switched off'}</TableCell>
                <TableCell><Switch checked={!!n.active} disabled={!admin} onCheckedChange={v => toggle(n, v)} aria-label={`Show ${n.title}`} /></TableCell>
                <TableCell className="pe-4 text-end whitespace-nowrap">{admin && <>
                  <Button variant="ghost" size="icon-sm" aria-label="Edit" onClick={() => setEditing(n)}><Pencil /></Button>
                  <Button variant="ghost" size="icon-sm" aria-label="Delete" onClick={() => remove(n)}><Trash2 /></Button>
                </>}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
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
      <form onSubmit={save} className="flex flex-col gap-3 pb-4 sm:pb-0">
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
          <FieldDescription>Leave empty to show it until it is switched off.</FieldDescription></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !v.title.trim()}>{busy && <Spinner />} {notice ? 'Save' : 'Post notice'}</Button></div>
      </form>
    </ResponsiveDialog>
  );
}
