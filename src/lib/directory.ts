import { useEffect, useState } from 'react';
import { api } from './api';

export type Team = { id: string; name: string; description?: string; members?: number; organizations?: number; contacts?: number };
export type Staff = { id: string; full_name: string; team_id: string | null; team_name?: string; email?: string };

// Small reference lists, fetched once per visit and shared by every picker and filter.
let teams: Promise<Team[]> | null = null, staff: Promise<Staff[]> | null = null;
export const loadTeams = (fresh = false) => (teams = !teams || fresh ? api('/api/teams').then(r => r.rows as Team[]).catch(e => { teams = null; throw e; }) : teams);
export const loadStaff = (fresh = false) => (staff = !staff || fresh ? api('/api/people?staff=1&limit=200').then(r => r.rows as Staff[]).catch(e => { staff = null; throw e; }) : staff);

export function useTeams() {
  const [v, set] = useState<Team[]>([]);
  useEffect(() => { loadTeams().then(set).catch(() => {}); }, []);
  return v;
}
export function useStaff() {
  const [v, set] = useState<Staff[]>([]);
  useEffect(() => { loadStaff().then(set).catch(() => {}); }, []);
  return v;
}
