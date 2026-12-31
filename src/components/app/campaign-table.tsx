import { useMemo, type ReactNode } from 'react';
import { useApp, type Space } from '@/lib/app';
import { Badge } from '@/components/ui/badge';
import { EntityIcon } from '@/components/app/entity-icon';
import { RowsTable, type Col } from '@/components/app/rows-table';

/** Campaigns: name, program, whether applications are open, and how many came in. */
export function CampaignTable({ list, showProgram = true, actions, scope }: { list: Space[]; showProgram?: boolean; actions?: ReactNode; scope?: string }) {
  const { boot } = useApp();
  const cols = useMemo<Col<Space>[]>(() => [
    { id: 'name', label: 'Campaign', value: s => s.name, size: 360, cell: s => s.settings.icon ? <span className="inline-flex items-center gap-2"><EntityIcon name={s.settings.icon} className="size-3.5 shrink-0" />{s.name}</span> : s.name },
    ...(showProgram ? [{ id: 'program', label: 'Program', kind: 'choice', value: (s: Space) => s.program_id, names: Object.fromEntries(boot.programs.map(p => [p.id, p.short || p.name])), size: 180 } as Col<Space>] : []),
    { id: 'status', label: 'Applications', kind: 'choice', value: s => s.settings.open ? 'open' : 'closed', names: { open: 'Open', closed: 'Closed' }, size: 130, priority: true,
      cell: s => <Badge variant={s.settings.open ? 'secondary' : 'outline'} className="font-normal">{s.settings.open ? 'Open' : 'Closed'}</Badge> },
    { id: 'received', label: 'Received', kind: 'number', value: s => s.total ?? 0 },
    { id: 'created', label: 'Created', kind: 'moment', value: s => s.created_at },
  ], [boot, showProgram]);
  return <RowsTable id={showProgram ? 'campaigns' : 'program-campaigns'} rows={list} cols={cols} noun={['campaign', 'campaigns']} scope={scope} sort="-created" href={s => `/campaigns/${s.id}`} actions={actions} saved={showProgram}
    empty={{ title: 'No campaigns yet', action: actions }} />;
}
