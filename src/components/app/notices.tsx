import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { api } from '@/lib/api';
import { linkClick } from '@/lib/router';
import { Badge } from '@/components/ui/badge';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';

export type Notice = { id: string; title: string; category: string; url: string; body: string; audience: string; ends_on: string | null; at: number };

/** A notice's title, linked when it has a link: in-app paths stay in the app, other links open in a new tab. */
export function NoticeTitle({ n }: { n: Pick<Notice, 'title' | 'url'> }) {
  if (!n.url) return <>{n.title}</>;
  if (n.url.startsWith('/')) return <a className="hover:underline" href={n.url} onClick={e => linkClick(e as any, n.url)}>{n.title}</a>;
  return <a className="inline-flex items-center gap-1 hover:underline" href={n.url} target="_blank" rel="noopener noreferrer">{n.title}<ExternalLink className="size-3" aria-hidden /></a>;
}

/** Active notices for the reader (staff on Home, everyone else in the portal); renders nothing when there are none. */
export function Noticeboard({ endpoint }: { endpoint: '/api/notices' | '/api/portal/notices' }) {
  const [notices, setNotices] = useState<Notice[]>([]);
  useEffect(() => { api<{ notices: Notice[] }>(endpoint).then(r => setNotices(r.notices)).catch(() => setNotices([])); }, [endpoint]);
  if (!notices.length) return null;
  return (
    <section aria-labelledby="nb-h" className="flex flex-col gap-2">
      <h2 id="nb-h" className="text-sm font-medium text-muted-foreground">Noticeboard</h2>
      <ItemGroup className="gap-2">{notices.map(n => (
        <Item key={n.id} variant="outline" size="sm">
          <ItemContent>
            <ItemTitle><Badge variant="outline" className="font-normal">{n.category}</Badge><NoticeTitle n={n} /></ItemTitle>
            {n.body && <ItemDescription className="line-clamp-none whitespace-pre-line">{n.body}</ItemDescription>}
          </ItemContent>
        </Item>
      ))}</ItemGroup>
    </section>
  );
}
