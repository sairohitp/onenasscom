import { post } from '../api';
import { BookOpen, Building2, CalendarDays, ClipboardList, Globe, House, Layers, LogOut, Mail, Rocket, ScrollText, Search, Target, Trophy, Users } from '../icons';
import { cx, fail, initials, linkClick, ROLE_LABEL, Space, useLocation } from '../lib';
import { useApp } from '../main';

export const SECTIONS: [string, string][] = [['programs', 'Programs'], ['campaigns', 'Campaigns'], ['crm', 'CRM'], ['startups', 'Startups'], ['forms', 'Forms and surveys'], ['repositories', 'Public repositories'], ['trackers', 'Trackers']];

export const openPalette = () => dispatchEvent(new CustomEvent('palette'));

function Nav({ to, children, active }: { to: string; children: any; active: boolean }) {
  return <a href={to} class={cx('nav', active && 'active')} aria-current={active ? 'page' : undefined} onClick={e => linkClick(e, to)}>{children}</a>;
}

/** Functions only. Individual programs, campaigns and forms live inside their function: there are hundreds of them. */
export function Sidebar({ current }: { current?: Space }) {
  const { me, boot } = useApp();
  const { path } = useLocation();
  const admin = me.role === 'owner' || me.role === 'admin';
  const at = (p: string) => path === p || path.startsWith(p + '/');
  const byRole = (role: string) => boot.spaces.find(s => s.role === role);
  const spaceNav = (role: string, to: string, Icon: any, label: string) => {
    const s = byRole(role);
    return s && <Nav to={to} active={at(to) || current?.id === s.id}><Icon size={16} /> {label}</Nav>;
  };
  return (
    <nav class="sidebar" aria-label="Main">
      <div class="brand"><span class="truncate">onenasscom</span></div>
      <button class="quick-search" onClick={openPalette}><Search size={15} /> Quick search…<kbd>⌘K</kbd></button>
      <Nav to="/" active={path === '/'}><House size={16} /> Home</Nav>
      <div class="nav-label">Work</div>
      <Nav to="/programs" active={at('/programs') || (!!current?.program_id && current.role !== 'campaign')}><Layers size={16} /> Programs</Nav>
      <Nav to="/campaigns" active={at('/campaigns') || current?.role === 'campaign'}><Trophy size={16} /> Campaigns</Nav>
      <Nav to="/forms" active={at('/forms')}><ClipboardList size={16} /> Forms</Nav>
      <Nav to="/events" active={at('/events')}><CalendarDays size={16} /> Events</Nav>
      <div class="nav-label">Directory</div>
      {spaceNav('startups', '/startups', Rocket, 'Startups')}
      {spaceNav('corporates', '/corporates', Building2, 'Corporates')}
      {spaceNav('mailing', '/mail', Mail, 'Mail')}
      <div class="nav-label">Public</div>
      {spaceNav('grants', '/grants', BookOpen, 'Grants')}
      {spaceNav('usecases', '/usecases', Target, 'Use cases')}
      {admin && <>
        <div class="nav-label">Manage</div>
        <Nav to="/admin/people" active={path === '/admin/people'}><Users size={16} /> People and access</Nav>
        <Nav to="/admin/audit" active={path === '/admin/audit'}><ScrollText size={16} /> Audit log</Nav>
        <a class="nav" href="/explore" target="_blank" rel="noopener"><Globe size={16} /> Public site</a>
      </>}
    </nav>
  );
}

export function Topbar() {
  const { me } = useApp();
  return (
    <header class="topbar">
      <button class="top-btn" onClick={openPalette}><Search size={15} /> Search</button>
      <span class="top-user" title={me.email}>
        <span class="avatar xs" aria-hidden="true">{initials(me.name)}</span>
        <span class="truncate">{me.name}</span><small>{ROLE_LABEL[me.role]}</small>
      </span>
      <button class="top-btn" title="Sign out" onClick={() => post('/auth/logout').then(() => location.assign('/login')).catch(fail)}><LogOut size={15} /> Sign out</button>
    </header>
  );
}
