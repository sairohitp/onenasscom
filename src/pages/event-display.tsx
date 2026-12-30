import { useEffect, useState } from 'react';
import { Printer, ShieldCheck, ShieldX } from 'lucide-react';
import { api, post } from '@/lib/api';
import type { Me } from '@/lib/app';
import { date, num } from '@/lib/format';
import { useLocation } from '@/lib/router';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PublicFrame } from '@/components/app/public-frame';

// Event pages made for a screen at the venue, for paper, and the attendance certificate (feature repository:
// events.preview, events.pd-hours).

type S = { id: string; title: string; starts_at: string; ends_at: string; venue_id: string | null; track: string; status: string; people: string[] };
type Sched = { sessions: S[]; people: { id: string; name: string }[]; venues: { id: string; name: string }[]; timezone: string };
type Ev = { title: string; venue: string; timezone: string };

/** Wall-clock time in the event's zone, as YYYY-MM-DDTHH:MM, the form sessions are stored in. */
const nowIn = (tz: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};
const hm = (iso: string) => iso.slice(11, 16);

function useEventData(id: string, every = 0) {
  const [ev, setEv] = useState<Ev | null>(null);
  const [s, setS] = useState<Sched | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const load = () => Promise.all([api<Ev>(`/api/public/event/${id}`), api<Sched>(`/api/public/event/${id}/schedule`)]).then(([a, b]) => { setEv(a); setS(b); setError(''); }).catch(x => setError(x.message));
    load();
    if (!every) return;
    const t = setInterval(load, every);
    return () => clearInterval(t);
  }, [id]);
  return { ev, s, error };
}

/** A screen at the venue: the clock, what is on now and what is next. It reloads the schedule every minute. */
export function EventSignage({ id }: { id: string }) {
  const { query } = useLocation();
  const room = query.get('room') || '';
  const { ev, s, error } = useEventData(id, 60_000);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 15_000); return () => clearInterval(t); }, []);
  if (error) return <div className="grid h-dvh place-items-center bg-black p-8 text-white"><p>{error}</p></div>;
  if (!ev || !s) return <div className="h-dvh bg-black" aria-busy="true" />;
  const now = nowIn(s.timezone), roomName = new Map(s.venues.map(v => [v.id, v.name])), who = new Map(s.people.map(p => [p.id, p.name]));
  const list = s.sessions.filter(x => x.status === 'published' && (!room || x.venue_id === room));
  const current = list.filter(x => x.starts_at <= now && x.ends_at > now);
  const next = list.filter(x => x.starts_at > now).slice(0, current.length ? 3 : 4);
  const row = (x: S, big: boolean) => (
    <li key={x.id} className="flex gap-6 border-t border-white/20 py-4">
      <span className="w-40 shrink-0 tabular-nums text-white/70">{hm(x.starts_at)} to {hm(x.ends_at)}</span>
      <div className="min-w-0"><p className={big ? 'text-4xl font-semibold' : 'text-2xl font-medium'}>{x.title}</p>
        <p className="text-white/70">{[!room && x.venue_id && roomName.get(x.venue_id), x.people.map(p => who.get(p)).filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</p></div>
    </li>
  );
  // Signage is read from across a room, so it uses display sizes rather than the app's three reading sizes.
  return (
    <div className="flex h-dvh flex-col gap-8 overflow-hidden bg-black p-10 text-xl text-white">
      <header className="flex items-start gap-6"><div className="me-auto"><p className="text-white/70">{room ? roomName.get(room) : ev.venue || 'onenasscom'}</p><h1 className="text-3xl font-semibold">{ev.title}</h1></div>
        <p className="text-6xl font-semibold tabular-nums">{hm(now)}</p></header>
      <section><h2 className="pb-2 text-base text-[#C93733] uppercase">Now</h2>
        {current.length ? <ul>{current.map(x => row(x, true))}</ul> : <p className="border-t border-white/20 py-4 text-white/70">{next.length ? 'Break' : 'No more sessions today'}</p>}</section>
      {next.length > 0 && <section><h2 className="pb-2 text-base text-white/70 uppercase">Next</h2><ul>{next.map(x => row(x, false))}</ul></section>}
    </div>
  );
}

/** The agenda on paper, for the whole event, one day or one room. */
export function EventPrint({ id }: { id: string }) {
  const { query } = useLocation();
  const day = query.get('day') || '', room = query.get('room') || '';
  const { ev, s, error } = useEventData(id);
  useEffect(() => { if (ev) document.title = `${ev.title} agenda`; }, [ev]);
  if (error) return <p className="p-8">{error}</p>;
  if (!ev || !s) return null;
  const roomName = new Map(s.venues.map(v => [v.id, v.name])), who = new Map(s.people.map(p => [p.id, p.name]));
  const list = s.sessions.filter(x => x.status === 'published' && (!day || x.starts_at.startsWith(day)) && (!room || x.venue_id === room));
  const days = [...new Set(list.map(x => x.starts_at.slice(0, 10)))].sort();
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 bg-white p-8 text-black print:p-0">
      <style>{'@page { size: A4 portrait; margin: 14mm; } @media print { body { background: #fff; } }'}</style>
      <header className="flex items-start gap-4 border-b pb-3">
        <div className="me-auto"><h1 className="text-base font-semibold">{ev.title}</h1>
          <p className="text-sm text-neutral-600">Agenda{day ? `, ${date(day)}` : ''}{room ? `, ${roomName.get(room) ?? ''}` : ''}{ev.venue ? `. ${ev.venue}` : ''}</p></div>
        <Button variant="outline" size="sm" className="print:hidden" onClick={() => print()}><Printer /> Print</Button>
      </header>
      {!list.length && <p>No published sessions{day || room ? ' for this choice' : ''}.</p>}
      {days.map(d => (
        <section key={d} className="break-inside-avoid-page">
          <h2 className="pb-2 text-sm font-semibold">{date(d)}</h2>
          <table className="w-full border-collapse text-sm">
            <thead><tr className="border-b text-left text-xs text-neutral-600"><th className="w-28 py-1 font-normal">Time</th><th className="py-1 font-normal">Session</th>{!room && <th className="w-40 py-1 font-normal">Room</th>}</tr></thead>
            <tbody>{list.filter(x => x.starts_at.startsWith(d)).map(x => (
              <tr key={x.id} className="break-inside-avoid border-b align-top">
                <td className="py-1.5 tabular-nums">{hm(x.starts_at)} to {hm(x.ends_at)}</td>
                <td className="py-1.5"><span className="font-medium">{x.title}</span>{x.people.length > 0 && <span className="block text-xs text-neutral-600">{x.people.map(p => who.get(p)).filter(Boolean).join(', ')}</span>}</td>
                {!room && <td className="py-1.5">{x.venue_id ? roomName.get(x.venue_id) : ''}</td>}
              </tr>
            ))}</tbody>
          </table>
        </section>
      ))}
      <p className="text-xs text-neutral-600">Times are in {s.timezone}. Printed from onenasscom.</p>
    </div>
  );
}

type Cert = { name: string; event: string; starts_at: string | null; ends_at: string | null; label: string; credits: number; hours: number; signatory: string; verify: string };

/** The attendance certificate, for the attendee or the event's team, ready to print in landscape. */
export function Certificate({ id }: { id: string }) {
  const [c, setC] = useState<Cert | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api<Cert>(`/api/portal/certificates/${id}`).then(setC).catch(x => setError(x.message)); }, [id]);
  if (error) return <div className="grid min-h-dvh place-items-center p-8"><p>{error}</p></div>;
  if (!c) return null;
  const when = c.starts_at ? date(c.starts_at.slice(0, 10)) + (c.ends_at && c.ends_at.slice(0, 10) !== c.starts_at.slice(0, 10) ? ` to ${date(c.ends_at.slice(0, 10))}` : '') : '';
  return (
    <div className="flex min-h-dvh flex-col items-center gap-4 bg-muted p-6 print:bg-white print:p-0">
      <style>{'@page { size: A4 landscape; margin: 0; }'}</style>
      <Button variant="outline" className="print:hidden" onClick={() => print()}><Printer /> Print or save as PDF</Button>
      <article className="flex aspect-[297/210] w-full max-w-5xl flex-col justify-between border-8 border-double border-neutral-300 bg-white p-16 text-center text-black print:max-w-none print:border-neutral-400">
        <p className="text-sm tracking-wide text-neutral-600">onenasscom</p>
        <div className="flex flex-col gap-4">
          <h1 className="text-base font-semibold tracking-wide uppercase">Certificate of attendance</h1>
          <p className="text-sm text-neutral-600">This certifies that</p>
          <p className="text-base font-semibold">{c.name}</p>
          <p className="text-sm text-neutral-600">attended</p>
          <p className="text-base font-medium">{c.event}</p>
          {when && <p className="text-sm text-neutral-600">{when}</p>}
          <p className="text-sm">and earned <span className="font-semibold">{num(c.credits)} {c.label}</span>{c.hours ? ` for ${c.hours} hours of attendance` : ''}.</p>
        </div>
        <div className="flex items-end justify-between gap-8 text-left text-xs text-neutral-600">
          <div>{c.signatory && <><div className="mb-1 w-56 border-b border-neutral-400" /><p>{c.signatory}</p></>}</div>
          <p className="max-w-[60%] text-right">Verify this certificate at<br /><span className="text-black [overflow-wrap:anywhere]">{c.verify.replace(/^https?:\/\//, '')}</span></p>
        </div>
      </article>
    </div>
  );
}

/** Anyone holding a certificate's link can confirm what it says. */
export function VerifyCertificate({ token, me }: { token: string; me: Me | null }) {
  const [c, setC] = useState<{ name: string; event: string; starts_at: string | null; label: string; credits: number } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/api/public/verify/${token}`).then(setC).catch(x => setError(x.message)); }, [token]);
  return (
    <PublicFrame me={me} narrow>
      {error ? <Card><CardHeader><CardTitle className="flex items-center gap-2"><ShieldX className="size-5" /> Not verified</CardTitle><CardDescription>{error}</CardDescription></CardHeader></Card>
        : c && <Card><CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5" /> Certificate verified</CardTitle><CardDescription>onenasscom issued this certificate and its details match our records.</CardDescription></CardHeader>
          <CardContent><dl className="grid grid-cols-[8rem_1fr] gap-y-1.5">
            <dt className="text-muted-foreground">Name</dt><dd>{c.name}</dd><dt className="text-muted-foreground">Event</dt><dd>{c.event}</dd>
            {c.starts_at && <><dt className="text-muted-foreground">Date</dt><dd>{date(c.starts_at.slice(0, 10))}</dd></>}
            <dt className="text-muted-foreground">Credits</dt><dd>{num(c.credits)} {c.label}</dd></dl></CardContent></Card>}
    </PublicFrame>
  );
}

/** The page a room's self check-in code opens: checks the signed-in attendee in to the session running there (S:12.1.3). */
export function SelfCheckin({ id, me }: { id: string; me: Me }) {
  const p = new URLSearchParams(location.search), venue = p.get('v') ?? '', key = p.get('k') ?? '';
  const [r, setR] = useState<{ ok?: { session: string; room: string; event: string; starts_at: string; already?: boolean }; error?: string } | null>(null);
  const run = () => { setR(null); post(`/api/portal/venues/${encodeURIComponent(venue)}/checkin`, { k: key }).then(ok => setR({ ok })).catch(e => setR({ error: (e as Error).message })); };
  useEffect(() => { document.title = 'Check in - onenasscom'; if (venue && key) run(); else setR({ error: 'This check-in link is incomplete. Scan the code at the door again.' }); }, []);
  return (
    <PublicFrame me={me} narrow>
      <Card aria-live="polite">
        {!r ? <CardHeader><CardTitle>Checking you in</CardTitle><CardDescription>One moment.</CardDescription></CardHeader>
          : r.ok ? <CardHeader className="items-center text-center"><ShieldCheck className="size-10" aria-hidden />
            <CardTitle>{r.ok.already ? 'You were already checked in' : 'You are checked in'}</CardTitle>
            <CardDescription>{r.ok.session}, {r.ok.room}, {r.ok.starts_at.slice(11, 16)}. {r.ok.event}.</CardDescription></CardHeader>
          : <><CardHeader className="items-center text-center"><ShieldX className="size-10" aria-hidden /><CardTitle>Not checked in</CardTitle><CardDescription>{r.error}</CardDescription></CardHeader>
            <CardContent className="flex justify-center gap-2"><Button variant="outline" onClick={run}>Try again</Button><Button variant="ghost" asChild><a href={`/e/${id}#schedule`}>See the schedule</a></Button></CardContent></>}
      </Card>
    </PublicFrame>
  );
}
