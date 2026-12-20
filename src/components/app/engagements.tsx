import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { date, num } from '@/lib/format';
import { linkClick } from '@/lib/router';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ResponsiveDialog } from './responsive-dialog';
import { BlockSkeleton, LoadError } from './states';

type Row = { id: string; name: string; records: number; last_at: number; is_startup?: number; is_corporate?: number };

/** The list behind an engagement count: which startups (or corporates) this person or organisation has worked with. */
export function EngagementsDialog({ kind, id, name, onClose }: { kind: 'person' | 'organization'; id: string; name: string; onClose: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => { setErr(null); api(`/api/${kind === 'person' ? 'people' : 'organizations'}/${id}/engagements`).then(r => setRows(r.rows)).catch(e => setErr(e.message)); };
  useEffect(load, [kind, id]);
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`Engagements of ${name}`}
      description={rows ? `${num(rows.length)} ${kind === 'person' ? 'startups' : 'organizations'} share a record (connect, application or deliverable) with ${name}.` : undefined}>
      {err ? <LoadError message={err} retry={load} /> : !rows ? <BlockSkeleton /> : (
        <ScrollArea className="max-h-[60vh] rounded-md border">
          <Table>
            <TableHeader className="bg-muted"><TableRow><TableHead>{kind === 'person' ? 'Startup' : 'Organization'}</TableHead><TableHead className="text-end">Records</TableHead><TableHead>Last activity</TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.map(r => (
                <TableRow key={r.id}>
                  <TableCell className="max-w-72 whitespace-normal">
                    <a className="font-medium hover:underline" href={`/organizations/${r.id}`} onClick={e => { linkClick(e, `/organizations/${r.id}`); onClose(); }}>{r.name}</a>
                    {kind === 'organization' && (r.is_startup || r.is_corporate) ? <Badge variant="outline" className="ms-2 font-normal">{r.is_startup ? 'Startup' : 'Corporate'}</Badge> : null}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">{num(r.records)}</TableCell>
                  <TableCell className="tabular-nums text-muted-foreground">{r.last_at ? date(r.last_at) : ''}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollArea>
      )}
    </ResponsiveDialog>
  );
}
