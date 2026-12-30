import { useEffect, useState } from 'react';
import { CircleCheck, CircleX } from 'lucide-react';
import { api } from '@/lib/api';
import type { Me } from '@/lib/app';
import { date } from '@/lib/format';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { PublicFrame } from '@/components/app/public-frame';

// Public pages of the site: the status page (feature repository: nfr.reliability) and content pages (setup.domains).

type Health = { status: 'ok' | 'degraded' | 'down'; checked_at: string; target: string; checks: { name: string; ok: boolean; ms: number }[] };
const LABEL = { ok: 'All systems working', degraded: 'Some parts are slow or unavailable', down: 'onenasscom is unavailable' };

/** Live health of the app, checked again every minute while the page is open. */
export function StatusPage({ me }: { me: Me | null }) {
  const [h, setH] = useState<Health | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const load = () => api<Health>('/api/health').then(x => { setH(x); setError(''); }).catch(x => setError(x.message || 'The health check did not answer'));
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { document.title = 'Status - onenasscom'; }, []);
  return (
    <PublicFrame me={me} narrow>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2">{h?.status === 'ok' ? <CircleCheck className="size-5" /> : <CircleX className="size-5" />}{error ? 'Status unknown' : h ? LABEL[h.status] : 'Checking'}</CardTitle>
          <CardDescription>{error || (h ? `Checked ${new Date(h.checked_at).toLocaleTimeString('en-IN')}. This page checks again every minute.` : '')}</CardDescription></CardHeader>
        {h && <CardContent><ul className="flex flex-col divide-y rounded-md border">{h.checks.map(c => (
          <li key={c.name} className="flex items-center gap-2 px-3 py-2"><span className="me-auto">{c.name}</span><span className="text-muted-foreground tabular-nums">{c.ms ? `${c.ms} ms` : ''}</span><span>{c.ok ? 'Working' : 'Not responding'}</span></li>
        ))}</ul></CardContent>}
        <CardFooter><p className="text-sm text-muted-foreground">Our target is {h?.target ?? '99.9% monthly availability'}. onenasscom runs on Cloudflare's network; forms you are filling in are kept on your device for 24 hours, so a short outage does not lose your work.</p></CardFooter>
      </Card>
    </PublicFrame>
  );
}

/** A content page the site's admins wrote under Setup, such as About or Privacy. */
export function SitePage({ slug, me }: { slug: string; me: Me | null }) {
  const [p, setP] = useState<{ title: string; body: string; updated_at: number } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/api/public/page/${slug}`).then(x => { setP(x); document.title = `${x.title} - onenasscom`; }).catch(x => setError(x.message)); }, [slug]);
  return (
    <PublicFrame me={me} narrow>
      {error ? <p className="text-muted-foreground">{error}</p> : p && <article className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{p.title}</h1>
        <p className="whitespace-pre-line">{p.body}</p>
        <p className="text-xs text-muted-foreground">Updated {date(new Date(p.updated_at).toISOString().slice(0, 10))}</p>
      </article>}
    </PublicFrame>
  );
}
