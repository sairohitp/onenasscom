import { useApp, type Space } from '@/lib/app';
import { num } from '@/lib/format';
import { linkClick, navigate } from '@/lib/router';
import { Badge } from '@/components/ui/badge';
import { EntityIcon } from '@/components/app/entity-icon';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

/** Campaigns as a short table: name, program, whether applications are open, and how many came in. */
export function CampaignTable({ list, showProgram = true }: { list: Space[]; showProgram?: boolean }) {
  const { boot } = useApp();
  if (!list.length) return <p className="text-sm text-muted-foreground">No campaigns yet.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader><TableRow><TableHead>Campaign</TableHead>{showProgram && <TableHead>Program</TableHead>}<TableHead>Applications</TableHead><TableHead className="text-end">Received</TableHead></TableRow></TableHeader>
        <TableBody>{list.map(s => {
          const p = boot.programs.find(x => x.id === s.program_id);
          return (
            <TableRow key={s.id} className="cursor-pointer" onClick={e => { if (!(e.target as HTMLElement).closest('a')) navigate(`/campaigns/${s.id}`); }}>
              <TableCell className="font-medium"><a className="inline-flex items-center gap-2 hover:underline" href={`/campaigns/${s.id}`} onClick={e => linkClick(e, `/campaigns/${s.id}`)}>{s.settings.icon && <EntityIcon name={s.settings.icon} className="size-3.5" />}{s.name}</a></TableCell>
              {showProgram && <TableCell>{p?.short ?? <span className="text-muted-foreground">None</span>}</TableCell>}
              <TableCell><Badge variant={s.settings.open ? 'secondary' : 'outline'} className="font-normal">{s.settings.open ? 'Open' : 'Closed'}</Badge></TableCell>
              <TableCell className="text-end tabular-nums">{num(s.total ?? 0)}</TableCell>
            </TableRow>
          );
        })}</TableBody>
      </Table>
    </div>
  );
}
