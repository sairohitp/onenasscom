import { useEffect, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { api } from '@/lib/api';
import { ago } from '@/lib/format';
import { linkClick, navigate } from '@/lib/router';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { ReportChart, type ReportResult, type ReportSpec } from '@/components/app/report-chart';

// Home's links into wave 5: a question box that opens the assistant, and the Insights reports this person pinned.

type Pin = { report: { id: string; name: string; spec: ReportSpec }; result: ReportResult | null };

export function AskBox() {
  const [q, setQ] = useState('');
  const go = () => { const t = q.trim(); if (t) navigate(`/assistant?q=${encodeURIComponent(t)}`); };
  return (
    <form onSubmit={e => { e.preventDefault(); go(); }} aria-label="Ask the assistant">
      <InputGroup className="h-10">
        <InputGroupInput value={q} onChange={e => setQ(e.target.value)} placeholder="Ask about the records, for example: fintech startups in Bengaluru by stage" aria-label="Question" maxLength={2000} />
        <InputGroupAddon align="inline-end"><InputGroupButton type="submit" size="icon-xs" variant="default" aria-label="Ask" disabled={!q.trim()}><ArrowUp /></InputGroupButton></InputGroupAddon>
      </InputGroup>
    </form>
  );
}

/** Reports pinned to Home: the last result, refreshed by the server at most hourly. */
export function PinnedReports() {
  const [rows, setRows] = useState<Pin[]>([]);
  useEffect(() => { api<{ rows: Pin[] }>('/api/insights/pins').then(r => setRows(r.rows)).catch(() => setRows([])); }, []);
  if (!rows.length) return null;
  return (
    <section className="grid gap-4 md:grid-cols-2" aria-label="Pinned reports">
      {rows.map(({ report, result }) => (
        <Card key={report.id}>
          <CardHeader>
            <CardTitle className="text-base"><a href={`/insights/${report.id}`} onClick={e => linkClick(e, `/insights/${report.id}`)} className="hover:underline">{report.name}</a></CardTitle>
            {result && <CardDescription>As of {ago(result.computed_at)}</CardDescription>}
          </CardHeader>
          <CardContent>{result
            ? <ReportChart result={report.spec.dims.length === 1 ? { ...result, rows: result.rows.slice(0, 8) } : result} spec={report.spec.chart === 'table' ? { ...report.spec, chart: 'bar' } : report.spec} height={220} compactView />
            : <p className="text-sm text-muted-foreground">This report could not run. Open it to see why.</p>}</CardContent>
        </Card>
      ))}
    </section>
  );
}
