import { useEffect, useState } from 'react';
import { Download, FileDown } from 'lucide-react';
import { api } from '@/lib/api';
import { ago, fileSize, num } from '@/lib/format';
import { linkClick } from '@/lib/router';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Spinner } from '@/components/ui/spinner';

// The exports panel (feature repository: shell.exports-panel): exports prepared in the background, ready to download for 30 days.

type Row = { id: string; label: string; rows: number; format: 'csv' | 'xlsx'; at: number; status: 'preparing' | 'done' | 'failed'; file_id: string | null; file_size: number | null };

export function ExportsPanel() {
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState(false);
  const load = () => api<{ rows: Row[] }>('/api/exports?limit=8').then(r => setRows(r.rows)).catch(() => {});
  useEffect(() => { load(); addEventListener('exports-changed', load); return () => removeEventListener('exports-changed', load); }, []);
  const busy = rows.some(r => r.status === 'preparing');
  return (
    <Popover open={open} onOpenChange={o => { setOpen(o); if (o) load(); }}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={busy ? 'Exports, one being prepared' : 'Exports'} title="Exports">
          <FileDown />{busy && <Spinner className="absolute -end-0.5 -top-0.5 size-3" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center gap-2 border-b px-3 py-2"><p className="me-auto text-sm font-medium">Exports</p>
          <Button variant="link" size="xs" className="px-0" asChild><a href="/account?tab=exports" onClick={e => { setOpen(false); linkClick(e, '/account?tab=exports'); }}>All exports</a></Button></div>
        {!rows.length ? <p className="px-3 py-4 text-sm text-muted-foreground">No exports yet. Export any list from its Export button.</p> : (
          <ul className="max-h-80 divide-y overflow-y-auto">{rows.map(r => (
            <li key={r.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1"><p className="truncate">{r.label}</p>
                <p className="text-xs text-muted-foreground">{r.status === 'preparing' ? 'Preparing' : r.status === 'failed' ? 'Failed. Export it again.' : `${num(r.rows)} rows, ${r.format === 'xlsx' ? 'Excel' : 'CSV'}${r.file_size ? `, ${fileSize(r.file_size)}` : ''}`} · {ago(r.at)}</p></div>
              {r.status === 'preparing' ? <Spinner /> : r.file_id ? <Button variant="ghost" size="icon" className="size-8" asChild><a href={`/api/files/${r.file_id}`} download aria-label={`Download ${r.label}`}><Download /></a></Button> : null}
            </li>
          ))}</ul>
        )}
        <p className="border-t px-3 py-2 text-xs text-muted-foreground">Files prepared in the background are kept for 30 days.</p>
      </PopoverContent>
    </Popover>
  );
}
