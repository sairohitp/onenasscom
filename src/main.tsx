import { createContext, render } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import { api, ApiError, setCsrf } from './api';
import { Me, navigate, Person, Space, useLocation, useToasts } from './lib';
import { Sidebar, Topbar } from './components/Sidebar';
import { Home } from './components/Home';
import { SpaceView } from './components/SpaceView';
import { SpaceSettings } from './components/SpaceSettings';
import { ImportWizard } from './components/ImportWizard';
import { Campaigns } from './components/Campaigns';
import { People, AuditLog } from './components/Admin';
import { Login } from './components/Login';
import { Apply, Portal } from './components/Portal';
import { PublicCatalog, PublicHome } from './components/Public';
import { Palette } from './components/Palette';
import './styles.css';

export type Boot = { spaces: Space[]; users: Person[]; templates: any[]; fieldTypes: string[] };
type AppCtx = { me: Me; boot: Boot; reload: () => Promise<void>; mail: boolean };
const Ctx = createContext<AppCtx>(null as any);
export const useApp = () => useContext(Ctx);

function App() {
  const { path } = useLocation();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [mail, setMail] = useState(false);
  const [boot, setBoot] = useState<Boot | null>(null);
  const toasts = useToasts();

  const reload = async () => { setBoot(await api<Boot>('/api/bootstrap')); };
  useEffect(() => {
    api('/api/me').then(r => { setCsrf(r.csrf); setMe(r.user); setMail(r.mail); }).catch((e: ApiError) => setMe(e.status === 401 ? null : undefined));
  }, []);
  useEffect(() => { if (me && me.role !== 'applicant') reload().catch(() => {}); }, [me?.id]);

  const toastLayer = <div class="toasts" role="status" aria-live="polite">{toasts.map(t => <div key={t.id} class={`toast ${t.kind}`}>{t.text}</div>)}</div>;
  const apply = path.match(/^\/apply\/([A-Za-z0-9]+)$/);

  // Public and applicant pages
  const catalog = path.match(/^\/r\/([A-Za-z0-9]+)$/);
  if (apply) return <>{<Apply programKey={apply[1]} me={me ?? null} />}{toastLayer}</>;
  if (me === undefined) return <div class="boot" aria-busy="true" />;
  // Public site: open to everyone. Users (front-facing) never see the workspace.
  if (catalog) return <>{<PublicCatalog catalogKey={catalog[1]} me={me} />}{toastLayer}</>;
  if (path === '/login') {
    if (me) { navigate(me.role === 'applicant' ? '/portal' : '/', true); return null; }
    return <>{<Login />}{toastLayer}</>;
  }
  if (me && path === '/portal') return <>{<Portal me={me} />}{toastLayer}</>;
  if (!me && path === '/portal') { navigate('/login?next=/portal', true); return null; }
  if (!me || me.role === 'applicant' || path === '/explore') return <>{<PublicHome me={me} />}{toastLayer}</>;
  if (!boot) return <div class="boot" aria-busy="true" />;

  const sp = path.match(/^\/s\/([0-9a-f-]{36})(?:\/(settings|import|campaigns))?$/);
  const space = sp ? boot.spaces.find(s => s.id === sp[1]) : undefined;
  let page;
  if (sp && !space) page = <div class="empty-page"><h1>Space not found</h1><p>It may have been archived, or you may not have access.</p></div>;
  else if (sp && sp[2] === 'settings') page = <SpaceSettings key={sp[1]} space={space!} />;
  else if (sp && sp[2] === 'import') page = <ImportWizard key={sp[1]} space={space!} />;
  else if (sp && sp[2] === 'campaigns') page = <Campaigns key={sp[1]} space={space!} />;
  else if (sp) page = <SpaceView key={sp[1]} space={space!} />;
  else if (path === '/admin/people') page = <People />;
  else if (path === '/admin/audit') page = <AuditLog />;
  else page = <Home />;

  return (
    <Ctx.Provider value={{ me, boot, reload, mail }}>
      <div class="shell">
        <Sidebar current={space} />
        <div class="column"><Topbar /><main class="page" id="main">{page}</main></div>
      </div>
      <Palette />
      {toastLayer}
    </Ctx.Provider>
  );
}

render(<App />, document.getElementById('app')!);
