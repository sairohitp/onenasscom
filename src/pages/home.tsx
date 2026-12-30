import { useEffect, useState } from 'react';
import { CheckSquare, Plus } from 'lucide-react';
import { api, patch, post } from '@/lib/api';
import { fail, ok, recordPath, useApp } from '@/lib/app';
import { ago, date, dateTime, isOverdue, num, plural } from '@/lib/format';
import { linkClick } from '@/lib/router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from '@/components/ui/carousel';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { DateTile } from '@/components/app/date-tile';
import { DatePicker } from '@/components/app/fields';
import { Page, useCrumbs } from '@/components/app/shell';
import { LoadError } from '@/components/app/states';
import { Noticeboard } from '@/components/app/notices';
import { Desk } from '@/components/app/desk';
import { AskBox, PinnedReports } from '@/components/app/home-insights';

type Row = { id: string; title: string; due_date: string | null; space_id: string; stage_name: string | null; priority?: string | null };
type Actions = { evaluations: { id: string; title: string; space_id: string; space_name: string; stage_name: string | null }[]; requests: number;
  tasks: { id: string; title: string; due_on: string; priority: string }[]; meetings: { id: string; title: string; starts_at: number; link: string; item_id: string; item_title: string; space_id: string }[] };
const CHIPS: [string, string, (f: string) => boolean][] = [['all', 'All', () => true], ['applied', 'Applications', f => f === 'applied'], ['moves', 'Round and stage moves', f => f === 'stage_id' || f === 'status'],
  ['created', 'Added', f => f === 'created'], ['edits', 'Edits', f => !['applied', 'stage_id', 'status', 'created'].includes(f)]];
type HomeData = { today: string; tasks: Row[]; due: Row[]; events: { id: string; title: string; starts_at: string | null; venue: string; registered: number }[];
  activity: { id: string; field: string; at: number; user_name: string | null; title: string; space_id: string }[] };

/** My work: the person's own tasks and follow-ups first, then what is coming up and what the team changed. */
export default function Home() {
  const { me, boot } = useApp();
  const [d, setD] = useState<HomeData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useCrumbs([{ label: 'Home' }]);
  const [acts, setActs] = useState<Actions | null>(null);
  const [chip, setChip] = useState('all');
  const load = () => { api<HomeData>('/api/home').then(setD).catch(e => setErr(e.message)); api<Actions>('/api/me/actions').then(setActs).catch(() => undefined); };
  useEffect(() => { load(); }, []);
  const appLink = (r: { item_id?: string; id: string; space_id: string }) => `/campaigns/${r.space_id}?item=${r.item_id ?? r.id}`;
  const actionCount = acts ? acts.evaluations.length + acts.requests + acts.tasks.length + acts.meetings.length : 0;
  const h = new Date().getHours();
  const space = (id: string) => boot.spaces.find(s => s.id === id);
  const program = (id: string) => boot.programs.find(p => p.id === space(id)?.program_id);
  const link = (r: { id: string; space_id: string }) => recordPath(r, boot.spaces);

  // Done = the board's last "done" stage; the row leaves the list at once and comes back if the save fails.
  const done = async (r: Row) => {
    if (!d) return;
    setD({ ...d, tasks: d.tasks.filter(t => t.id !== r.id) });
    try {
      const s = await api(`/api/items/${r.id}`);
      const last = [...s.stages].reverse().find((g: any) => g.kind === 'done');
      if (!last) throw new Error('This board has no Done stage. Add one in its settings.');
      await patch(`/api/items/${r.id}`, { stage_id: last.id }, s.item.updated_at);
      ok(`${r.title} done`);
    } catch (e) { fail(e); load(); }
  };

  const overdue = (d?.tasks ?? []).filter(t => isOverdue(t.due_date)).length + (d?.due ?? []).filter(t => isOverdue(t.due_date)).length;
  const stats: [string, string, string][] = d ? [
    ['Open tasks', num(d.tasks.length), 'Assigned to you'],
    ['Overdue', num(overdue), overdue ? 'Tasks and follow-ups past their date' : 'Nothing late'],
    ['Follow-ups', num(d.due.length), 'Due within a week'],
    ['Events', num(d.events.length), 'Coming up'],
  ] : [];
  const Due = ({ v }: { v: string | null }) => v ? <Badge variant={isOverdue(v) ? 'destructive' : 'outline'} className="font-normal tabular-nums">{isOverdue(v) ? 'Overdue, ' : ''}{date(v, true)}</Badge> : null;

  return (
    <Page>
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}, {me.name.split(' ')[0]}</h1>
          <p className="text-sm text-muted-foreground">Your tasks and follow-ups, then what the team is doing.</p>
        </div>

      </div>

      <QuickTask onAdded={load} />

      <Desk />

      <Noticeboard endpoint="/api/notices" />

      <AskBox />

      <PinnedReports />

      {err ? <LoadError message={err} retry={load} /> : <>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {!d ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />) : stats.map(([k, v, sub]) => (
            <Card key={k} className="gap-1 py-4"><CardHeader className="px-4"><CardDescription>{k}</CardDescription><CardTitle className="text-2xl tabular-nums">{v}</CardTitle></CardHeader>
              <CardContent className="px-4 text-xs text-muted-foreground">{sub}</CardContent></Card>
          ))}
        </div>

        {acts && actionCount > 0 && (
          <Card>
            <CardHeader><CardTitle>Actions required</CardTitle><CardDescription>Scores you owe, requests waiting, tasks assigned to you and meetings this week.</CardDescription></CardHeader>
            <CardContent className="grid gap-6 md:grid-cols-2">
              {acts.evaluations.length > 0 && <section aria-labelledby="ar-ev" className="flex flex-col gap-1">
                <h3 id="ar-ev" className="text-sm font-medium">Pending evaluations <span className="tabular-nums text-muted-foreground">{acts.evaluations.length}</span></h3>
                <ul className="flex flex-col">{acts.evaluations.slice(0, 8).map(e => <li key={e.id}><a href={appLink(e)} onClick={x => linkClick(x as any, appLink(e))} className="flex gap-2 rounded px-1 py-1 text-sm hover:bg-muted/50">
                  <span className="min-w-0 flex-1 truncate">{e.title}</span><span className="shrink-0 text-xs text-muted-foreground">{[e.space_name, e.stage_name].filter(Boolean).join(', ')}</span></a></li>)}</ul>
              </section>}
              {acts.tasks.length > 0 && <section aria-labelledby="ar-t" className="flex flex-col gap-1">
                <h3 id="ar-t" className="text-sm font-medium">Tasks assigned to you <span className="tabular-nums text-muted-foreground">{acts.tasks.length}</span></h3>
                <ul className="flex flex-col">{acts.tasks.slice(0, 8).map(t => <li key={t.id}><a href="/tasks" onClick={x => linkClick(x as any, '/tasks')} className="flex gap-2 rounded px-1 py-1 text-sm hover:bg-muted/50">
                  <span className="min-w-0 flex-1 truncate">{t.title}</span><Due v={t.due_on} /></a></li>)}</ul>
              </section>}
              {acts.meetings.length > 0 && <section aria-labelledby="ar-m" className="flex flex-col gap-1">
                <h3 id="ar-m" className="text-sm font-medium">Meetings this week</h3>
                <ul className="flex flex-col">{acts.meetings.map(m => <li key={m.id}><a href={appLink(m)} onClick={x => linkClick(x as any, appLink(m))} className="flex gap-2 rounded px-1 py-1 text-sm hover:bg-muted/50">
                  <span className="min-w-0 flex-1 truncate">{m.title} with {m.item_title}</span><span className="shrink-0 text-xs tabular-nums text-muted-foreground">{dateTime(m.starts_at)}</span></a></li>)}</ul>
              </section>}
              {acts.requests > 0 && <p className="text-sm"><span className="font-medium tabular-nums">{plural(acts.requests, 'edit request')}</span> from applicants waiting. Open a pipeline's Edit requests tab to decide.</p>}
            </CardContent>
          </Card>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>My tasks</CardTitle><CardDescription>Tick a task to mark it done.</CardDescription></CardHeader>
            <CardContent>{!d ? <Skeleton className="h-32" /> : !d.tasks.length ? <p className="text-sm text-muted-foreground">No open tasks assigned to you. Add one above.</p> : (
              <ItemGroup className="gap-1">{d.tasks.map(r => (
                <Item key={r.id} size="sm" className="px-2">
                  <Checkbox aria-label={`Mark ${r.title} done`} onCheckedChange={v => v && done(r)} />
                  <ItemContent className="min-w-0"><ItemTitle className="w-full"><a href={link(r)} onClick={e => linkClick(e as any, link(r))} className="truncate hover:underline">{r.title}</a></ItemTitle>
                    <ItemDescription>{[program(r.space_id)?.short, r.stage_name].filter(Boolean).join(', ')}</ItemDescription></ItemContent>
                  <ItemActions>{r.priority === 'High' && <Badge variant="secondary" className="font-normal">High</Badge>}<Due v={r.due_date} /></ItemActions>
                </Item>
              ))}</ItemGroup>
            )}</CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>My follow-ups this week</CardTitle><CardDescription>Records you own with a follow-up date.</CardDescription></CardHeader>
            <CardContent>{!d ? <Skeleton className="h-32" /> : !d.due.length ? <p className="text-sm text-muted-foreground">Nothing due. Set a follow-up date on a record you own and it shows here.</p> : (
              <ItemGroup className="gap-1">{d.due.map(r => (
                <Item key={r.id} size="sm" className="px-2" asChild><a href={link(r)} onClick={e => linkClick(e as any, link(r))}>
                  <ItemContent className="min-w-0"><ItemTitle className="w-full truncate">{r.title}</ItemTitle><ItemDescription>{[space(r.space_id)?.name, program(r.space_id)?.short].filter(Boolean).join(', ')}</ItemDescription></ItemContent>
                  <ItemActions><Due v={r.due_date} /></ItemActions>
                </a></Item>
              ))}</ItemGroup>
            )}</CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader><CardTitle>Upcoming events</CardTitle><CardDescription>{d ? plural(d.events.length, 'event') : ' '}</CardDescription>
            <CardAction><Button variant="link" size="sm" asChild><a href="/events" onClick={e => linkClick(e as any, '/events')}>All events</a></Button></CardAction></CardHeader>
          <CardContent>{!d ? <Skeleton className="h-28" /> : !d.events.length ? <p className="text-sm text-muted-foreground">No upcoming events.</p> : (
            <Carousel opts={{ align: 'start' }} className="mx-10">
              <CarouselContent>{d.events.map(e => (
                <CarouselItem key={e.id} className="sm:basis-1/2 xl:basis-1/3">
                  <a href={`/events/${e.id}`} onClick={x => linkClick(x as any, `/events/${e.id}`)} className="flex h-full gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/50">
                    <DateTile iso={e.starts_at} className="w-14 shrink-0" />
                    <span className="flex min-w-0 flex-col gap-0.5"><span className="line-clamp-2 font-medium">{e.title}</span>
                      <span className="text-xs text-muted-foreground">{e.starts_at ? dateTime(e.starts_at) : 'Date to be announced'}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">{plural(e.registered, 'registration')}</span></span>
                  </a>
                </CarouselItem>
              ))}</CarouselContent>
              <CarouselPrevious /><CarouselNext />
            </Carousel>
          )}</CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Team activity</CardTitle><CardDescription>Changes in the last two weeks.</CardDescription>
            <CardAction><ToggleGroup type="single" variant="outline" size="sm" value={chip} onValueChange={v => v && setChip(v)} aria-label="Show" className="flex-wrap">
              {CHIPS.map(([k, l]) => <ToggleGroupItem key={k} value={k}>{l}</ToggleGroupItem>)}</ToggleGroup></CardAction></CardHeader>
          <CardContent>{!d ? <Skeleton className="h-32" /> : !d.activity.filter(a => CHIPS.find(c => c[0] === chip)![2](a.field)).length ? <p className="text-sm text-muted-foreground">Nothing of this kind in the last two weeks.</p> : (
            <ol className="flex flex-col divide-y">{d.activity.filter(a => CHIPS.find(c => c[0] === chip)![2](a.field)).map((a, i) => (
              <li key={i} className="flex items-baseline gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1"><span className="font-medium">{a.user_name || 'Someone'}</span> {a.field === 'created' ? 'added' : a.field === 'applied' ? 'received an application:' : 'updated'}{' '}
                  <a href={link(a)} onClick={e => linkClick(e as any, link(a))} className="hover:underline">{a.title}</a>
                  <span className="text-muted-foreground"> in {space(a.space_id)?.name}</span></span>
                <span className="shrink-0 text-xs text-muted-foreground">{ago(a.at)}</span>
              </li>
            ))}</ol>
          )}</CardContent>
        </Card>
      </>}
    </Page>
  );
}

/** One line to capture a task without leaving Home. */
function QuickTask({ onAdded }: { onAdded: () => void }) {
  const { boot, me } = useApp();
  const boards = boot.spaces.filter(s => s.role === 'tasks');
  const [title, setTitle] = useState('');
  const [board, setBoard] = useState(() => { const b = localStorage.getItem('task-board'); return boards.some(x => x.id === b) ? b! : boards[0]?.id ?? ''; });
  const [due, setDue] = useState<string | null>(null);
  if (!boards.length) return null;
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      await post(`/api/spaces/${board}/items`, { title: title.trim(), owner_id: me.id, due_date: due });
      localStorage.setItem('task-board', board); setTitle(''); setDue(null); ok('Task added'); onAdded();
    } catch (err) { fail(err); }
  };
  return (
    <form onSubmit={add} className="flex flex-col gap-2 rounded-lg border p-2 sm:flex-row sm:items-center">
      <div className="flex flex-1 items-center gap-2 ps-2"><CheckSquare className="size-4 shrink-0 text-muted-foreground" />
        <Input aria-label="New task" placeholder="Add a task for yourself" value={title} maxLength={300} onChange={e => setTitle(e.target.value)} className="border-0 shadow-none focus-visible:ring-0" /></div>
      <div className="flex gap-2">
        <Select value={board} onValueChange={setBoard}><SelectTrigger aria-label="Program" className="w-36"><SelectValue /></SelectTrigger>
          <SelectContent>{boards.map(b => <SelectItem key={b.id} value={b.id}>{boot.programs.find(p => p.id === b.program_id)?.short ?? b.name}</SelectItem>)}</SelectContent></Select>
        <div className="w-36"><DatePicker value={due} onChange={setDue} placeholder="No due date" /></div>
        <Button type="submit" disabled={!title.trim()}><Plus /> Add</Button>
      </div>
    </form>
  );
}
