import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

/**
 * One list the server sends whole. reload() keeps the rows on screen until the new ones arrive, and an answer that comes back
 * after the address has changed is dropped.
 */
export function useRows<T, D = Record<string, any>>(url: string | null, key = 'rows') {
  const [data, setData] = useState<D | null>(null);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);
  const reload = useCallback(() => {
    if (!url) return Promise.resolve();
    const mine = ++turn.current;
    return api<D>(url).then(d => { if (mine === turn.current) { setData(d); setError(null); } }).catch(e => { if (mine === turn.current) setError((e as Error).message); });
  }, [url]);
  useEffect(() => { setData(null); setError(null); reload(); }, [reload]);
  return { data, rows: data ? (data as Record<string, any>)[key] as T[] : null, error, reload };
}
