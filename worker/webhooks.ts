import { Env, hmac, now } from './util';

// Webhooks (feature repository: setup.api). Each delivery is a POST of JSON signed with the hook's secret:
// header x-onenasscom-signature = sha256=<hex HMAC of the body>. A slow receiver is given four seconds; the result is
// logged (the last 50 per hook) and a hook that fails 20 times in a row is switched off.

export async function fireWebhooks(env: Env, topic: string, eventId: string | null, data: unknown) {
  const { results } = await env.DB.prepare('SELECT id, url, secret FROM webhooks WHERE active = 1 AND (event_id IS NULL OR event_id = ?)').bind(eventId).all<any>();
  await Promise.all(results.map(h => deliver(env, h, topic, data)));
}

export async function deliver(env: Env, h: { id: string; url: string; secret: string }, topic: string, data: unknown) {
  const payload = JSON.stringify({ topic, sent_at: new Date().toISOString(), data });
  let status: number | null = null, error = '';
  try {
    const res = await fetch(h.url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(4000),
      headers: { 'content-type': 'application/json', 'user-agent': 'onenasscom-webhooks', 'x-onenasscom-topic': topic, 'x-onenasscom-signature': `sha256=${await hmac(h.secret, payload)}` }, body: payload });
    status = res.status;
    if (!res.ok) error = `The receiver answered ${res.status}`;
  } catch (e: any) { error = e?.name === 'TimeoutError' ? 'No answer within 4 seconds' : 'Could not connect'; }
  const okay = !error, t = now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO webhook_deliveries (webhook_id,topic,status,error,at) VALUES (?,?,?,?,?)').bind(h.id, topic, status, error, t),
    env.DB.prepare('DELETE FROM webhook_deliveries WHERE webhook_id = ? AND id <= (SELECT id FROM webhook_deliveries WHERE webhook_id = ? ORDER BY id DESC LIMIT 1 OFFSET 50)').bind(h.id, h.id),
    env.DB.prepare(`UPDATE webhooks SET last_status = ?, last_at = ?, failures = ${okay ? '0' : 'failures + 1'}, active = CASE WHEN ${okay ? 0 : 1} AND failures + 1 >= 20 THEN 0 ELSE active END WHERE id = ?`).bind(status, t, h.id),
  ]);
  return { ok: okay, status, error };
}
