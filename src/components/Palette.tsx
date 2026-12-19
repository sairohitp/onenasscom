import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../api';
import { House, ScrollText, Search, SpaceIcon, Users } from '../icons';
import { cx, navigate, useKey } from '../lib';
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
  const pages: Entry[] = ([
    { id: 'home', label: 'Home', icon: <House size={15} />, go: () => go('/') },
    ...boot.spaces.map(s => ({ id: s.id, label: s.name, hint: s.key, icon: <SpaceIcon icon={s.icon} color={s.color} size={11} />, go: () => go(`/s/${s.id}`) })),
    ...(admin ? [{ id: 'people', label: 'People and access', icon: <Users size={15} />, go: () => go('/admin/people') }, { id: 'audit', label: 'Audit log', icon: <ScrollText size={15} />, go: () => go('/admin/audit') }] : []),
  ] as Entry[]).filter(p => !lq || p.label.toLowerCase().includes(lq) || p.hint?.toLowerCase().includes(lq));
  const records: Entry[] = hits.map(h => ({ id: h.id, label: h.title, hint: h.ref, icon: <SpaceIcon icon={h.icon} color={h.color} size={11} />, go: () => go(`/s/${h.space_id}?item=${h.id}`) }));
  const all = [...pages.slice(0, q ? 5 : 20), ...records];

  return (
    <dialog ref={dlg} class="palette" onClose={() => setOpen(false)} aria-label="Search">
      <div class="palette-input"><Search size={16} />
        <input autoFocus placeholder="Search records, spaces and pages" value={q} onInput={e => setQ(e.currentTarget.value)} aria-label="Search"
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setIdx(i => Math.min(i + 1, all.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setIdx(i => Math.max(i - 1, 0)); }
            if (e.key === 'Enter') all[idx]?.go();
          }} />
      </div>
      <ul class="palette-list" role="listbox">
        {all.map((e, i) => (
          <li key={e.id} role="option" aria-selected={i === idx}>
            <button class={cx(i === idx && 'sel')} onMouseEnter={() => setIdx(i)} onClick={e.go}>{e.icon}<span class="truncate grow">{e.label}</span>{e.hint && <span class="ref">{e.hint}</span>}</button>
          </li>
        ))}
        {q.length >= 2 && !records.length && <li class="muted small pad">No records match “{q}”.</li>}
      </ul>
    </dialog>
  );
}
