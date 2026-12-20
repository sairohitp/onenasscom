import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowLeft, Megaphone, Plus } from 'lucide-react';
import { api, del, post } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { dateTime, num } from '@/lib/format';
import { navigate, useLocation } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Announce, type Preset } from '@/components/app/announce';
import { DataTable, useCursor } from '@/components/app/data-table';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, useConfirm } from '@/components/app/states';

export type Ann = { id: string; subject: string; status: string; created_at: number; sent_at: number | null; audience: string | null; author: string; total: number; delivered: number; suppressed: number; failed: number; opened: number; clicked: number };
export const ANN_STATUS: Record<string, string> = { draft: 'Draft', sending: 'Sending', sent: 'Sent', cancelled: 'Cancelled' };
const pct = (a: number, b: number) => b ? `${Math.round(a / b * 1000) / 10}%` : '0%';

/** Tools, Announcements (SRS 10.1): the sent list with Resend Content and View Report, and Send New by role. */
export default function Announcements({ path }: { path: string }) {
  const id = path.split('/')[2];
  const loc = useLocation();
  if (id === 'new') {
    const g = loc.query.get('group'), label = loc.query.get('label') || '';
    return <Compose preset={g ? { kind: 'group', id: g, label } : undefined} back={loc.query.get('back') || '/announcements'} />;
  }
  if (id && loc.query.get('edit')) return <Compose draftId={id} back={`/announcements`} />;
  if (id) return <Report id={id} />;
  return <List />;
}

function Compose({ preset, draftId, back }: { preset?: Preset; draftId?: string; back: string }) {
  useCrumbs([{ label: 'Communicate' }, { label: 'Announcements', to: '/announcements' }, { label: draftId ? 'Edit draft' : 'Send new' }]);
  return <Page><Announce preset={preset} draftId={draftId} onClose={() => navigate(back)} onSent={id => navigate(`/announcements/${id}`)} /></Page>;
}

export function useAnnColumns() {
  return useMemo<ColumnDef<Ann, any>[]>(() => [
    { accessorKey: 'subject', header: 'Subject', size: 320, cell: ({ row: { original: a } }) => <div className="truncate font-medium">{a.subject || <span className="text-muted-foreground">No subject</span>}</div> },
    { accessorKey: 'audience', header: 'Sent to', size: 220, cell: ({ getValue }) => <span className="truncate">{getValue() || ''}</span> },
    { accessorKey: 'status', header: 'Status', size: 110, cell: ({ getValue }) => <Badge variant={getValue() === 'sent' ? 'secondary' : 'outline'} className="font-normal">{ANN_STATUS[getValue()] ?? getValue()}</Badge> },
    { accessorKey: 'total', header: 'Recipients', size: 110, meta: { align: 'end' }, cell: ({ getValue }) => <span className="tabular-nums">{getValue() ? num(getValue()) : ''}</span> },
    { id: 'opened', header: 'Opened', size: 100, meta: { align: 'end' }, cell: ({ row: { original: a } }) => <span className="tabular-nums">{a.delivered ? pct(a.opened, a.delivered) : ''}</span> },
    { accessorKey: 'created_at', header: 'Created', size: 170, cell: ({ row: { original: a } }) => <span className="text-muted-foreground">{dateTime(a.sent_at || a.created_at)}</span> },
    { accessorKey: 'author', header: 'By', size: 150 },
  ], []);
}

function List() {
  useCrumbs([{ label: 'Communicate' }, { label: 'Announcements' }]);
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const source = useCursor<Ann>(`/api/announcements?q=${encodeURIComponent(dq)}`);
  const columns = useAnnColumns();
  const resend = async (a: Ann) => { try { const r = await post(`/api/announcements/${a.id}/resend`); navigate(`/announcements/${r.id}?edit=1`); } catch (e) { fail(e); } };
  return (
    <Page>
      <PageHeader title="Announcements" description="Mail sent to a role, a group, a pipeline or a list, with delivery, open and click rates."
        actions={<Button onClick={() => navigate('/announcements/new')}><Plus /> Send new</Button>} />
      <DataTable id="announcements" columns={columns} source={source} noun={['announcement', 'announcements']}
        search={{ value: q, onChange: setQ, placeholder: 'Search announcements' }}
        onOpen={a => navigate(a.status === 'draft' ? `/announcements/${a.id}?edit=1` : `/announcements/${a.id}`)}
        rowMenu={a => <>
          <ContextMenuItem onSelect={() => resend(a)}>Resend content</ContextMenuItem>
          {a.status !== 'draft' && <ContextMenuItem onSelect={() => navigate(`/announcements/${a.id}`)}>View report</ContextMenuItem>}
        </>}
        empty={{ title: 'No announcements yet', description: 'Send one to everyone holding a role, to a group, or to a pipeline.', icon: <Megaphone />, action: <Button onClick={() => navigate('/announcements/new')}><Plus /> Send new</Button> }} />
    </Page>
  );
}

type Rec = { id: string; email: string; name: string; status: string; error: string | null; sent_at: number | null; opened_at: number | null; clicked_at: number | null };
const REC_STATUS: Record<string, string> = { pending: 'Queued', sent: 'Delivered', failed: 'Failed', suppressed: 'Suppressed' };

/** View Report (FIG. 44b): delivery, open and click rates and a status per recipient. */
function Report({ id }: { id: string }) {
  const [a, setA] = useState<(Omit<Ann, 'audience'> & { audience: { label?: string } | null; html: string; cc: string[]; bcc: string[]; sender: string; attachment_name: string | null }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [confirm, confirmDialog] = useConfirm();
  useCrumbs([{ label: 'Communicate' }, { label: 'Announcements', to: '/announcements' }, { label: a?.subject || 'Report' }]);
  const load = () => api(`/api/announcements/${id}`).then(r => setA(r.announcement)).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [id]);
  useEffect(() => { if (a?.status === 'sending') { const t = setTimeout(load, 10000); return () => clearTimeout(t); } }, [a]);
  const source = useCursor<Rec>(`/api/announcements/${id}/recipients?status=${status === 'all' ? '' : status}&q=${encodeURIComponent(dq)}`, {});
  const rows = useMemo(() => ({ ...source, rows: source.rows.map(r => ({ ...r, id: r.email })) }), [source]);
  const columns = useMemo<ColumnDef<Rec, any>[]>(() => [
    { accessorKey: 'email', header: 'Recipient', size: 280, cell: ({ row: { original: r } }) => <div className="min-w-0"><div className="truncate font-medium">{r.name || r.email}</div>{r.name && <div className="truncate text-xs text-muted-foreground">{r.email}</div>}</div> },
    { accessorKey: 'status', header: 'Status', size: 130, cell: ({ row: { original: r } }) => <Badge variant={r.status === 'failed' ? 'destructive' : r.status === 'sent' ? 'secondary' : 'outline'} className="font-normal" title={r.error || undefined}>{r.clicked_at ? 'Clicked' : r.opened_at ? 'Opened' : REC_STATUS[r.status]}</Badge> },
    { accessorKey: 'sent_at', header: 'Delivered at', size: 170, cell: ({ getValue }) => dateTime(getValue()) },
    { accessorKey: 'opened_at', header: 'Opened at', size: 170, cell: ({ getValue }) => getValue() ? dateTime(getValue()) : <span className="text-muted-foreground">Not opened</span> },
    { accessorKey: 'clicked_at', header: 'Clicked at', size: 170, cell: ({ getValue }) => getValue() ? dateTime(getValue()) : <span className="text-muted-foreground">Not clicked</span> },
  ], []);
  if (err) return <Page><LoadError message={err} retry={load} /></Page>;
  if (!a) return <Page><Skeleton className="h-64 w-full" /></Page>;
  const done = a.delivered + a.suppressed + a.failed;
  const cancel = async () => {
    if (!await confirm({ title: 'Stop sending?', description: 'Messages already delivered stay delivered. The rest are not sent.', action: 'Stop sending', destructive: true })) return;
    try { await post(`/api/announcements/${id}/cancel`); ok('Sending stopped'); load(); } catch (e) { fail(e); }
  };
  const resend = async () => { try { const r = await post(`/api/announcements/${id}/resend`); navigate(`/announcements/${r.id}?edit=1`); } catch (e) { fail(e); } };
  const remove = async () => {
    if (!await confirm({ title: 'Delete this draft?', action: 'Delete draft', destructive: true })) return;
    try { await del(`/api/announcements/${id}`); navigate('/announcements'); } catch (e) { fail(e); }
  };
  return (
    <Page>
      <div><Button variant="ghost" size="sm" onClick={() => navigate('/announcements')}><ArrowLeft /> Announcements</Button></div>
      <PageHeader title={a.subject || 'No subject'} description={`${ANN_STATUS[a.status]}${a.audience?.label ? ` to ${a.audience.label}` : ''}${a.sent_at ? `, ${dateTime(a.sent_at)}` : ''}${a.attachment_name ? `. Attachment: ${a.attachment_name}` : ''}`}
        actions={<>
          {a.status === 'sending' && <Button variant="outline" onClick={cancel}>Stop sending</Button>}
          {a.status === 'draft' ? <><Button variant="outline" onClick={remove}>Delete</Button><Button onClick={() => navigate(`/announcements/${id}?edit=1`)}>Edit draft</Button></>
            : <Button variant="outline" onClick={resend}>Resend content</Button>}
        </>} />
      {a.status === 'sending' && <div className="flex items-center gap-3 text-sm"><Progress value={a.total ? done / a.total * 100 : 0} className="max-w-sm" /><span className="tabular-nums text-muted-foreground">{num(done)} of {num(a.total)} processed</span></div>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat title="Total delivery" value={`${num(a.delivered)} / ${num(a.total)}`} note={pct(a.delivered, a.total)} />
        <Stat title="Total opened" value={`${num(a.opened)} / ${num(a.delivered)}`} note={pct(a.opened, a.delivered)} />
        <Stat title="Total clicked" value={`${num(a.clicked)} / ${num(a.opened)}`} note={pct(a.clicked, a.opened)} />
      </div>
      <DataTable id="announcement-recipients" columns={columns} source={rows as any} noun={['recipient', 'recipients']}
        search={{ value: q, onChange: setQ, placeholder: 'Search recipients' }}
        filters={<ToggleGroup type="single" variant="outline" size="sm" value={status} onValueChange={v => v && setStatus(v)}>
          <ToggleGroupItem value="all">All</ToggleGroupItem><ToggleGroupItem value="sent">Delivered</ToggleGroupItem><ToggleGroupItem value="opened">Opened</ToggleGroupItem>
          <ToggleGroupItem value="suppressed">Suppressed</ToggleGroupItem><ToggleGroupItem value="failed">Failed</ToggleGroupItem>
        </ToggleGroup>}
        exportName={`report-${a.subject.slice(0, 40)}`} exportRow={r => ({ Name: r.name, Email: r.email, Status: REC_STATUS[r.status], 'Delivered at': dateTime(r.sent_at), 'Opened at': dateTime(r.opened_at), 'Clicked at': dateTime(r.clicked_at), Error: r.error || '' })}
        empty={{ title: a.status === 'draft' ? 'Not sent yet' : 'No recipients here', description: a.status === 'draft' ? 'Recipients are listed once the announcement is sent.' : 'Try another filter.' }} />
      {confirmDialog}
    </Page>
  );
}

function Stat({ title, value, note }: { title: string; value: string; note: string }) {
  return <Card><CardHeader><CardDescription>{title}</CardDescription><CardTitle className="text-2xl tabular-nums">{value}</CardTitle><p className="text-sm text-muted-foreground tabular-nums">{note}</p></CardHeader></Card>;
}
