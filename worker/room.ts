import { DurableObject } from 'cloudflare:workers';

/** One room per space: holds the open browser sockets and fans out every change. Access is checked before the upgrade reaches here. */
export class Room extends DurableObject {
  async fetch(req: Request) {
    if (req.headers.get('upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  broadcast(message: string) {
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(message); } catch { /* socket already closing */ }
    }
  }

  // Clients only listen; anything they send is ignored apart from keep-alive pings.
  webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) { if (msg === 'ping') ws.send('pong'); }
  webSocketClose(ws: WebSocket, code: number) { try { ws.close(code, 'closing'); } catch { /* already closed */ } }
}
