// Event reports (Sched S:15.1, S:15.2): report cards in four groups. Each card names its file type and what it is for;
// a card with no data shows "No data yet" in place of the file type and cannot be opened.
import { useEffect, useState } from 'react';
import { CalendarDays, ClipboardList, DoorOpen, FileSpreadsheet, IdCard, Link2, ListChecks, MessageSquareText, Mic, Printer, Store, UserRoundX, Users, UserCheck, CalendarX, Handshake, Palette, Sheet } from 'lucide-react';
import { api } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { download, downloadXlsx, toCsv } from '@/lib/csv';
import { num } from '@/lib/format';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { LoadError } from '@/components/app/states';

type Kind = 'csv' | 'xlsx' | 'print';
type Report = { key: string; name: string; purpose: string; kind: Kind; icon: typeof Users; open?: string; unit?: [string, string] };
const GROUPS: [string, string, Report[]][] = [
  ['Print-Ready', 'Schedules, badges, lists and signs for printing.', [
    { key: 'schedule', name: 'Event schedule', purpose: 'Distribute to attendees on-site', kind: 'print', icon: CalendarDays, open: 'print', unit: ['session', 'sessions'] },
    { key: 'badges', name: 'Badges', purpose: 'Distribute to attendees on-site', kind: 'print', icon: IdCard, open: 'badges', unit: ['badge', 'badges'] },
    { key: 'attendance', name: 'Attendance lists', purpose: 'At the door, one list per session', kind: 'xlsx', icon: ClipboardList },
    { key: 'artist_schedules', name: 'Speaker schedules', purpose: 'Distribute to speakers on-site', kind: 'xlsx', icon: Mic },
    { key: 'venue_signs', name: 'Venue signs', purpose: 'Post outside the venue and rooms', kind: 'print', icon: DoorOpen, open: 'signage', unit: ['room', 'rooms'] },
  ]],
  ['Attendees', 'Profiles, feedback, schedules, registrations and check-in.', [
    { key: 'attendees', name: 'Attendees', purpose: 'Attendee profile data', kind: 'csv', icon: Users },
    { key: 'session_feedback', name: 'Session feedback', purpose: 'Ratings and comments on sessions', kind: 'csv', icon: MessageSquareText },
    { key: 'checkin', name: 'Check-in', purpose: 'Check-in per attendee', kind: 'csv', icon: UserCheck },
    { key: 'empty_schedules', name: 'Empty schedules', purpose: 'Attendees who have not reserved anything', kind: 'csv', icon: CalendarX },
    { key: 'inactive', name: 'Inactive attendees', purpose: 'Attendees who have not signed in', kind: 'csv', icon: UserRoundX },
    { key: 'registrations', name: 'Registrations', purpose: 'Registration responses, one column per question', kind: 'csv', icon: ListChecks },
    { key: 'event_checkin', name: 'Event check-in', purpose: 'Event attendance by day', kind: 'csv', icon: Sheet },
  ]],
  ['Schedule', 'Sessions and their links.', [
    { key: 'sessions', name: 'Sessions', purpose: 'Session data, places and ratings', kind: 'csv', icon: CalendarDays },
    { key: 'session_links', name: 'Session links', purpose: 'Sessions and their full links', kind: 'csv', icon: Link2 },
  ]],
  ['Directory', 'Profile data of the people and organisations at the event.', [
    { key: 'speakers', name: 'Speakers', purpose: 'Speaker and moderator profile data', kind: 'csv', icon: Mic },
    { key: 'artists', name: 'Artists', purpose: 'Artist profile data', kind: 'csv', icon: Palette },
    { key: 'sponsors', name: 'Sponsors', purpose: 'Sponsor and partner profile data', kind: 'csv', icon: Handshake },
    { key: 'exhibitors', name: 'Exhibitors', purpose: 'Exhibitor profile data', kind: 'csv', icon: Store },
  ]],
];
const TYPE: Record<Kind, string> = { csv: 'CSV', xlsx: 'Excel', print: 'Print' };

export function EventReports({ id, go }: { id: string; go: (tab: string) => void }) {
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const load = () => api<{ counts: Record<string, number> }>(`/api/events/${id}/reports`).then(r => setCounts(r.counts)).catch(x => setErr(x.message));
  useEffect(() => { load(); }, [id]);
  if (err) return <LoadError message={err} retry={() => { setErr(null); load(); }} />;
  if (!counts) return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>;

  const run = async (r: Report) => {
    if (r.open === 'badges') return go('badges');
    if (r.open) return void window.open(`/e/${id}/${r.open}`, '_blank', 'noopener');
    setBusy(r.key);
    try {
      const t = await api<{ title: string; columns: string[]; rows: unknown[][] }>(`/api/events/${id}/reports/${r.key}`);
      const name = `${t.title} ${r.name}`.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase();
      if (r.kind === 'xlsx') await downloadXlsx(`${name}.xlsx`, [t.columns, ...t.rows]); else download(`${name}.csv`, toCsv([t.columns, ...t.rows]));
      ok(`${r.name} downloaded`);
    } catch (x) { fail(x); } finally { setBusy(''); }
  };

  return (
    <div className="flex flex-col gap-5">
      {GROUPS.map(([group, about, reports]) => (
        <section key={group} className="flex flex-col gap-2" aria-labelledby={`rg-${group}`}>
          <div><h2 id={`rg-${group}`} className="font-medium">{group}</h2><p className="text-sm text-muted-foreground">{about}</p></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {reports.map(r => {
              const n = counts[r.key] ?? 0, empty = n === 0;
              return (
                <Card key={r.key} className={`gap-0 py-0 ${empty ? '' : 'transition-colors hover:bg-muted/50'}`}>
                  <button type="button" disabled={empty || busy === r.key} onClick={() => run(r)} className="flex h-full flex-col text-start disabled:cursor-default"
                    aria-label={empty ? `${r.name}: no data yet` : `${r.open ? 'Open' : 'Download'} ${r.name} (${TYPE[r.kind]})`}>
                    <CardHeader className="w-full gap-1 px-4 py-3">
                      <div className="flex items-center gap-2">
                        <r.icon className="size-4 shrink-0" aria-hidden />
                        <CardTitle className="text-sm font-medium">{r.name}</CardTitle>
                        {empty ? <Badge variant="outline" className="ms-auto font-normal text-muted-foreground">No data yet</Badge>
                          : <Badge variant="secondary" className="ms-auto gap-1 font-normal">{r.kind === 'print' ? <Printer className="size-3" /> : <FileSpreadsheet className="size-3" />}{busy === r.key ? 'Preparing' : TYPE[r.kind]}</Badge>}
                      </div>
                      <CardDescription>{r.purpose}{!empty && <span className="tabular-nums">, {num(n)} {(r.unit ?? ['row', 'rows'])[n === 1 ? 0 : 1]}</span>}</CardDescription>
                    </CardHeader>
                  </button>
                </Card>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
