import { fill } from './comms';
import { Env, HttpError, hmac, now, safeEqual } from './util';

/** Sign-in codes go through Cloudflare Email Sending (transactional mail only). */
export async function sendOtp(env: Env, to: string, code: string, kind: 'email' | 'reset' = 'email') {
  if (!env.EMAIL || !env.MAIL_FROM) throw new HttpError(503, 'Email codes are not set up yet. Use Microsoft or Google sign-in.');
  try {
    await env.EMAIL.send({
      to, from: { email: env.MAIL_FROM, name: env.APP_NAME },
      subject: kind === 'reset' ? `${code} is your ${env.APP_NAME} password reset code` : `${code} is your ${env.APP_NAME} sign-in code`,
      text: `${kind === 'reset' ? 'Your password reset code' : 'Your sign-in code'} is ${code}.\n\nIt expires in 10 minutes. If you did not ask for it, you can ignore this email; nothing has changed.`,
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

type Extra = { html?: boolean; cc?: string[]; bcc?: string[]; attachment?: { name: string; type: string; b64: string } | null };
const addr = (list: string[] = []) => list.map(address => ({ emailAddress: { address } }));
async function deliver(env: Env, sender: string, to: string, subject: string, content: string, x: Extra = {}) {
  if (!mailConfigured(env)) throw new Error('Mail sender is not configured');
  const message: any = { subject, body: { contentType: x.html ? 'HTML' : 'Text', content }, toRecipients: addr([to]), ccRecipients: addr(x.cc), bccRecipients: addr(x.bcc) };
  if (x.attachment) message.attachments = [{ '@odata.type': '#microsoft.graph.fileAttachment', name: x.attachment.name, contentType: x.attachment.type, contentBytes: x.attachment.b64 }];
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`, {
    method: 'POST', headers: { authorization: `Bearer ${await graph(env)}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message, saveToSentItems: true }), signal: AbortSignal.timeout(20_000),
  });
  if (r.status !== 202) throw new Error(`Graph ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

// shortcut: 25 messages per campaign per minute keeps each mailbox under Exchange's per-minute limit; move to Queues if volume grows.
const PER_TICK = 25;
// A claimed row (pending with sent_at set) whose tick died mid-send. After an hour it is marked failed rather than sent again:
// the provider may already have accepted it, and a duplicate to an external recipient is worse than a visible failure.
const CLAIM_MS = 60 * 60_000;
type Recipients = 'campaign_recipients' | 'announcement_recipients';
const reap = (env: Env, table: Recipients, key: string, id: string) => env.DB.prepare(
  `UPDATE ${table} SET status = 'failed', error = 'Interrupted while sending. Not sent again, so nobody receives it twice.' WHERE ${key} = ? AND status = 'pending' AND sent_at < ?`)
  .bind(id, now() - CLAIM_MS).run();
const inFlight = async (env: Env, table: Recipients, key: string, id: string) =>
  !!(await env.DB.prepare(`SELECT 1 FROM ${table} WHERE ${key} = ? AND status = 'pending' LIMIT 1`).bind(id).first());

/** Cron: sends the next batch of every campaign that is sending. */
export async function processCampaigns(env: Env) {
  const { results: campaigns } = await env.DB.prepare("SELECT * FROM campaigns WHERE status = 'sending'").all<any>();
  for (const c of campaigns) {
    await reap(env, 'campaign_recipients', 'campaign_id', c.id);
    // Claim before sending (sent_at set, status still pending): an overlapping or interrupted tick never sends a row twice.
    const { results: claimed } = await env.DB.prepare(
      `UPDATE campaign_recipients SET sent_at = ? WHERE (campaign_id, item_id) IN
         (SELECT campaign_id, item_id FROM campaign_recipients WHERE campaign_id = ? AND status = 'pending' AND sent_at IS NULL LIMIT ?) RETURNING item_id, email`)
      .bind(now(), c.id, PER_TICK).all<any>();
    const { results } = claimed.length ? await env.DB.prepare(`SELECT id AS item_id, title, data FROM items WHERE id IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(claimed.map(r => r.item_id))).all<any>() : { results: [] as any[] };
    const byItem = new Map(results.map(r => [r.item_id, r]));
    if (!claimed.length && !(await inFlight(env, 'campaign_recipients', 'campaign_id', c.id))) {
      await env.DB.prepare("UPDATE campaigns SET status = 'sent', sent_at = ? WHERE id = ?").bind(now(), c.id).run();
      continue;
    }
    for (const r of claimed) {
      let status = 'sent', error: string | null = null;
      try {
        const it = byItem.get(r.item_id);
        if (!it) status = 'skipped';   // the record was deleted after the send was queued
        else if (await env.DB.prepare('SELECT 1 FROM unsubscribes WHERE email = ?').bind(r.email).first()) status = 'skipped';
        else {
          const item = { title: it.title, data: JSON.parse(it.data) };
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

// ---- Announcements -----------------------------------------------------------------------------

const b64 = (buf: ArrayBuffer) => { let s = ''; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); };

/** The message one recipient gets: merge fields, an unsubscribe link (added when the design has none, FR-ANN-03), tracked links and an open pixel. */
export async function personalise(env: Env, html: string, vars: Record<string, unknown>, email: string, token: string) {
  const unsub = await unsubscribeLink(env, email);
  let out = fill(html, vars, true);
  out = /\{\{\s*unsubscribe\s*\}\}/i.test(out) ? out.replace(/\{\{\s*unsubscribe\s*\}\}/gi, unsub)
    : out + `<p style="font:12px sans-serif;color:#777;text-align:center;margin:24px 0">You received this from ${env.APP_NAME}. <a href="${unsub}" style="color:#777">Unsubscribe</a></p>`;
  out = out.replace(/href="(https?:\/\/[^"]+)"/g, (m, u: string) => u === unsub ? m : `href="${env.APP_ORIGIN}/m/c/${token}?u=${encodeURIComponent(u.replace(/&amp;/g, '&'))}"`);
  return out + `<img src="${env.APP_ORIGIN}/m/o/${token}" width="1" height="1" alt="" style="display:block;border:0">`;
}

/** Cron: the next batch of every announcement that is sending. */
export async function processAnnouncements(env: Env) {
  const { results: list } = await env.DB.prepare("SELECT * FROM announcements WHERE status = 'sending'").all<any>();
  for (const a of list) {
    await reap(env, 'announcement_recipients', 'announcement_id', a.id);
    const { results } = await env.DB.prepare(`UPDATE announcement_recipients SET sent_at = ? WHERE (announcement_id, email) IN
        (SELECT announcement_id, email FROM announcement_recipients WHERE announcement_id = ? AND status = 'pending' AND sent_at IS NULL LIMIT ?) RETURNING *`)
      .bind(now(), a.id, PER_TICK).all<any>();
    if (!results.length) { if (!(await inFlight(env, 'announcement_recipients', 'announcement_id', a.id))) await env.DB.prepare("UPDATE announcements SET status = 'sent' WHERE id = ?").bind(a.id).run(); continue; }
    let attachment: Extra['attachment'] = null;
    if (a.attachment_id && env.FILES) {
      const f = await env.DB.prepare('SELECT name, type FROM files WHERE id = ?').bind(a.attachment_id).first<any>();
      const obj = f && await env.FILES.get(a.attachment_id);
      if (obj) attachment = { name: f.name, type: f.type, b64: b64(await obj.arrayBuffer()) };
    }
    const cc = JSON.parse(a.cc || '[]'), bcc = JSON.parse(a.bcc || '[]');
    for (const r of results) {
      let status = 'sent', error: string | null = null;
      try {
        if (await env.DB.prepare('SELECT 1 FROM unsubscribes WHERE email = ?').bind(r.email).first()) status = 'suppressed';
        else {
          const vars = JSON.parse(r.vars || '{}');
          await deliver(env, a.sender, r.email, fill(a.subject, vars, false), await personalise(env, a.html, vars, r.email, r.token), { html: true, cc, bcc, attachment });
        }
      } catch (e) { status = 'failed'; error = String((e as Error).message).slice(0, 300); }
      await env.DB.prepare('UPDATE announcement_recipients SET status = ?, error = ?, sent_at = ? WHERE announcement_id = ? AND email = ?').bind(status, error, now(), a.id, r.email).run();
    }
  }
}

const PIXEL = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), c => c.charCodeAt(0));
/** /m/o/:token records an open; /m/c/:token?u= records a click and redirects, only to a link that is in that announcement. */
export async function handleTracking(env: Env, req: Request, path: string) {
  const m = path.match(/^\/m\/(o|c)\/([A-Za-z0-9_-]{10,40})$/);
  if (!m) return new Response('Not found', { status: 404 });
  const r = await env.DB.prepare('SELECT r.announcement_id, r.email, a.html FROM announcement_recipients r JOIN announcements a ON a.id = r.announcement_id WHERE r.token = ?').bind(m[2]).first<any>();
  if (m[1] === 'o') {
    if (r) await env.DB.prepare('UPDATE announcement_recipients SET opened_at = COALESCE(opened_at, ?) WHERE token = ?').bind(now(), m[2]).run();
    return new Response(PIXEL, { headers: { 'content-type': 'image/gif', 'cache-control': 'no-store' } });
  }
  const u = new URL(req.url).searchParams.get('u') || '';
  if (!r || !/^https?:\/\//.test(u) || !r.html.replace(/&amp;/g, '&').includes(u)) return new Response('This link is not valid.', { status: 404 });
  await env.DB.prepare('UPDATE announcement_recipients SET clicked_at = COALESCE(clicked_at, ?), opened_at = COALESCE(opened_at, ?) WHERE token = ?').bind(now(), now(), m[2]).run();
  return Response.redirect(u, 302);
}

/** One transactional message (tickets, replies, invitations) through Cloudflare Email Sending. Never throws: callers
 *  record the in-app side regardless, and report whether the mail left. */
/** Outgoing event and ticket email stays off until OUTBOUND_MAIL is set to "on". */
export const outboundMail = (env: Env) => env.OUTBOUND_MAIL === 'on';

export async function sendTransactional(env: Env, to: string, subject: string, text: string) {
  if (!outboundMail(env) || !env.EMAIL || !env.MAIL_FROM) return false;
  try { await env.EMAIL.send({ to, from: { email: env.MAIL_FROM, name: env.APP_NAME }, subject: subject.slice(0, 250), text }); return true; }
  catch (e: any) { console.error('sendTransactional failed', e?.code ?? e); return false; }
}
