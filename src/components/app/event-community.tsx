import { useEffect, useRef, useState } from 'react';
import { Copy, LogOut, Mail, Send, Share2, Trash2, UserRound } from 'lucide-react';
import { api, del, post, put } from '@/lib/api';
import { fail, ok, type Me } from '@/lib/app';
import { ago, dateTime } from '@/lib/format';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ResponsiveDialog } from './responsive-dialog';
import { useConfirm } from './states';

const initials = (n: string) => n.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();

/** Share links for the event page: copy, LinkedIn, X, Facebook, WhatsApp and email. Plain links, no tracking scripts. */
export function ShareMenu({ title, url }: { title: string; url: string }) {
  const u = encodeURIComponent(url), t = encodeURIComponent(title);
  const links: [string, string][] = [
    ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${u}`],
    ['X', `https://x.com/intent/post?url=${u}&text=${t}`],
    ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${u}`],
    ['WhatsApp', `https://wa.me/?text=${t}%20${u}`],
  ];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="outline" size="sm"><Share2 /> Share</Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => navigator.clipboard.writeText(url).then(() => ok('Link copied'), () => fail(new Error('Copy the link from the address bar')))}><Copy /> Copy link</DropdownMenuItem>
        <DropdownMenuSeparator />
        {links.map(([l, href]) => <DropdownMenuItem key={l} asChild><a href={href} target="_blank" rel="noopener noreferrer">{l}</a></DropdownMenuItem>)}
        <DropdownMenuItem asChild><a href={`mailto:?subject=${t}&body=${u}`}><Mail /> Email</a></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** For visitors who are not signed in: what an account adds on this event. */
export function JoinPrompt({ eventId, community }: { eventId: string; community: boolean }) {
  return (
    <Card>
      <CardHeader><CardTitle>Have an account?</CardTitle>
        <CardDescription>Sign in to keep your tickets in one place, reserve session places{community ? ', see who else is going and join the attendee chat' : ''}. New here? Signing in with your email creates your account.</CardDescription></CardHeader>
      <CardFooter><Button variant="outline" asChild><a href={`/login?next=${encodeURIComponent(`/e/${eventId}`)}`}>Sign in or create an account</a></Button></CardFooter>
    </Card>
  );
}

type Profile = { visible: number; schedule_visible: number; headline: string; company: string; about: string; linkedin: string };
type ProfileData = { profile: Profile; name: string; attending: boolean; directory_on: boolean; chat_on: boolean };

/** For a signed-in attendee: their profile for this event, and leaving the event. */
export function useParticipant(eventId: string, me: Me | null, version = 0) {
  const [d, setD] = useState<ProfileData | null>(null);
  const load = () => me ? api<ProfileData>(`/api/portal/events/${eventId}/profile`).then(setD).catch(() => setD(null)) : Promise.resolve(setD(null));
  useEffect(() => { load(); }, [eventId, me?.id, version]);
  return [d, load] as const;
}

export function ParticipantActions({ eventId, data, onChanged }: { eventId: string; data: ProfileData; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const leave = async () => {
    if (!await confirm({ title: 'Leave this event?', description: 'Your free tickets are cancelled and your session places go to the next person waiting. Paid tickets are cancelled from your order, so a refund can be handled.', action: 'Leave event', destructive: true })) return;
    post(`/api/portal/events/${eventId}/leave`).then(() => { ok('You have left the event'); onChanged(); }).catch(fail);
  };
  if (!data.attending) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {data.directory_on && <Button variant="outline" size="sm" onClick={() => setEditing(true)}><UserRound /> My event profile</Button>}
      <Button variant="ghost" size="sm" onClick={leave}><LogOut /> Leave event</Button>
      {editing && <ProfileDialog eventId={eventId} data={data} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); onChanged(); }} />}
      {confirmDialog}
    </div>
  );
}

function ProfileDialog({ eventId, data, onClose, onSaved }: { eventId: string; data: ProfileData; onClose: () => void; onSaved: () => void }) {
  const [p, setP] = useState<Profile>(data.profile);
  const set = (x: Partial<Profile>) => setP(v => ({ ...v, ...x }));
  const save = () => put(`/api/portal/events/${eventId}/profile`, p).then(() => { ok('Profile saved'); onSaved(); }).catch(fail);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="My event profile" description={`Other attendees see your name, ${data.name}, and what you add here. Your email is never shown.`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
      <FieldGroup>
        <Field orientation="horizontal"><Switch id="pv" checked={!!p.visible} onCheckedChange={c => set({ visible: c ? 1 : 0, ...(c ? {} : { schedule_visible: 0 }) })} />
          <FieldContent><FieldLabel htmlFor="pv">Show me in the attendee list</FieldLabel><FieldDescription>Off by default. Switch it off at any time to hide your profile.</FieldDescription></FieldContent></Field>
        <Field orientation="horizontal"><Switch id="ps" disabled={!p.visible} checked={!!p.schedule_visible} onCheckedChange={c => set({ schedule_visible: c ? 1 : 0 })} />
          <FieldContent><FieldLabel htmlFor="ps">Show the sessions I am going to</FieldLabel><FieldDescription>So people can meet you there.</FieldDescription></FieldContent></Field>
        <Field><FieldLabel htmlFor="ph">Headline</FieldLabel><Input id="ph" maxLength={120} value={p.headline} onChange={x => set({ headline: x.target.value })} placeholder="Product lead, fintech" /></Field>
        <Field><FieldLabel htmlFor="pc">Organisation</FieldLabel><Input id="pc" maxLength={160} value={p.company} onChange={x => set({ company: x.target.value })} /></Field>
        <Field><FieldLabel htmlFor="pa">About</FieldLabel><Textarea id="pa" maxLength={1000} rows={3} value={p.about} onChange={x => set({ about: x.target.value })} placeholder="What you would like to talk about" /></Field>
        <Field><FieldLabel htmlFor="pl">LinkedIn</FieldLabel><Input id="pl" type="url" maxLength={300} value={p.linkedin} onChange={x => set({ linkedin: x.target.value })} placeholder="https://www.linkedin.com/in/..." /></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

type Person = { id: string; name: string; headline: string; company: string; about: string; linkedin: string; me: boolean; schedule: { title: string; starts_at: string }[] | null };

/** Attendees who chose to be listed, for other attendees. */
export function AttendeeDirectory({ eventId, me, attending }: { eventId: string; me: Me | null; attending: boolean }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { if (me && attending) api<{ people: Person[] }>(`/api/portal/events/${eventId}/people`).then(r => setPeople(r.people)).catch(x => setError(x.message)); }, [eventId, me?.id, attending]);
  if (!me) return <p className="text-muted-foreground">Sign in and register to see who else is going.</p>;
  if (!attending) return <p className="text-muted-foreground">Register for the event to see who else is going.</p>;
  if (error) return <p className="text-muted-foreground">{error}</p>;
  if (!people) return null;
  const term = q.trim().toLowerCase();
  const shown = people.filter(p => !term || `${p.name} ${p.headline} ${p.company}`.toLowerCase().includes(term));
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2"><h2 className="me-auto text-base font-semibold">Who is going</h2>
        <Input className="w-56" aria-label="Search attendees" placeholder="Search attendees" value={q} onChange={x => setQ(x.target.value)} /></div>
      {!people.length ? <p className="text-muted-foreground">No one has shared a profile yet. Use My event profile to be the first.</p>
        : <ItemGroup className="grid gap-2 sm:grid-cols-2">{shown.map(p => (
          <Item key={p.id} variant="outline" size="sm" className="items-start">
            <ItemMedia><Avatar className="size-10"><AvatarFallback>{initials(p.name)}</AvatarFallback></Avatar></ItemMedia>
            <ItemContent>
              <ItemTitle>{p.linkedin ? <a href={p.linkedin} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">{p.name}</a> : p.name}{p.me && <span className="font-normal text-muted-foreground"> (you)</span>}</ItemTitle>
              <ItemDescription>{[p.headline, p.company].filter(Boolean).join(', ')}</ItemDescription>
              {p.about && <p className="line-clamp-3 text-sm text-muted-foreground">{p.about}</p>}
              {p.schedule && p.schedule.length > 0 && <p className="text-xs text-muted-foreground">Going to: {p.schedule.map(s => `${s.title} (${dateTime(s.starts_at)})`).join('; ')}</p>}
            </ItemContent>
          </Item>
        ))}</ItemGroup>}
    </section>
  );
}

type Msg = { id: number; name: string; body: string; removed: boolean; at: number; mine: boolean };

/** Attendee chat. It checks for new messages every 20 seconds while the tab is visible, and stops when it is hidden. */
export function EventChat({ eventId, me, attending }: { eventId: string; me: Me | null; attending: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [moderator, setModerator] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const last = useRef(0), end = useRef<HTMLDivElement>(null);
  const pull = (all = false) => api<{ messages: Msg[]; moderator: boolean }>(`/api/portal/events/${eventId}/chat?after=${all ? 0 : last.current}`).then(r => {
    setModerator(r.moderator);
    if (all) setMsgs(r.messages); else if (r.messages.length) setMsgs(m => [...m, ...r.messages]);
    if (r.messages.length) last.current = r.messages[r.messages.length - 1]!.id;
  }).catch(x => setError(x.message));
  useEffect(() => {
    if (!me || !attending) return;
    pull(true);
    const tick = setInterval(() => { if (document.visibilityState === 'visible') pull(); }, 20_000);
    return () => clearInterval(tick);
  }, [eventId, me?.id, attending]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [msgs.length]);
  if (!me) return <p className="text-muted-foreground">Sign in and register to join the attendee chat.</p>;
  if (!attending) return <p className="text-muted-foreground">Register for the event to join the attendee chat.</p>;
  if (error) return <p className="text-muted-foreground">{error}</p>;
  const send = (x: React.FormEvent) => { x.preventDefault(); if (!text.trim()) return; post(`/api/portal/events/${eventId}/chat`, { body: text }).then(() => { setText(''); pull(); }).catch(fail); };
  const remove = (id: number) => del(`/api/portal/event-chat/${id}`).then(() => pull(true)).catch(fail);
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">Attendee chat</h2>
      <Card><CardContent className="flex max-h-[28rem] flex-col gap-3 overflow-y-auto" aria-live="polite">
        {!msgs.length && <p className="text-muted-foreground">No messages yet. Say hello.</p>}
        {msgs.map(m => (
          <div key={m.id} className="group flex flex-col gap-0.5">
            <p className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{m.mine ? 'You' : m.name}</span> · {ago(m.at)}</p>
            <div className="flex items-start gap-2">
              <p className={`me-auto whitespace-pre-line ${m.removed ? 'text-muted-foreground italic' : ''}`}>{m.removed ? 'Message removed' : m.body}</p>
              {!m.removed && (m.mine || moderator) && <Button variant="ghost" size="icon" className="size-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100" aria-label="Remove message" onClick={() => remove(m.id)}><Trash2 /></Button>}
            </div>
          </div>
        ))}
        <div ref={end} />
      </CardContent>
      <CardFooter><form onSubmit={send} className="flex w-full gap-2">
        <Input aria-label="Message" maxLength={1000} placeholder="Write a message" value={text} onChange={x => setText(x.target.value)} />
        <Button type="submit" aria-label="Send"><Send /></Button>
      </form></CardFooter></Card>
      <p className="text-xs text-muted-foreground">Messages are seen by registered attendees and the event's team. Be kind; the team can remove messages.</p>
    </section>
  );
}
