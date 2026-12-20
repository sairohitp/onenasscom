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
import { DateTile } from '@/components/app/date-tile';
import { DatePicker } from '@/components/app/fields';
import { Page, useCrumbs } from '@/components/app/shell';
import { LoadError } from '@/components/app/states';

type Row = { id: string; title: string; due_date: string | null; space_id: string; stage_name: string | null; priority?: string | null };
type HomeData = { today: string; tasks: Row[]; due: Row[]; events: { id: string; title: string; starts_at: string | null; venue: string; registered: number }[];
  activity: { id: string; field: string; at: number; user_name: string | null; title: string; space_id: string }[] };

/** My work: the person's own tasks and follow-ups first, then what is coming up and what the team changed. */
export default function Home() {
  const { me, boot } = useApp();
  const [d, setD] = useState<HomeData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useCrumbs([{ label: 'Home' }]);
  const load = () => api<HomeData>('/api/home').then(setD).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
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

      {err ? <LoadError message={err} retry={load} /> : <>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {!d ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />) : stats.map(([k, v, sub]) => (
            <Card key={k} className="gap-1 py-4"><CardHeader className="px-4"><CardDescription>{k}</CardDescription><CardTitle className="text-2xl tabular-nums">{v}</CardTitle></CardHeader>
              <CardContent className="px-4 text-xs text-muted-foreground">{sub}</CardContent></Card>
          ))}
        </div>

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
          <CardHeader><CardTitle>Team activity</CardTitle><CardDescription>Changes in the last two weeks.</CardDescription></CardHeader>
          <CardContent>{!d ? <Skeleton className="h-32" /> : !d.activity.length ? <p className="text-sm text-muted-foreground">No changes in the last two weeks.</p> : (
            <ol className="flex flex-col divide-y">{d.activity.map((a, i) => (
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
