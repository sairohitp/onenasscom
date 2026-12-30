import { useCallback, useEffect, useRef, useState } from 'react';

// Form drafts (feature repository: nfr.reliability): answers typed into a form are kept on this device for 24 hours,
// so a dropped connection or a closed tab does not lose them. Nothing is sent to the server until the form is submitted.

const DAY = 86_400_000, PREFIX = 'draft:', SWITCH = 'onenasscom:drafts';
type Draft = { at: number; data: [string, string][] };

/** The device-level switch on My data, Cookies and storage. On unless the person turned it off. */
export const draftsOn = () => { try { return localStorage.getItem(SWITCH) !== 'off'; } catch { return false; } };
export function setDraftsOn(on: boolean) {
  try {
    localStorage.setItem(SWITCH, on ? 'on' : 'off');
    if (!on) Object.keys(localStorage).filter(k => k.startsWith(PREFIX)).forEach(k => localStorage.removeItem(k));
  } catch { /* storage blocked: nothing kept anyway */ }
}

/** Drops drafts older than 24 hours. Runs once when the app loads. */
export function purgeDrafts(now = Date.now()) {
  try {
    for (const k of Object.keys(localStorage).filter(k => k.startsWith(PREFIX))) {
      const d = JSON.parse(localStorage.getItem(k) || 'null') as Draft | null;
      if (!d || now - d.at > DAY) localStorage.removeItem(k);
    }
  } catch { /* ignore */ }
}
purgeDrafts();

const setNative = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, v: string) => {
  // React tracks input values itself; set through the prototype's setter so its change handler sees the new value.
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};

/** Keeps the answers of the form inside the returned ref for 24 hours. `restored` is true when earlier answers came back. */
export function useFormDraft(key: string | undefined) {
  const box = useRef<HTMLDivElement>(null);
  const [restored, setRestored] = useState(false);
  const storeKey = key ? PREFIX + key : '';
  useEffect(() => {
    const root = box.current, form = root?.querySelector('form');
    if (!storeKey || !root || !form || !draftsOn()) return;
    try {
      const d = JSON.parse(localStorage.getItem(storeKey) || 'null') as Draft | null;
      if (d && Date.now() - d.at <= DAY && d.data.length) {
        for (const [name, value] of d.data) {
          const els = [...form.querySelectorAll<HTMLInputElement>(`[name="${CSS.escape(name)}"]`)];
          const box1 = els.find(e => (e.type === 'radio' || e.type === 'checkbox') && e.value === value);
          if (box1) { if (!box1.checked) box1.click(); }
          else if (els[0] && els[0].type !== 'file' && els[0].type !== 'radio' && els[0].type !== 'checkbox') setNative(els[0], value);
        }
        setRestored(true);
      } else if (d) localStorage.removeItem(storeKey);
    } catch { /* a broken draft is ignored */ }
    let timer = 0;
    const save = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const data = [...new FormData(form).entries()].filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== '');
        try { data.length ? localStorage.setItem(storeKey, JSON.stringify({ at: Date.now(), data } satisfies Draft)) : localStorage.removeItem(storeKey); } catch { /* storage full */ }
      }, 400);
    };
    root.addEventListener('input', save);
    root.addEventListener('change', save);
    return () => { clearTimeout(timer); root.removeEventListener('input', save); root.removeEventListener('change', save); };
  }, [storeKey]);
  const clear = useCallback(() => { if (storeKey) try { localStorage.removeItem(storeKey); } catch { /* ignore */ } setRestored(false); }, [storeKey]);
  return { box, restored, clear };
}
