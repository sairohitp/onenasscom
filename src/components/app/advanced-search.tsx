import { useState } from 'react';
import { Building2, CalendarDays, UserRound } from 'lucide-react';
import { api } from '@/lib/api';
import { fail } from '@/lib/app';
import { dateTime } from '@/lib/format';
import { navigate } from '@/lib/router';
import { Button } from '@/components/ui/button';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { ResponsiveDialog } from './responsive-dialog';

// Advanced search (feature repository: shell.search): one entity, one field, one operator, up to 100 matches.

const ENTITIES = {
  organizations: { label: 'Organizations', icon: Building2, path: (id: string) => `/organizations/${id}`,
    fields: [['name', 'Name'], ['legal_name', 'Legal name'], ['sector', 'Sector'], ['sub_sector', 'Sub-sector'], ['city', 'City'], ['state', 'State'], ['country', 'Country'], ['website', 'Website'], ['tags', 'Tags'], ['description', 'Description']] },
  people: { label: 'People', icon: UserRound, path: (id: string) => `/people/${id}`,
    fields: [['name', 'Name'], ['designation', 'Designation'], ['email', 'Email'], ['organization', 'Organization'], ['location', 'Location'], ['expertise', 'Expertise'], ['tags', 'Tags']] },
  events: { label: 'Events', icon: CalendarDays, path: (id: string) => `/events/${id}`,
    fields: [['title', 'Title'], ['venue', 'Venue'], ['category', 'Category'], ['organiser', 'Organiser']] },
} as const;
type Entity = keyof typeof ENTITIES;
const OPS: [string, string][] = [['contains', 'Contains'], ['starts', 'Starts with'], ['exact', 'Is exactly'], ['excludes', 'Does not contain']];
type Hit = { id: string; title: string; sub: string | null; matched: string | null };

export function AdvancedSearch({ initial, onClose }: { initial: string; onClose: () => void }) {
  const [entity, setEntity] = useState<Entity>('organizations');
  const [field, setField] = useState('name');
  const [op, setOp] = useState('contains');
  const [q, setQ] = useState(initial);
  const [res, setRes] = useState<{ results: Hit[]; more: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const E = ENTITIES[entity];
  const run = (x?: React.FormEvent) => {
    x?.preventDefault();
    if (!q.trim()) return;
    setBusy(true);
    api(`/api/search/advanced?${new URLSearchParams({ entity, field, op, q: q.trim() })}`).then(setRes).catch(fail).finally(() => setBusy(false));
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Advanced search" description="Search one field of organizations, people or events."
      footer={<><Button variant="outline" onClick={onClose}>Close</Button><Button type="submit" form="adv-search" disabled={!q.trim() || busy}>{busy && <Spinner />} Search</Button></>}>
      <form id="adv-search" onSubmit={run}>
        <FieldGroup className="grid gap-3 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="as-e">Search in</FieldLabel>
            <Select value={entity} onValueChange={v => { setEntity(v as Entity); setField(ENTITIES[v as Entity].fields[0][0]); setRes(null); }}>
              <SelectTrigger id="as-e"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(ENTITIES).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent></Select></Field>
          <Field><FieldLabel htmlFor="as-f">Field</FieldLabel>
            <Select value={field} onValueChange={v => { setField(v); setRes(null); }}>
              <SelectTrigger id="as-f"><SelectValue /></SelectTrigger>
              <SelectContent>{E.fields.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
          <Field><FieldLabel htmlFor="as-o">Operator</FieldLabel>
            <Select value={op} onValueChange={v => { setOp(v); setRes(null); }}>
              <SelectTrigger id="as-o"><SelectValue /></SelectTrigger>
              <SelectContent>{OPS.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
          <Field><FieldLabel htmlFor="as-q">Keyword</FieldLabel><Input id="as-q" maxLength={100} value={q} onChange={x => setQ(x.target.value)} autoFocus /></Field>
        </FieldGroup>
      </form>
      {res && (res.results.length ? <div className="mt-4 flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">{res.more ? 'The first 100 matches. Narrow the keyword to see the rest.' : `${res.results.length} ${res.results.length === 1 ? 'match' : 'matches'}`}</p>
        <ItemGroup className="max-h-80 overflow-y-auto rounded-md border">{res.results.map(h => (
          <Item key={h.id} size="sm" asChild><a href={E.path(h.id)} onClick={x => { x.preventDefault(); onClose(); navigate(E.path(h.id)); }}>
            <ItemMedia variant="icon"><E.icon /></ItemMedia>
            <ItemContent><ItemTitle>{h.title}</ItemTitle><ItemDescription>{entity === 'events' && h.sub ? dateTime(h.sub) : h.sub}{field !== 'name' && field !== 'title' && h.matched ? ` · ${String(h.matched).slice(0, 80)}` : ''}</ItemDescription></ItemContent>
          </a></Item>
        ))}</ItemGroup></div> : <p className="mt-4 text-sm text-muted-foreground">No {E.label.toLowerCase()} match. Try Contains, or a shorter keyword.</p>)}
    </ResponsiveDialog>
  );
}
