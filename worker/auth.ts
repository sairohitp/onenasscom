import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Role, User } from './access';
import { audit, body, clientIp, EMAIL_RE, Env, HttpError, json, list, now, randomToken, safeEqual, sha256, uid } from './util';
import { sendOtp } from './mail';

const COOKIE = '__Host-sid';
const SESSION_MS = 12 * 60 * 60 * 1000;   // absolute lifetime: sign in again every 12 hours
const FLOW_MS = 10 * 60 * 1000;
const MS_CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

const PROVIDERS = {
  google: {
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    jwks: createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')),
    scope: 'openid email profile',
  },
  microsoft: {
    auth: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    jwks: createRemoteJWKSet(new URL('https://login.microsoftonline.com/common/discovery/v2.0/keys')),
    scope: 'openid email profile',
  },
} as const;
type Provider = keyof typeof PROVIDERS;

/** Only same-site relative paths are allowed as a post-login destination. */
export function safeNext(next: string | null | undefined) {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\') || next.length > 300) return '/';
  return next;
}

function creds(env: Env, p: Provider) {
  const id = p === 'google' ? env.GOOGLE_CLIENT_ID : env.MS_CLIENT_ID;
  const secret = p === 'google' ? env.GOOGLE_CLIENT_SECRET : env.MS_CLIENT_SECRET;
  if (!id || !secret) throw new HttpError(503, `${p === 'google' ? 'Google' : 'Microsoft'} sign-in is not configured yet`);
  return { id, secret };
}

const redirectUri = (env: Env, p: Provider) => `${env.APP_ORIGIN}/auth/callback/${p}`;
const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function startOAuth(env: Env, p: Provider, next: string) {
  const { id } = creds(env, p);
  const state = randomToken(), verifier = randomToken(48), nonce = randomToken();
  await env.DB.prepare('INSERT INTO auth_flows (id,kind,verifier,nonce,next,expires_at) VALUES (?,?,?,?,?,?)')
    .bind(state, p, verifier, nonce, next, now() + FLOW_MS).run();
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const u = new URL(PROVIDERS[p].auth);
  u.search = new URLSearchParams({
    client_id: id, response_type: 'code', redirect_uri: redirectUri(env, p), scope: PROVIDERS[p].scope,
    state, nonce, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
  }).toString();
  return Response.redirect(u.toString(), 302);
}

async function finishOAuth(env: Env, req: Request, p: Provider) {
  const url = new URL(req.url);
  const state = url.searchParams.get('state') || '', code = url.searchParams.get('code') || '';
  if (url.searchParams.get('error')) throw new HttpError(401, 'Sign-in was cancelled');
  const flow = await env.DB.prepare('DELETE FROM auth_flows WHERE id = ? AND kind = ? RETURNING *').bind(state, p).first<any>();
  if (!flow || flow.expires_at < now() || !code) throw new HttpError(401, 'Sign-in link expired. Please try again.');
  const { id, secret } = creds(env, p);
  const res = await fetch(PROVIDERS[p].token, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(env, p), client_id: id, client_secret: secret, code_verifier: flow.verifier }),
  });
  const tok = await res.json<any>();
  if (!res.ok || !tok.id_token) throw new HttpError(401, 'Sign-in failed');

  // Signature, audience, expiry and nonce are all checked; issuer is checked per provider below.
  const { payload: c } = await jwtVerify(tok.id_token, PROVIDERS[p].jwks, { audience: id, clockTolerance: 60 }) as { payload: any };
  if (c.nonce !== flow.nonce) throw new HttpError(401, 'Sign-in failed');

  let email: string, staffVerified = false;
  if (p === 'google') {
    if (!['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) || c.email_verified !== true) throw new HttpError(401, 'Google account email is not verified');
    email = c.email;
  } else {
    if (c.iss !== `https://login.microsoftonline.com/${c.tid}/v2.0`) throw new HttpError(401, 'Sign-in failed');
    // Email claims from other Microsoft tenants are not verified (the "nOAuth" issue), so only the
    // staff tenant and personal Microsoft accounts are trusted.
    if (c.tid === env.MS_TENANT_ID) { email = c.preferred_username || c.email; staffVerified = true; }
    else if (c.tid === MS_CONSUMER_TENANT) email = c.email || c.preferred_username;
    else throw new HttpError(403, 'This Microsoft organisation is not allowed. Use Google or an email code instead.');
  }
  if (!email || !EMAIL_RE.test(email)) throw new HttpError(401, 'No email address on this account');
  const user = await resolveUser(env, email.toLowerCase(), c.name || '', flow.next, staffVerified, p);
  return login(env, req, user, flow.next, p);
}

/** Finds or creates the account an identity maps to. Uninvited non-staff emails may only become applicants. */
async function resolveUser(env: Env, email: string, name: string, next: string, staffTenant: boolean, via: string) {
  const existing = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<any>();
  if (existing) {
    if (existing.disabled) throw new HttpError(403, 'Your access has been turned off. Contact an administrator.');
    return existing;
  }
  const domain = email.split('@')[1];
  let role: Role | null = null;
  if (list(env.OWNER_EMAILS).includes(email)) role = 'owner';
  else if (list(env.STAFF_DOMAINS).includes(domain) && (staffTenant || via !== 'microsoft')) role = (env.STAFF_DEFAULT_ROLE as Role) || 'member';
  else if (next.startsWith('/apply') || next.startsWith('/portal')) role = 'applicant';
  if (!role) throw new HttpError(403, 'This account has not been invited. Ask an administrator to add you.');
  const user = { id: uid(), email, name: name || email.split('@')[0], role, created_at: now() };
  await env.DB.prepare('INSERT INTO users (id,email,name,role,created_at) VALUES (?,?,?,?,?)').bind(user.id, email, user.name, role, user.created_at).run();
  await audit(env, null, user.id, 'user.created', email, { role, via });
  return user;
}

async function login(env: Env, req: Request, user: any, next: string, via: string) {
  const token = randomToken(), csrf = randomToken();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (id,user_id,csrf,expires_at,created_at,ip,ua) VALUES (?,?,?,?,?,?,?)')
      .bind(await sha256(token), user.id, csrf, now() + SESSION_MS, now(), clientIp(req), (req.headers.get('user-agent') || '').slice(0, 200)),
    env.DB.prepare('UPDATE users SET last_login = ? WHERE id = ?').bind(now(), user.id),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()),
    env.DB.prepare('DELETE FROM auth_flows WHERE expires_at < ?').bind(now()),
  ]);
  await audit(env, req, user.id, 'auth.login', user.email, via);
  const dest = user.role === 'applicant' && !next.startsWith('/apply') ? '/portal' : next;
  return new Response(null, {
    status: 302,
    headers: { location: dest, 'set-cookie': `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_MS / 1000}` },
  });
}

export async function currentUser(env: Env, req: Request): Promise<User | null> {
  const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)__Host-sid=([A-Za-z0-9_-]{20,})/);
  if (!m) return null;
  const row = await env.DB.prepare(
    'SELECT u.id, u.email, u.name, u.role, u.disabled, s.csrf, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?'
  ).bind(await sha256(m[1])).first<any>();
  if (!row || row.disabled || row.expires_at < now()) return null;
  return { id: row.id, email: row.email, name: row.name, role: row.role, csrf: row.csrf };
}

export async function handleAuth(env: Env, req: Request, path: string): Promise<Response> {
  const url = new URL(req.url);
  const next = safeNext(url.searchParams.get('next'));
  if (req.method === 'GET' && (path === '/auth/google' || path === '/auth/microsoft')) return startOAuth(env, path.slice(6) as Provider, next);
  const cb = path.match(/^\/auth\/callback\/(google|microsoft)$/);
  if (req.method === 'GET' && cb) return finishOAuth(env, req, cb[1] as Provider);

  if (req.method === 'POST' && path === '/auth/email/start') {
    const b = await body(req);
    const email = String(b.email || '').trim().toLowerCase(), nx = safeNext(b.next);
    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address');
    if (env.AUTH_LIMIT && !(await env.AUTH_LIMIT.limit({ key: `otp:${email}` })).success) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
    const flowId = randomToken(), code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
    const known = await env.DB.prepare('SELECT 1 FROM users WHERE email = ? AND disabled = 0').bind(email).first();
    const eligible = known || nx.startsWith('/apply') || nx.startsWith('/portal') || list(env.STAFF_DOMAINS).includes(email.split('@')[1]) || list(env.OWNER_EMAILS).includes(email);
    await env.DB.prepare('INSERT INTO auth_flows (id,kind,email,code_hash,next,expires_at) VALUES (?,?,?,?,?,?)')
      .bind(await sha256(flowId), 'email', email, await sha256(`${flowId}:${code}:${env.SESSION_SECRET}`), nx, now() + FLOW_MS).run();
    // Same answer whether or not the address is eligible, so the form cannot be used to discover accounts.
    if (eligible) await sendOtp(env, email, code);
    return json({ flow: flowId });
  }
  if (req.method === 'POST' && path === '/auth/email/verify') {
    const b = await body(req);
    const flowId = String(b.flow || ''), code = String(b.code || '').replace(/\D/g, '');
    const key = await sha256(flowId);
    const flow = await env.DB.prepare("UPDATE auth_flows SET attempts = attempts + 1 WHERE id = ? AND kind = 'email' RETURNING *").bind(key).first<any>();
    if (!flow || flow.expires_at < now() || flow.attempts > 5) throw new HttpError(401, 'This code has expired. Request a new one.');
    if (!safeEqual(flow.code_hash, await sha256(`${flowId}:${code}:${env.SESSION_SECRET}`))) throw new HttpError(401, 'That code is not right. Check the email and try again.');
    await env.DB.prepare('DELETE FROM auth_flows WHERE id = ?').bind(key).run();
    const user = await resolveUser(env, flow.email, '', flow.next, false, 'email');
    const r = await login(env, req, user, flow.next, 'email');
    return json({ next: r.headers.get('location') }, 200, { 'set-cookie': r.headers.get('set-cookie')! });
  }
  if (req.method === 'POST' && path === '/auth/logout') {
    const m = (req.headers.get('cookie') || '').match(/__Host-sid=([A-Za-z0-9_-]+)/);
    if (m) await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256(m[1])).run();
    return json({ ok: true }, 200, { 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });
  }
  // Local development only: needs DEV_LOGIN=1 (set in .dev.vars, never in production) and a localhost URL.
  if (req.method === 'GET' && path === '/auth/dev' && env.DEV_LOGIN === '1' && ['localhost', '127.0.0.1'].includes(url.hostname)) {
    const email = (url.searchParams.get('email') || 'owner@nasscom.in').toLowerCase();
    let user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<any>();
    if (!user) {
      user = { id: uid(), email, name: email.split('@')[0], role: url.searchParams.get('role') || 'owner' };
      await env.DB.prepare('INSERT INTO users (id,email,name,role,created_at) VALUES (?,?,?,?,?)').bind(user.id, email, user.name, user.role, now()).run();
    }
    return login(env, req, user, next, 'dev');
  }
  throw new HttpError(404, 'Not found');
}
