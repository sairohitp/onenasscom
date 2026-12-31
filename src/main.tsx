import { lazy, StrictMode, Suspense, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { api, ApiError, setCsrf } from '@/lib/api';
import { AppContext, type Boot, type Me } from '@/lib/app';
import { setZone } from '@/lib/format';
import { applyTheme } from '@/lib/theme';
import { navigate, useLocation } from '@/lib/router';
import { DirectionProvider } from '@/components/ui/direction';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { Skeleton } from '@/components/ui/skeleton';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppSidebar, CommandPalette, Page, SiteHeader } from '@/components/app/shell';
import { NoAccess, NotFound } from '@/components/app/states';
import { showFullTextOnHover } from '@/lib/full-text';
import { seedListPrefs } from '@/lib/list-prefs';
import './index.css';

// Public and applicant pages load on their own, so visitors never download the workspace.
const Login = lazy(() => import('@/pages/login'));
const Public = lazy(() => import('@/pages/public'));
const MentorDirectory = lazy(() => import('@/pages/public-directory').then(m => ({ default: m.MentorDirectory })));
const StartupDirectory = lazy(() => import('@/pages/public-directory').then(m => ({ default: m.StartupDirectory })));
const Portal = lazy(() => import('@/pages/portal'));
const EventSignage = lazy(() => import('@/pages/event-display').then(m => ({ default: m.EventSignage })));
const EventPrint = lazy(() => import('@/pages/event-display').then(m => ({ default: m.EventPrint })));
const Certificate = lazy(() => import('@/pages/event-display').then(m => ({ default: m.Certificate })));
const SelfCheckin = lazy(() => import('@/pages/event-display').then(m => ({ default: m.SelfCheckin })));
const VerifyCertificate = lazy(() => import('@/pages/event-display').then(m => ({ default: m.VerifyCertificate })));
const StatusPage = lazy(() => import('@/pages/site-pages').then(m => ({ default: m.StatusPage })));
const SitePage = lazy(() => import('@/pages/site-pages').then(m => ({ default: m.SitePage })));
// Workspace pages.
const Home = lazy(() => import('@/pages/home'));
const Organizations = lazy(() => import('@/pages/organizations'));
const Organization = lazy(() => import('@/pages/organization'));
const People = lazy(() => import('@/pages/people'));
const Person = lazy(() => import('@/pages/person'));
const Teams = lazy(() => import('@/pages/teams'));
const DirectoryIntel = lazy(() => import('@/pages/directory-intel'));
const Programs = lazy(() => import('@/pages/programs'));
const Campaigns = lazy(() => import('@/pages/campaigns'));
const Startups = lazy(() => import('@/pages/startups'));
const Mentoring = lazy(() => import('@/pages/mentoring'));
const Forms = lazy(() => import('@/pages/forms'));
const Events = lazy(() => import('@/pages/events'));
const Funding = lazy(() => import('@/pages/funding'));
const Insights = lazy(() => import('@/pages/insights'));
const Assistant = lazy(() => import('@/pages/assistant'));
const Deals = lazy(() => import('@/pages/deals'));
const Tools = lazy(() => import('@/pages/tools'));
const Learning = lazy(() => import('@/pages/learning'));
const Setup = lazy(() => import('@/pages/setup'));
const SpacePage = lazy(() => import('@/pages/space'));
const Admin = lazy(() => import('@/pages/admin'));
const Announcements = lazy(() => import('@/pages/announcements'));
const Groups = lazy(() => import('@/pages/groups'));
const MailTemplates = lazy(() => import('@/pages/mail-templates'));
const Tasks = lazy(() => import('@/pages/me').then(m => ({ default: m.Tasks })));
const Inbox = lazy(() => import('@/pages/me').then(m => ({ default: m.Inbox })));
const Notifications = lazy(() => import('@/pages/me').then(m => ({ default: m.Notifications })));
const Account = lazy(() => import('@/pages/account'));
const Functions = lazy(() => import('@/pages/functions'));
const PublicFrame = lazy(() => import('@/components/app/public-frame').then(m => ({ default: m.PublicFrame })));

const UUID = '([0-9a-f-]{36})';

function Loading() {
  return <Page><Skeleton className="h-7 w-48" /><Skeleton className="h-4 w-80" /><div className="space-y-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div></Page>;
}

function App() {
  const { path } = useLocation();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [mail, setMail] = useState(false);
  const [boot, setBoot] = useState<Boot | null>(null);
  const [down, setDown] = useState(false);
  const reload = async () => { setBoot(await api<Boot>('/api/bootstrap')); setDown(false); };
  const refreshMe = async () => {
    const r = await api('/api/me');
    setCsrf(r.csrf); setZone(r.user.time_zone); if (r.user.prefs?.theme) applyTheme(r.user.prefs.theme); seedListPrefs(r.user.prefs);
    setMe(r.user); setMail(r.mail);
  };

  useEffect(() => {
    // Signed out (401) shows sign-in; any other failure (offline, server down) shows the recovery steps instead.
    refreshMe().catch(e => { if (e instanceof ApiError && e.status === 401) setMe(null); else setDown(true); });
    // A request answered 401 means the session ended: go to sign in once, keeping the page to come back to.
    const out = () => { setMe(null); if (!location.pathname.startsWith('/login')) navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`, true); };
    addEventListener('unauthenticated', out);
    return () => removeEventListener('unauthenticated', out);
  }, []);
  useEffect(() => { if (me && me.role !== 'applicant') reload().catch(() => setDown(true)); }, [me?.id]);

  const shell = (node: ReactNode) => <Suspense fallback={<Loading />}>{node}</Suspense>;
  if (down && !boot) return <BootFailed onRetry={() => { setDown(false); refreshMe().then(() => reload()).catch(e => { if (e instanceof ApiError && e.status === 401) setMe(null); else setDown(true); }); }} />;

  // Open to everyone.
  let m: RegExpMatchArray | null;
  if ((m = path.match(/^\/apply\/([A-Za-z0-9]+)$/))) return shell(<Portal page="apply" programKey={m[1]} me={me ?? null} />);
  if (me === undefined) return <div className="h-dvh" aria-busy="true" />;
  if ((m = path.match(new RegExp(`^/f/${UUID}$`)))) return shell(<Public page="form" id={m[1]} me={me} />);
  if ((m = path.match(new RegExp(`^/e/${UUID}$`)))) return shell(<Public page="event" id={m[1]} me={me} />);
  if ((m = path.match(new RegExp(`^/e/${UUID}/signage$`)))) return shell(<EventSignage id={m[1]!} />);
  if ((m = path.match(new RegExp(`^/e/${UUID}/print$`)))) return shell(<EventPrint id={m[1]!} />);
  if ((m = path.match(new RegExp(`^/e/${UUID}/checkin$`)))) {
    if (!me) { navigate(`/login?next=${encodeURIComponent(path + location.search)}`, true); return null; }
    return shell(<SelfCheckin id={m[1]!} me={me} />);
  }
  if ((m = path.match(/^\/verify\/([0-9a-f-]{36}\.[0-9a-f]{20})$/))) return shell(<VerifyCertificate token={m[1]!} me={me} />);
  if ((m = path.match(/^\/p\/([a-z0-9-]{1,60})$/))) return shell(<SitePage key={m[1]} slug={m[1]!} me={me} />);
  if (path === '/status') return shell(<StatusPage me={me} />);
  if ((m = path.match(new RegExp(`^/certificate/${UUID}$`)))) {
    if (!me) { navigate(`/login?next=${encodeURIComponent(path)}`, true); return null; }
    return shell(<Certificate id={m[1]!} />);
  }
  if ((m = path.match(/^\/r\/([A-Za-z0-9]+)$/))) return shell(<Public page="catalog" catalogKey={m[1]} me={me} />);
  if (path === '/support') return shell(<Public page="support" me={me} />);
  if (path === '/calendar') return shell(<Public page="calendar" me={me} />);
  if (path === '/explore/mentors') return shell(<MentorDirectory me={me} />);
  if (path === '/explore/startups') return shell(<StartupDirectory me={me} />);
  if (path === '/login') {
    if (me) { navigate(new URLSearchParams(location.search).get('next') || (me.role === 'applicant' ? '/portal' : '/'), true); return null; }
    return shell(<Login />);
  }
  if (path === '/portal') {
    if (!me) { navigate('/login?next=/portal', true); return null; }
    return shell(<Portal page="portal" me={me} />);
  }
  if (path === '/account' && me?.role === 'applicant') return shell(
    <AppContext.Provider value={{ me, boot: { programs: [], spaces: [], users: [], templates: [], fieldTypes: [] }, reload, mail, refreshMe }}>
      <PublicFrame me={me}><Account me={me} framed /></PublicFrame>
    </AppContext.Provider>,
  );
  // People who are not staff see the public site, never the workspace. A workspace link opened while signed out asks for
  // sign-in and comes back; one opened by a participant goes to their portal and says why.
  if (me === null && path !== '/' && path !== '/explore') { navigate(`/login?next=${encodeURIComponent(path + location.search)}`, true); return null; }
  if (me?.role === 'applicant' && path !== '/' && path !== '/explore') return <NoAccess what="This page" need="Nasscom staff" to="/portal" />;
  if (!me || me.role === 'applicant' || path === '/explore') return shell(<Public page="home" me={me} />);

  let page: ReactNode;
  if (path === '/') page = <Home />;
  else if (path === '/organizations') page = <Organizations />;
  else if ((m = path.match(new RegExp(`^/organizations/${UUID}$`)))) page = <Organization key={m[1]} id={m[1]} />;
  else if (path === '/people') page = <People />;
  else if ((m = path.match(new RegExp(`^/people/${UUID}$`)))) page = <Person key={m[1]} id={m[1]} />;
  else if (path === '/teams') page = <Teams />;
  else if (path.startsWith('/directory/')) page = <DirectoryIntel key={path} path={path} />;
  else if (path === '/programs' || path.startsWith('/programs/')) page = <Programs path={path} />;
  else if (path === '/campaigns' || path.startsWith('/campaigns/')) page = <Campaigns path={path} />;
  else if (path === '/startups' || path.startsWith('/startups/')) page = <Startups path={path} />;
  else if (path === '/mentoring' || path.startsWith('/mentoring/')) page = <Mentoring path={path} />;
  else if (path === '/forms' || path.startsWith('/forms/')) page = <Forms path={path} />;
  else if (path === '/events' || path.startsWith('/events/')) page = <Events path={path} />;
  else if (path === '/funding' || path.startsWith('/funding/')) page = <Funding path={path} />;
  else if (path === '/insights' || path.startsWith('/insights/')) page = <Insights key={path} path={path} />;
  else if (path === '/assistant' || path.startsWith('/assistant/')) page = <Assistant path={path} />;
  else if (path === '/deals' || path.startsWith('/deals/')) page = <Deals path={path} />;
  else if (path === '/grievances' || path === '/noticeboard' || path === '/resources') page = <Tools path={path} />;
  else if (path === '/learning' || path.startsWith('/learning/')) page = <Learning path={path} />;
  else if (/^\/(mail|grants|usecases)$/.test(path) || path.startsWith('/s/')) page = <SpacePage path={path} />;
  else if (path.startsWith('/admin/')) page = <Admin path={path} />;
  else if (path === '/setup' || path.startsWith('/setup/')) page = <Setup path={path} />;
  else if (path === '/announcements' || path.startsWith('/announcements/')) page = <Announcements key={path} path={path} />;
  else if (path === '/groups' || path.startsWith('/groups/')) page = <Groups key={path} path={path} />;
  else if (path === '/mail-templates' || path.startsWith('/mail-templates/')) page = <MailTemplates key={path} path={path} />;
  else if (path === '/tasks') page = <Tasks />;
  else if (path === '/inbox' || path.startsWith('/inbox/')) page = <Inbox path={path} />;
  else if (path === '/notifications') page = <Notifications />;
  else if (path === '/account') page = <Account me={me} />;
  else if (path === '/functions') page = <Functions />;
  else page = <NotFound />;

  return (
    <AppContext.Provider value={{ me, boot: boot ?? { programs: [], spaces: [], users: [], templates: [], fieldTypes: [] }, reload, mail, refreshMe }}>
      <SidebarProvider>
        <AppSidebar loading={!boot} />
        <SidebarInset className="min-w-0">
          <SiteHeader />
          <div id="main" className="min-w-0 flex-1">{boot ? shell(page) : <Loading />}</div>
        </SidebarInset>
      </SidebarProvider>
      <CommandPalette />
    </AppContext.Provider>
  );
}

/** Shown when onenasscom cannot load at all: what to try, in order, and where to see whether the service is up. */
function BootFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-3 p-6">
      <h1 className="text-base font-medium">onenasscom could not load</h1>
      <p className="text-sm text-muted-foreground">Nothing you saved is lost. Try these in order:</p>
      <ol className="list-decimal space-y-1 ps-5 text-sm">
        <li>Check your internet connection, then select Try again.</li>
        <li>Reload the page (Ctrl R, or Cmd R on a Mac).</li>
        <li>Sign out and sign in again.</li>
        <li>If it still fails, the service may be down: <a className="underline underline-offset-4" href="/api/health" target="_blank" rel="noopener">check the service status</a>.</li>
      </ol>
      <div className="flex gap-2 pt-2"><button type="button" className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground" onClick={onRetry}>Try again</button>
        <button type="button" className="h-9 rounded-md border px-4 text-sm" onClick={() => fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' }).finally(() => location.assign('/login'))}>Sign out</button></div>
    </main>
  );
}

showFullTextOnHover();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DirectionProvider dir="ltr">
      <TooltipProvider delayDuration={300}>
        <App />
        <Toaster position="bottom-right" closeButton />
      </TooltipProvider>
    </DirectionProvider>
  </StrictMode>,
);
