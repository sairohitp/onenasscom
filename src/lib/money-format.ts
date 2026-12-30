// Pure money formatting, kept apart from React so it can be unit tested.

export type Rate = { currency: string; inr: number; as_of: string; updated_by_name?: string };
const SYMBOL: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', SGD: 'S$', AED: 'AED ', JPY: '¥' };
const trim = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: n >= 100 ? 0 : n >= 10 ? 1 : 2 });

/** 12500000 INR -> ₹1.25 Cr; 2400000 USD -> $2.4M. */
export function compact(amount: number | null | undefined, currency = 'INR') {
  if (amount == null || !Number.isFinite(amount)) return '';
  const s = SYMBOL[currency] ?? `${currency} `, a = Math.abs(amount), sign = amount < 0 ? '-' : '';
  if (currency === 'INR') {
    if (a >= 1e7) return `${sign}${s}${trim(a / 1e7)} Cr`;
    if (a >= 1e5) return `${sign}${s}${trim(a / 1e5)} L`;
    return `${sign}${s}${a.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  }
  if (a >= 1e9) return `${sign}${s}${trim(a / 1e9)}B`;
  if (a >= 1e6) return `${sign}${s}${trim(a / 1e6)}M`;
  if (a >= 1e3) return `${sign}${s}${trim(a / 1e3)}K`;
  return `${sign}${s}${trim(a)}`;
}

/** Full figure with grouping: 12500000 INR -> ₹1,25,00,000; 2400000 USD -> $2,400,000. */
export function full(amount: number | null | undefined, currency = 'INR') {
  if (amount == null || !Number.isFinite(amount)) return '';
  const s = SYMBOL[currency] ?? `${currency} `;
  return `${amount < 0 ? '-' : ''}${s}${Math.abs(amount).toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US', { maximumFractionDigits: 0 })}`;
}

/** Converts between currencies through rupees; null when a rate is missing. */
export function convert(amount: number, from: string, to: string, rates: Rate[]) {
  if (from === to) return amount;
  const inr = (c: string) => c === 'INR' ? 1 : rates.find(r => r.currency === c)?.inr;
  const a = inr(from), b = inr(to);
  return a && b ? amount * a / b : null;
}
