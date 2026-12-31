import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Building2, CalendarDays, ExternalLink, Plus, UserRound, X } from 'lucide-react';
import { api, post } from '@/lib/api';
import { fail, ok, type Field, type Refs, type User } from '@/lib/app';
import { date, host, isoDay, num, toDate } from '@/lib/format';
import { linkClick } from '@/lib/router';
import { safeUrl } from '@/lib/sanitize';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import {
  Combobox, ComboboxChip, ComboboxChips, ComboboxChipsInput, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxValue, useComboboxAnchor,
} from '@/components/ui/combobox';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

const NONE = '__none';

// ------------------------------------------------------------------------------------------- links with previews

/** An organisation or person named in a cell: a link to the profile with a hover preview (docs/DESIGN.md 4). */
export function EntityLink({ id, type, children, className }: { id: string; type: 'organization' | 'person'; children: ReactNode; className?: string }) {
  const to = type === 'organization' ? `/organizations/${id}` : `/people/${id}`;
  const [d, setD] = useState<any>(null);
  return (
    <HoverCard openDelay={350} closeDelay={80} onOpenChange={o => { if (o && !d) api(type === 'organization' ? `/api/organizations/${id}` : `/api/people/${id}`).then(setD).catch(() => setD({ error: true })); }}>
      <HoverCardTrigger asChild>
        <a href={to} onClick={e => linkClick(e, to)} className={cn('font-medium hover:underline', className)}>{children}</a>
      </HoverCardTrigger>
      <HoverCardContent className="w-80" align="start">
        {!d ? <div className="space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-1/2" /></div>
          : d.error ? <p className="text-sm text-muted-foreground">Preview unavailable</p>
          : type === 'organization' ? <OrgPreview d={d} /> : <PersonPreview d={d} />}
      </HoverCardContent>
    </HoverCard>
  );
}
function OrgPreview({ d }: { d: any }) {
  const o = d.organization;
  return (
    <div className="flex gap-3">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-md border"><Building2 className="size-4" /></div>
      <div className="min-w-0 space-y-1 text-sm">
        <p className="font-semibold">{o.name}</p>
        <p className="text-xs text-muted-foreground">{[o.is_startup ? 'Startup' : null, o.is_corporate ? 'Corporate' : null, o.sector, o.city].filter(Boolean).join(' · ') || o.kind}</p>
        {o.description && <p className="line-clamp-3 text-xs">{o.description}</p>}
        <p className="text-xs text-muted-foreground tabular-nums">{num(o.people_count)} people · {num(o.engaged_count)} engaged{o.team_name ? ` · ${o.team_name}` : ''}</p>
      </div>
    </div>
  );
}
function PersonPreview({ d }: { d: any }) {
  const p = d.person;
  return (
    <div className="flex gap-3">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-full border"><UserRound className="size-4" /></div>
      <div className="min-w-0 space-y-1 text-sm">
        <p className="font-semibold">{p.full_name}</p>
        <p className="text-xs text-muted-foreground">{[p.designation, p.organization_name].filter(Boolean).join(', ')}</p>
        {p.email && <p className="truncate text-xs">{p.email}</p>}
        {p.team_name && <p className="text-xs text-muted-foreground">Team {p.team_name}{p.spoc_name ? ` · SPOC ${p.spoc_name}` : ''}</p>}
      </div>
    </div>
  );
}

/** Ids in a link field shown as links (directory) or plain names (records). */
export function RefList({ ids, refs, max = 3 }: { ids: string[]; refs: Refs; max?: number }) {
  if (!ids?.length) return null;
  const shown = ids.slice(0, max);
  return (
    <span className="inline">
      {shown.map((id, i) => {
        const r = refs[id];
        return <span key={id}>{i > 0 && ', '}{r?.type ? <EntityLink id={id} type={r.type}>{r.title}</EntityLink> : <span>{r?.title ?? 'Unknown'}</span>}</span>;
      })}
      {ids.length > max && <span className="text-muted-foreground"> +{ids.length - max}</span>}
    </span>
  );
}

// ------------------------------------------------------------------------------------------- read-only value

export function Value({ f, v, refs, users, compact }: { f: Field; v: any; refs: Refs; users: User[]; compact?: boolean }) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null;
  switch (f.type) {
    case 'link': return <RefList ids={v} refs={refs} />;
    case 'multiselect': if (compact) return <span className="flex min-w-0 flex-nowrap gap-1 overflow-hidden">{(v as string[]).slice(0, 2).map(x => <Badge key={x} variant="outline" className="shrink-0 font-normal">{x}</Badge>)}{v.length > 2 && <Badge variant="outline" className="shrink-0 font-normal">+{v.length - 2}</Badge>}</span>;
      return <span className="flex flex-wrap gap-1">{(v as string[]).slice(0, 3).map(x => <Badge key={x} variant="outline" className="font-normal">{x}</Badge>)}{v.length > 3 && <Badge variant="outline" className="font-normal">+{v.length - 3}</Badge>}</span>;
    case 'select': return <Badge variant="outline" className="font-normal">{v}</Badge>;
    case 'user': return <span>{users.find(u => u.id === v)?.name ?? 'Unknown'}</span>;
    case 'date': return <span className="tabular-nums">{date(v)}</span>;
    case 'checkbox': return v ? <Badge variant="secondary">Yes</Badge> : null;
    case 'number': return <span className="tabular-nums">{Number(v).toLocaleString('en-IN')}</span>;
    case 'url': { const u = safeUrl(v); return u ? <a href={u} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{host(v)}</a> : <span>{String(v)}</span>; }
    case 'email': return <a href={`mailto:${v}`} className="text-primary hover:underline">{v}</a>;
    default: return <span className="whitespace-pre-line">{String(v)}</span>;
  }
}

// ------------------------------------------------------------------------------------------- editors

type EditorProps = { f: Field; v: any; refs: Refs; users: User[]; onSave: (v: any) => void; disabled?: boolean; id?: string };

/** One editor per field type. Text saves when the person leaves the field; choices save at once. */
export function Editor({ f, v, refs, users, onSave, disabled, id = `f-${f.key}` }: EditorProps) {
  const [text, setText] = useState(v ?? '');
  useEffect(() => setText(v ?? ''), [v]);
  const commit = () => { const t = typeof text === 'string' ? text.trim() : text; if ((t || null) !== (v ?? null)) onSave(t === '' ? null : t); };
  const common = { id, disabled, value: text, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setText(e.target.value), onBlur: commit };
  const enter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') (e.currentTarget as HTMLElement).blur(); };

  switch (f.type) {
    case 'longtext': return <Textarea {...common} rows={4} className="min-h-20" />;
    case 'number': return <Input {...common} type="number" inputMode="decimal" onKeyDown={enter} className="tabular-nums" />;
    case 'date': return <DatePicker id={id} value={v} disabled={disabled} onChange={onSave} />;
    case 'email':
    case 'url': {
      const href = f.type === 'email' ? (v ? `mailto:${v}` : undefined) : safeUrl(v);
      return (
        <InputGroup>
          <InputGroupInput {...common} type={f.type} onKeyDown={enter} />
          {href && <InputGroupAddon align="inline-end"><InputGroupButton size="icon-xs" asChild aria-label={f.type === 'email' ? 'Write email' : 'Open link'}><a href={href} target="_blank" rel="noopener noreferrer"><ExternalLink /></a></InputGroupButton></InputGroupAddon>}
        </InputGroup>
      );
    }
    case 'phone': return <Input {...common} type="tel" onKeyDown={enter} />;
    case 'checkbox': return <Switch id={id} checked={!!v} disabled={disabled} onCheckedChange={onSave} />;
    case 'select': return <ChoiceSelect id={id} value={v} choices={f.options?.choices || []} disabled={disabled} onChange={onSave} />;
    case 'multiselect': return <MultiChoice id={id} value={v || []} choices={f.options?.choices || []} disabled={disabled} onChange={onSave} />;
    case 'user': return (
      <UserPicker id={id} value={v ?? null} users={users} disabled={disabled} onChange={onSave} />
    );
    case 'link': return <LinkEditor id={id} f={f} value={v || []} refs={refs} disabled={disabled} onChange={onSave} />;
    default: return <Input {...common} onKeyDown={enter} />;
  }
}

export function ChoiceSelect({ id, value, choices, onChange, disabled, placeholder = 'Not set' }: { id?: string; value: string | null; choices: string[]; onChange: (v: string | null) => void; disabled?: boolean; placeholder?: string }) {
  const all = value && !choices.includes(value) ? [value, ...choices] : choices;
  return (
    <Select value={value || NONE} disabled={disabled} onValueChange={x => onChange(x === NONE ? null : x)}>
      <SelectTrigger id={id} className="w-full"><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent><SelectItem value={NONE}>{placeholder}</SelectItem>{all.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
    </Select>
  );
}

/** Multi-choice with chips (Combobox). Unknown values typed by the person are kept. */
export function MultiChoice({ id, value, choices, onChange, disabled, placeholder = 'Add' }: { id?: string; value: string[]; choices: string[]; onChange: (v: string[]) => void; disabled?: boolean; placeholder?: string }) {
  const anchor = useComboboxAnchor();
  const items = [...new Set([...choices, ...value])];
  return (
    <Combobox multiple autoHighlight items={items} value={value} onValueChange={(v: string[]) => onChange(v)} disabled={disabled}>
      <ComboboxChips ref={anchor} className="w-full">
        <ComboboxValue>
          {(vals: string[]) => <>{vals.map(x => <ComboboxChip key={x}>{x}</ComboboxChip>)}<ComboboxChipsInput id={id} placeholder={vals.length ? '' : placeholder} /></>}
        </ComboboxValue>
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>No match</ComboboxEmpty>
        <ComboboxList>{(item: string) => <ComboboxItem key={item} value={item}>{item}</ComboboxItem>}</ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

/** Date picker: Popover + Calendar. Empty dates read "Not set". */
export function DatePicker({ id, value, onChange, disabled, placeholder = 'Not set' }: { id?: string; value: string | null; onChange: (v: string | null) => void; disabled?: boolean; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const d = value ? toDate(value) : undefined;
  return (
    <div className="flex items-center gap-1">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button id={id} variant="outline" disabled={disabled} className={cn('flex-1 justify-start font-normal', !value && 'text-muted-foreground')}>
            <CalendarDays /> {value ? date(value) : placeholder}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar mode="single" selected={d} defaultMonth={d} captionLayout="dropdown" onSelect={x => { onChange(x ? isoDay(x) : null); setOpen(false); }} />
        </PopoverContent>
      </Popover>
      {value && !disabled && <Button variant="ghost" size="icon" aria-label="Clear date" onClick={() => onChange(null)}><X /></Button>}
    </div>
  );
}

// ------------------------------------------------------------------------------------------- directory pickers

type Hit = { id: string; title: string; type?: string; kind?: string; designation?: string; organization_name?: string; create?: boolean };

/** Find an organisation or person in the directory, or add it there: one record, used everywhere. */
export function DirectoryPicker({ id, target, kind, value, refs, multiple, onChange, disabled, placeholder }: {
  id?: string; target: 'organizations' | 'people'; kind?: string; value: string[]; refs: Refs; multiple?: boolean; onChange: (ids: string[], picked?: Hit) => void; disabled?: boolean; placeholder?: string;
}) {
  const anchor = useComboboxAnchor();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    clearTimeout(timer.current);
    const term = q.trim();
    if (term.length < 2) { setHits([]); return; }
    timer.current = setTimeout(() => api(`/api/directory/search?target=${target}&q=${encodeURIComponent(term)}${kind ? `&kind=${kind}` : ''}`)
      .then(r => {
        const list: Hit[] = r.results.filter((h: Hit) => !value.includes(h.id));
        const exact = list.some(h => h.title.trim().toLowerCase() === term.toLowerCase());
        setHits(target === 'organizations' && !exact ? [...list, { id: `new:${term}`, title: term, create: true }] : list);
      }).catch(() => setHits([])), 200);
  }, [q, target, kind]);

  const pick = async (h: Hit | null) => {
    if (!h) return;
    let hit = h;
    if (h.create) {
      try {
        const r = await post('/api/organizations', { name: h.title, kind: kind === 'corporate' ? 'corporate' : kind === 'startup' ? 'startup' : 'other' });
        hit = { id: r.id, title: h.title, type: 'organization' };
        ok(`Added ${h.title} to the directory`);
      } catch (e: any) {
        if (e.code === 'duplicate' && e.data?.id) hit = { id: e.data.id, title: h.title, type: 'organization' };
        else return fail(e);
      }
    }
    refs[hit.id] = { title: hit.title, type: target === 'organizations' ? 'organization' : 'person' };
    onChange(multiple ? [...value, hit.id] : [hit.id], hit);
    setQ('');
  };
  const items = hits;
  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {value.map(x => (
            <Badge key={x} variant="secondary" className="gap-1 pe-1 font-normal">
              {refs[x]?.type ? <EntityLink id={x} type={refs[x].type!} className="font-normal">{refs[x]?.title}</EntityLink> : refs[x]?.title ?? 'Unknown'}
              {!disabled && <button type="button" aria-label={`Remove ${refs[x]?.title ?? 'link'}`} className="rounded-sm p-0.5 hover:bg-muted" onClick={() => onChange(value.filter(y => y !== x))}><X className="size-3" /></button>}
            </Badge>
          ))}
        </div>
      )}
      {!disabled && (multiple || !value.length) && (
        <Combobox items={items} filter={null} inputValue={q} onInputValueChange={(v: string) => setQ(v)} value={null} onValueChange={(h: Hit | null) => pick(h)}
          itemToStringLabel={(h: Hit) => h.title}>
          <div ref={anchor}>
            <ComboboxInput id={id} showTrigger={false} placeholder={placeholder ?? (target === 'organizations' ? 'Type an organization name' : 'Type a name')} />
          </div>
          <ComboboxContent anchor={anchor}>
            <ComboboxEmpty>{q.trim().length < 2 ? 'Type a name' : 'No match'}</ComboboxEmpty>
            <ComboboxList>
              {(h: Hit) => (
                <ComboboxItem key={h.id} value={h}>
                  {h.create ? <><Plus /> Add “{h.title}” to the directory</> : (
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{h.title}</span>
                      <span className="truncate text-xs text-muted-foreground">{h.type === 'person' ? [h.designation, h.organization_name].filter(Boolean).join(', ') : h.kind}</span>
                    </span>
                  )}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      )}
    </div>
  );
}

function LinkEditor({ id, f, value, refs, onChange, disabled }: { id: string; f: Field; value: string[]; refs: Refs; onChange: (v: string[]) => void; disabled?: boolean }) {
  const o = f.options || {};
  if (o.target === 'organizations' || o.target === 'people')
    return <DirectoryPicker id={id} target={o.target} kind={o.staff ? 'staff' : o.kind} value={value} refs={refs} multiple={!!o.multiple} disabled={disabled} onChange={ids => onChange(ids)} />;
  // Links to records in another tracker (rare): read only here; edit them in that tracker.
  return <RefList ids={value} refs={refs} max={20} />;
}

/** One person with an account, found by typing a name or email. */
export function UserPicker({ id, value, onChange, disabled, users, placeholder = 'Nobody', label }: {
  id?: string; value: string | null; onChange: (id: string | null) => void; disabled?: boolean; users: { id: string; name: string; email?: string }[]; placeholder?: string; label?: string;
}) {
  const by = (x: string) => users.find(u => u.id === x);
  return (
    <Combobox items={users.map(u => u.id)} value={value} onValueChange={(v: string | null) => onChange(v)} itemToStringLabel={(x: string) => by(x)?.name ?? ''} disabled={disabled} autoHighlight>
      <ComboboxInput id={id} aria-label={label} placeholder={placeholder} showClear={!!value} />
      <ComboboxContent>
        <ComboboxEmpty>No match</ComboboxEmpty>
        <ComboboxList>{(x: string) => <ComboboxItem key={x} value={x}><span className="truncate">{by(x)?.name}</span><span className="ms-auto truncate ps-4 text-xs text-muted-foreground">{by(x)?.email}</span></ComboboxItem>}</ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

/** One-line staff picker (SPOC): Nasscom people. */
export function StaffPicker({ id, value, onChange, disabled, staff, placeholder = 'Choose a SPOC' }: { id?: string; placeholder?: string; value: string | null; onChange: (id: string | null) => void; disabled?: boolean; staff: { id: string; full_name: string; team_name?: string }[] }) {
  const items = staff.map(s => s.id);
  const name = (x: string) => staff.find(s => s.id === x)?.full_name ?? '';
  return (
    <Combobox items={items} value={value} onValueChange={(v: string | null) => onChange(v)} itemToStringLabel={name} disabled={disabled} autoHighlight>
      <ComboboxInput id={id} placeholder={placeholder} aria-label={id ? undefined : placeholder} showClear={!!value} />
      <ComboboxContent>
        <ComboboxEmpty>No match</ComboboxEmpty>
        <ComboboxList>{(x: string) => <ComboboxItem key={x} value={x}><span className="truncate">{name(x)}</span><span className="ms-auto text-xs text-muted-foreground">{staff.find(s => s.id === x)?.team_name}</span></ComboboxItem>}</ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
