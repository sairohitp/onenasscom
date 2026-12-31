
export interface Env {
  DB: D1Database;
  ROOMS: DurableObjectNamespace;
  EMAIL?: SendEmail;
  FILES?: R2Bucket;         // documents, attachments, banners; features that need it say so when it is missing
  AUTH_LIMIT?: RateLimit;
  API_LIMIT?: RateLimit;
  API_KEY_LIMIT?: RateLimit;
  APP_NAME: string;
  APP_ORIGIN: string;
  MAIL_FROM: string;
  OUTBOUND_MAIL?: string; // "on" lets event and ticket email leave; anything else keeps it off (sign-in codes are separate)
  MS_TENANT_ID: string;      // the staff Microsoft 365 tenant id
  OWNER_EMAILS?: string;    // secret: comma-separated superadmin emails; they become Superadmin on first sign-in
  MAIL_PROVIDER: string;     // none | graph
  MAIL_SENDER?: string;      // the Microsoft 365 mailbox announcements are sent from; defaults to the person sending
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  MS_CLIENT_ID?: string;
  MS_CLIENT_SECRET?: string;
  SESSION_SECRET?: string;
  DEV_LOGIN?: string;        // local development only, see auth.ts
  RAZORPAY_KEY_ID?: string;      // secret: paid event tickets; without it paid tickets show "payments not set up"
  RAZORPAY_KEY_SECRET?: string;  // secret
  ANTHROPIC_API_KEY?: string;    // secret: optional; with it the assistant words answers with Claude, without it the records engine answers alone
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const now = () => Date.now();
/** The calendar day in India, where the team works (YYYY-MM-DD): for now, or for a moment. */
export const istDay = (t = Date.now()) => new Date(t + 330 * 60_000).toISOString().slice(0, 10);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A day as people read it: 5 Jan 2027. */
export const dayLabel = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

/**
 * Compare-and-set inside a batch: put first, and the whole batch (one transaction) aborts unless the row still carries the
 * version that was read. Nothing is written from a stale copy, and no second round trip is needed.
 */
export const unchanged = (db: D1Database, table: 'items' | 'organizations' | 'people', id: string, version: number) =>
  db.prepare(`SELECT json_extract('{}', '$conflict') WHERE NOT EXISTS (SELECT 1 FROM ${table} WHERE id = ? AND updated_at = ?)`).bind(id, version);
export const isConflict = (e: unknown) => String((e as any)?.message).includes("'$conflict'");
export const uid = () => crypto.randomUUID();
/** Ticket issue types (help tickets, grievances and the support form). */
export const ISSUE_TYPES = ['account', 'application', 'program', 'events', 'funding', 'payments', 'technical', 'other'];

export function json(data: unknown, status = 200, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

const MAX_BODY = 2 * 1024 * 1024;
export async function body<T = any>(req: Request): Promise<T> {
  if (!(req.headers.get('content-type') || '').includes('application/json')) throw new HttpError(415, 'Expected JSON');
  const text = await req.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'Request too large');
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'Invalid JSON'); }
}

export function randomToken(bytes = 32) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function hmac(secret: string, text: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export const list = (s: string | undefined) => (s || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
export const EMAIL_RE = /^[^\s@<>"',;]{1,64}@[^\s@<>"',;]{1,255}\.[a-z]{2,}$/i;
export const clientIp = (req: Request) => req.headers.get('cf-connecting-ip') || '';

export async function audit(env: Env, req: Request | null, userId: string | null, action: string, target = '', detail: unknown = '') {
  await env.DB.prepare('INSERT INTO audit (at,user_id,action,target,detail,ip) VALUES (?,?,?,?,?,?)')
    .bind(now(), userId, action, target, typeof detail === 'string' ? detail : JSON.stringify(detail), req ? clientIp(req) : null).run();
}
