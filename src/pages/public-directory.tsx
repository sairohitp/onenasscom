import { useEffect, useRef, useState } from 'react';
import { ExternalLink, MapPin, Search } from 'lucide-react';
import { api } from '@/lib/api';
import type { Me } from '@/lib/app';
import { num } from '@/lib/format';
import { linkClick } from '@/lib/router';
import { safeUrl } from '@/lib/sanitize';
import { useDebounced } from '@/hooks/use-debounced';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { PublicFrame } from '@/components/app/public-frame';
import { ClaimDialog } from '@/components/app/claim-dialog';

// Public mentor and startup directories (feature wave 5): consented entries only, no contact details, endless scroll.

type Mentor = { id: string; name: string; headline: string; bio: string; linkedin: string; expertise: string[]; programmes: string[] };
type Startup = { id: string; name: string; sector: string; sub_sector: string; city: string; state: string; website: string; linkedin: string; description: string; founded_year: number | null; funding_stage: string | null; business_model: string | null; programmes: { name: string; year: string }[] };
type Facet = { v: string; n: number };
type Page<T> = { rows: T[]; total: number | null; next: string | null; facets?: { sectors: Facet[]; stages: Facet[] } | null };

/** Loads pages as the reader nears the end of the list. */
function usePaged<T>(url: string) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [facets, setFacets] = useState<Page<T>['facets']>(null);
  const [next, setNext] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const busy = useRef(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const load = (cursor: string | null) => {
    busy.current = true;
    api<Page<T>>(`${url}${url.includes('?') ? '&' : '?'}${cursor ? `cursor=${cursor}` : ''}`)
      .then(p => { setRows(r => cursor ? [...(r ?? []), ...p.rows] : p.rows); if (!cursor) { setTotal(p.total); if (p.facets) setFacets(p.facets); } setNext(p.next); setErr(''); })
      .catch(e => setErr(e.message)).finally(() => { busy.current = false; });
  };
  useEffect(() => { setRows(null); load(null); }, [url]);
  useEffect(() => {
    const el = sentinel.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting && next && !busy.current) load(next); }, { rootMargin: '600px' });
    io.observe(el); return () => io.disconnect();
  }, [next, url]);
  return { rows, total, facets, err, sentinel: <div ref={sentinel} aria-hidden="true" /> };
}

export function MentorDirectory({ me }: { me: Me | null }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 250);
  const { rows, total, err, sentinel } = usePaged<Mentor>(`/api/public/directory/mentors${dq ? `?q=${encodeURIComponent(dq)}` : ''}`);
  useEffect(() => { document.title = 'Mentors - onenasscom'; }, []);
  const request = me ? '/portal' : '/login?next=/portal';
  return (
    <PublicFrame me={me}>
      <section className="max-w-3xl space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Mentors</h1>
        <p className="text-lg text-muted-foreground">Practitioners who mentor startups in nasscom programmes. Each listed themselves here. Sign in to request a mentor through your programme.</p>
      </section>
      <SearchBox value={q} onChange={setQ} label="Search mentors by name or expertise" />
      {err ? <Unavailable text={err} /> : !rows ? <Grid><Skeleton className="h-40" /><Skeleton className="h-40" /><Skeleton className="h-40" /></Grid> : !rows.length
        ? <Empty className="border"><EmptyHeader><EmptyTitle>{dq ? 'No mentor matches' : 'No mentors listed yet'}</EmptyTitle><EmptyDescription>{dq ? 'Try another word.' : 'Mentors appear here once they choose to be listed.'}</EmptyDescription></EmptyHeader></Empty>
        : <>
          {total != null && <p className="text-sm text-muted-foreground tabular-nums">{num(total)} mentor{total === 1 ? '' : 's'}</p>}
          <Grid>{rows.map(m => (
            <Card key={m.id}>
              <CardHeader><CardTitle className="text-base">{m.name}</CardTitle>{m.headline && <CardDescription>{m.headline}</CardDescription>}</CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                {m.bio && <p className="line-clamp-4 text-muted-foreground">{m.bio}</p>}
                {m.expertise.length > 0 && <div className="flex flex-wrap gap-1">{m.expertise.map(e => <Badge key={e} variant="outline" className="font-normal">{e}</Badge>)}</div>}
                {m.programmes.length > 0 && <p className="text-xs text-muted-foreground">Mentors in {m.programmes.join(', ')}</p>}
              </CardContent>
              <CardFooter className="gap-2">
                <Button size="sm" asChild><a href={request} onClick={e => linkClick(e, request)}>Request through the portal</a></Button>
                {m.linkedin && safeUrl(m.linkedin) && <Button size="sm" variant="outline" asChild><a href={safeUrl(m.linkedin)!} target="_blank" rel="noopener noreferrer">LinkedIn <ExternalLink /></a></Button>}
              </CardFooter>
            </Card>
          ))}</Grid>
          {sentinel}
        </>}
    </PublicFrame>
  );
}

export function StartupDirectory({ me }: { me: Me | null }) {
  const [q, setQ] = useState('');
  const [sector, setSector] = useState('');
  const [stage, setStage] = useState('');
  const dq = useDebounced(q, 250);
  const params = new URLSearchParams(); if (dq) params.set('q', dq); if (sector) params.set('sector', sector); if (stage) params.set('stage', stage);
  const { rows, total, facets, err, sentinel } = usePaged<Startup>(`/api/public/directory/startups${params.size ? `?${params}` : ''}`);
  const [claiming, setClaiming] = useState<{ id: string; name: string } | null>(null);
  const canClaim = !!me && me.role === 'applicant';
  useEffect(() => { document.title = 'Startups - onenasscom'; }, []);
  return (
    <PublicFrame me={me}>
      <section className="max-w-3xl space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Startups</h1>
        <p className="text-lg text-muted-foreground">Startups that have taken part in nasscom programmes and agreed to be listed. Use the filters to find one by sector or stage.</p>
      </section>
      <div className="flex flex-wrap gap-2">
        <SearchBox value={q} onChange={setQ} label="Search startups by name, sector or description" />
        {facets && facets.sectors.length > 0 && <NativeSelect aria-label="Sector" value={sector} onChange={e => setSector(e.target.value)}><NativeSelectOption value="">All sectors</NativeSelectOption>{facets.sectors.map(f => <NativeSelectOption key={f.v} value={f.v}>{f.v} ({num(f.n)})</NativeSelectOption>)}</NativeSelect>}
        {facets && facets.stages.length > 0 && <NativeSelect aria-label="Stage" value={stage} onChange={e => setStage(e.target.value)}><NativeSelectOption value="">All stages</NativeSelectOption>{facets.stages.map(f => <NativeSelectOption key={f.v} value={f.v}>{f.v} ({num(f.n)})</NativeSelectOption>)}</NativeSelect>}
        {(sector || stage) && <Button variant="ghost" onClick={() => { setSector(''); setStage(''); }}>Reset</Button>}
      </div>
      {err ? <Unavailable text={err} /> : !rows ? <Grid><Skeleton className="h-40" /><Skeleton className="h-40" /><Skeleton className="h-40" /></Grid> : !rows.length
        ? <Empty className="border"><EmptyHeader><EmptyTitle>{dq || sector || stage ? 'No startup matches' : 'No startups listed yet'}</EmptyTitle><EmptyDescription>{dq || sector || stage ? 'Try another word or clear the filters.' : 'Startups appear here once they agree to be listed.'}</EmptyDescription></EmptyHeader></Empty>
        : <>
          {total != null && <p className="text-sm text-muted-foreground tabular-nums">{num(total)} startup{total === 1 ? '' : 's'}</p>}
          <Grid>{rows.map(s => (
            <Card key={s.id}>
              <CardHeader><CardTitle className="text-base">{s.name}</CardTitle>
                <CardDescription>{[s.sector, s.sub_sector, s.funding_stage, s.founded_year ? `Founded ${s.founded_year}` : null].filter(Boolean).join(' · ')}</CardDescription></CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                {s.description && <p className="line-clamp-4 text-muted-foreground">{s.description}</p>}
                {(s.city || s.state) && <p className="flex items-center gap-1.5 text-muted-foreground"><MapPin className="size-4" /> {[s.city, s.state].filter(Boolean).join(', ')}</p>}
                {s.programmes.length > 0 && <p className="text-xs text-muted-foreground">nasscom programmes: {s.programmes.map(p => `${p.name}${p.year ? ` (${p.year})` : ''}`).join(', ')}</p>}
              </CardContent>
              {(safeUrl(s.website) || safeUrl(s.linkedin) || canClaim) && <CardFooter className="flex-wrap gap-2">
                {safeUrl(s.website) && <Button size="sm" variant="outline" asChild><a href={safeUrl(s.website)!} target="_blank" rel="noopener noreferrer">Website <ExternalLink /></a></Button>}
                {safeUrl(s.linkedin) && <Button size="sm" variant="outline" asChild><a href={safeUrl(s.linkedin)!} target="_blank" rel="noopener noreferrer">LinkedIn <ExternalLink /></a></Button>}
                {canClaim && <Button size="sm" variant="ghost" onClick={() => setClaiming({ id: s.id, name: s.name })}>Claim this profile</Button>}
              </CardFooter>}
            </Card>
          ))}</Grid>
          {sentinel}
        </>}
      {claiming && <ClaimDialog org={claiming} onClose={() => setClaiming(null)} />}
    </PublicFrame>
  );
}

const Grid = ({ children }: { children: React.ReactNode }) => <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;
const Unavailable = ({ text }: { text: string }) => <Alert><AlertDescription>{text}</AlertDescription></Alert>;
function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <div className="relative w-full max-w-md"><Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
    <Input value={value} onChange={e => onChange(e.target.value)} placeholder={label} aria-label={label} className="pl-8" maxLength={80} /></div>;
}
