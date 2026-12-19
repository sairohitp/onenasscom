import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../api';
import { Building2, CalendarDays, ClipboardList, House, Layers, Mail, Rocket, ScrollText, Search, Trophy, Users } from '../icons';
import { cx, navigate, recordPath, useKey } from '../lib';
import { useApp } from '../main';

type Entry = { id: string; label: string; hint?: string; icon: any; go: () => void };

/** ⌘K: jump to any space, page or record. */
export function Palette() {
  const { boot, me } = useApp();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<any[]>([]);
  const [idx, setIdx] = useState(0);
  const dlg = useRef<HTMLDialogElement>(null);
  const timer = useRef<number>(0);

  useKey(e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(o => !o); } });
  useEffect(() => { const h = () => setOpen(true); addEventListener('palette', h); return () => removeEventListener('palette', h); }, []);
  useEffect(() => { if (open) { setQ(''); setHits([]); setIdx(0); dlg.current?.showModal(); } else dlg.current?.close(); }, [open]);
  useEffect(() => {
    clearTimeout(timer.current); setIdx(0);
    if (q.trim().length < 2) { setHits([]); return; }
    timer.current = setTimeout(() => api(`/api/search?q=${encodeURIComponent(q)}`).then(r => setHits(r.results)).catch(() => {}), 150) as any;
  }, [q]);

  const go = (to: string) => { setOpen(false); navigate(to); };
  const admin = me.role === 'owner' || me.role === 'admin';
  const lq = q.toLowerCase();
  const fn = (id: string, label: string, to: string, Icon: any) => ({ id, label, icon: <Icon size={15} />, go: () => go(to) });
  const pages: Entry[] = ([
    fn('home', 'Home', '/', House), fn('programs', 'Programs', '/programs', Layers), fn('campaigns', 'Campaigns', '/campaigns', Trophy), fn('forms', 'Forms', '/forms', ClipboardList),
    fn('events', 'Events', '/events', CalendarDays), fn('startups', 'Startups', '/startups', Rocket), fn('corporates', 'Corporates', '/corporates', Building2), fn('mail', 'Mail', '/mail', Mail),
    ...boot.programs.map(p => ({ id: p.id, label: p.short, hint: 'Program', icon: <Layers size={15} />, go: () => go(`/programs/${p.id}`) })),
    ...boot.spaces.filter(s => s.role === 'campaign').map(s => ({ id: s.id, label: s.name, hint: 'Campaign', icon: <Trophy size={15} />, go: () => go(`/campaigns/${s.id}`) })),
    ...(admin ? [fn('people', 'People and access', '/admin/people', Users), fn('audit', 'Audit log', '/admin/audit', ScrollText)] : []),
  ] as Entry[]).filter(p => !lq || p.label.toLowerCase().includes(lq) || p.hint?.toLowerCase().includes(lq));
  const records: Entry[] = hits.map(h => { const s = boot.spaces.find(x => x.id === h.space_id); return { id: h.id, label: h.title, hint: h.space_name, icon: <Search size={14} />, go: () => go(recordPath(s, h.id, h.space_id)) }; });
  const all = [...pages.slice(0, q ? 5 : 20), ...records];

  return (
    <dialog ref={dlg} class="palette" onClose={() => setOpen(false)} aria-label="Search">
      <div class="palette-input"><Search size={16} />
        <input autoFocus placeholder="Search startups, corporates, records and pages" value={q} onInput={e => setQ(e.currentTarget.value)} aria-label="Search"
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setIdx(i => Math.min(i + 1, all.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setIdx(i => Math.max(i - 1, 0)); }
            if (e.key === 'Enter') all[idx]?.go();
          }} />
      </div>
      <ul class="palette-list" role="listbox">
        {all.map((e, i) => (
          <li key={e.id} role="option" aria-selected={i === idx}>
            <button class={cx(i === idx && 'sel')} onMouseEnter={() => setIdx(i)} onClick={e.go}>{e.icon}<span class="truncate grow">{e.label}</span>{e.hint && <span class="muted small">{e.hint}</span>}</button>
          </li>
        ))}
        {q.length >= 2 && !records.length && <li class="muted small pad">No records match “{q}”.</li>}
      </ul>
    </dialog>
  );
}
