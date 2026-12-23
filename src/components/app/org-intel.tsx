import { useEffect, useState } from 'react';
import { Bell, BellOff, Check, Copy, ExternalLink, KanbanSquare, ListPlus, Lock, Mail, MoreHorizontal, Plus, Printer, Trash2 } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { ago, date, num, plural } from '@/lib/format';
import { compact, useMoney } from '@/lib/money';
import { linkClick } from '@/lib/router';
import { safeUrl } from '@/lib/sanitize';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemSeparator, ItemTitle } from '@/components/ui/item';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { useConfirm } from '@/components/app/states';

// Profile actions and sections from feature wave 3 (directory.profile-actions, notes, lists, pipeline, money, membership).

export type Round = { id: string; round: string; announced_on: string | null; amount: number | null; currency: string; estimated: number; investors: string; source_url: string };
export type Intel = {
  following: boolean; followers: number; visits: { user_id: string; name: string; at: number; visits: number }[];
  lists: { id: string; name: string; sharing: string; mine: number }[]; my_lists: { id: string; name: string; has: number }[];
  notes: { id: string; body: string; private: number; author_id: string; author_name: string; created_at: number; updated_at: number }[];
  rounds: Round[]; deals: { id: string; pipeline_id: string; pipeline_name: string; stage: string; value: number | null; next_step: string; next_date: string | null; owner_name: string }[];
  memberships: { id: string; plan_name: string; starts_on: string; ends_on: string; status: string }[]; open_requests: number;
};
export const MEMBER_STATUS: Record<string, string> = { active: 'Active', grace: 'In grace period', expired: 'Expired', upcoming: 'Starts later', cancelled: 'Cancelled' };
export const REQUEST_KIND: Record<string, string> = { update: 'Data update', edit: 'Suggested edit', question: 'Question', research: 'Research request', coverage: 'New coverage', membership: 'Membership request' };
export const EDIT_FIELDS: Record<string, string> = { legal_name: 'Legal name', sector: 'Sector', sub_sector: 'Sub-sector', website: 'Website', linkedin: 'LinkedIn', city: 'City', state: 'State', country: 'Country', description: 'About' };

export function useIntel(id: string) {
  const [intel, setIntel] = useState<Intel | null>(null);
  const load = () => api<Intel>(`/api/organizations/${id}/intel`).then(setIntel).catch(fail);
  useEffect(() => { load(); }, [id]);
  return { intel, reload: load };
}

// ---------------------------------------------------------------------------------------------- header actions

type MsgContext = { sector?: string; city?: string; country?: string; people?: { full_name: string; designation?: string; email?: string; is_signatory?: number }[] };
export function ProfileActions({ id, name, intel, reload, onPrint, context }: { id: string; name: string; intel: Intel | null; reload: () => void; onPrint: () => void; context?: MsgContext }) {
  const [pipe, setPipe] = useState(false);
  const [write, setWrite] = useState(false);
  const [ask, setAsk] = useState<string | null>(null);
  const follow = async () => {
    try {
      if (intel?.following) { await del(`/api/organizations/${id}/follow`); ok(`You no longer follow ${name}`); }
      else { await post(`/api/organizations/${id}/follow`); ok(`Following ${name}. You will be told when it changes.`); }
      reload();
    } catch (e) { fail(e); }
  };
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="outline" size="sm" onClick={follow} disabled={!intel} aria-pressed={!!intel?.following}>
            {intel?.following ? <BellOff /> : <Bell />} {intel?.following ? 'Following' : 'Follow'}{intel && intel.followers > 0 && <span className="tabular-nums text-muted-foreground">{num(intel.followers)}</span>}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{intel?.following ? 'Stop notifications about changes' : 'Get a notification when this profile changes'}</TooltipContent>
      </Tooltip>
      <ListPicker orgIds={[id]} lists={intel?.my_lists ?? []} onDone={reload} />
      <Button variant="outline" size="sm" onClick={() => setPipe(true)}><KanbanSquare /> Pipeline</Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="outline" size="sm">Request</Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setAsk('update')}>Request a data update</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setAsk('edit')}>Suggest an edit</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setAsk('question')}>Ask a question</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setAsk('membership')}>Membership request</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setWrite(true)}><Mail /> Write a message</DropdownMenuItem>
          <DropdownMenuItem onSelect={onPrint}><Printer /> Download profile (PDF)</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {pipe && <PipelineDialog org={{ id, name }} onClose={() => setPipe(false)} onDone={() => { setPipe(false); reload(); }} />}
      {write && <MessageDialog org={name} context={context ?? {}} onClose={() => setWrite(false)} />}
      {ask && <RequestDialog kind={ask} org={{ id, name }} onClose={() => setAsk(null)} onDone={() => { setAsk(null); reload(); }} />}
    </>
  );
}

/** Add one or many organisations to lists the person can edit, or start a new list with them. */
export function ListPicker({ orgIds, lists, onDone, trigger }: { orgIds: string[]; lists?: { id: string; name: string; has?: number }[]; onDone?: () => void; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(lists ?? null);
  const [q, setQ] = useState('');
  useEffect(() => { if (open && !lists) api('/api/org-lists').then(r => setRows(r.rows.filter((l: any) => l.can_edit))).catch(fail); if (lists) setRows(lists); }, [open, lists]);
  const one = orgIds.length === 1;
  const toggle = async (l: { id: string; name: string; has?: number }) => {
    try {
      if (one && l.has) { await del(`/api/org-lists/${l.id}/items/${orgIds[0]}`); ok(`Removed from ${l.name}`); }
      else { const r = await post(`/api/org-lists/${l.id}/items`, { org_ids: orgIds }); ok(one ? `Added to ${l.name}` : `${plural(r.added, 'organization')} added to ${l.name}`); }
      onDone?.(); if (!one) setOpen(false);
    } catch (e) { fail(e); }
  };
  const create = async () => {
    const name = q.trim(); if (!name) return;
    try { await post('/api/org-lists', { name, org_ids: orgIds }); ok(`List ${name} created`); setQ(''); setOpen(false); onDone?.(); } catch (e) { fail(e); }
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger ?? <Button variant="outline" size="sm"><ListPlus /> Add to list</Button>}</PopoverTrigger>
      <PopoverContent className="w-72 p-0" align="end">
        <Command>
          <CommandInput placeholder="Find or name a new list" value={q} onValueChange={setQ} />
          <CommandList>
            <CommandEmpty>No list by that name.</CommandEmpty>
            {!!rows?.length && <CommandGroup heading="Your lists">
              {rows.map(l => <CommandItem key={l.id} value={l.name} onSelect={() => toggle(l)}>
                {one && <Check className={l.has ? '' : 'invisible'} />}<span className="truncate">{l.name}</span>
              </CommandItem>)}
            </CommandGroup>}
            {q.trim() && <><CommandSeparator /><CommandGroup><CommandItem value={`new ${q}`} onSelect={create}><Plus /> Create list "{q.trim()}"</CommandItem></CommandGroup></>}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function PipelineDialog({ org, onClose, onDone }: { org: { id: string; name: string }; onClose: () => void; onDone: () => void }) {
  const [pipes, setPipes] = useState<{ id: string; name: string; stages: string[]; is_default: number }[] | null>(null);
  const [v, setV] = useState({ pipeline_id: '', stage: '', value: '', next_step: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/api/crm/pipelines').then(r => { setPipes(r.rows); const d = r.rows[0]; if (d) setV(x => ({ ...x, pipeline_id: d.id, stage: d.stages[0] })); }).catch(fail); }, []);
  const p = pipes?.find(x => x.id === v.pipeline_id);
  const save = async () => {
    setBusy(true);
    try { await post('/api/crm/deals', { org_id: org.id, ...v, value: v.value || null }); ok(`${org.name} added to ${p?.name}`); onDone(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`Add ${org.name} to a pipeline`} description="Track the conversation through its stages. You become its owner; change that on the pipeline board."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy || !p}>Add to pipeline</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="pd-pipe">Pipeline</FieldLabel>
          <Select value={v.pipeline_id} onValueChange={id => setV({ ...v, pipeline_id: id, stage: pipes?.find(x => x.id === id)?.stages[0] ?? '' })}>
            <SelectTrigger id="pd-pipe" className="w-full"><SelectValue placeholder={pipes ? 'Choose' : 'Loading'} /></SelectTrigger>
            <SelectContent>{pipes?.map(x => <SelectItem key={x.id} value={x.id}>{x.name}{x.is_default ? ' (default)' : ''}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        {p && <Field><FieldLabel htmlFor="pd-stage">Stage</FieldLabel>
          <Select value={v.stage} onValueChange={stage => setV({ ...v, stage })}><SelectTrigger id="pd-stage" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{p.stages.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select>
        </Field>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="pd-value">Value in rupees <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Input id="pd-value" type="number" min={0} inputMode="decimal" value={v.value} onChange={e => setV({ ...v, value: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="pd-next">Next step <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Input id="pd-next" value={v.next_step} maxLength={300} onChange={e => setV({ ...v, next_step: e.target.value })} /></Field>
        </div>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

export function RequestDialog({ kind: initial, org, onClose, onDone }: { kind: string; org?: { id: string; name: string } | null; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ kind: initial, field: 'sector', proposed: '', message: '' });
  const [busy, setBusy] = useState(false);
  const edit = v.kind === 'edit';
  const save = async () => {
    setBusy(true);
    try { await post('/api/org-requests', { ...v, org_id: org?.id ?? null }); ok('Request sent. You will be notified when it is answered.'); onDone(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const help: Record<string, string> = {
    update: 'Ask the profile owner to refresh details that look out of date.', edit: 'Propose a corrected value. The reviewer can apply it to the profile in one step.',
    question: 'Ask the team that owns this relationship.', membership: 'Record that this organization wants to join or change its Nasscom membership.',
    research: 'Ask the research desk for analysis. Track it under Directory, Requests.', coverage: 'Ask for a sector or theme the directory does not cover yet.',
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`${REQUEST_KIND[v.kind]}${org ? `: ${org.name}` : ''}`} description={help[v.kind]}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy || (edit ? !v.proposed.trim() : v.kind !== 'membership' && !v.message.trim())}>Send request</Button></>}>
      <FieldGroup>
        {!org && <Field><FieldLabel htmlFor="rq-kind">Kind</FieldLabel>
          <Select value={v.kind} onValueChange={kind => setV({ ...v, kind })}><SelectTrigger id="rq-kind" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="research">Research request</SelectItem><SelectItem value="coverage">New coverage</SelectItem></SelectContent></Select>
        </Field>}
        {edit && <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="rq-field">Detail</FieldLabel>
            <Select value={v.field} onValueChange={field => setV({ ...v, field })}><SelectTrigger id="rq-field" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(EDIT_FIELDS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
          </Field>
          <Field><FieldLabel htmlFor="rq-value">Correct value</FieldLabel><Input id="rq-value" value={v.proposed} maxLength={300} onChange={e => setV({ ...v, proposed: e.target.value })} /></Field>
        </div>}
        <Field><FieldLabel htmlFor="rq-msg">{edit ? 'Source or reason' : v.kind === 'membership' ? 'Notes' : 'What do you need?'}{(edit || v.kind === 'membership') && <span className="font-normal text-muted-foreground"> (optional)</span>}</FieldLabel>
          <Textarea id="rq-msg" rows={4} maxLength={4000} value={v.message} onChange={e => setV({ ...v, message: e.target.value })} />
        </Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ---------------------------------------------------------------------------------------------- sections

export function MoneySwitch() {
  const { show, setShow, rates } = useMoney();
  const options = ['INR', ...rates.map(r => r.currency)];
  return (
    <Select value={options.includes(show) ? show : 'INR'} onValueChange={setShow}>
      <SelectTrigger size="sm" className="w-24" aria-label="Show amounts in"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
    </Select>
  );
}

/** An amount in the chosen display currency; the original is shown on hover, and a missing rate is said plainly. */
export function Money({ amount, currency, estimated }: { amount: number | null; currency: string; estimated?: boolean | number }) {
  const { fmt } = useMoney();
  if (amount == null) return <span className="text-muted-foreground">Undisclosed</span>;
  const f = fmt(amount, currency);
  const text = <span className="tabular-nums">{f.text}{estimated ? <span className="text-muted-foreground"> est.</span> : null}</span>;
  return f.converted || f.missing ? <Tooltip><TooltipTrigger asChild>{text}</TooltipTrigger><TooltipContent>{f.missing ? `No ${currency} rate is set, so this shows in ${currency}` : `Originally ${compact(amount, currency)}`}</TooltipContent></Tooltip> : text;
}

export function FundingCard({ orgId, rounds, reload }: { orgId: string; rounds: Round[]; reload: () => void }) {
  const [edit, setEdit] = useState<Partial<Round> | null>(null);
  const [confirm, dialog] = useConfirm();
  const remove = async (r: Round) => {
    if (!await confirm({ title: `Delete the ${r.round} round?`, description: 'It is removed from the profile and from sector totals. The change is kept in the activity log.', action: 'Delete round', destructive: true })) return;
    try { await del(`/api/org-rounds/${r.id}`); ok('Round deleted'); reload(); } catch (e) { fail(e); }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Funding rounds</CardTitle>
        <CardDescription>{rounds.length ? `${plural(rounds.length, 'round')} on record. Estimates are marked est.` : 'Record each round with its source, so totals and sector rankings are traceable.'}</CardDescription>
        <CardAction className="flex items-center gap-2"><MoneySwitch /><Button size="sm" variant="outline" onClick={() => setEdit({ currency: 'INR' })}><Plus /> Add round</Button></CardAction>
      </CardHeader>
      {!!rounds.length && <CardContent>
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader className="bg-muted"><TableRow><TableHead>Round</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Investors</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
            <TableBody>{rounds.map(r => (
              <TableRow key={r.id}>
                <TableCell className="font-medium">{r.round}</TableCell>
                <TableCell className="tabular-nums text-muted-foreground">{r.announced_on ? date(r.announced_on) : 'Not dated'}</TableCell>
                <TableCell className="text-right"><Money amount={r.amount} currency={r.currency} estimated={r.estimated} /></TableCell>
                <TableCell className="max-w-64 whitespace-normal"><span className="line-clamp-2">{r.investors}</span></TableCell>
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`${r.round} actions`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {safeUrl(r.source_url) && <DropdownMenuItem asChild><a href={safeUrl(r.source_url)!} target="_blank" rel="noopener noreferrer"><ExternalLink /> Open source</a></DropdownMenuItem>}
                      <DropdownMenuItem onSelect={() => setEdit(r)}>Edit</DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onSelect={() => remove(r)}><Trash2 /> Delete</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      </CardContent>}
      {edit && <RoundDialog orgId={orgId} round={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
      {dialog}
    </Card>
  );
}

function RoundDialog({ orgId, round, onClose, onDone }: { orgId: string; round: Partial<Round>; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ round: round.round ?? '', announced_on: round.announced_on ?? '', amount: round.amount == null ? '' : String(round.amount), currency: round.currency ?? 'INR', estimated: !!round.estimated, investors: round.investors ?? '', source_url: round.source_url ?? '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const b = { ...v, amount: v.amount === '' ? null : Number(v.amount), announced_on: v.announced_on || null };
    try { round.id ? await patch(`/api/org-rounds/${round.id}`, b) : await post(`/api/organizations/${orgId}/rounds`, b); ok(round.id ? 'Round saved' : 'Round added'); onDone(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const preview = v.amount !== '' && Number.isFinite(Number(v.amount)) ? compact(Number(v.amount), v.currency) : '';
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={round.id ? `Edit ${round.round}` : 'Add a funding round'} description="Enter the full amount in the round's own currency, for example 25000000 for 2.5 crore."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy || !v.round.trim()}>{round.id ? 'Save' : 'Add round'}</Button></>}>
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="rd-round">Round</FieldLabel><Input id="rd-round" value={v.round} maxLength={80} placeholder="Seed, Series A, Grant" onChange={e => setV({ ...v, round: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="rd-date">Announced on</FieldLabel><Input id="rd-date" type="date" value={v.announced_on} onChange={e => setV({ ...v, announced_on: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="rd-amount">Amount</FieldLabel><Input id="rd-amount" type="number" min={0} inputMode="decimal" value={v.amount} onChange={e => setV({ ...v, amount: e.target.value })} placeholder="Leave empty if undisclosed" />
            {preview && <FieldDescription>Reads as {preview}</FieldDescription>}</Field>
          <Field><FieldLabel htmlFor="rd-cur">Currency</FieldLabel>
            <Select value={v.currency} onValueChange={currency => setV({ ...v, currency })}><SelectTrigger id="rd-cur" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{['INR', 'USD', 'EUR', 'GBP', 'SGD', 'AED', 'JPY'].map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select>
          </Field>
        </div>
        <Field orientation="horizontal"><Switch id="rd-est" checked={v.estimated} onCheckedChange={estimated => setV({ ...v, estimated })} /><FieldLabel htmlFor="rd-est" className="font-normal">The amount is an estimate, not a disclosed figure</FieldLabel></Field>
        <Field><FieldLabel htmlFor="rd-inv">Investors</FieldLabel><Input id="rd-inv" value={v.investors} maxLength={1000} onChange={e => setV({ ...v, investors: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="rd-src">Source link</FieldLabel><Input id="rd-src" type="url" value={v.source_url} placeholder="https://" onChange={e => setV({ ...v, source_url: e.target.value })} /><FieldDescription>A filing, press release or news report.</FieldDescription></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

export function NotesPanel({ orgId, notes, reload }: { orgId: string; notes: Intel['notes']; reload: () => void }) {
  const { me } = useApp();
  const [text, setText] = useState('');
  const [priv, setPriv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, dialog] = useConfirm();
  const add = async () => {
    setBusy(true);
    try { await post(`/api/organizations/${orgId}/notes`, { body: text, private: priv }); setText(''); ok(priv ? 'Private note saved' : 'Note shared with colleagues'); reload(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const remove = async (id: string) => {
    if (!await confirm({ title: 'Delete this note?', action: 'Delete note', destructive: true })) return;
    try { await del(`/api/org-notes/${id}`); reload(); } catch (e) { fail(e); }
  };
  const flip = (n: Intel['notes'][number]) => patch(`/api/org-notes/${n.id}`, { private: !n.private }).then(() => { ok(n.private ? 'Note shared with colleagues' : 'Note made private'); reload(); }).catch(fail);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card>
        <CardContent className="flex flex-col gap-4">
          {!notes.length ? <p className="text-sm text-muted-foreground">No notes yet. What you learn about this organisation stays with its record.</p> : (
            <ItemGroup>{notes.map((n, i) => (
              <div key={n.id}>
                {i > 0 && <ItemSeparator />}
                <Item size="sm" className="items-start px-0">
                  <ItemContent>
                    <ItemDescription className="flex items-center gap-2">{n.author_name ?? 'Former user'} · {ago(n.created_at)}{n.updated_at !== n.created_at && ' · edited'}{!!n.private && <Badge variant="outline" className="font-normal"><Lock /> Only you</Badge>}</ItemDescription>
                    <p className="whitespace-pre-wrap text-sm">{n.body}</p>
                  </ItemContent>
                  {(n.author_id === me.id || isAdmin(me)) && <ItemActions>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Note actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {n.author_id === me.id && <DropdownMenuItem onSelect={() => flip(n)}>{n.private ? 'Share with colleagues' : 'Make private'}</DropdownMenuItem>}
                        <DropdownMenuItem variant="destructive" onSelect={() => remove(n.id)}><Trash2 /> Delete</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </ItemActions>}
                </Item>
              </div>
            ))}</ItemGroup>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-lg">Add a note</CardTitle><CardDescription>Shared notes are visible to Nasscom staff; private notes only to you.</CardDescription></CardHeader>
        <CardContent>
          <FieldGroup>
            <Field><FieldLabel htmlFor="note-body" className="sr-only">Note</FieldLabel><Textarea id="note-body" rows={5} maxLength={8000} value={text} onChange={e => setText(e.target.value)} placeholder="Met their CFO at the summit; keen on the GCC programme." /></Field>
            <Field orientation="horizontal"><Checkbox id="note-priv" checked={priv} onCheckedChange={v => setPriv(!!v)} /><FieldLabel htmlFor="note-priv" className="font-normal">Keep it private</FieldLabel></Field>
            <Button onClick={add} disabled={busy || !text.trim()}>Save note</Button>
          </FieldGroup>
        </CardContent>
      </Card>
      {dialog}
    </div>
  );
}

/** Pipelines, membership and who has looked at the profile lately. */
export function RelationshipCard({ intel }: { intel: Intel }) {
  const { fmt } = useMoney();
  const m = intel.memberships[0];
  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">Relationship</CardTitle><CardDescription>Membership, pipelines and lists this organisation is on.</CardDescription></CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p><span className="text-muted-foreground">Membership </span>{m ? <><Badge variant={m.status === 'active' ? 'secondary' : 'outline'} className="font-normal">{MEMBER_STATUS[m.status]}</Badge> {m.plan_name}, to {date(m.ends_on)}</> : 'Not a member'}</p>
        {intel.deals.map(d => <p key={d.id}><span className="text-muted-foreground">{d.pipeline_name} </span><Badge variant="outline" className="font-normal">{d.stage}</Badge>{d.value != null && <span className="tabular-nums"> {fmt(d.value / 100, 'INR').text}</span>}{d.owner_name && <span className="text-muted-foreground"> · {d.owner_name}</span>}</p>)}
        {!!intel.lists.length && <p><span className="text-muted-foreground">Lists </span>{intel.lists.map((l, i) => <span key={l.id}>{i > 0 && ', '}<a className="hover:underline" href={`/directory/lists/${l.id}`} onClick={e => linkClick(e, `/directory/lists/${l.id}`)}>{l.name}</a></span>)}</p>}
        {intel.open_requests > 0 && <p><a className="hover:underline" href={`/directory/requests`} onClick={e => linkClick(e, '/directory/requests')}>{plural(intel.open_requests, 'open request')}</a></p>}
      </CardContent>
    </Card>
  );
}

export function ViewedBy({ intel }: { intel: Intel }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">Recently viewed by</CardTitle><CardDescription>Colleagues who opened this profile in the last 90 days. They see your visits too.</CardDescription></CardHeader>
      <CardContent>
        {!intel.visits.length ? <p className="text-sm text-muted-foreground">No other colleague has opened it lately.</p> : (
          <ItemGroup>{intel.visits.slice(0, 8).map(v => <Item key={v.user_id} size="sm" className="px-0"><ItemContent><ItemTitle>{v.name}</ItemTitle><ItemDescription>{ago(v.at)}{v.visits > 1 ? ` · ${plural(v.visits, 'visit')}` : ''}</ItemDescription></ItemContent></Item>)}</ItemGroup>
        )}
      </CardContent>
    </Card>
  );
}

/** Printable profile (Download profile): the browser saves it as PDF. Only this sheet prints. */
export function ProfileSheet({ d, intel }: { d: any; intel: Intel | null }) {
  const o = d.organization;
  const row = (k: string, v: unknown) => v ? <tr><th className="w-40 py-1 pr-4 text-left align-top font-medium">{k}</th><td className="py-1">{String(v)}</td></tr> : null;
  return (
    <div className="print-sheet hidden text-[11pt] text-black print:block">
      <h1 className="text-[16pt] font-semibold">{o.name}</h1>
      <p className="mb-4">{[o.legal_name !== o.name && o.legal_name, o.sector, [o.city, o.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</p>
      <table className="mb-4 w-full"><tbody>
        {row('Website', o.website)}{row('LinkedIn', o.linkedin)}{row('Team', o.team_name)}{row('SPOC', o.spoc_name)}{row('Group entity', o.parent_name)}
        {row('Founded', d.startup?.founded_year)}{row('Funding stage', d.startup?.funding_stage)}{row('Employees', d.startup?.employees)}{row('Partner status', d.corporate?.partner_status)}
        {row('Membership', intel?.memberships[0] ? `${intel.memberships[0].plan_name}, ${MEMBER_STATUS[intel.memberships[0].status]}, to ${intel.memberships[0].ends_on}` : '')}
        {row('About', o.description)}
      </tbody></table>
      {!!intel?.rounds.length && <><h2 className="mb-1 text-[14pt] font-semibold">Funding rounds</h2>
        <table className="mb-4 w-full"><tbody>{intel.rounds.map(r => <tr key={r.id}><td className="py-1 pr-4">{r.round}</td><td className="py-1 pr-4">{r.announced_on ?? 'Not dated'}</td><td className="py-1 pr-4">{r.amount == null ? 'Undisclosed' : `${compact(r.amount, r.currency)}${r.estimated ? ' (estimate)' : ''}`}</td><td className="py-1">{r.investors}</td></tr>)}</tbody></table></>}
      {!!d.people.length && <><h2 className="mb-1 text-[14pt] font-semibold">People</h2>
        <table className="mb-4 w-full"><tbody>{d.people.slice(0, 40).map((p: any) => <tr key={p.id}><td className="py-1 pr-4">{p.full_name}</td><td className="py-1 pr-4">{p.designation}</td><td className="py-1">{p.email}</td></tr>)}</tbody></table></>}
      <p className="mt-6">onenasscom · internal, for Nasscom staff · printed {new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
    </div>
  );
}

// ------------------------------------------------------------------------------------------- write a message

/** Fills one of the person's own templates for this organisation, to copy or open in their own email app. onenasscom sends nothing. */
function MessageDialog({ org, context, onClose }: { org: string; context: MsgContext; onClose: () => void }) {
  const { me } = useApp();
  const [tpls, setTpls] = useState<{ id: string; name: string; subject: string; body: string }[] | null>(null);
  const [pick, setPick] = useState('');
  const [to, setTo] = useState('');
  useEffect(() => { api('/api/me/templates').then(r => { setTpls(r.rows); if (r.rows[0]) setPick(r.rows[0].id); }).catch(fail); }, []);
  const people = context.people ?? [];
  const founders = people.filter(p => /founder|ceo|managing director|\bmd\b/i.test(p.designation ?? '')).map(p => p.full_name);
  const vars: Record<string, string> = {
    organisation: org, sector: context.sector ?? '', location: [context.city, context.country].filter(Boolean).join(', '), my_name: me.name,
    founders: (founders.length ? founders : people.filter(p => p.is_signatory).map(p => p.full_name)).slice(0, 3).join(', ') || 'the team',
  };
  const fill = (t: string) => t.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => k in vars ? vars[k] : m);
  const t = tpls?.find(x => x.id === pick);
  const subject = t ? fill(t.subject) : '', text = t ? fill(t.body) : '';
  const emails = people.map(p => p.email).filter(Boolean) as string[];
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`Write to ${org}`} description="Filled from your message templates. Copy it, or open it in your own email app; onenasscom sends nothing." className="sm:max-w-xl">
      {!tpls ? <Skeleton className="h-40" /> : !tpls.length ? (
        <div className="flex flex-col gap-3"><p className="text-sm text-muted-foreground">You have no message templates yet.</p><Button asChild><a href="/account?tab=templates" onClick={e => linkClick(e, '/account?tab=templates')}>Create a template</a></Button></div>
      ) : (
        <div className="flex flex-col gap-4">
          <Field><FieldLabel htmlFor="mt-pick">Template</FieldLabel>
            <Select value={pick} onValueChange={setPick}><SelectTrigger id="mt-pick"><SelectValue /></SelectTrigger><SelectContent>{tpls.map(x => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent></Select></Field>
          {emails.length > 0 && <Field><FieldLabel htmlFor="mt-to">To</FieldLabel>
            <Select value={to} onValueChange={setTo}><SelectTrigger id="mt-to"><SelectValue placeholder="Choose a contact (optional)" /></SelectTrigger><SelectContent>{people.filter(p => p.email).map(p => <SelectItem key={p.email} value={p.email!}>{p.full_name}, {p.email}</SelectItem>)}</SelectContent></Select></Field>}
          {subject && <p className="text-sm"><span className="text-muted-foreground">Subject: </span>{subject}</p>}
          <pre className="max-h-72 overflow-auto rounded-md border bg-muted/40 p-3 font-sans text-sm whitespace-pre-wrap">{text}</pre>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => navigator.clipboard.writeText(subject ? `${subject}\n\n${text}` : text).then(() => ok('Message copied'), fail)}><Copy /> Copy</Button>
            <Button variant="outline" asChild><a href={`mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`}><Mail /> Open in email app</a></Button>
          </div>
        </div>
      )}
    </ResponsiveDialog>
  );
}
