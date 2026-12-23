import { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { api, post } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { ago } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { useConfirm } from '@/components/app/states';

export const ISSUE: Record<string, string> = {
  account: 'Account and sign-in', application: 'Application', program: 'Program', events: 'Events', funding: 'Funding', payments: 'Payments', technical: 'Technical problem', other: 'Other',
};
export const TICKET_KIND: Record<string, string> = { grievance: 'Grievance', help: 'Help request' };
export type Ticket = {
  id: string; kind: string; source: string; issue_type: string; item_id: string | null; space_id: string | null; user_id: string | null; email: string | null; name: string;
  subject: string; body: string; status: string; at: number; updated_at: number | null; closed_at: number | null; assignee_id?: string | null; assignee_name?: string | null;
  user_name: string | null; startup?: string | null; pipeline?: string | null; replies?: number;
};
type Reply = { id: string; body: string; at: number; user_name: string | null };
type Staff = { id: string; name: string };

export const StatusBadge = ({ s }: { s: string }) => <Badge variant={s === 'open' ? 'secondary' : 'outline'} className="font-normal">{s === 'open' ? 'Open' : 'Closed'}</Badge>;

/** One ticket with its replies. Staff also get the raiser's details, the assignee and, for the support form, a mail link. */
export function TicketThread({ id, staff, onClose }: { id: string; staff?: Staff[]; onClose: () => void }) {
  const [d, setD] = useState<{ ticket: Ticket; replies: Reply[] } | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, dialog] = useConfirm();
  const load = () => api<{ ticket: Ticket; replies: Reply[] }>(`/api/tickets/${id}`).then(setD).catch(e => { fail(e); onClose(); });
  useEffect(() => { load(); }, [id]);
  const reply = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await post(`/api/tickets/${id}/replies`, { body: text }); setText(''); load(); } catch (err) { fail(err); }
    setBusy(false);
  };
  const toggle = async () => {
    if (!d) return;
    const closing = d.ticket.status === 'open';
    if (closing && !(await confirm({ title: 'Close this ticket?', description: 'The person who raised it is told. A reply from them reopens it.', action: 'Close ticket' }))) return;
    post(`/api/tickets/${id}/status`, { status: closing ? 'closed' : 'open' }).then(() => { ok(closing ? 'Ticket closed' : 'Ticket reopened'); load(); }).catch(fail);
  };
  const assign = (to: string) => post(`/api/tickets/${id}/assign`, { assignee_id: to === 'none' ? null : to }).then(() => { ok(to === 'none' ? 'Unassigned' : 'Assigned'); load(); }).catch(fail);
  const t = d?.ticket;
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={t?.subject ?? 'Ticket'} className="sm:max-w-lg"
      description={t ? `${TICKET_KIND[t.kind] ?? 'Ticket'}, ${ISSUE[t.issue_type] ?? 'Other'}, ${t.status === 'open' ? 'open' : 'closed'}, raised ${ago(t.at).toLowerCase()}` : undefined}>
      {!d || !t ? <Skeleton className="h-40 w-full" /> : (
        <div className="flex flex-col gap-3 pb-4 sm:pb-0">
          {staff && <div className="grid gap-3 sm:grid-cols-2">
            <div><p className="text-muted-foreground">Raised by</p><p>{t.user_name ?? 'Unknown'}{t.source === 'public' && <span className="text-muted-foreground"> (support form)</span>}</p>
              {t.email && <a className="text-primary underline-offset-4 hover:underline" href={`mailto:${t.email}?subject=${encodeURIComponent('Re: ' + t.subject)}`}>{t.email}</a>}
              {t.startup && <p className="text-muted-foreground">{t.startup}</p>}</div>
            <Field><FieldLabel htmlFor="tt-a">Assigned to</FieldLabel>
              <Select value={t.assignee_id ?? 'none'} onValueChange={assign}><SelectTrigger id="tt-a" size="sm" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">Nobody</SelectItem>{staff.map(u => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent></Select></Field>
          </div>}
          <div className="rounded-lg border p-3"><p className="text-muted-foreground">{t.user_name ?? 'Someone'}</p><p className="whitespace-pre-line">{t.body}</p></div>
          {d.replies.map(r => <div key={r.id} className="rounded-lg bg-muted/50 p-3"><p className="text-muted-foreground">{r.user_name ?? 'Someone'}, {ago(r.at)}</p><p className="whitespace-pre-line">{r.body}</p></div>)}
          {staff && !t.user_id && <p className="flex items-center gap-2 text-muted-foreground"><Mail className="size-4" /> This person has no account, so replies here are not sent to them. Reply by email from the address above.</p>}
          <form onSubmit={reply} className="flex flex-col gap-2">
            <Textarea aria-label="Reply" rows={3} maxLength={5000} value={text} onChange={e => setText(e.target.value)} placeholder={staff && !t.user_id ? 'Add an internal note' : 'Write a reply'} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={toggle}>{t.status === 'open' ? 'Close ticket' : 'Reopen ticket'}</Button>
              <Button type="submit" disabled={busy || !text.trim()}>{busy && <Spinner />} {staff && !t.user_id ? 'Add note' : 'Reply'}</Button>
            </div>
          </form>
        </div>
      )}
      {dialog}
    </ResponsiveDialog>
  );
}

/** Raise a ticket at any endpoint that takes subject, body, kind and issue type. */
export function NewTicketDialog({ endpoint, title, description, kinds = true, extra, onClose, onSaved }: {
  endpoint: string; title: string; description?: string; kinds?: boolean; extra?: Record<string, unknown>; onClose: () => void; onSaved: () => void;
}) {
  const [v, setV] = useState({ kind: 'grievance', issue_type: 'other', subject: '', body: '' });
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await post(endpoint, { ...v, ...extra }); ok('Ticket raised'); onSaved(); } catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={title} description={description} className="sm:max-w-md">
      <form onSubmit={save} className="flex flex-col gap-3 pb-4 sm:pb-0">
        <div className="grid gap-3 sm:grid-cols-2">
          {kinds && <Field><FieldLabel htmlFor="nt-k">Type</FieldLabel>
            <Select value={v.kind} onValueChange={kind => setV({ ...v, kind })}><SelectTrigger id="nt-k" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(TICKET_KIND).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>}
          <Field className={kinds ? '' : 'sm:col-span-2'}><FieldLabel htmlFor="nt-i">Issue</FieldLabel>
            <Select value={v.issue_type} onValueChange={issue_type => setV({ ...v, issue_type })}><SelectTrigger id="nt-i" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(ISSUE).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
        </div>
        <Field><FieldLabel htmlFor="nt-s">Subject</FieldLabel><Input id="nt-s" required autoFocus maxLength={200} value={v.subject} onChange={e => setV({ ...v, subject: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="nt-b">Describe the issue</FieldLabel><Textarea id="nt-b" required rows={5} maxLength={5000} value={v.body} onChange={e => setV({ ...v, body: e.target.value })} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || !v.subject.trim() || !v.body.trim()}>{busy && <Spinner />} Raise ticket</Button></div>
      </form>
    </ResponsiveDialog>
  );
}
