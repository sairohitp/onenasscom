import { useEffect, useMemo, useState } from 'react';
import { Bookmark, Check, CircleCheck, ListChecks, Pencil, Plus, X } from 'lucide-react';
import { api, put } from '@/lib/api';
import { fail, isAdmin, useApp } from '@/lib/app';
import { ago, num } from '@/lib/format';
import { linkClick } from '@/lib/router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { navGroups } from '@/components/app/shell';

type Dash = {
  first_name: string; quick: string[] | null;
  views: { id: string; name: string; path: string; query: string; alert: number; new: number | null }[];
  lists: { id: string; name: string; board: number; items: number }[];
  feed: { org_id: string; org_name: string; field: string; at: number; by_name: string | null }[];
  onboarding: { key: string; label: string; done: boolean; to: string }[] | null;
};
const DEFAULT_QUICK = ['/organizations', '/directory/lists', '/directory/pipeline', '/events', '/campaigns', '/tasks'];
const FIELD: Record<string, string> = { 'funding round': 'Funding round', 'pipeline stage': 'Pipeline stage', membership: 'Membership', created: 'Added', name: 'Name', sector: 'Sector', website: 'Website', spoc_id: 'SPOC', team_id: 'Team' };
const a = (to: string, children: React.ReactNode, className?: string) => <a href={to} onClick={e => linkClick(e, to)} className={className}>{children}</a>;

/** The person's own corner of Home: setup checklist, shortcuts, saved searches and lists, and news on organisations they follow. */
export function Desk() {
  const { me } = useApp();
  const [d, setD] = useState<Dash | null>(null);
  const [editQuick, setEditQuick] = useState(false);
  const load = () => api<Dash>('/api/me/dashboard').then(setD).catch(() => setD(null));
  useEffect(() => { load(); }, []);
  const entries = useMemo(() => navGroups(isAdmin(me)).flatMap(g => g.items).filter(i => !i.external), [me]);
  if (!d) return <div className="grid gap-4 lg:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-48" />)}</div>;
  const quick = (d.quick ?? DEFAULT_QUICK).map(p => entries.find(e => e.to === p)).filter(Boolean) as typeof entries;
  const done = d.onboarding?.filter(o => o.done).length ?? 0;
  const hideSetup = async () => { setD({ ...d, onboarding: null }); try { await put('/api/me/prefs', { onboarding_hidden: true }); } catch (e) { fail(e); } };
  return (
    <>
      {d.onboarding && done < d.onboarding.length && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Set up your workspace</CardTitle>
            <CardDescription>{done} of {d.onboarding.length} done</CardDescription>
            <CardAction><Button variant="ghost" size="icon" aria-label="Hide the checklist" onClick={hideSetup}><X /></Button></CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Progress value={(done / d.onboarding.length) * 100} aria-label="Setup progress" />
            <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {d.onboarding.map(o => (
                <li key={o.key} className="flex items-center gap-2 text-sm">
                  {o.done ? <CircleCheck className="size-4 shrink-0" aria-label="Done" /> : <span className="size-4 shrink-0 rounded-full border" aria-label="Not done" />}
                  {o.done ? <span className="text-muted-foreground line-through">{o.label}</span> : a(o.to, o.label, 'hover:underline')}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Quick access</CardTitle>
            <CardDescription>The functions you use most.</CardDescription>
            <CardAction><Button variant="ghost" size="icon" aria-label="Choose shortcuts" onClick={() => setEditQuick(true)}><Pencil /></Button></CardAction>
          </CardHeader>
          <CardContent>
            {!quick.length ? <p className="text-sm text-muted-foreground">No shortcuts. Choose some with the pencil.</p> : (
              <div className="grid grid-cols-2 gap-2">
                {quick.map(q => a(q.to, <><q.icon className="size-4 shrink-0" />{q.label}</>, 'flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted'))}
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Saved searches and lists</CardTitle>
            <CardDescription>Open where you left off.</CardDescription>
            <CardAction><Button variant="ghost" size="icon" aria-label="New list" asChild>{a('/directory/lists?new=1', <Plus />)}</Button></CardAction>
          </CardHeader>
          <CardContent>
            {!d.views.length && !d.lists.length ? <p className="text-sm text-muted-foreground">Save a search from Organizations or People with Saved, or make a list under Lists.</p> : (
              <ItemGroup className="gap-0">
                {d.views.map(v => (
                  <Item key={v.id} size="sm" className="px-0" asChild>
                    {a(`${v.path}${v.query ? `?${v.query}` : ''}`, <>
                      <ItemMedia><Bookmark className="size-4" /></ItemMedia>
                      <ItemContent><ItemTitle>{v.name}</ItemTitle><ItemDescription>{v.path === '/people' ? 'People' : 'Organizations'}{v.alert ? ', alerts on' : ''}</ItemDescription></ItemContent>
                      {!!v.new && <ItemActions><Badge variant="secondary" className="tabular-nums">{num(v.new)} new</Badge></ItemActions>}
                    </>)}
                  </Item>
                ))}
                {d.lists.map(l => (
                  <Item key={l.id} size="sm" className="px-0" asChild>
                    {a(`/directory/lists/${l.id}`, <>
                      <ItemMedia><ListChecks className="size-4" /></ItemMedia>
                      <ItemContent><ItemTitle>{l.name}</ItemTitle><ItemDescription>{l.board ? 'Sourcing board, ' : ''}{num(l.items)} organisation{l.items === 1 ? '' : 's'}</ItemDescription></ItemContent>
                    </>)}
                  </Item>
                ))}
              </ItemGroup>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-lg">Organisations you follow</CardTitle><CardDescription>Changes by colleagues in the last two weeks.</CardDescription></CardHeader>
          <CardContent>
            {!d.feed.length ? <p className="text-sm text-muted-foreground">Nothing new. Follow an organisation from its profile to see its changes here.</p> : (
              <ul className="flex flex-col gap-2">
                {d.feed.map((f, i) => (
                  <li key={i} className="text-sm">
                    {a(`/organizations/${f.org_id}?tab=activity`, f.org_name, 'font-medium hover:underline')}
                    <span className="text-muted-foreground">: {FIELD[f.field] ?? f.field.replace(/_/g, ' ')} {f.field === 'created' ? '' : 'changed'}{f.by_name ? ` by ${f.by_name}` : ''}, {ago(f.at).toLowerCase()}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
      {editQuick && <QuickDialog entries={entries} chosen={quick.map(q => q.to)} onClose={() => setEditQuick(false)} onSaved={paths => { setD({ ...d, quick: paths }); setEditQuick(false); }} />}
    </>
  );
}

function QuickDialog({ entries, chosen, onClose, onSaved }: { entries: { label: string; to: string }[]; chosen: string[]; onClose: () => void; onSaved: (p: string[]) => void }) {
  const [sel, setSel] = useState(chosen);
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await put('/api/me/prefs', { quick: sel }); onSaved(sel); } catch (e) { fail(e); } setBusy(false); };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Choose shortcuts" description="Up to 12, shown on Home in this order.">
      <div className="flex flex-col gap-4">
        <ul className="grid max-h-80 grid-cols-2 gap-x-3 gap-y-1.5 overflow-auto">
          {entries.map(e => (
            <li key={e.to} className="flex items-center gap-2">
              <Checkbox id={`q-${e.to}`} checked={sel.includes(e.to)} disabled={!sel.includes(e.to) && sel.length >= 12}
                onCheckedChange={v => setSel(s => v ? [...s, e.to] : s.filter(x => x !== e.to))} />
              <Label htmlFor={`q-${e.to}`} className="font-normal">{e.label}</Label>
            </li>
          ))}
        </ul>
        <Button onClick={save} disabled={busy}><Check /> Save shortcuts</Button>
      </div>
    </ResponsiveDialog>
  );
}
