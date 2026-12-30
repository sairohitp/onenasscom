// Wave 10a QA against a local dev server: the four event privacy levels (Sched S:16.4) and the password wall.
// Writes rows named "QA ..." and qa-*@test.local users to the local D1 only; run scripts/qa/clean.py afterwards.
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const B = process.env.QA_URL || 'http://127.0.0.1:8787', SHOTS = process.env.QA_SHOTS || '';
const browser = await chromium.launch(); const results = []; const errors = [];
const check = (name, ok, detail = '') => results.push([ok ? 'PASS' : 'FAIL', name, detail]);
const session = async (email, role) => { const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const page = await ctx.newPage();
  page.on('console', m => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text())); page.on('pageerror', e => errors.push(String(e)));
  if (email) { await page.goto(`${B}/auth/dev?email=${email}&role=${role}&next=/`); await page.waitForLoadState('networkidle'); } else await page.goto(`${B}/`);
  const api = (m, p, b) => page.evaluate(async ([m, p, b]) => { const me = await fetch('/api/me'); const csrf = me.ok ? (await me.json()).csrf ?? '' : ''; const h = { 'x-csrf': csrf };
    if (b) h['content-type'] = 'application/json'; const r = await fetch(p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; }, [m, p, b]);
  return { page, ctx, api }; };
const ist = (min = 0) => new Date(Date.now() + 330 * 60_000 + min * 60_000).toISOString().slice(0, 16);

const owner = await session('qa-owner@test.local', 'owner');
const make = async (title) => { const E = (await owner.api('POST', '/api/events', { title, category: 'Conference', starts_at: ist(24 * 60), ends_at: ist(26 * 60), timezone: 'Asia/Kolkata' })).j.id;
  await owner.api('PUT', `/api/events/${E}/tickets`, { tickets: [{ name: 'Pass', price_rupees: 0, capacity: 50, active: true }] });
  await owner.api('PATCH', `/api/events/${E}`, { status: 'published' });
  await owner.api('PATCH', `/api/events/${E}/agenda-settings`, { schedule_public: true });
  await owner.api('POST', `/api/events/${E}/sessions`, { title: 'QA Opening', starts_at: `${ist(24 * 60).slice(0, 10)}T10:00`, ends_at: `${ist(24 * 60).slice(0, 10)}T11:00` });
  return E; };
const ticket = async (E) => (await owner.api('GET', `/api/events/${E}`)).j.tickets[0].id;
const order = (u, E, t) => u.api('POST', `/api/portal/events/${E}/order`, { lines: [{ ticket_type_id: t, qty: 1 }], buyer: { name: 'QA buyer' }, method: 'free' });

const anon = await session(null);
const guest = await session('qa-guest@test.local', 'applicant');      // signed in, not invited
const invited = await session('qa-invited@test.local', 'applicant');  // on the invite list

// Level 1: open sign-up
const P1 = await make('QA Privacy Open');
check('open: anyone reads the event', !(await anon.api('GET', `/api/public/event/${P1}`)).j.locked);
check('open: anyone reads the schedule', (await anon.api('GET', `/api/public/event/${P1}/schedule`)).s === 200);
check('open: signed-in guest registers', (await order(guest, P1, await ticket(P1))).s < 300);

// Level 2: invite-only login
const P2 = await make('QA Privacy Invite Login');
check('level 2 saved', (await owner.api('PATCH', `/api/events/${P2}`, { visibility: 'public_invite' })).s === 200);
await owner.api('POST', `/api/events/${P2}/invites`, { text: 'qa-invited@test.local' });
const p2 = (await guest.api('GET', `/api/public/event/${P2}`)).j;
check('level 2: anyone reads the event', !p2.locked && p2.access === 'request', JSON.stringify({ locked: p2.locked, access: p2.access }));
check('level 2: anyone reads the schedule', (await anon.api('GET', `/api/public/event/${P2}/schedule`)).s === 200);
check('level 2: guest cannot register', (await order(guest, P2, await ticket(P2))).s === 403);
check('level 2: invited person registers', (await order(invited, P2, await ticket(P2))).s < 300);
check('level 2: guest can ask for access', (await guest.api('POST', `/api/portal/events/${P2}/access`, { note: 'QA' })).j?.status === 'requested');

// Level 3: private, invite-only login
const P3 = await make('QA Privacy Private');
await owner.api('PATCH', `/api/events/${P3}`, { visibility: 'private' });
await owner.api('POST', `/api/events/${P3}/invites`, { text: 'qa-invited@test.local' });
const a3 = (await anon.api('GET', `/api/public/event/${P3}`)).j;
check('level 3: visitor sees only the name and a sign-in prompt', a3.locked === true && a3.need === 'signin' && a3.description === undefined && a3.tickets === undefined, JSON.stringify(a3));
check('level 3: schedule refused to a visitor (S:16.4.2)', (await anon.api('GET', `/api/public/event/${P3}/schedule`)).s === 403);
check('level 3: calendar feed refused', (await anon.api('GET', `/api/public/event/${P3}/ical`)).s === 403);
check('level 3: signed-in stranger still locked out', (await guest.api('GET', `/api/public/event/${P3}`)).j.need === 'invite');
check('level 3: stranger cannot register', (await order(guest, P3, await ticket(P3))).s === 403);
check('level 3: invited guest reads the event', !(await invited.api('GET', `/api/public/event/${P3}`)).j.locked);
check('level 3: invited guest reads the schedule', (await invited.api('GET', `/api/public/event/${P3}/schedule`)).s === 200);
check('level 3: staff always read', !(await owner.api('GET', `/api/public/event/${P3}`)).j.locked);
check('level 3: kept off the public home list', !((await anon.api('GET', '/api/public/home')).j.events || []).some(e => e.id === P3));

// Level 4: private, password wall
const P4 = await make('QA Privacy Password');
check('password wall refused without a password', (await owner.api('PATCH', `/api/events/${P4}`, { visibility: 'password' })).s === 400);
check('short password refused', (await owner.api('PATCH', `/api/events/${P4}`, { visibility: 'password', view_password: 'abc' })).s === 400);
check('password wall saved', (await owner.api('PATCH', `/api/events/${P4}`, { visibility: 'password', view_password: 'qa-secret-42' })).s === 200);
const detail = (await owner.api('GET', `/api/events/${P4}`)).j.event;
check('password never sent back, only that one is set', detail.view_password === undefined && detail.has_password === true);
check('level 4: visitor gets the password wall', (await anon.api('GET', `/api/public/event/${P4}`)).j.need === 'password');
check('level 4: schedule refused before the password', (await anon.api('GET', `/api/public/event/${P4}/schedule`)).s === 403);
check('level 4: wrong password refused', (await anon.api('POST', `/api/public/event/${P4}/unlock`, { password: 'wrong-one' })).s === 403);
check('level 4: unlock refused on an open event', (await anon.api('POST', `/api/public/event/${P1}/unlock`, { password: 'qa-secret-42' })).s === 404);
check('level 4: right password opens it', (await anon.api('POST', `/api/public/event/${P4}/unlock`, { password: 'qa-secret-42' })).s === 200);
const a4 = (await anon.api('GET', `/api/public/event/${P4}`)).j;
check('level 4: after the password the visitor reads, and must sign in to register', !a4.locked && a4.access === 'signin', JSON.stringify({ locked: a4.locked, access: a4.access }));
check('level 4: schedule opens after the password', (await anon.api('GET', `/api/public/event/${P4}/schedule`)).s === 200);
check('level 4: the cookie opens only this event', (await anon.api('GET', `/api/public/event/${P3}/schedule`)).s === 403);
check('level 4: signed-in guest without password cannot register', (await order(guest, P4, await ticket(P4))).s === 403);
await guest.api('POST', `/api/public/event/${P4}/unlock`, { password: 'qa-secret-42' });
check('level 4: guest with the password registers', (await order(guest, P4, await ticket(P4))).s < 300);
await owner.api('PATCH', `/api/events/${P4}`, { view_password: 'qa-new-secret-77' });
check('changing the password locks out earlier visitors', (await anon.api('GET', `/api/public/event/${P4}`)).j.need === 'password');
check('ticket holder stays in after a password change', !(await guest.api('GET', `/api/public/event/${P4}`)).j.locked);
const wid = await anon.page.evaluate(async (id) => (await fetch(`/w/${id}`)).text(), P4);
check('embed widget names no details of a password event', wid.includes('Open with the event password') && !wid.includes('Register</a>'));
// Creating an event straight onto the password wall needs its password.
check('create with the wall but no password refused', (await owner.api('POST', '/api/events', { title: 'QA Privacy Create', visibility: 'password' })).s === 400);
const made = await owner.api('POST', '/api/events', { title: 'QA Privacy Create', visibility: 'password', view_password: 'qa-create-99' });
check('create with the wall and a password works', made.s === 200 && (await owner.api('GET', `/api/events/${made.j.id}`)).j.event.has_password === true);

// The pages themselves
await anon.page.goto(`${B}/e/${P4}`); await anon.page.waitForLoadState('networkidle');
const locked = await anon.page.getByLabel('Event password').count();
check('page shows the password form', locked === 1);
if (SHOTS) await anon.page.screenshot({ path: `${SHOTS}/privacy-wall.png` });
await anon.page.getByLabel('Event password').fill('wrong-one'); await anon.page.getByRole('button', { name: 'Open the event' }).click(); await anon.page.waitForTimeout(600);
check('page shows the wrong-password message', await anon.page.getByText('That password is not right.').count() === 1);
await anon.page.getByLabel('Event password').fill('qa-new-secret-77'); await anon.page.getByRole('button', { name: 'Open the event' }).click(); await anon.page.waitForTimeout(1200);
check('page opens after the right password', await anon.page.getByRole('heading', { name: 'QA Privacy Password' }).count() >= 1 && await anon.page.getByLabel('Event password').count() === 0);
const fresh = await session(null);
await fresh.page.goto(`${B}/e/${P1}`); await fresh.page.waitForLoadState('networkidle'); await fresh.page.waitForTimeout(800);
check('signed-out visitor stays on an open event page (no bounce to sign-in)', fresh.page.url().endsWith(`/e/${P1}`) && await fresh.page.getByRole('heading', { name: 'QA Privacy Open' }).count() >= 1, fresh.page.url());
await anon.page.goto(`${B}/e/${P3}`); await anon.page.waitForLoadState('networkidle');
check('private page offers sign-in only', await anon.page.getByRole('link', { name: 'Sign in' }).count() >= 1 && await anon.page.getByText('QA Opening').count() === 0);
await owner.page.goto(`${B}/events/${P4}?tab=details`); await owner.page.waitForLoadState('networkidle');
check('organiser sees the four levels', await owner.page.getByText('Private event with password wall').count() === 1 && await owner.page.getByText('Public event with invite-only login').count() === 1);
if (SHOTS) { await owner.page.getByText('Private event with password wall').scrollIntoViewIfNeeded(); await owner.page.screenshot({ path: `${SHOTS}/privacy-settings.png` }); }

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
for (const r of results) console.log(r[0], '', r[1], '', r[2]);
console.log('FAILED', results.filter(r => r[0] === 'FAIL').length, 'of', results.length);
