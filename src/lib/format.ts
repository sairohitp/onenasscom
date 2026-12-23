// Content rules (docs/DESIGN.md 9): Indian grouping, the rupee sign, "19 Dec 2026", 24-hour times.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const num = (n: number | null | undefined) => (n ?? 0).toLocaleString('en-IN');
export const plural = (n: number, one: string, many = one + 's') => `${num(n)} ${n === 1 ? one : many}`;
export const money = (paise: number) => paise ? `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : 'Free';
/** An amount of money that may be zero (sales, refunds): ₹0 rather than Free. */
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const isoDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const toDate = (iso: string) => new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);

/** "19 Dec 2026"; the year is dropped for this year when `short`. */
export function date(v: string | number | null | undefined, short = false) {
  if (v == null || v === '') return '';
  const d = typeof v === 'number' ? new Date(v) : toDate(v);
  if (isNaN(d.getTime())) return String(v);
  const y = short && d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${y}`;
}
export const time = (v: string | number) => { const d = typeof v === 'number' ? new Date(v) : toDate(v); return d.toTimeString().slice(0, 5); };
export const dateTime = (v: string | number | null | undefined) => v == null || v === '' ? '' : typeof v === 'string' && v.length <= 10 ? date(v) : `${date(v)}, ${time(v)}`;
export const eventWhen = (s: string | null) => s ? dateTime(s) : 'Date to be announced';

/** "3 min ago", "Yesterday", then the date. */
export function ago(ms: number) {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 172800) return 'Yesterday';
  return date(ms, true);
}
export const isOverdue = (iso: string | null | undefined) => !!iso && iso < isoDay();
export const initials = (name = '') => name.split(/[\s._@-]+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('') || '?';
export const fileSize = (n: number) => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
export const AUDIENCE: Record<string, string> = { all: 'Everyone', staff: 'Staff only', users: 'Users only (portal)' };
export const host = (u: string) => String(u).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
export const ROLE_LABEL: Record<string, string> = { owner: 'Superadmin', admin: 'Admin', applicant: 'User' };
export const PARTNER_STATUS: Record<string, string> = { current: 'Current partner', past: 'Past partner', prospective: 'Prospective', dropped: 'Dropped', on_hold: 'On hold' };
export const RELATION: Record<string, string> = { subsidiary: 'Subsidiary', gcc: 'GCC', indian_entity: 'Indian entity', division: 'Division', affiliate: 'Affiliate' };
