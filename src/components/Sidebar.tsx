import { useState } from 'preact/hooks';
import { post } from '../api';
import { ChevronDown, ChevronRight, Globe, House, LogOut, ScrollText, Search, SpaceIcon, Users } from '../icons';
import { cx, fail, initials, linkClick, ROLE_LABEL, Space, useLocation } from '../lib';
import { useApp } from '../main';

export const SECTIONS: [string, string][] = [['programs', 'Programs'], ['campaigns', 'Campaigns'], ['crm', 'CRM'], ['startups', 'Startups'], ['forms', 'Forms and surveys'], ['repositories', 'Public repositories'], ['trackers', 'Trackers']];
const KEY = 'nav-collapsed';

export const openPalette = () => dispatchEvent(new CustomEvent('palette'));

function Nav({ to, children, active }: { to: string; children: any; active: boolean }) {
  return <a href={to} class={cx('nav', active && 'active')} aria-current={active ? 'page' : undefined} onClick={e => linkClick(e, to)}>{children}</a>;
}

export function Sidebar({ current }: { current?: Space }) {
  const { me, boot } = useApp();
  const { path } = useLocation();
  const admin = me.role === 'owner' || me.role === 'admin';
  const [closed, setClosed] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } });
  const toggle = (k: string) => {
    const next = closed.includes(k) ? closed.filter(x => x !== k) : [...closed, k];
    setClosed(next); localStorage.setItem(KEY, JSON.stringify(next));
  };
  const Group = ({ id, label, children }: { id: string; label: string; children: any }) => {
    const open = !closed.includes(id);
    return (
      <div class="nav-group">
        <button class="nav-label" aria-expanded={open} onClick={() => toggle(id)}>
          {label}{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        {open && children}
      </div>
    );
  };

  return (
    <nav class="sidebar" aria-label="Main">
      <div class="brand"><span class="brand-mark" aria-hidden="true">1</span><span class="truncate">OneNasscom</span></div>
      <button class="quick-search" onClick={openPalette}><Search size={15} /> Quick search…<kbd>⌘K</kbd></button>
      <Nav to="/" active={path === '/'}><House size={16} /> Home</Nav>

      {SECTIONS.map(([kind, label]) => {
        const list = boot.spaces.filter(s => s.section === kind);
        if (!list.length) return null;
        return (
          <Group key={kind} id={kind} label={label}>
            {list.map(s => (
              <Nav key={s.id} to={`/s/${s.id}`} active={current?.id === s.id}>
                <SpaceIcon icon={s.icon} color={s.color} size={15} /> <span class="truncate" title={s.name}>{s.name}</span>
                <span class="nav-count">{(s.total ?? 0).toLocaleString('en-IN')}</span>
              </Nav>
            ))}
          </Group>
        );
      })}

      {admin && (
        <Group id="admin" label="Manage">
          <Nav to="/admin/people" active={path === '/admin/people'}><Users size={16} /> People and access</Nav>
          <Nav to="/admin/audit" active={path === '/admin/audit'}><ScrollText size={16} /> Audit log</Nav>
          <a class="nav" href="/explore" target="_blank" rel="noopener"><Globe size={16} /> Public site</a>
        </Group>
      )}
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
