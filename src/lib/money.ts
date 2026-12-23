import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

// Money display (feature directory.money): rupees in lakh and crore, other currencies in thousands, millions and billions,
// and a currency switch that restates amounts only with a rate an admin has entered (never a guessed rate).

import { compact, convert, type Rate } from '@/lib/money-format';
export { compact, convert, type Rate };

let cache: Promise<Rate[]> | null = null;
export const loadRates = (fresh = false) => (cache = !cache || fresh ? api<{ rates: Rate[] }>('/api/directory/fx').then(r => r.rates).catch(() => []) : cache);

/** Display currency (remembered per browser) and the rates to restate with. */
export function useMoney() {
  const [rates, setRates] = useState<Rate[]>([]);
  const [show, setShowState] = useState(() => localStorage.getItem('money:show') || 'INR');
  useEffect(() => { loadRates().then(setRates); }, []);
  const setShow = (c: string) => { localStorage.setItem('money:show', c); setShowState(c); };
  /** Amount in the display currency, or in its own currency (flagged) when no rate is set. */
  const fmt = (amount: number | null | undefined, currency = 'INR') => {
    if (amount == null) return { text: '', converted: false, missing: false };
    const c = convert(amount, currency, show, rates);
    return c == null ? { text: compact(amount, currency), converted: false, missing: currency !== show } : { text: compact(c, show), converted: currency !== show, missing: false };
  };
  const rateFor = (c: string) => rates.find(r => r.currency === c);
  return { rates, show, setShow, fmt, rateFor, reload: () => loadRates(true).then(setRates) };
}
