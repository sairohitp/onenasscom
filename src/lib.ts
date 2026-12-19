import { useEffect, useState } from 'preact/hooks';

// ---- routing: plain history API, one listener
const listeners = new Set<() => void>();
export function navigate(to: string, replace = false) {
  if (to === location.pathname + location.search) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  listeners.forEach(l => l());
}
addEventListener('popstate', () => listeners.forEach(l => l()));
export function useLocation() {
  const [, set] = useState(0);
  useEffect(() => { const l = () => set(n => n + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  return { path: location.pathname, query: new URLSearchParams(location.search) };
}
export function setQuery(key: string, value: string | null) {
  const q = new URLSearchParams(location.search);
  value === null ? q.delete(key) : q.set(key, value);
  const s = q.toString();
  navigate(location.pathname + (s ? `?${s}` : ''), true);
}
export function linkClick(e: MouseEvent, to: string) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  navigate(to);
}

// ---- toasts
type Toast = { id: number; text: string; kind: 'ok' | 'error' };
let toasts: Toast[] = [];
const toastListeners = new Set<(t: Toast[]) => void>();
export function toast(text: string, kind: Toast['kind'] = 'ok') {
  const t = { id: Math.random(), text, kind };
  toasts = [...toasts, t];
  toastListeners.forEach(l => l(toasts));
  setTimeout(() => { toasts = toasts.filter(x => x !== t); toastListeners.forEach(l => l(toasts)); }, kind === 'error' ? 6000 : 3000);
}
export function useToasts() {
  const [t, set] = useState(toasts);
  useEffect(() => { toastListeners.add(set); return () => { toastListeners.delete(set); }; }, []);
  return t;
}
export const fail = (e: unknown) => toast((e as Error).message || 'Something went wrong', 'error');

// ---- formatting
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function shortDate(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 864e5);
  if (iso.length === 10 && diff === 0) return 'Today';
  if (iso.length === 10 && diff === 1) return 'Tomorrow';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() !== today.getFullYear() ? ` ${d.getFullYear()}` : ''}`;
}
export const fullDate = (ms: number) => { const d = new Date(ms); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${d.toTimeString().slice(0, 5)}`; };
export const isOverdue = (iso: string | null) => !!iso && iso < new Date().toISOString().slice(0, 10);
export const initials = (name = '') => name.split(/[\s._@-]+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('') || '?';
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function useKey(handler: (e: KeyboardEvent) => void, deps: unknown[] = []) {
  useEffect(() => { addEventListener('keydown', handler); return () => removeEventListener('keydown', handler); }, deps);
}

export type Space = { id: string; key: string; program_id: string | null; role: string; name: string; kind: 'tracker' | 'directory' | 'crm' | 'program'; section: string; icon: string; color: string; description: string; default_level: string; settings: any; level: 'view' | 'edit' | 'manage'; total?: number; finished?: number };
export type Stage = { id: string; name: string; color: string; kind: 'open' | 'active' | 'done' | 'closed'; public_label: string; position: number };
export type Field = { id: string; key: string; label: string; type: string; options: any; on_card: number; required: number; public: number; position: number };
export type Item = { id: string; space_id: string; seq: number; title: string; stage_id: string | null; data: Record<string, any>; position: number; owner_id: string | null; due_date: string | null; archived: number; created_at: number; updated_at: number; applicant_id?: string | null; score?: { avg: number; n: number } };
export type Program = { id: string; name: string; short: string; description: string; lead_id: string | null };
export type Person = { id: string; name: string; email: string; role: string };
export type Me = { id: string; name: string; email: string; role: 'owner' | 'admin' | 'applicant' };
// Stored role values and what the interface calls them.
export const ROLE_LABEL: Record<string, string> = { owner: 'Superadmin', admin: 'Admin', applicant: 'User' };

export const money = (paise: number) => paise ? `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : 'Free';
export const isoDay = (d = new Date()) => d.toISOString().slice(0, 10);
export const dateTime = (s: string | null) => s ? `${shortDate(s.slice(0, 10))}${s.length > 10 ? `, ${s.slice(11, 16)}` : ''}` : 'Date to be announced';
/** Where a record opens: directory records get a full profile page, everything else opens in its tracker. */
export function recordPath(space: { id: string; role?: string } | undefined, itemId: string, spaceId?: string) {
  if (space?.role === 'startups') return `/startups/${itemId}`;
  if (space?.role === 'corporates') return `/corporates/${itemId}`;
  return `/s/${space?.id ?? spaceId}?item=${itemId}`;
}
/** The page a space lives on, for back and close buttons. */
export function homeOf(s: { id: string; role?: string; program_id?: string | null }) {
  const dir: Record<string, string> = { startups: '/startups', corporates: '/corporates', mailing: '/mail', grants: '/grants', usecases: '/usecases' };
  if (s.role === 'campaign') return `/campaigns/${s.id}`;
  if (s.role && dir[s.role]) return dir[s.role];
  if (s.program_id) return `/programs/${s.program_id}?tab=${s.id}`;
  return `/s/${s.id}`;
}
