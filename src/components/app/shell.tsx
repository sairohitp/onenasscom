import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ChevronDown, Ellipsis, Flag, MonitorX, BadgeCheck, BotMessageSquare, BriefcaseBusiness, ChartColumn, Bell, BookOpen, Building2, CalendarDays, ChartNoAxesColumn, ChevronLeft, ChevronRight, CircleHelp, ClipboardList, Columns3, Contact, Copy, Gauge, Globe, GraduationCap, HandCoins, Handshake, House, Inbox, KanbanSquare, Keyboard, LayoutGrid, Layers, MessageCircleHeart, SunMoon, UserCog, LayoutTemplate, ListChecks, ListTodo, LogOut, Mail, Megaphone, MessageSquareMore, MessageSquareWarning, Pin, Plus, Rocket, ScrollText, Search, Settings, ShieldCheck, Target, UserRound, UsersRound, FolderOpen, X } from 'lucide-react';
import { api, post } from '@/lib/api';
import { fail, isAdmin, recordPath, useApp } from '@/lib/app';
import { date, initials, num, ROLE_LABEL } from '@/lib/format';
import { linkClick, navigate, useLocation } from '@/lib/router';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from '@/components/ui/command';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { Separator } from '@/components/ui/separator';
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem,
  SidebarMenuSkeleton, SidebarRail, SidebarTrigger, useSidebar,
} from '@/components/ui/sidebar';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
const FeedbackDialog = lazy(() => import('@/components/app/help').then(m => ({ default: m.FeedbackDialog })));
const ShortcutsDialog = lazy(() => import('@/components/app/help').then(m => ({ default: m.ShortcutsDialog })));
import { applyTheme, theme, type Theme } from '@/lib/theme';
import { ExportsPanel } from './exports-panel';
import { put } from '@/lib/api';

// ------------------------------------------------------------------------------------------- breadcrumbs

type Crumb = { label: string; to?: string };
let crumbs: Crumb[] = [];
const crumbListeners = new Set<() => void>();
/** A page names its place in the hierarchy; the header draws it. */
export function useCrumbs(list: Crumb[]) {
  const key = JSON.stringify(list);
  useEffect(() => {
    crumbs = list; crumbListeners.forEach(l => l());
    document.title = list.length ? `${list[list.length - 1].label} · onenasscom` : 'onenasscom';
  }, [key]);
}
const useCrumbList = () => useSyncExternalStore(l => { crumbListeners.add(l); return () => crumbListeners.delete(l); }, () => crumbs);

// ------------------------------------------------------------------------------------------- sidebar

type NavEntry = { label: string; to: string; icon: typeof House; match?: (p: string) => boolean; external?: boolean };
type NavGroup = { label: string; items: NavEntry[] };

export function navGroups(admin: boolean): NavGroup[] {
  const groups: NavGroup[] = [
    { label: 'Work', items: [
      { label: 'Programs', to: '/programs', icon: Layers, match: p => p.startsWith('/programs') || p.startsWith('/s/') },
      { label: 'Campaigns', to: '/campaigns', icon: Flag },
      { label: 'Startups', to: '/startups', icon: Rocket },
      { label: 'Mentoring', to: '/mentoring', icon: Handshake },
      { label: 'Forms', to: '/forms', icon: ClipboardList },
      { label: 'Events', to: '/events', icon: CalendarDays },
      { label: 'Learning', to: '/learning', icon: GraduationCap },
      { label: 'Funding', to: '/funding', icon: HandCoins },
      { label: 'Deal room', to: '/deals', icon: BriefcaseBusiness },
    ] },
    { label: 'Directory', items: [
      { label: 'Organizations', to: '/organizations', icon: Building2 },
      { label: 'People', to: '/people', icon: UserRound },
      { label: 'Teams', to: '/teams', icon: UsersRound },
      { label: 'Lists', to: '/directory/lists', icon: ListChecks },
      { label: 'Pipeline', to: '/directory/pipeline', icon: KanbanSquare },
      { label: 'Sectors', to: '/directory/sectors', icon: ChartNoAxesColumn },
      { label: 'Membership', to: '/directory/membership', icon: BadgeCheck },
      { label: 'Requests', to: '/directory/requests', icon: MessageSquareMore },
      { label: 'Mailing list', to: '/mail', icon: Mail },
    ] },
    { label: 'Communicate', items: [
      { label: 'Announcements', to: '/announcements', icon: Megaphone },
      { label: 'Groups', to: '/groups', icon: Contact },
      { label: 'Mail templates', to: '/mail-templates', icon: LayoutTemplate },
    ] },
    { label: 'Tools', items: [
      { label: 'Assistant', to: '/assistant', icon: BotMessageSquare },
      { label: 'Insights Studio', to: '/insights', icon: ChartColumn },
      { label: 'Noticeboard', to: '/noticeboard', icon: Pin },
      { label: 'Grievances', to: '/grievances', icon: MessageSquareWarning },
      { label: 'Resources', to: '/resources', icon: FolderOpen },
    ] },
    { label: 'Public', items: [
      { label: 'Grants', to: '/grants', icon: BookOpen },
      { label: 'Use cases', to: '/usecases', icon: Target },
      { label: 'Mentor directory', to: '/explore/mentors', icon: Handshake, external: true },
      { label: 'Startup directory', to: '/explore/startups', icon: Rocket, external: true },
    ] },
  ];
  if (admin) groups.push({ label: 'Manage', items: [
    { label: 'Setup', to: '/setup', icon: Settings },
    { label: 'Access', to: '/admin/access', icon: ShieldCheck },
    { label: 'Duplicates', to: '/admin/duplicates', icon: Copy },
    { label: 'Audit log', to: '/admin/audit', icon: ScrollText },
    { label: 'Public site', to: '/explore', icon: Globe, external: true },
  ] });
  return groups;
}

/** Functions only, two levels at most (docs/DESIGN.md 3.1). Groups collapse; the whole bar collapses to icons with Ctrl/Cmd+B. */
export function AppSidebar({ loading }: { loading?: boolean }) {
  const { me } = useApp();
  const { path } = useLocation();
  const { isMobile, setOpenMobile } = useSidebar();
  const go = (e: React.MouseEvent, to: string) => { linkClick(e, to); if (isMobile) setOpenMobile(false); };
  const active = (n: NavEntry) => n.match ? n.match(path) : path === n.to || path.startsWith(n.to + '/');
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-12 justify-center py-0 group-data-[collapsible=icon]:hidden">
        <SidebarMenu>
          <SidebarMenuItem className="group-data-[collapsible=icon]:hidden">
            <SidebarMenuButton asChild>
              <a href="/" onClick={e => go(e, '/')}>
                <span className="text-lg font-semibold">onenasscom</span>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild isActive={path === '/'} tooltip="Home">
                <a href="/" onClick={e => go(e, '/')}><House /><span>Home</span></a>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        {loading ? <SidebarGroup><SidebarMenu>{Array.from({ length: 8 }, (_, i) => <SidebarMenuItem key={i}><SidebarMenuSkeleton showIcon /></SidebarMenuItem>)}</SidebarMenu></SidebarGroup>
          : navGroups(isAdmin(me)).map(g => (
            <Collapsible key={g.label} defaultOpen className="group/collapsible">
              <SidebarGroup>
                <SidebarGroupLabel asChild>
                  <CollapsibleTrigger className="w-full">
                    {g.label}
                    <ChevronRight className="ms-auto transition-transform group-data-[state=open]/collapsible:rotate-90" />
                  </CollapsibleTrigger>
                </SidebarGroupLabel>
                <CollapsibleContent>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {g.items.map(n => (
                        <SidebarMenuItem key={n.to}>
                          <SidebarMenuButton asChild isActive={active(n)} tooltip={n.label}>
                            {n.external
                              ? <a href={n.to} target="_blank" rel="noopener"><n.icon /><span>{n.label}</span></a>
                              : <a href={n.to} onClick={e => go(e, n.to)} aria-current={active(n) ? 'page' : undefined}><n.icon /><span>{n.label}</span></a>}
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      ))}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </CollapsibleContent>
              </SidebarGroup>
            </Collapsible>
          ))}
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}

// ------------------------------------------------------------------------------------------- header

export const openPalette = () => dispatchEvent(new CustomEvent('palette'));
/** The shortcut key's name on this computer. */
export const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

export function SiteHeader() {
  const list = useCrumbList();
  const up = list.slice(0, -1).reverse().find(c => c.to);
  const { me } = useApp();
  const signOut = () => post('/auth/logout').then(() => location.assign('/login')).catch(fail);
  const signOutAll = () => post('/api/me/sessions/end', { all: true }).then(() => location.assign('/login')).catch(fail);
  const [help, setHelp] = useState<'keys' | 'rate' | null>(null);
  const [mode, setMode] = useState<Theme>(theme());
  const pickTheme = (t: Theme) => { setMode(t); applyTheme(t); put('/api/me/prefs', { theme: t }).catch(fail); };
  // "?" opens the shortcuts, outside text boxes.
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === '?' && !(e.target as HTMLElement).closest('input,textarea,select,[contenteditable],[role=dialog]')) { e.preventDefault(); setHelp('keys'); } };
    addEventListener('keydown', h); return () => removeEventListener('keydown', h);
  }, []);
  return (
    <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <SidebarTrigger className="-ms-1" aria-label="Toggle sidebar" />
      <Separator orientation="vertical" className="me-1 data-[orientation=vertical]:h-4" />
      {/* Phones: the page title is right below, so only the way back is shown. */}
      <div className="min-w-0 flex-1 md:hidden">{up && <Button variant="ghost" size="sm" className="max-w-full px-1.5" asChild><a href={up.to} onClick={e => linkClick(e, up.to!)}><ChevronLeft /><span className="truncate">{up.label}</span></a></Button>}</div>
      <Breadcrumb className="hidden min-w-0 flex-1 md:block">
        <BreadcrumbList className="flex-nowrap">
          {list.map((c, i) => (
            <BreadcrumbItem key={i} className="min-w-0">
              {i < list.length - 1 && c.to
                ? <BreadcrumbLink href={c.to} onClick={e => linkClick(e, c.to!)} className="truncate">{c.label}</BreadcrumbLink>
                : i < list.length - 1 ? <span className="truncate">{c.label}</span> : <BreadcrumbPage className="truncate">{c.label}</BreadcrumbPage>}
              {i < list.length - 1 && <BreadcrumbSeparator />}
            </BreadcrumbItem>
          ))}
        </BreadcrumbList>
      </Breadcrumb>
      <Button variant="outline" size="sm" className="hidden w-56 justify-start gap-2 text-muted-foreground sm:flex" onClick={openPalette}>
        <Search /> <span className="flex-1 text-start">Search</span>
        <KbdGroup><Kbd>{MOD}</Kbd><Kbd>K</Kbd></KbdGroup>
      </Button>
      <Button variant="ghost" size="icon" className="sm:hidden" aria-label="Search" onClick={openPalette}><Search /></Button>
      <HeaderLinks />
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Help" title="Help"><CircleHelp /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>Help</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => setHelp('keys')}><Keyboard /> Keyboard shortcuts<DropdownMenuShortcut>?</DropdownMenuShortcut></DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate('/functions')}><LayoutGrid /> All functions</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate('/grievances')}><MessageSquareWarning /> Report a problem</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setHelp('rate')}><MessageCircleHeart /> Rate onenasscom</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Suspense fallback={null}>{help === 'keys' && <ShortcutsDialog onClose={() => setHelp(null)} />}{help === 'rate' && <FeedbackDialog onClose={() => setHelp(null)} />}</Suspense>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="rounded-full" aria-label="Account menu">
            <Avatar className="size-8"><AvatarFallback className="text-xs">{initials(me.name)}</AvatarFallback></Avatar>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="font-normal">
            <div className="flex flex-col gap-0.5">
              <span className="truncate text-sm font-medium">{me.name}</span>
              <span className="truncate text-xs text-muted-foreground">{me.email}</span>
              <Badge variant="secondary" className="mt-1 w-fit">{ROLE_LABEL[me.role]}</Badge>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem asChild><a href="/explore" target="_blank" rel="noopener"><Globe /> Public site</a></DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => navigate('/account')}><UserCog /> Account</DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger><SunMoon /> Appearance</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup value={mode} onValueChange={v => pickTheme(v as Theme)}>
                <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="system">Follow this device</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={signOut}><LogOut /> Sign out</DropdownMenuItem>
          <DropdownMenuItem onSelect={signOutAll}><MonitorX /> Sign out everywhere</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}

/** Grievances, Tasks, Inbox and Notifications (FR-GEN-03); the bell shows unread notifications, up to 9+. */
function HeaderLinks() {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const load = () => api('/api/me/notifications?limit=1').then(r => setUnread(r.unread)).catch(() => {});
    load();
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 60_000);
    addEventListener('notifications', load); addEventListener('focus', load);
    return () => { clearInterval(t); removeEventListener('notifications', load); removeEventListener('focus', load); };
  }, []);
  const link = (to: string, label: string, Icon: typeof Bell, badge = 0) => (
    <Button variant="ghost" size="icon" className="relative" asChild>
      <a href={to} onClick={e => linkClick(e, to)} aria-label={badge ? `${label}, ${badge} unread` : label} title={label}>
        <Icon />{badge > 0 && <span className="absolute start-1/2 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-xs leading-none font-medium text-primary-foreground tabular-nums">{badge > 9 ? '9+' : badge}</span>}
      </a>
    </Button>
  );
  return <div className="flex items-center">{link('/grievances', 'Grievances', MessageSquareWarning)}{link('/tasks', 'Tasks', ListTodo)}{link('/inbox', 'Inbox', Inbox)}<ExportsPanel />{link('/notifications', 'Notifications', Bell, unread)}</div>;
}

// ------------------------------------------------------------------------------------------- command palette

type Hit = { id: string; title: string; type?: 'organization' | 'person' | 'event'; starts_at?: string | null; space_id?: string; space_name?: string; kind?: string; designation?: string; organization_name?: string };

/** Cmd/Ctrl+K: jump to any function, program, campaign, organization, person or record; run common actions. */
export function CommandPalette() {
  const { boot, me } = useApp();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState<Scope>('all');
  const [advanced, setAdvanced] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>(() => readRecent(me.id));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(o => !o); return; }
      // "/" opens search outside text fields; on a page with its own list search, "/" goes to that list first.
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !(e.target as HTMLElement).closest('input,textarea,select,[contenteditable],[role=dialog]') && !document.querySelector('[data-list-search]')) { e.preventDefault(); setOpen(true); }
    };
    const ev = () => setOpen(true);
    addEventListener('keydown', key); addEventListener('palette', ev);
    return () => { removeEventListener('keydown', key); removeEventListener('palette', ev); };
  }, []);
  useEffect(() => { if (!open) { setQ(''); setHits([]); setScope('all'); } else setRecent(readRecent(me.id)); }, [open, me.id]);
  useEffect(() => {
    clearTimeout(timer.current);
    if (q.trim().length < 2 || scope === 'pages') { setHits([]); setBusy(false); return; }
    setBusy(true);
    timer.current = setTimeout(() => api(`/api/search?q=${encodeURIComponent(q.trim())}${scope !== 'all' ? `&type=${scope}` : ''}`).then(r => setHits(r.results)).catch(() => setHits([])).finally(() => setBusy(false)), 180);
  }, [q, scope]);

  const go = (to: string) => { if (q.trim().length >= 2) { const r = [q.trim(), ...readRecent(me.id).filter(x => x.toLowerCase() !== q.trim().toLowerCase())].slice(0, 8); writeRecent(me.id, r); } setOpen(false); navigate(to); };
  const forget = (r: string) => { const n = readRecent(me.id).filter(x => x !== r); writeRecent(me.id, n); setRecent(n); };
  const showNav = scope === 'all' || scope === 'pages';
  const lq = q.trim().toLowerCase();
  const match = (s: string) => !lq || s.toLowerCase().includes(lq);
  const pages = [
    ['Home', '/', House], ['Programs', '/programs', Layers], ['Campaigns', '/campaigns', Flag], ['Startups', '/startups', Rocket], ['Mentoring', '/mentoring', Handshake], ['Forms', '/forms', ClipboardList], ['Events', '/events', CalendarDays], ['Learning', '/learning', GraduationCap], ['Sessions', '/learning/sessions', GraduationCap], ['Courses', '/learning/courses', GraduationCap], ['Library', '/learning/library', GraduationCap], ['Funding', '/funding', HandCoins],
    ['Organizations', '/organizations', Building2], ['People', '/people', UserRound], ['Teams', '/teams', UsersRound], ['Lists', '/directory/lists', ListChecks], ['Pipeline', '/directory/pipeline', KanbanSquare], ['Compare organizations', '/directory/compare', Columns3], ['Sectors', '/directory/sectors', ChartNoAxesColumn], ['Membership', '/directory/membership', BadgeCheck], ['Requests', '/directory/requests', MessageSquareMore], ['Mailing list', '/mail', Mail],
    ['Noticeboard', '/noticeboard', Pin], ['Grievances', '/grievances', MessageSquareWarning], ['Resources', '/resources', FolderOpen], ['Grants', '/grants', BookOpen], ['Use cases', '/usecases', Target],
    ...(isAdmin(me) ? [['Setup', '/setup', Settings], ['Site settings', '/setup/site', Settings], ['Calendar', '/setup/calendar', CalendarDays], ['Site usage', '/setup/usage', Gauge], ['Login history', '/setup/usage?tab=logins', Gauge], ['Access', '/admin/access', ShieldCheck], ['Duplicates', '/admin/duplicates', Copy], ['Audit log', '/admin/audit', ScrollText], ['Public site', '/setup/public-site', Globe], ['Domains', '/setup/domains', Globe], ['Developers', '/setup/developers', Settings], ['Privacy requests', '/setup/privacy', ShieldCheck]] : []),
  ].filter(([l]) => match(l as string)) as [string, string, typeof House][];
  const actions = ([
    ['New organization', '/organizations?new=1'], ['New person', '/people?new=1'],
    ...(isAdmin(me) ? [['New program', '/programs?new=1'], ['New campaign', '/campaigns?new=1'], ['New event', '/events?new=1'], ['New form', '/forms?new=1']] : []),
  ] as [string, string][]).filter(([l]) => match(l));
  const programs = boot.programs.filter(p => match(`${p.short} ${p.name}`));
  const campaigns = boot.spaces.filter(s => s.role === 'campaign' && match(s.name));
  const orgs = hits.filter(h => h.type === 'organization'), people = hits.filter(h => h.type === 'person'), events = hits.filter(h => h.type === 'event'), records = hits.filter(h => !h.type);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-xl" showCloseButton={false} aria-describedby={undefined}>
        <DialogHeader className="sr-only"><DialogTitle>Search</DialogTitle></DialogHeader>
        <Command shouldFilter={false} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-item]]:py-2">
          <CommandInput placeholder="Search organizations, people, events, records and pages" value={q} onValueChange={setQ} />
          <div role="group" aria-label="Search in" className="flex flex-wrap gap-1 border-b px-2 py-1.5">
            {SCOPES.map(([k, l]) => <Button key={k} type="button" size="sm" variant={scope === k ? 'secondary' : 'ghost'} aria-pressed={scope === k} className="h-7" onClick={() => setScope(k)}>{l}</Button>)}
            <Button type="button" size="sm" variant="ghost" className="ms-auto h-7" onClick={() => { setAdvanced(q); setOpen(false); }}>Advanced search</Button>
          </div>
          <CommandList className="max-h-[60vh]">
            <CommandEmpty>{busy ? <span className="inline-flex items-center gap-2"><Spinner /> Searching</span> : q.trim().length < 2 ? 'Type a name' : `No ${SCOPES.find(x => x[0] === scope)![1].toLowerCase().replace('all', 'results')} for “${q}”`}</CommandEmpty>
            {!lq && recent.length > 0 && scope !== 'pages' && <CommandGroup heading="Recent searches">{recent.map(r => (
              <CommandItem key={r} value={`recent:${r}`} onSelect={() => setQ(r)}><Search /><span className="truncate">{r}</span>
                <Button type="button" variant="ghost" size="icon" className="ms-auto size-6" aria-label={`Remove ${r} from recent searches`} onPointerDown={x => x.preventDefault()} onClick={x => { x.stopPropagation(); forget(r); }}><X /></Button></CommandItem>
            ))}</CommandGroup>}
            {orgs.length > 0 && <CommandGroup heading="Organizations">{orgs.map(h => <CommandItem key={h.id} value={h.id} onSelect={() => go(recordPath(h, boot.spaces))}><Building2 /><span className="truncate">{h.title}</span><CommandShortcut className="tracking-normal">{h.kind}</CommandShortcut></CommandItem>)}</CommandGroup>}
            {people.length > 0 && <CommandGroup heading="People">{people.map(h => <CommandItem key={h.id} value={h.id} onSelect={() => go(recordPath(h, boot.spaces))}><UserRound /><span className="truncate">{h.title}</span><CommandShortcut className="max-w-48 truncate tracking-normal">{h.organization_name}</CommandShortcut></CommandItem>)}</CommandGroup>}
            {records.length > 0 && <CommandGroup heading="Records">{records.map(h => <CommandItem key={h.id} value={h.id} onSelect={() => go(recordPath(h, boot.spaces))}><Search /><span className="truncate">{h.title}</span><CommandShortcut className="max-w-48 truncate tracking-normal">{h.space_name}</CommandShortcut></CommandItem>)}</CommandGroup>}
            {events.length > 0 && <CommandGroup heading="Events">{events.map(h => <CommandItem key={h.id} value={h.id} onSelect={() => go(`/events/${h.id}`)}><CalendarDays /><span className="truncate">{h.title}</span><CommandShortcut className="tracking-normal">{h.starts_at ? date(h.starts_at) : ''}</CommandShortcut></CommandItem>)}</CommandGroup>}
            {(orgs.length > 0 || people.length > 0 || events.length > 0 || records.length > 0) && showNav && <CommandSeparator />}
            {showNav && pages.length > 0 && <CommandGroup heading="Go to">{pages.slice(0, lq ? 5 : 20).map(([l, to, I]) => <CommandItem key={to} value={to} onSelect={() => go(to)}><I />{l}</CommandItem>)}</CommandGroup>}
            {showNav && programs.length > 0 && <CommandGroup heading="Programs">{programs.slice(0, 6).map(p => <CommandItem key={p.id} value={p.id} onSelect={() => go(`/programs/${p.id}`)}><Layers />{p.short}<CommandShortcut className="tracking-normal">{p.name !== p.short ? p.name : ''}</CommandShortcut></CommandItem>)}</CommandGroup>}
            {showNav && campaigns.length > 0 && <CommandGroup heading="Campaigns">{campaigns.slice(0, 6).map(s => <CommandItem key={s.id} value={s.id} onSelect={() => go(`/campaigns/${s.id}`)}><Flag />{s.name}</CommandItem>)}</CommandGroup>}
            {showNav && actions.length > 0 && <CommandGroup heading="Actions">{actions.map(([l, to]) => <CommandItem key={to} value={to} onSelect={() => go(to)}><Plus />{l}</CommandItem>)}</CommandGroup>}
          </CommandList>
        </Command>
      </DialogContent>
      {advanced != null && <Suspense fallback={null}><AdvancedSearch initial={advanced} onClose={() => setAdvanced(null)} /></Suspense>}
    </Dialog>
  );
}

type Scope = 'all' | 'organization' | 'person' | 'event' | 'record' | 'pages';
const SCOPES: [Scope, string][] = [['all', 'All'], ['organization', 'Organizations'], ['person', 'People'], ['event', 'Events'], ['record', 'Records'], ['pages', 'Pages']];
// Recent searches stay in this browser, per person, so searching costs no database write.
const recentKey = (id: string) => `onenasscom.search.recent.${id}`;
function readRecent(id: string): string[] { try { const v = JSON.parse(localStorage.getItem(recentKey(id)) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 8) : []; } catch { return []; } }
function writeRecent(id: string, v: string[]) { try { localStorage.setItem(recentKey(id), JSON.stringify(v)); } catch { /* storage blocked */ } }
const AdvancedSearch = lazy(() => import('./advanced-search').then(m => ({ default: m.AdvancedSearch })));

// ------------------------------------------------------------------------------------------- page layout

/** Page body: the full width of the working area with a 12 px gutter, sections 16 px apart. */
export function Page({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div data-slot="page" className={`flex w-full min-w-0 flex-col gap-4 px-3 py-3 ${className}`}>{children}</div>;
}
export type HeaderTabs = { value: string; onChange: (v: string) => void; label?: string; items: ([key: string, label: string, count?: number] | false | null | undefined)[] };

/**
 * Title, tabs and actions on one line (one primary at most). `meta` holds facts only, such as an event's date. A long row of
 * tabs takes its own line until the window is wide enough, and what still does not fit goes into a More menu; on phones the
 * tabs always take their own line and slide sideways.
 */
export function PageHeader({ title, meta, tabs, aside, actions, children }: { title: ReactNode; meta?: ReactNode; tabs?: HeaderTabs; aside?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  const list = (tabs?.items ?? []).filter(t => !!t), long = list.reduce((n, t) => n + t[1].length * 7 + 26, 0) > 480;
  const line = useRef<HTMLDivElement>(null);
  return (
    <div ref={line} className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className={tabs ? 'min-w-0' : 'min-w-0 flex-1 basis-60'}>
        <h1 className="text-lg leading-8 font-semibold">{title}</h1>
        {meta && <div className="text-sm text-muted-foreground">{meta}</div>}
        {children}
      </div>
      {tabs && list.length > 1 && (
        <TabStrip tabs={tabs} list={list} line={line} className={cn('order-last min-w-0 basis-full', long ? 'min-[1700px]:order-none min-[1700px]:basis-auto' : 'sm:order-none sm:basis-auto')} />
      )}
      {aside && <div className="order-last min-w-0 flex-1 basis-80 sm:order-none">{aside}</div>}
      {actions && <div data-slot="page-actions" className="ms-auto flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

function TabStrip({ tabs, list, line, className }: { tabs: HeaderTabs; list: [key: string, label: string, count?: number][]; line: React.RefObject<HTMLDivElement | null>; className: string }) {
  const phone = useIsMobile(), strip = useRef<HTMLDivElement>(null), widths = useRef<number[]>([]);
  const names = list.map(t => t.slice(1).join(' ')).join('|');
  // Every tab is drawn once to be measured, before anything is painted; after that only those that fit.
  const [fit, setFit] = useState<{ names: string; n: number } | null>(null);
  const n = phone || fit?.names !== names ? list.length : fit.n, rest = list.slice(n), hidden = rest.find(t => t[0] === tabs.value);
  useLayoutEffect(() => {
    if (phone || !line.current || !strip.current) return;
    if (fit?.names !== names) widths.current = [...strip.current.querySelectorAll<HTMLElement>('[role=tab]')].map(t => t.offsetWidth);
    const measure = () => {
      const room = line.current!.clientWidth - 8, w = widths.current;
      let k = w.length;
      if (w.reduce((a, b) => a + b, 0) > room) { let used = 150; k = 0; while (k < w.length - 1 && used + w[k]! <= room) used += w[k++]!; }
      setFit(f => f?.names === names && f.n === k ? f : { names, n: k });
    };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(line.current);
    return () => ro.disconnect();
  }, [names, phone]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (phone) strip.current?.querySelector('[data-state=active]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [tabs.value, names, phone]);
  const count = (c?: number) => !!c && <span className="font-normal tabular-nums text-muted-foreground">{num(c)}</span>;
  return (
    <Tabs value={tabs.value} onValueChange={tabs.onChange} className={className}>
      <div ref={strip} className="no-scrollbar flex w-fit max-w-full items-center overflow-x-auto overflow-y-hidden rounded-lg bg-muted">
        <TabsList className="w-max" aria-label={tabs.label ?? 'Sections'}>
          {list.slice(0, n).map(([k, l, c]) => <TabsTrigger key={k} value={k}>{l}{count(c)}</TabsTrigger>)}
        </TabsList>
        {rest.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className={cn('me-[3px] h-[26px] max-w-36 gap-1 rounded-md px-2 font-medium text-foreground/60 hover:bg-transparent hover:text-foreground', hidden && 'bg-background text-foreground shadow-sm hover:bg-background')}>
              <span className="truncate">{hidden ? hidden[1] : 'More'}</span><ChevronDown className="opacity-60" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end"><DropdownMenuRadioGroup value={tabs.value} onValueChange={tabs.onChange}>
              {rest.map(([k, l, c]) => <DropdownMenuRadioItem key={k} value={k}>{l}{c ? <span className="ms-auto ps-4 tabular-nums text-muted-foreground">{num(c)}</span> : null}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup></DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </Tabs>
  );
}

/** Actions a page seldom needs, behind one button. */
export function MoreMenu({ children, label = 'More actions' }: { children: ReactNode; label?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label={label} title={label}><Ellipsis /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}
