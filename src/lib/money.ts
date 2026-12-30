import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

// Money display (feature directory.money): rupees in lakh and crore, other currencies in thousands, millions and billions,
// and a currency switch that restates amounts only with a rate an admin has entered (never a guessed rate).

import { compact, convert, full, type Rate } from '@/lib/money-format';
export { compact, convert, full, type Rate };

let cache: Promise<Rate[]> | null = null;
export const loadRates = (fresh = false) => (cache = !cache || fresh ? api<{ rates: Rate[] }>('/api/directory/fx').then(r => r.rates).catch(() => []) : cache);

/** Display currency and number format (remembered per browser, applied to every amount on screen) and the rates to restate with. */
export function useMoney() {
  const [rates, setRates] = useState<Rate[]>([]);
  const [show, setShowState] = useState(() => localStorage.getItem('money:show') || 'INR');
  const [format, setFormatState] = useState<'compact' | 'full'>(() => localStorage.getItem('money:format') === 'full' ? 'full' : 'compact');
  useEffect(() => {
    loadRates().then(setRates);
    const sync = () => { setShowState(localStorage.getItem('money:show') || 'INR'); setFormatState(localStorage.getItem('money:format') === 'full' ? 'full' : 'compact'); };
    window.addEventListener('money-changed', sync);
    return () => window.removeEventListener('money-changed', sync);
  }, []);
  const setShow = (c: string) => { localStorage.setItem('money:show', c); window.dispatchEvent(new Event('money-changed')); };
  const setFormat = (f: 'compact' | 'full') => { localStorage.setItem('money:format', f); window.dispatchEvent(new Event('money-changed')); };
  const out = (n: number, c: string) => format === 'full' ? full(n, c) : compact(n, c);
  /** Amount in the display currency, or in its own currency (flagged) when no rate is set. */
  const fmt = (amount: number | null | undefined, currency = 'INR') => {
    if (amount == null) return { text: '', converted: false, missing: false };
    const c = convert(amount, currency, show, rates);
    return c == null ? { text: out(amount, currency), converted: false, missing: currency !== show } : { text: out(c, show), converted: currency !== show, missing: false };
  };
  const rateFor = (c: string) => rates.find(r => r.currency === c);
  /** A rupee figure (as the server totals them) in the display currency and format. */
  const fromInr = (inr: number | null | undefined) => inr == null ? '' : fmt(inr, 'INR').text;
  return { rates, show, setShow, format, setFormat, fmt, fromInr, rateFor, reload: () => loadRates(true).then(setRates) };
}
