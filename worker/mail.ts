import { Env, HttpError, hmac, now, safeEqual } from './util';

/** Sign-in codes go through Cloudflare Email Sending (transactional mail only). */
export async function sendOtp(env: Env, to: string, code: string) {
  if (!env.EMAIL || !env.MAIL_FROM) throw new HttpError(503, 'Email codes are not set up yet. Use Microsoft or Google sign-in.');
  try {
    await env.EMAIL.send({
      to, from: { email: env.MAIL_FROM, name: env.APP_NAME },
      subject: `${code} is your ${env.APP_NAME} sign-in code`,
      text: `Your sign-in code is ${code}.\n\nIt expires in 10 minutes. If you did not ask for it, you can ignore this email.`,
    });
  } catch (e: any) {
    // shortcut: on the Workers Free plan only verified addresses can receive codes; upgrade to Workers Paid to lift this.
    if (e?.code === 'E_RECIPIENT_PLAN_RESTRICTED') throw new HttpError(403, 'We cannot email a code to this address yet. Check the address, or sign in with Microsoft or Google.');
    console.error('sendOtp failed', e?.code ?? e);
    throw new HttpError(502, 'We could not send the code. Please try again in a minute.');
  }
}

/** Replaces {{key}} with the item's value. Unknown keys become empty, so a typo never leaks template syntax. */
export function render(template: string, item: { title: string; data: Record<string, unknown> }) {
  return template.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_, k: string) => {
    const v = k === 'title' || k === 'name' && item.data.name === undefined ? item.title : item.data[k];
    return Array.isArray(v) ? v.join(', ') : v == null ? '' : String(v);
  });
}

export async function unsubscribeLink(env: Env, email: string) {
  const e = btoa(email.toLowerCase()).replace(/=+$/, '');
  return `${env.APP_ORIGIN}/u/${encodeURIComponent(e)}/${(await hmac(env.SESSION_SECRET || '', `unsub:${email.toLowerCase()}`)).slice(0, 32)}`;
}

export async function handleUnsubscribe(env: Env, req: Request, path: string) {
  const m = path.match(/^\/u\/([^/]+)\/([a-f0-9]{32})$/);
  let email = '';
  try { email = m ? atob(decodeURIComponent(m[1])).toLowerCase() : ''; } catch { /* invalid link */ }
  const ok = !!email && safeEqual(m![2], (await hmac(env.SESSION_SECRET || '', `unsub:${email}`)).slice(0, 32));
  const page = (msg: string, form = false) => new Response(
    `<!doctype html><meta name=viewport content="width=device-width"><title>Unsubscribe</title><body style="font:16px system-ui;max-width:420px;margin:15vh auto;padding:0 20px;color:#1d1d1f"><h1 style="font-size:22px">${msg}</h1>${form ? '<form method=post><button style="font:inherit;padding:10px 18px;border-radius:8px;border:0;background:#2c47c4;color:#fff;cursor:pointer">Unsubscribe</button></form>' : ''}</body>`,
    { headers: { 'content-type': 'text/html; charset=utf-8' } });
  if (!ok) return page('This link is not valid.');
  if (req.method === 'POST') {
    await env.DB.prepare('INSERT OR IGNORE INTO unsubscribes (email, at) VALUES (?, ?)').bind(email, now()).run();
    return page('You have been unsubscribed.');
  }
  return page(`Stop emails to ${email.replace(/[<>&"]/g, '')}?`, true);
}

// ---- Campaign delivery -------------------------------------------------------------------------

export const mailConfigured = (env: Env) => env.MAIL_PROVIDER === 'graph' && !!env.MS_CLIENT_ID && !!env.MS_CLIENT_SECRET && !!env.MS_TENANT_ID;

let graphToken: { value: string; exp: number } | null = null;
async function graph(env: Env) {
  if (graphToken && graphToken.exp > now() + 60_000) return graphToken.value;
  const r = await fetch(`https://login.microsoftonline.com/${env.MS_TENANT_ID}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.MS_CLIENT_ID!, client_secret: env.MS_CLIENT_SECRET!, scope: 'https://graph.microsoft.com/.default' }),
  });
  const t = await r.json<any>();
  if (!r.ok) throw new Error(`Graph token: ${t.error_description || r.status}`);
  graphToken = { value: t.access_token, exp: now() + t.expires_in * 1000 };
  return graphToken.value;
}

async function deliver(env: Env, sender: string, to: string, subject: string, text: string) {
  if (!mailConfigured(env)) throw new Error('Mail sender is not configured');
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`, {
    method: 'POST', headers: { authorization: `Bearer ${await graph(env)}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message: { subject, body: { contentType: 'Text', content: text }, toRecipients: [{ emailAddress: { address: to } }] }, saveToSentItems: true }),
  });
  if (r.status !== 202) throw new Error(`Graph ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

// shortcut: 25 messages per campaign per minute keeps each mailbox under Exchange's per-minute limit; move to Queues if volume grows.
const PER_TICK = 25;

/** Cron: sends the next batch of every campaign that is sending. */
export async function processCampaigns(env: Env) {
  const { results: campaigns } = await env.DB.prepare("SELECT * FROM campaigns WHERE status = 'sending'").all<any>();
  for (const c of campaigns) {
    const { results } = await env.DB.prepare(
      `SELECT r.item_id, r.email, i.title, i.data FROM campaign_recipients r JOIN items i ON i.id = r.item_id
       WHERE r.campaign_id = ? AND r.status = 'pending' LIMIT ?`).bind(c.id, PER_TICK).all<any>();
    if (!results.length) {
      await env.DB.prepare("UPDATE campaigns SET status = 'sent', sent_at = ? WHERE id = ?").bind(now(), c.id).run();
      continue;
    }
    for (const r of results) {
      let status = 'sent', error: string | null = null;
      try {
        if (await env.DB.prepare('SELECT 1 FROM unsubscribes WHERE email = ?').bind(r.email).first()) status = 'skipped';
        else {
          const item = { title: r.title, data: JSON.parse(r.data) };
          const text = `${render(c.body, item)}\n\n--\nTo stop receiving these emails: ${await unsubscribeLink(env, r.email)}`;
          await deliver(env, c.sender, r.email, render(c.subject, item), text);
        }
      } catch (e) { status = 'failed'; error = String((e as Error).message).slice(0, 300); }
      await env.DB.prepare('UPDATE campaign_recipients SET status = ?, error = ?, sent_at = ? WHERE campaign_id = ? AND item_id = ?')
        .bind(status, error, now(), c.id, r.item_id).run();
    }
  }
}

export async function sendTest(env: Env, sender: string, subject: string, text: string) {
  await deliver(env, sender, sender, `[Test] ${subject}`, text);
}
