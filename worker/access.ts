import { Env, HttpError } from './util';

// Three roles. Stored values are owner / admin / applicant; the interface calls them Superadmin / Admin / User.
export type Role = 'owner' | 'admin' | 'applicant';
export type Level = 'none' | 'view' | 'edit' | 'manage';
export interface User { id: string; email: string; name: string; role: Role; csrf: string; sid?: string }

const RANK: Record<Level, number> = { none: 0, view: 1, edit: 2, manage: 3 };
export const isAdmin = (u: User) => u.role === 'owner' || u.role === 'admin';
export const isStaff = (u: User) => u.role !== 'applicant';

/** Admins and the superadmin manage every space; users (front-facing) see none. */
export function levelFor(u: User, _space?: unknown, _member?: string | null): Level {
  return isAdmin(u) ? 'manage' : 'none';
}

export async function spaceLevel(env: Env, u: User, spaceId: string) {
  const row = await env.DB.prepare(
    'SELECT s.*, m.level AS member_level FROM spaces s LEFT JOIN space_members m ON m.space_id = s.id AND m.user_id = ? WHERE s.id = ?'
  ).bind(u.id, spaceId).first<any>();
  if (!row) throw new HttpError(404, 'Space not found');
  return { space: row, level: levelFor(u, row, row.member_level) };
}

/** Throws unless the user has at least `need` on the space; returns the space row. */
export async function requireSpace(env: Env, u: User, spaceId: string, need: Level) {
  const { space, level } = await spaceLevel(env, u, spaceId);
  if (RANK[level] < RANK[need]) throw new HttpError(level === 'none' ? 404 : 403, level === 'none' ? 'Space not found' : 'You do not have permission for this');
  return { space, level };
}

/** Ids of every space the user can at least view. */
export async function visibleSpaceIds(env: Env, u: User): Promise<string[]> {
  const { results } = await env.DB.prepare(
    'SELECT s.id, s.default_level, m.level AS member_level FROM spaces s LEFT JOIN space_members m ON m.space_id = s.id AND m.user_id = ? WHERE s.archived = 0'
  ).bind(u.id).all<any>();
  return results.filter(r => levelFor(u, r, r.member_level) !== 'none').map(r => r.id);
}

export function requireStaff(u: User) { if (!isStaff(u)) throw new HttpError(403, 'Staff only'); }
export function requireAdmin(u: User) { if (!isAdmin(u)) throw new HttpError(403, 'Admins only'); }
export function requireOwner(u: User) { if (u.role !== 'owner') throw new HttpError(403, 'Only the superadmin can do this'); }
