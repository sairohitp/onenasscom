import { useMemo, type ReactNode } from 'react';
import { ok, useApp } from '@/lib/app';
import { FORM_STATUS, FORM_TYPE } from '@/lib/format';
import { navigate } from '@/lib/router';
import { Badge } from '@/components/ui/badge';
import { Count } from '@/components/app/data-table';
import { RowsTable, type Cols } from '@/components/app/rows-table';

export type FormRow = { id: string; title: string; type: string; status: string; program_id: string | null; space_id: string | null; responses: number; updated_at: number };

/** Forms, on the Forms page and inside a campaign, where the program and campaign columns say nothing new. */
export function FormTable({ id, scope, rows, within, error, reload, saved, actions, empty }: {
  id: string; scope?: string; rows: FormRow[] | null; within?: boolean; error?: string | null; reload?: () => void; saved?: boolean; actions?: ReactNode; empty: { title: string; action?: ReactNode };
}) {
  const { boot } = useApp();
  const cols = useMemo<Cols<FormRow>>(() => [
    { id: 'title', label: 'Form', value: f => f.title, size: 340 },
    { id: 'type', label: 'Type', kind: 'choice', value: f => f.type, names: FORM_TYPE, size: 120, priority: true },
    !within && { id: 'program', label: 'Program', kind: 'choice', value: f => f.program_id, names: Object.fromEntries(boot.programs.map(p => [p.id, p.short || p.name])), size: 140 },
    !within && { id: 'campaign', label: 'Campaign', kind: 'choice', value: f => f.space_id, names: Object.fromEntries(boot.spaces.map(s => [s.id, s.name])), size: 260 },
    { id: 'status', label: 'Status', kind: 'choice', value: f => f.status, names: FORM_STATUS, cell: f => <Badge variant={f.status === 'open' ? 'secondary' : 'outline'} className="font-normal">{FORM_STATUS[f.status] ?? f.status}</Badge>, size: 100, priority: true },
    { id: 'responses', label: 'Responses', kind: 'number', value: f => f.responses, cell: f => <Count n={f.responses} to={`/forms/${f.id}?tab=responses`} /> },
    { id: 'updated', label: 'Changed', kind: 'moment', value: f => f.updated_at },
  ], [boot.programs, boot.spaces, within]);
  return <RowsTable<FormRow> id={id} scope={scope} rows={rows} cols={cols} noun={['form', 'forms']} error={error} reload={reload} sort="-updated" href={f => `/forms/${f.id}`} saved={saved} actions={actions} empty={empty}
    rowActions={f => [{ label: 'Open', run: () => navigate(`/forms/${f.id}`) }, { label: 'View responses', run: () => navigate(`/forms/${f.id}?tab=responses`) },
      f.status === 'open' && { label: 'Copy link', run: () => { navigator.clipboard.writeText(`${location.origin}/f/${f.id}`).then(() => ok('Link copied')); } }]} />;
}
