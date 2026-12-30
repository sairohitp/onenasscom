import { useEffect, useState } from 'react';
import { Download, ExternalLink, FileText, Printer } from 'lucide-react';
import { api } from '@/lib/api';
import { download, toCsv } from '@/lib/csv';
import { date, num } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

// Portal sections of wave 6: the attendance credits transcript (events.pd-hours) and shared resources (tools.resources).

type CreditRow = { event_id: string; event: string; starts_at: string | null; label: string; hours: number; credits: number; registration_id: string; certificate: boolean };

/** Credits earned across events, with totals per kind of credit and certificates where the event issues them. */
export function PortalCredits() {
  const [d, setD] = useState<{ rows: CreditRow[]; totals: Record<string, number> } | null>(null);
  useEffect(() => { api('/api/portal/credits').then(setD).catch(() => setD(null)); }, []);
  if (!d?.rows.length) return null;
  const exportCsv = () => download('onenasscom credits transcript.csv', toCsv([['Event', 'Date', 'Credit', 'Hours', 'Credits'], ...d.rows.map(r => [r.event, r.starts_at?.slice(0, 10) ?? '', r.label, r.hours, r.credits])]));
  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">My credits</h1>
      <Card><CardHeader><CardTitle>Transcript</CardTitle><CardDescription>{Object.entries(d.totals).map(([l, n]) => `${num(n)} ${l}`).join(', ')} in total. Credits come from check-in at the event.</CardDescription></CardHeader>
        <CardContent><Table><TableHeader><TableRow><TableHead>Event</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Credits</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>{d.rows.map(r => (
            <TableRow key={r.registration_id}><TableCell>{r.event}</TableCell><TableCell>{r.starts_at ? date(r.starts_at.slice(0, 10)) : ''}</TableCell>
              <TableCell className="text-right tabular-nums">{num(r.credits)} {r.label}</TableCell>
              <TableCell className="text-right">{r.certificate && <Button variant="ghost" size="sm" asChild><a href={`/certificate/${r.registration_id}`} target="_blank" rel="noopener noreferrer"><Printer /> Certificate</a></Button>}</TableCell></TableRow>
          ))}</TableBody></Table></CardContent>
        <CardFooter><Button variant="outline" onClick={exportCsv}><Download /> Download transcript</Button></CardFooter></Card>
    </section>
  );
}

type Resource = { id: string; title: string; description: string; category: string; url: string; file_id: string | null; file_name: string | null };

/** Guides, templates and links nasscom shares with founders. */
export function PortalResources() {
  const [rows, setRows] = useState<Resource[] | null>(null);
  useEffect(() => { api<{ resources: Resource[] }>('/api/portal/resources').then(r => setRows(r.resources)).catch(() => setRows(null)); }, []);
  if (!rows?.length) return null;
  const groups = [...new Set(rows.map(r => r.category || 'General'))];
  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">Resources</h1>
      {groups.map(g => (
        <Card key={g}><CardHeader><CardTitle>{g}</CardTitle></CardHeader>
          <CardContent><ul className="flex flex-col divide-y">{rows.filter(r => (r.category || 'General') === g).map(r => (
            <li key={r.id} className="flex items-start gap-3 py-2">
              <div className="min-w-0 flex-1"><p className="font-medium">{r.title}</p>{r.description && <p className="text-muted-foreground">{r.description}</p>}</div>
              {r.url ? <Button variant="ghost" size="sm" asChild><a href={r.url} target="_blank" rel="noopener noreferrer"><ExternalLink /> Open</a></Button>
                : r.file_id && <Button variant="ghost" size="sm" asChild><a href={`/api/files/${r.file_id}`}><FileText /> {r.file_name ?? 'Download'}</a></Button>}
            </li>
          ))}</ul></CardContent></Card>
      ))}
    </section>
  );
}
