import { createContext, useContext } from 'react';
import { toast } from 'sonner';

export type Prefs = { mute?: string[]; quick?: string[]; theme?: 'light' | 'dark' | 'system'; onboarding_hidden?: boolean; zone_checked?: number; feedback_at?: number; list_view?: 'table' | 'cards' | 'grid'; presets?: Record<string, { name: string; columns: string[] }[]> };
export type Me = { id: string; name: string; email: string; role: 'owner' | 'admin' | 'applicant'; time_zone?: string; prefs?: Prefs; totp_on?: boolean };
export type Space = {
  id: string; key: string; program_id: string | null; role: string; name: string; kind: 'tracker' | 'directory' | 'crm' | 'program';
  section: string; icon: string; color: string; description: string; settings: any; level: 'view' | 'edit' | 'manage'; total?: number; finished?: number; created_at: number;
};
export type Stage = { id: string; name: string; color: string; kind: 'open' | 'active' | 'done' | 'closed'; public_label: string; position: number; count?: number; settings?: StageSettings };
export type RoundMail = { on: boolean; subject: string; html: string; design?: unknown };
export type StageSettings = {
  add?: boolean; autoPromote?: boolean; autoMove?: boolean; multiApply?: boolean; reapplyDays?: number; opens?: string; closes?: string; noEnd?: boolean;
  mails?: Partial<Record<'promotion' | 'rejection' | 'withdraw' | 'edit_access' | 'submission' | 'onboarding', RoundMail>>;
};
export type Field = { id: string; key: string; label: string; type: string; options: any; on_card: number; required: number; public: number; position: number };
export type Item = {
  id: string; space_id: string; seq: number; title: string; stage_id: string | null; data: Record<string, any>; position: number; owner_id: string | null;
  due_date: string | null; archived: number; created_at: number; updated_at: number; applicant_id?: string | null; score?: { avg: number; n: number };
  status?: 'active' | 'rejected' | 'withdrawn' | 'onboarded' | 'graduated' | 'dropped' | 'closed'; tags?: string[]; edit_until?: number | null;
  milestones?: { done: number; total: number }; scope_frozen?: number; source_item_id?: string | null;
};
export type Program = { id: string; name: string; short: string; description: string; lead_id: string | null };
export type User = { id: string; name: string; email: string; role: string };
export type Refs = Record<string, { title: string; space_id?: string; type?: 'organization' | 'person' }>;
export type Boot = { settings?: { event_categories: string[]; notice_categories: string[]; currency: string; timezone: string; working_days: number[] }; programs: Program[]; spaces: Space[]; users: User[]; templates: any[]; fieldTypes: string[] };

type AppCtx = { me: Me; boot: Boot; reload: () => Promise<void>; mail: boolean; refreshMe: () => Promise<void> };
export const AppContext = createContext<AppCtx>(null as any);
export const useApp = () => useContext(AppContext);
export const isAdmin = (me: Me) => me.role === 'owner' || me.role === 'admin';

/** Toasts (Sonner): short past tense on success; errors say what to do. 401s are handled by the shell, not toasted. */
export const ok = (text: string, undo?: () => void) => toast.success(text, undo ? { action: { label: 'Undo', onClick: undo } } : undefined);
export const fail = (e: unknown) => {
  const err = e as { status?: number; message?: string };
  if (err?.status === 401) return;
  toast.error(err?.message || 'Something went wrong. Try again.');
};

/** Where a record opens. Directory records have profile pages; others open in their tracker's sheet. */
export function recordPath(r: { id: string; type?: string; space_id?: string }, spaces: Space[]) {
  if (r.type === 'organization') return `/organizations/${r.id}`;
  if (r.type === 'person') return `/people/${r.id}`;
  const s = spaces.find(x => x.id === r.space_id);
  if (!s) return '/';
  return `${spaceHome(s)}${spaceHome(s).includes('?') ? '&' : '?'}item=${r.id}`;
}
/** The page a space lives on. */
export function spaceHome(s: Pick<Space, 'id' | 'role' | 'program_id'>) {
  const dir: Record<string, string> = { mailing: '/mail', grants: '/grants', usecases: '/usecases' };
  if (s.role === 'campaign') return `/campaigns/${s.id}`;
  if (dir[s.role]) return dir[s.role];
  if (s.program_id) return `/programs/${s.program_id}?tab=${s.id}`;
  return `/s/${s.id}`;
}
export const ROLE_TAB: Record<string, string> = { engagements: 'Engagements', deliverables: 'Deliverables', partnerships: 'Partnerships', tasks: 'Team tasks' };
