import { useEffect, useState, type ReactNode } from 'react';
import { KeyRound, LogOut } from 'lucide-react';
import { api, post } from '@/lib/api';
import type { Me } from '@/lib/app';
import { linkClick } from '@/lib/router';
import { PasswordDialog } from '@/pages/login';
import { Button } from '@/components/ui/button';
import {
  NavigationMenu, NavigationMenuContent, NavigationMenuItem, NavigationMenuLink, NavigationMenuList, NavigationMenuTrigger, navigationMenuTriggerStyle,
} from '@/components/ui/navigation-menu';

export type PublicHome = { repositories: { key: string; name: string; description: string; count: number }[]; calls: { key: string; name: string; section: string; description: string }[];
  events: { id: string; title: string; starts_at: string | null; timezone: string; mode: string; category: string; banner_url: string; venue: string }[];
  site?: { org_name: string; support_email: string; website: string; linkedin: string; x_url: string }; calendar?: boolean };
let home: Promise<PublicHome> | null = null;
/** The public front page's data, fetched once per visit (the server caches it for a minute too). */
export const loadPublicHome = () => (home ??= api<PublicHome>('/api/public/home').catch(e => { home = null; throw e; }));

const go = (to: string) => (e: React.MouseEvent) => linkClick(e as any, to);

/** Header and frame for everything outside the workspace: the public site, forms, events and the applicant portal. */
export function PublicFrame({ me, children, narrow }: { me: Me | null; children: ReactNode; narrow?: boolean }) {
  const [repos, setRepos] = useState<PublicHome['repositories']>([]);
  const [site, setSite] = useState<Pick<PublicHome, 'site' | 'calendar'>>({});
  const [pw, setPw] = useState(false);
  useEffect(() => { loadPublicHome().then(h => { setRepos(h.repositories); setSite({ site: h.site, calendar: h.calendar }); }).catch(() => {}); }, []);
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 md:px-6">
          <a href="/explore" onClick={go('/explore')} className="flex items-center gap-2 font-semibold">onenasscom</a>
          <NavigationMenu viewport={false} className="hidden md:flex">
            <NavigationMenuList>
              {repos.length > 0 && <NavigationMenuItem>
                <NavigationMenuTrigger>Repositories</NavigationMenuTrigger>
                <NavigationMenuContent>
                  <ul className="grid w-80 gap-1">{repos.map(r => (
                    <li key={r.key}><NavigationMenuLink asChild><a href={`/r/${r.key}`} onClick={go(`/r/${r.key}`)}>
                      <span className="font-medium">{r.name}</span><span className="line-clamp-2 text-xs text-muted-foreground">{r.description}</span>
                    </a></NavigationMenuLink></li>
                  ))}</ul>
                </NavigationMenuContent>
              </NavigationMenuItem>}
              <NavigationMenuItem><NavigationMenuLink asChild className={navigationMenuTriggerStyle()}><a href="/explore#calls" onClick={go('/explore#calls')}>Open calls</a></NavigationMenuLink></NavigationMenuItem>
            </NavigationMenuList>
          </NavigationMenu>
          <div className="ms-auto flex items-center gap-2">
            {me ? <>
              {me.role === 'applicant' ? <Button variant="ghost" size="sm" asChild><a href="/portal" onClick={go('/portal')}>My applications</a></Button>
                : <Button variant="ghost" size="sm" asChild><a href="/" onClick={go('/')}>Open workspace</a></Button>}
              <Button variant="ghost" size="sm" onClick={() => setPw(true)}><KeyRound /> Password</Button>
              <PasswordDialog open={pw} onOpenChange={setPw} />
              <Button variant="ghost" size="sm" onClick={() => post('/auth/logout').then(() => location.assign('/explore'))}><LogOut /> Sign out</Button>
            </> : <Button size="sm" variant="outline" asChild><a href={`/login?next=${encodeURIComponent(location.pathname)}`}>Sign in</a></Button>}
          </div>
        </div>
      </header>
      <main id="main" className={`mx-auto flex w-full flex-1 flex-col gap-8 px-4 py-8 md:px-6 md:py-12 ${narrow ? 'max-w-2xl' : 'max-w-6xl'}`}>{children}</main>
      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-4 text-muted-foreground md:px-6">
          <span>onenasscom</span>
          <a className="hover:text-foreground hover:underline" href="/support" onClick={go('/support')}>Support</a>
          <a className="hover:text-foreground hover:underline" href="/explore#calls" onClick={go('/explore#calls')}>Open calls</a>
          {site.calendar && <a className="hover:text-foreground hover:underline" href="/calendar" onClick={go('/calendar')}>Calendar</a>}
          {([['Website', site.site?.website], ['LinkedIn', site.site?.linkedin], ['X', site.site?.x_url]] as [string, string | undefined][]).filter(([, u]) => u).map(([l, u]) => (
            <a key={l} className="hover:text-foreground hover:underline" href={u} target="_blank" rel="noopener noreferrer">{l}</a>
          ))}
        </div>
      </footer>
    </div>
  );
}
