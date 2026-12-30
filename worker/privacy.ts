// Event privacy (Sched S:16.4): four levels decide who can read an event and who can build a schedule.
//   public         open sign-up: anyone reads, anyone signed in builds a schedule and registers
//   public_invite  invite-only login: anyone reads, only invited people build a schedule or register
//   private        private, invite-only: only invited people (signed in) read
//   password       private, password: one shared password opens the event
import { str } from './router';
import { body, hmac, HttpError, json, safeEqual, type Env } from './util';
import { loadEvent, logActivity } from './events';

export const VISIBILITY = ['public', 'public_invite', 'private', 'password'] as const;
/** The event's level; rows from before the privacy column read 'private' as the invite-only login level. */
export const levelOf = (e: any): string => (VISIBILITY as readonly string[]).includes(e.privacy) ? e.privacy : e.visibility === 'private' ? 'public_invite' : 'public';
export type Gate = { read: boolean; build: boolean; need: '' | 'signin' | 'invite' | 'password' };

type Who = { id: string; email: string; role: string } | null;
const cookieName = (id: string) => `__Host-ev${id.replace(/-/g, '')}`;
export const passwordHash = (env: Env, id: string, pw: string) => hmac(env.SESSION_SECRET || 'dev', `evpw:${id}:${pw}`);
// The cookie proves the visitor gave the current password; changing the password voids every cookie at once.
const unlockToken = (env: Env, id: string, hash: string) => hmac(env.SESSION_SECRET || 'dev', `evunlock:${id}:${hash}`);

async function unlocked(env: Env, e: any, req: Request | null) {
  if (!req || !e.view_password) return false;
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${cookieName(e.id)}=([0-9a-f]{64})`));
  return !!m && safeEqual(m[1], await unlockToken(env, e.id, e.view_password));
}

/** What this visitor may do with this event. Staff and the event's team pass every level. */
export async function eventGate(env: Env, e: any, who: Who, req: Request | null): Promise<Gate> {
  const level = levelOf(e);
  if (level === 'public' || (who && who.role !== 'applicant')) return { read: true, build: true, need: '' };
  const [invite, ticket] = who ? await Promise.all([
    env.DB.prepare("SELECT 1 FROM event_invites WHERE event_id = ? AND email = ? AND status = 'invited'").bind(e.id, who.email.toLowerCase()).first(),
    env.DB.prepare("SELECT 1 FROM registrations WHERE event_id = ? AND (user_id = ? OR email = ?) AND status IN ('confirmed','checked_in')").bind(e.id, who.id, who.email).first(),
  ]) : [null, null];
  const admitted = !!invite || !!ticket;
  if (level === 'public_invite') return { read: true, build: admitted, need: admitted ? '' : who ? 'invite' : 'signin' };
  if (level === 'private') return { read: admitted, build: admitted, need: admitted ? '' : who ? 'invite' : 'signin' };
  const open = admitted || await unlocked(env, e, req);
  return { read: open, build: open && !!who, need: !open ? 'password' : who ? '' : 'signin' };
}

/** Throws unless the visitor may read the event (schedule, calendar feed, speaker photos). */
export async function requireRead(env: Env, e: any, who: Who, req: Request | null) {
  const g = await eventGate(env, e, who, req);
  if (!g.read) throw new HttpError(403, g.need === 'password' ? 'Enter the event password to see this event.' : g.need === 'signin' ? 'Sign in to see this event.' : 'This event is by invitation.');
  return g;
}

/** Throws unless the visitor may build a schedule or register. */
export async function requireBuild(env: Env, e: any, who: Who, req: Request | null) {
  const g = await eventGate(env, e, who, req);
  if (!g.build) throw new HttpError(403, g.need === 'password' ? 'Enter the event password first.' : g.need === 'signin' ? 'Sign in first.' : 'This event is by invitation. Ask the organisers for access.');
  return g;
}

/** The password wall: a correct password sets a cookie for this event only, for 30 days. Served before sign-in. */
export async function unlockEvent(env: Env, req: Request, id: string) {
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  if (env.AUTH_LIMIT && !(await env.AUTH_LIMIT.limit({ key: `evpw:${ip}` })).success) throw new HttpError(429, 'Too many tries. Wait a minute and try again.');
  const e = await loadEvent(env, id);
  if (e.status === 'draft' || levelOf(e) !== 'password' || !e.view_password) throw new HttpError(404, 'Event not found');
  const pw = str((await body(req)).password, 200);
  if (!pw || !safeEqual(await passwordHash(env, id, pw), e.view_password)) throw new HttpError(403, 'That password is not right.');
  await logActivity(env, id, null, 'Password accepted', '');
  return json({ ok: true }, 200, { 'set-cookie': `${cookieName(id)}=${await unlockToken(env, id, e.view_password)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${30 * 86400}` });
}

