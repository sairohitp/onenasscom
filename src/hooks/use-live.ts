import { useEffect, useRef } from 'react';

export type LiveMessage = { t: 'item' | 'removed' | 'space'; id?: string };

/** Live updates for one space over its websocket (Durable Object room). Reconnects with backoff; pings every 30 s. */
export function useLive(spaceId: string | null, onMessage: (m: LiveMessage) => void) {
  const cb = useRef(onMessage);
  cb.current = onMessage;
  useEffect(() => {
    if (!spaceId) return;
    let ws: WebSocket | null = null, closed = false, retry = 1000, ping = 0, timer = 0;
    const connect = () => {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/spaces/${spaceId}/live`);
      ws.onopen = () => { retry = 1000; ping = window.setInterval(() => ws?.readyState === 1 && ws.send('ping'), 30000); };
      ws.onmessage = e => { if (e.data !== 'pong') try { cb.current(JSON.parse(e.data)); } catch { /* ignore malformed */ } };
      ws.onclose = () => { clearInterval(ping); if (!closed) timer = window.setTimeout(connect, retry = Math.min(retry * 2, 30000)); };
    };
    connect();
    return () => { closed = true; clearInterval(ping); clearTimeout(timer); ws?.close(); };
  }, [spaceId]);
}
