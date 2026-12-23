import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Role, User } from './access';
import { audit, body, clientIp, EMAIL_RE, Env, HttpError, json, list, now, randomToken, safeEqual, sha256, uid } from './util';
import { sendOtp } from './mail';
import { checkSecondFactor } from './account';

const COOKIE = '__Host-sid';
const SESSION_MS = 12 * 60 * 60 * 1000;   // absolute lifetime: sign in again every 12 hours
const FLOW_MS = 10 * 60 * 1000;
const PBKDF2_ROUNDS = 100_000;          // the most Workers' Web Crypto allows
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

  let email: string;
  if (p === 'google') {
    if (!['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) || c.email_verified !== true) throw new HttpError(401, 'Google account email is not verified');
    email = c.email;
  } else {
    if (c.iss !== `https://login.microsoftonline.com/${c.tid}/v2.0`) throw new HttpError(401, 'Sign-in failed');
    // Email claims from other Microsoft tenants are not verified (the "nOAuth" issue), so only the
    // staff tenant and personal Microsoft accounts are trusted.
    if (c.tid === env.MS_TENANT_ID) { email = c.preferred_username || c.email; }
    else if (c.tid === MS_CONSUMER_TENANT) email = c.email || c.preferred_username;
    else throw new HttpError(403, 'This Microsoft organisation is not allowed. Use Google or an email code instead.');
  }
  if (!email || !EMAIL_RE.test(email)) throw new HttpError(401, 'No email address on this account');
  const user = await resolveUser(env, email.toLowerCase(), c.name || '', p);
  return login(env, req, user, flow.next, p);
}

/** Finds or creates the account an identity maps to. */
async function resolveUser(env: Env, email: string, name: string, via: string) {
  const existing = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<any>();
  if (existing) {
    if (existing.disabled) throw new HttpError(403, 'Your access has been turned off. Contact an administrator.');
    return existing;
  }
  // Every new sign-up is a front-facing user until the superadmin makes them an admin. OWNER_EMAILS are the superadmins.
  const role: Role = list(env.OWNER_EMAILS).includes(email) ? 'owner' : 'applicant';
  const user = { id: uid(), email, name: name || email.split('@')[0], role, created_at: now() };
  await env.DB.prepare('INSERT INTO users (id,email,name,role,created_at) VALUES (?,?,?,?,?)').bind(user.id, email, user.name, role, user.created_at).run();
  await audit(env, null, user.id, 'user.created', email, { role, via });
  return user;
}

async function login(env: Env, req: Request, user: any, next: string, via: string, secondDone = false) {
  // Two-step sign-in: the first factor only earns a short-lived step-up token; the session comes after the code (POST /auth/mfa).
  if (user.totp_on && !secondDone) {
    const t = randomToken();
    await env.DB.prepare("INSERT INTO auth_flows (id,kind,email,nonce,next,expires_at) VALUES (?,'mfa',?,?,?,?)").bind(await sha256(t), user.email, via, next, now() + FLOW_MS).run();
    return new Response(null, { status: 302, headers: { location: `/login?mfa=${t}&next=${encodeURIComponent(next)}` } });
  }
  const token = randomToken(), csrf = randomToken();
  const ua = (req.headers.get('user-agent') || '').slice(0, 200);
  // A sign-in from a browser not seen in 90 days tells the person in the app (no email), unless it is their first ever.
  const [seen, before] = await Promise.all([
    env.DB.prepare('SELECT 1 FROM logins WHERE user_id = ? AND ua = ? AND at > ? LIMIT 1').bind(user.id, ua, now() - 90 * 86400_000).first(),
    env.DB.prepare('SELECT 1 FROM logins WHERE user_id = ? LIMIT 1').bind(user.id).first(),
  ]);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (id,user_id,csrf,expires_at,created_at,ip,ua) VALUES (?,?,?,?,?,?,?)')
      .bind(await sha256(token), user.id, csrf, now() + SESSION_MS, now(), clientIp(req), ua),
    env.DB.prepare('UPDATE users SET last_login = ? WHERE id = ?').bind(now(), user.id),
    env.DB.prepare('INSERT INTO logins (user_id,method,ua,ip,at) VALUES (?,?,?,?,?)').bind(user.id, via, ua, clientIp(req), now()),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()),
    env.DB.prepare('DELETE FROM auth_flows WHERE expires_at < ?').bind(now()),
    ...(before && !seen ? [env.DB.prepare('INSERT INTO notifications (user_id,kind,title,body,link,at) VALUES (?,?,?,?,?,?)').bind(user.id, 'account', 'New sign-in to your account',
      `${browserName(ua)}, from ${clientIp(req) || 'an unknown address'}. If this was not you, change your password and end your other sessions under Account.`, '/account?tab=security', now())] : []),
  ]);
  await audit(env, req, user.id, 'auth.login', user.email, via);
  // Applicants go back to the public page they came from (an application, form, event or catalogue); anything else is the workspace, so the portal.
  const dest = user.role === 'applicant' && !/^\/(apply|f|e|r)\//.test(next) && next !== '/explore' ? '/portal' : next;
  return new Response(null, {
    status: 302,
    headers: { location: dest, 'set-cookie': `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_MS / 1000}` },
  });
}

/** "Chrome on Windows" from a user agent, for sign-in notices and the sessions list. */
export function browserName(ua: string) {
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'A browser';
  const o = /Windows/.test(ua) ? 'Windows' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /Linux/.test(ua) ? 'Linux' : '';
  return o ? `${b} on ${o}` : b;
}

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function pbkdf2(password: string, salt: Uint8Array, rounds: number) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, key, 256));
}
export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ROUNDS}$${hex(salt)}$${await pbkdf2(password, salt, PBKDF2_ROUNDS)}`;
}
async function checkPassword(password: string, stored: string | null) {
  // A missing hash still costs one derivation, so response time does not reveal whether an account has a password.
  const [, rounds, salt, hash] = (stored || `pbkdf2$${PBKDF2_ROUNDS}$${'0'.repeat(32)}$x`).split('$');
  const got = await pbkdf2(password, new Uint8Array(salt.match(/../g)!.map(h => parseInt(h, 16))), Number(rounds) || PBKDF2_ROUNDS);
  return !!stored && safeEqual(got, hash);
}

/** Length rules only (no composition rules), plus a check against known breached passwords. */
export async function validatePassword(password: string, email: string) {
  const local = email.split('@')[0].toLowerCase();
  if (password.length < 12) throw new HttpError(400, 'Use at least 12 characters. A short phrase works well.');
  if (password.length > 128) throw new HttpError(400, 'Use 128 characters or fewer.');
  if (local.length > 3 && password.toLowerCase().includes(local)) throw new HttpError(400, 'Do not use your email name in the password.');
  try {
    // k-anonymity range query: only the first five characters of the SHA-1 hash leave the server.
    const sha1 = hex(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(password))).toUpperCase();
    const res = await fetch(`https://api.pwnedpasswords.com/range/${sha1.slice(0, 5)}`, { headers: { 'add-padding': 'true' }, signal: AbortSignal.timeout(2500) });
    if (res.ok && (await res.text()).split('\n').some(l => l.startsWith(sha1.slice(5) + ':') && !l.trim().endsWith(':0'))) throw new HttpError(400, 'This password has appeared in a data breach. Choose another.');
  } catch (e) { if (e instanceof HttpError) throw e; /* fails open if the breach service is unreachable */ }
}

/** Carries a new session cookie into a JSON answer; none when sign-in still waits for the two-step code. */
const cookieOf = (r: Response): Record<string, string> => { const c = r.headers.get('set-cookie'); return c ? { 'set-cookie': c } : {}; };

async function setPassword(env: Env, userId: string, password: string) {
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET password_hash = ?, password_at = ? WHERE id = ?').bind(await hashPassword(password), now(), userId),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),   // signs out every other device
  ]);
}

/** Signed-in password change; the current password is needed once one is set. */
export async function changePassword(env: Env, req: Request, user: User, b: any) {
  const row = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first<any>();
  if (row?.password_hash && !(await checkPassword(String(b.current || ''), row.password_hash))) throw new HttpError(400, 'Your current password is not right.');
  const password = String(b.password || '');
  await validatePassword(password, user.email);
  await setPassword(env, user.id, password);
  await audit(env, req, user.id, 'auth.password_changed', user.email, null);
  const r = await login(env, req, { id: user.id, email: user.email, role: user.role }, '/me', 'password', true);   // already signed in, so no second step
  return json({ ok: true }, 200, cookieOf(r));
}

export async function currentUser(env: Env, req: Request): Promise<User | null> {
  const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)__Host-sid=([A-Za-z0-9_-]{20,})/);
  if (!m) return null;
  const sid = await sha256(m[1]);
  const row = await env.DB.prepare(
    'SELECT u.id, u.email, u.name, u.role, u.disabled, s.csrf, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?'
  ).bind(sid).first<any>();
  if (!row || row.disabled || row.expires_at < now()) return null;
  return { id: row.id, email: row.email, name: row.name, role: row.role, csrf: row.csrf, sid };
}

export async function handleAuth(env: Env, req: Request, path: string): Promise<Response> {
  const url = new URL(req.url);
  const next = safeNext(url.searchParams.get('next'));
  if (req.method === 'GET' && (path === '/auth/google' || path === '/auth/microsoft')) return startOAuth(env, path.slice(6) as Provider, next);
  const cb = path.match(/^\/auth\/callback\/(google|microsoft)$/);
  if (req.method === 'GET' && cb) return finishOAuth(env, req, cb[1] as Provider);

  if (req.method === 'POST' && path === '/auth/password') {
    const b = await body(req);
    const email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '').slice(0, 200);
    if (!EMAIL_RE.test(email) || !password) throw new HttpError(400, 'Enter your email and password');
    if (env.AUTH_LIMIT && (!(await env.AUTH_LIMIT.limit({ key: `pw:${email}` })).success || !(await env.AUTH_LIMIT.limit({ key: `pwip:${clientIp(req)}` })).success)) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
    const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<any>();
    if (!(await checkPassword(password, user?.password_hash ?? null))) {
      if (user) await audit(env, req, user.id, 'auth.password_failed', email, null);
      throw new HttpError(401, 'That email and password do not match. Try again, or use Forgot password.');
    }
    if (user.disabled) throw new HttpError(403, 'Your access has been turned off. Contact an administrator.');
    const r = await login(env, req, user, safeNext(b.next), 'password');
    return json({ next: r.headers.get('location') }, 200, cookieOf(r));
  }
  // Email codes serve two separate purposes, each its own flow: 'email' signs in; 'reset' proves the inbox so a password can be set.
  if (req.method === 'POST' && path === '/auth/email/start') {
    const b = await body(req);
    const email = String(b.email || '').trim().toLowerCase(), nx = safeNext(b.next), kind = b.purpose === 'reset' ? 'reset' : 'email';
    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address');
    if (env.AUTH_LIMIT && !(await env.AUTH_LIMIT.limit({ key: `otp:${email}` })).success) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
    const flowId = randomToken(), code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
    // Anyone may sign up (as a front-facing user); only turned-off accounts get no code.
    const eligible = !(await env.DB.prepare('SELECT 1 FROM users WHERE email = ? AND disabled = 1').bind(email).first());
    await env.DB.prepare('INSERT INTO auth_flows (id,kind,email,code_hash,next,expires_at) VALUES (?,?,?,?,?,?)')
      .bind(await sha256(flowId), kind, email, await sha256(`${flowId}:${code}:${env.SESSION_SECRET}`), nx, now() + FLOW_MS).run();
    // Same answer whether or not the address is eligible, so the form cannot be used to discover accounts.
    if (eligible) await sendOtp(env, email, code, kind);
    return json({ flow: flowId });
  }
  if (req.method === 'POST' && path === '/auth/email/verify') {
    const b = await body(req);
    const flowId = String(b.flow || ''), code = String(b.code || '').replace(/\D/g, '');
    const key = await sha256(flowId);
    const flow = await env.DB.prepare("UPDATE auth_flows SET attempts = attempts + 1 WHERE id = ? AND kind IN ('email','reset') RETURNING *").bind(key).first<any>();
    if (!flow || flow.expires_at < now() || flow.attempts > 5) throw new HttpError(401, 'This code has expired. Request a new one.');
    if (!safeEqual(flow.code_hash, await sha256(`${flowId}:${code}:${env.SESSION_SECRET}`))) throw new HttpError(401, 'That code is not right. Check the email and try again.');
    if (flow.kind === 'reset') {
      // The code is spent; a single-use token, valid for 10 minutes, lets the next screen set the password.
      const token = randomToken();
      await env.DB.batch([
        env.DB.prepare('DELETE FROM auth_flows WHERE id = ?').bind(key),
        env.DB.prepare("INSERT INTO auth_flows (id,kind,email,next,expires_at) VALUES (?,'reset_ok',?,?,?)").bind(await sha256(token), flow.email, flow.next, now() + FLOW_MS),
      ]);
      return json({ reset: token });
    }
    await env.DB.prepare('DELETE FROM auth_flows WHERE id = ?').bind(key).run();
    const user = await resolveUser(env, flow.email, '', 'email');
    const r = await login(env, req, user, flow.next, 'email');
    return json({ next: r.headers.get('location') }, 200, cookieOf(r));
  }
  if (req.method === 'POST' && path === '/auth/password/reset') {
    const b = await body(req);
    const key = await sha256(String(b.reset || '')), password = String(b.password || '');
    const flow = await env.DB.prepare("SELECT * FROM auth_flows WHERE id = ? AND kind = 'reset_ok'").bind(key).first<any>();
    if (!flow || flow.expires_at < now()) throw new HttpError(401, 'This reset has expired. Start again from Forgot password.');
    await validatePassword(password, flow.email);   // a refused password keeps the token, so the person can try another
    const user = await resolveUser(env, flow.email, '', 'email');
    await setPassword(env, user.id, password);
    await env.DB.prepare('DELETE FROM auth_flows WHERE id = ?').bind(key).run();
    await audit(env, req, user.id, 'auth.password_set', flow.email, null);
    const r = await login(env, req, user, flow.next, 'password');
    return json({ ok: true, next: r.headers.get('location') }, 200, cookieOf(r));
  }
  if (req.method === 'POST' && path === '/auth/mfa') {
    const b = await body(req);
    const key = await sha256(String(b.mfa || ''));
    const flow = await env.DB.prepare("UPDATE auth_flows SET attempts = attempts + 1 WHERE id = ? AND kind = 'mfa' RETURNING *").bind(key).first<any>();
    if (!flow || flow.expires_at < now() || flow.attempts > 5) throw new HttpError(401, 'This sign-in has expired. Sign in again.');
    if (env.AUTH_LIMIT && !(await env.AUTH_LIMIT.limit({ key: `mfa:${flow.email}` })).success) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
    const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(flow.email).first<any>();
    if (!user || user.disabled) throw new HttpError(403, 'Your access has been turned off. Contact an administrator.');
    const how = await checkSecondFactor(env, user, String(b.code || '').slice(0, 20));
    if (!how) { await audit(env, req, user.id, 'auth.2fa_failed', user.email, null); throw new HttpError(401, 'That code is not right. Enter the newest code from your authenticator app, or a recovery code.'); }
    await env.DB.prepare('DELETE FROM auth_flows WHERE id = ?').bind(key).run();
    if (how === 'recovery') await audit(env, req, user.id, 'auth.recovery_used', user.email, null);
    const r = await login(env, req, user, safeNext(flow.next), flow.nonce || 'password', true);
    return json({ next: r.headers.get('location') }, 200, cookieOf(r));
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
