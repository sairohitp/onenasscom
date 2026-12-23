import { useEffect, useState } from 'react';
import { ExternalLink, FileText, Link2 } from 'lucide-react';
import { api, del, post } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { dateTime, fileSize, num, plural } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';

export const MODE: Record<string, string> = { in_person: 'In person', online: 'Online', hybrid: 'Hybrid' };
export const PHASE: Record<string, string> = { upcoming: 'Upcoming', ongoing: 'Ongoing', completed: 'Completed', cancelled: 'Cancelled' };
export const duration = (m: number) => m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
export const fileHref = (id: string) => `/api/files/${id}`;
const external = (u: string) => /^https:/.test(u) ? { target: '_blank', rel: 'noopener noreferrer' } : {};

type PSession = { id: string; title: string; description: string; mode: string; starts_at: string; duration_min: number; host: string; capacity: number | null; cancelled: number; venue: string; registered: number; mine: boolean; attended: number | null; phase: string };
type PCourse = { id: string; title: string; description: string; lessons: number; done: number };
type PItem = { id: string; folder_id: string | null; kind: string; title: string; description: string; url: string; file_id: string | null; file_size: number | null };
type Data = { sessions: PSession[]; courses: PCourse[]; folders: { id: string; name: string }[]; items: PItem[] };

/** The portal's Learning section (SRS 8.2): sessions to register for, courses to work through, and the library. */
export function PortalLearning() {
  const [d, setD] = useState<Data | null>(null);
  const [course, setCourse] = useState<string | null>(null);
  const load = () => api<Data>('/api/portal/learning').then(setD).catch(fail);
  useEffect(() => { load(); }, []);
  if (!d) return <Skeleton className="h-24 w-full" />;
  if (!d.sessions.length && !d.courses.length && !d.items.length) return null;
  const tab = d.sessions.length ? 'sessions' : d.courses.length ? 'courses' : 'library';
  const reg = (s: PSession) => post(`/api/portal/learning/sessions/${s.id}/register`).then(load).then(() => ok(`You are registered for ${s.title}`)).catch(fail);
  const unreg = (s: PSession) => del(`/api/portal/learning/sessions/${s.id}/register`).then(load).then(() => ok('Registration cancelled')).catch(fail);
  const groups = [...d.folders.map(f => ({ name: f.name, items: d.items.filter(i => i.folder_id === f.id) })), { name: 'Other', items: d.items.filter(i => !i.folder_id) }].filter(g => g.items.length);
  return (
    <section id="learning" aria-labelledby="ln-h" className="flex scroll-mt-20 flex-col gap-3">
      <h2 id="ln-h" className="text-lg font-semibold tracking-tight">Learning</h2>
      <Tabs defaultValue={tab} className="gap-3">
        <TabsList>
          <TabsTrigger value="sessions">Sessions {d.sessions.length ? num(d.sessions.length) : ''}</TabsTrigger>
          <TabsTrigger value="courses">Courses {d.courses.length ? num(d.courses.length) : ''}</TabsTrigger>
          <TabsTrigger value="library">Library {d.items.length ? num(d.items.length) : ''}</TabsTrigger>
        </TabsList>
        <TabsContent value="sessions">
          {!d.sessions.length ? <p className="text-muted-foreground">No sessions scheduled right now.</p> : (
            <ul className="divide-y rounded-lg border">{d.sessions.map(s => {
              const full = s.capacity != null && s.registered >= s.capacity;
              return (
                <li key={s.id} className="flex flex-wrap items-start gap-3 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{s.title}</p>
                    <p className="text-muted-foreground">{dateTime(s.starts_at)} IST, {duration(s.duration_min)}, {MODE[s.mode]}{s.host ? `, ${s.host}` : ''}</p>
                    {s.mine && s.venue && !s.cancelled && <p>{/^https:/.test(s.venue) ? <a className="text-primary underline-offset-4 hover:underline" href={s.venue} target="_blank" rel="noopener noreferrer">Join the session</a> : s.venue}</p>}
                    {s.description && <p className="line-clamp-2 text-muted-foreground">{s.description}</p>}
                  </div>
                  {s.cancelled ? <Badge variant="outline" className="font-normal text-muted-foreground">Cancelled</Badge>
                    : s.mine ? (s.attended != null ? <Badge variant="outline" className="font-normal">{s.attended ? 'Attended' : 'Missed'}</Badge>
                      : s.phase === 'upcoming' ? <div className="flex items-center gap-2"><Badge variant="secondary" className="font-normal">Registered</Badge><Button size="sm" variant="ghost" onClick={() => unreg(s)}>Cancel</Button></div>
                        : <Badge variant="secondary" className="font-normal">{PHASE[s.phase]}</Badge>)
                      : full ? <Badge variant="outline" className="font-normal">Full</Badge>
                        : <Button size="sm" variant="outline" onClick={() => reg(s)}>Register</Button>}
                </li>
              );
            })}</ul>
          )}
        </TabsContent>
        <TabsContent value="courses">
          {!d.courses.length ? <p className="text-muted-foreground">No courses yet.</p> : (
            <ul className="divide-y rounded-lg border">{d.courses.map(c => {
              const pct = c.lessons ? Math.round(Math.min(c.done, c.lessons) / c.lessons * 100) : 0;
              return (
                <li key={c.id}><button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-start hover:bg-muted/50" onClick={() => setCourse(c.id)}>
                  <div className="min-w-0 flex-1"><p className="font-medium">{c.title}</p><p className="text-muted-foreground">{plural(c.lessons, 'lesson')}{c.done ? `, ${num(Math.min(c.done, c.lessons))} done` : ''}</p></div>
                  <div className="flex w-32 items-center gap-2"><Progress value={pct} className="h-1.5" aria-label={`${c.title}: ${pct}% complete`} /><span className="w-9 text-end tabular-nums text-muted-foreground">{pct}%</span></div>
                </button></li>
              );
            })}</ul>
          )}
        </TabsContent>
        <TabsContent value="library" className="flex flex-col gap-3">
          {!groups.length ? <p className="text-muted-foreground">Nothing in the library yet.</p> : groups.map(g => (
            <div key={g.name} className="flex flex-col gap-1">
              {groups.length > 1 && <h3 className="font-medium text-muted-foreground">{g.name}</h3>}
              <ul className="divide-y rounded-lg border">{g.items.map(i => (
                <li key={i.id} className="px-3 py-2">
                  <a className="inline-flex items-center gap-1.5 font-medium underline-offset-4 hover:underline" href={i.kind === 'link' ? i.url : fileHref(i.file_id!)} {...(i.kind === 'link' ? external(i.url) : {})}>
                    {i.kind === 'link' ? <Link2 className="size-4" /> : <FileText className="size-4" />}{i.title}{i.kind === 'link' && /^https:/.test(i.url) && <ExternalLink className="size-3 text-muted-foreground" />}</a>
                  {(i.description || i.file_size) && <p className="text-muted-foreground">{[i.description, i.file_size ? fileSize(i.file_size) : ''].filter(Boolean).join(', ')}</p>}
                </li>
              ))}</ul>
            </div>
          ))}
        </TabsContent>
      </Tabs>
      {course && <CourseViewer id={course} onClose={() => { setCourse(null); load(); }} />}
    </section>
  );
}

type Viewer = { course: { id: string; title: string; description: string }; lessons: { id: string; title: string; body: string; url: string; file_id: string | null; file_name: string | null; file_size: number | null; minutes: number | null }[]; done: string[] };

function CourseViewer({ id, onClose }: { id: string; onClose: () => void }) {
  const [d, setD] = useState<Viewer | null>(null);
  useEffect(() => { api<Viewer>(`/api/portal/learning/courses/${id}`).then(setD).catch(e => { fail(e); onClose(); }); }, [id]);
  const toggle = (lid: string, done: boolean) => {
    if (!d) return;
    setD({ ...d, done: done ? [...d.done, lid] : d.done.filter(x => x !== lid) });
    post(`/api/portal/learning/lessons/${lid}/done`, { done }).catch(e => { fail(e); api<Viewer>(`/api/portal/learning/courses/${id}`).then(setD); });
  };
  const doneCount = d ? d.lessons.filter(l => d.done.includes(l.id)).length : 0;
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={d?.course.title ?? 'Course'} className="sm:max-w-2xl"
      description={d ? `${num(doneCount)} of ${plural(d.lessons.length, 'lesson')} done${doneCount === d.lessons.length && d.lessons.length ? '. Course complete.' : ''}` : undefined}
      footer={<Button variant="outline" onClick={onClose}>Close</Button>}>
      {!d ? <Skeleton className="h-40 w-full" /> : (
        <div className="flex flex-col gap-3">
          {d.course.description && <p className="whitespace-pre-line text-muted-foreground">{d.course.description}</p>}
          <ol className="flex flex-col gap-2">{d.lessons.map((l, i) => {
            const done = d.done.includes(l.id);
            return (
              <li key={l.id} className="rounded-lg border px-3 py-2">
                <div className="flex items-start gap-2">
                  <Checkbox id={`ls-${l.id}`} className="mt-0.5" checked={done} onCheckedChange={c => toggle(l.id, !!c)} />
                  <label htmlFor={`ls-${l.id}`} className="min-w-0 flex-1 font-medium">{i + 1}. {l.title}{l.minutes ? <span className="font-normal text-muted-foreground">, {duration(l.minutes)}</span> : null}</label>
                </div>
                {(l.body || l.url || l.file_id) && <div className="mt-1 flex flex-col gap-1 ps-6">
                  {l.body && <p className="whitespace-pre-line">{l.body}</p>}
                  <div className="flex flex-wrap gap-x-4">
                    {l.url && <a className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline" href={l.url} {...external(l.url)}><Link2 className="size-4 text-foreground" /> Open the link</a>}
                    {l.file_id && <a className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline" href={fileHref(l.file_id)}><FileText className="size-4 text-foreground" /> {l.file_name ?? 'File'}{l.file_size ? `, ${fileSize(l.file_size)}` : ''}</a>}
                  </div>
                </div>}
              </li>
            );
          })}</ol>
        </div>
      )}
    </ResponsiveDialog>
  );
}
