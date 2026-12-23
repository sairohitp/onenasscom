import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { isAdmin, useApp } from '@/lib/app';
import { linkClick } from '@/lib/router';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Item, ItemContent, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { navGroups, Page, PageHeader, useCrumbs } from '@/components/app/shell';

const EXTRA = [
  { group: 'You', label: 'Account', to: '/account' }, { group: 'You', label: 'Tasks', to: '/tasks' }, { group: 'You', label: 'Inbox', to: '/inbox' },
  { group: 'You', label: 'Notifications', to: '/notifications' }, { group: 'Directory', label: 'Compare organisations', to: '/directory/compare' },
];

/** Every function on one page with a filter, for finding a page by name (product search). */
export default function Functions() {
  const { me } = useApp();
  const [q, setQ] = useState('');
  useCrumbs([{ label: 'All functions' }]);
  const groups = useMemo(() => {
    const g = navGroups(isAdmin(me)).map(x => ({ label: x.label, items: x.items.map(i => ({ label: i.label, to: i.to, icon: i.icon as typeof Search | undefined })) }));
    for (const e of EXTRA) { let t = g.find(x => x.label === e.group); if (!t) g.push(t = { label: e.group, items: [] }); t.items.push({ label: e.label, to: e.to, icon: undefined }); }
    const n = q.trim().toLowerCase();
    return g.map(x => ({ ...x, items: x.items.filter(i => !n || i.label.toLowerCase().includes(n) || x.label.toLowerCase().includes(n)) })).filter(x => x.items.length);
  }, [me, q]);
  return (
    <Page>
      <PageHeader title="All functions" description="Every part of onenasscom in one place. Press Ctrl or Cmd and K anywhere to search records too." />
      <InputGroup className="max-w-md">
        <InputGroupAddon><Search /></InputGroupAddon>
        <InputGroupInput autoFocus placeholder="Find a function" value={q} onChange={e => setQ(e.target.value)} aria-label="Find a function" />
      </InputGroup>
      {!groups.length ? <Empty className="border"><EmptyHeader><EmptyTitle>No function matches “{q}”</EmptyTitle><EmptyDescription>Try another word, or search records with Ctrl or Cmd and K.</EmptyDescription></EmptyHeader></Empty> : (
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {groups.map(g => (
            <section key={g.label} className="flex flex-col gap-2" aria-labelledby={`fn-${g.label}`}>
              <h2 id={`fn-${g.label}`} className="text-sm font-medium text-muted-foreground">{g.label}</h2>
              <ItemGroup className="divide-y rounded-lg border">
                {g.items.map(i => (
                  <Item key={i.to} size="sm" asChild>
                    <a href={i.to} onClick={e => linkClick(e, i.to)}>
                      {i.icon && <ItemMedia variant="icon"><i.icon /></ItemMedia>}
                      <ItemContent><ItemTitle>{i.label}</ItemTitle></ItemContent>
                    </a>
                  </Item>
                ))}
              </ItemGroup>
            </section>
          ))}
        </div>
      )}
    </Page>
  );
}
