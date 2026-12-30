import { useEffect, useState, type MouseEvent } from 'react';

// Plain History API routing: every view state that matters lives in the URL (deep links, Back works).
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(l => l());
export function navigate(to: string, replace = false) {
  if (to === location.pathname + location.search) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  notify();
  if (!replace) scrollTo(0, 0);
}
addEventListener('popstate', notify);

export function useLocation() {
  const [, set] = useState(0);
  useEffect(() => { const l = () => set(n => n + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  return { path: location.pathname, query: new URLSearchParams(location.search) };
}
/** Change parameters of the current address. An array repeats the parameter (any of these values). */
export function setQuery(values: Record<string, string | string[] | null | undefined>) {
  const q = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(values)) {
    q.delete(k);
    if (Array.isArray(v)) v.filter(Boolean).forEach(x => q.append(k, x)); else if (v != null && v !== '') q.set(k, v);
  }
  const s = q.toString();
  navigate(location.pathname + (s ? `?${s}` : ''), true);
}
/** For <a href> elements: client-side navigation that still lets people open links in a new tab. */
export function linkClick(e: MouseEvent, to: string) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  navigate(to);
}

/** The marketing source of an application link (?ref=), passed on so the visit is counted under its source. */
export const refParam = () => { const r = new URLSearchParams(location.search).get('ref'); return r ? `?ref=${encodeURIComponent(r.slice(0, 40))}` : ''; };
