import { useEffect, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { api, post } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { ago, date } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { BlockSkeleton, LoadError } from '@/components/app/states';

type Binned = { id: string; title: string; deleted_at: number; deleted_by: string | null };
const DAY = 86_400_000;

/** Puts one binned record back; shared by the bin and by the Undo on a delete's toast. */
export const restoreRecord = (id: string) => post<{ ok: boolean; trimmed: boolean }>(`/api/trash/${id}/restore`, {});

/** Deleted records kept for 30 days (docs/SRS 17.1 gap 3). `source` is the list endpoint: a space's bin or a directory bin. */
export function RecycleBin({ source, what, onClose, onRestored }: { source: string; what: string; onClose: () => void; onRestored: () => void }) {
  const [rows, setRows] = useState<Binned[] | null>(null);
  const [days, setDays] = useState(30);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => api<{ rows: Binned[]; days: number }>(source).then(r => { setRows(r.rows); setDays(r.days); setErr(null); }).catch(e => setErr((e as Error).message));
  useEffect(() => { load(); }, [source]);

  const restore = async (r: Binned) => {
    setBusy(r.id);
    try {
      const res = await restoreRecord(r.id);
      ok(res.trimmed ? `${r.title} restored. Its oldest activity was too large to keep.` : `${r.title} restored`);
      setRows(list => list?.filter(x => x.id !== r.id) ?? null); onRestored();
    } catch (e) { fail(e); } finally { setBusy(null); }
  };

  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Recycle bin"
      description={`Deleted ${what} stay here for ${days} days with their history, links and attachments, then are removed for good.`}>
      {err ? <LoadError message={err} retry={load} /> : !rows ? <BlockSkeleton rows={3} /> : !rows.length ? (
        <Empty className="border-0 py-10">
          <EmptyHeader><EmptyMedia variant="icon"><Trash2 /></EmptyMedia><EmptyTitle>Nothing deleted</EmptyTitle>
            <EmptyDescription>{`No ${what} were deleted in the last ${days} days.`}</EmptyDescription></EmptyHeader>
        </Empty>
      ) : (
        <div className="max-h-[60dvh] overflow-y-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Record</TableHead><TableHead>Deleted</TableHead><TableHead>Removed on</TableHead><TableHead className="w-28" /></TableRow></TableHeader>
            <TableBody>
              {rows.map(r => (
                <TableRow key={r.id}>
                  <TableCell className="max-w-64 truncate font-medium">{r.title || 'Untitled'}</TableCell>
                  <TableCell className="text-muted-foreground">{ago(r.deleted_at)}{r.deleted_by ? ` by ${r.deleted_by}` : ''}</TableCell>
                  <TableCell className="tabular-nums text-muted-foreground">{date(r.deleted_at + days * DAY, true)}</TableCell>
                  <TableCell className="text-end">
                    <Button size="sm" variant="outline" disabled={!!busy} onClick={() => restore(r)}>{busy === r.id ? <Spinner /> : <RotateCcw />} Restore</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </ResponsiveDialog>
  );
}
