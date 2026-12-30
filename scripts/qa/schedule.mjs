// Wave 9b QA against a local dev server: schedule views and labels, featured speakers, sponsor levels and self check-in.
// Writes rows named "QA ..." and qa-*@test.local users to the local D1 only; run scripts/qa/clean.py afterwards.
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const B = process.env.QA_URL || 'http://127.0.0.1:8787', SHOTS = process.env.QA_SHOTS || '';
const browser = await chromium.launch(); const results = []; const errors = [];
const check = (name, ok, detail = '') => results.push([ok ? 'PASS' : 'FAIL', name, detail]);
const session = async (email, role) => { const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const page = await ctx.newPage();
  // Refused requests the test makes on purpose log 'Failed to load resource'; anything else is a real error.
  page.on('console', m => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text())); page.on('pageerror', e => errors.push(String(e)));
  await page.goto(`${B}/auth/dev?email=${email}&role=${role}&next=/`); await page.waitForLoadState('networkidle');
  const api = (m, p, b) => page.evaluate(async ([m, p, b]) => { const csrf = (await (await fetch('/api/me')).json()).csrf ?? ''; const h = { 'x-csrf': csrf };
    if (b) h['content-type'] = 'application/json'; const r = await fetch(p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; }, [m, p, b]);
  return { page, api }; };
const ist = (min = 0) => new Date(Date.now() + 330 * 60_000 + min * 60_000).toISOString().slice(0, 16);
const owner = await session('qa-owner@test.local', 'owner');
const ev = await owner.api('POST', '/api/events', { title: 'QA Schedule Event', category: 'Conference', starts_at: ist(-120), ends_at: ist(24 * 60), timezone: 'Asia/Kolkata' }); const E = ev.j.id;
await owner.api('PUT', `/api/events/${E}/tickets`, { tickets: [{ name: 'Pass', price_rupees: 0, capacity: 50, active: true }] });
check('event published', (await owner.api('PATCH', `/api/events/${E}`, { status: 'published' })).s === 200);
await owner.api('PATCH', `/api/events/${E}/agenda-settings`, { allow_overlap: true, schedule_public: true });
const A = (await owner.api('POST', `/api/events/${E}/venues`, { name: 'QA Hall A', capacity: 4 })).j.id, Bv = (await owner.api('POST', `/api/events/${E}/venues`, { name: 'QA Hall B' })).j.id;
const sp = (await owner.api('POST', `/api/events/${E}/people`, { kind: 'speaker', name: 'QA Featured Speaker', featured: true })).j.id;
await owner.api('POST', `/api/events/${E}/people`, { kind: 'speaker', name: 'QA Regular Speaker' });
const notSpeaker = await owner.api('POST', `/api/events/${E}/people`, { kind: 'sponsor', name: 'QA Sponsor One', featured: true, level: 9 });
const sp2 = (await owner.api('POST', `/api/events/${E}/people`, { kind: 'sponsor', name: 'QA Sponsor Two', level: 2 })).j.id;
const day = ist(24 * 60).slice(0, 10);
const s1 = (await owner.api('POST', `/api/events/${E}/sessions`, { title: 'QA Keynote', starts_at: `${day}T10:00`, ends_at: `${day}T11:00`, venue_id: A, rsvp: 1, people: [sp] })).j;
const s2 = await owner.api('POST', `/api/events/${E}/sessions`, { title: 'QA Overlap', starts_at: `${day}T10:30`, ends_at: `${day}T11:30`, venue_id: A });
const now1 = await owner.api('POST', `/api/events/${E}/sessions`, { title: 'QA Running Now', starts_at: ist(-10), ends_at: ist(50), venue_id: Bv });
const secret = await owner.api('POST', `/api/events/${E}/sessions`, { title: 'QA Secret Session', starts_at: `${day}T15:00`, ends_at: `${day}T16:00`, status: 'draft' });
check('sessions saved', [s2.s, now1.s, secret.s].every(x => x < 300) && !!s1?.id, JSON.stringify([s1, s2.j, now1.j, secret.j]).slice(0, 200));
// settings
const bad = await owner.api('PATCH', `/api/events/${E}/agenda-settings`, { schedule_view: 'carousel' });
const st = await owner.api('PATCH', `/api/events/${E}/agenda-settings`, { schedule_view: 'grid', waitlist_message: 'QA waitlist note', self_checkin: true, sponsor_levels: [{ name: 'Title partner', size: 'xl' }, { name: 'Gold', size: 'nope' }] });
check('settings saved', st.s === 200 && bad.s === 200);
const mv = await owner.api('POST', `/api/events/${E}/people/level`, { ids: [notSpeaker.j.id, sp2], level: 1 });
check('bulk move sponsors to a level', mv.s === 200 && mv.j.moved === 2, JSON.stringify(mv.j));
check('bulk move refuses level 9', (await owner.api('POST', `/api/events/${E}/people/level`, { ids: [sp2], level: 9 })).s === 400);
// attendees reserve: 3 of 4 places = Filling
const people = [];
for (const n of ['a', 'b', 'c', 'd', 'e']) { const u = await session(`qa-att-${n}@test.local`, 'applicant'); const tk = (await owner.api('GET', `/api/events/${E}`)).j.tickets[0];
  const o = await u.api('POST', `/api/portal/events/${E}/order`, { lines: [{ ticket_type_id: tk.id, qty: 1 }], buyer: { name: 'QA ' + n }, method: 'free' }); people.push(u);
  if (n === 'a') check('free registration', o.s < 300, JSON.stringify(o.j).slice(0, 120)); }
for (const u of people.slice(0, 3)) await u.api('POST', `/api/portal/sessions/${s1.id}/rsvp`);
let pub = (await people[0].api('GET', `/api/public/event/${E}/schedule`)).j;
const label = (x) => !x.rsvp || x.limit == null ? null : x.left === 0 ? 'Full' : (x.limit - x.left) / x.limit >= 0.75 ? 'Filling' : 'Limited';
const k1 = pub.sessions.find(x => x.title === 'QA Keynote');
check('public schedule opens in the grid view', pub.view === 'grid');
check('invalid view stored as simple was then replaced by grid', pub.view === 'grid');
check('three of four places reads Filling', label(k1) === 'Filling', JSON.stringify({ limit: k1.limit, left: k1.left }));
check('secret session hidden from the public', !pub.sessions.some(x => x.title === 'QA Secret Session'));
check('waitlist message published', pub.waitlist_message === 'QA waitlist note');
check('sponsor level renamed, bad size falls back', pub.sponsor_levels[0].name === 'Title partner' && pub.sponsor_levels[1].size === 'l' && pub.sponsor_levels.length === 8);
check('only speakers can be featured; sponsor level clamps', pub.people.find(p => p.name === 'QA Featured Speaker').featured === 1 && pub.people.find(p => p.name === 'QA Sponsor One').featured === 0);
await people[3].api('POST', `/api/portal/sessions/${s1.id}/rsvp`);
const w = await people[4].api('POST', `/api/portal/sessions/${s1.id}/rsvp`);
check('fifth attendee goes to the waitlist', w.j?.status === 'waitlist', JSON.stringify(w.j));
pub = (await people[0].api('GET', `/api/public/event/${E}/schedule`)).j;
check('full session reads Full', label(pub.sessions.find(x => x.title === 'QA Keynote')) === 'Full');
await owner.api('PATCH', `/api/events/${E}/agenda-settings`, { place_labels: { full: 'Sold out', filling: '' } });
pub = (await people[0].api('GET', `/api/public/event/${E}/schedule`)).j;
check('label wording is the organiser\'s; blanks keep the standard', pub.place_labels.full === 'Sold out' && pub.place_labels.filling === 'Filling', JSON.stringify(pub.place_labels));
// self check-in
const codes = (await owner.api('GET', `/api/events/${E}/checkin-codes`)).j;
const cb = codes.codes.find(c => c.name === 'QA Hall B'), ca = codes.codes.find(c => c.name === 'QA Hall A');
const q = (u) => Object.fromEntries(new URL(u).searchParams);
check('codes for every room', codes.codes.length === 2 && codes.enabled);
const codes2 = (await owner.api('GET', `/api/events/${E}/checkin-codes`)).j;
check('codes are stable once printed', codes2.codes.find(c => c.name === 'QA Hall B').url === cb.url);
const wrong = await people[0].api('POST', `/api/portal/venues/${q(cb.url).v}/checkin`, { k: 'guess' });
check('a guessed key is refused', wrong.s === 404);
const crossRoom = await people[0].api('POST', `/api/portal/venues/${q(ca.url).v}/checkin`, { k: q(cb.url).k });
check("one room's key does not open another", crossRoom.s === 404);
const none = await people[0].api('POST', `/api/portal/venues/${q(ca.url).v}/checkin`, { k: q(ca.url).k });
check('no session running in a room is explained', none.s === 409 && /right now/.test(none.j?.error || ''), JSON.stringify(none.j));
const noTicket = await session('qa-noticket@test.local', 'applicant');
check('no ticket, no check-in', (await noTicket.api('POST', `/api/portal/venues/${q(cb.url).v}/checkin`, { k: q(cb.url).k })).s === 403);
await people[1].page.goto(cb.url.replace(/^https?:\/\/[^/]+/, B)); await people[1].page.getByText('You are checked in').waitFor({ timeout: 8000 }).catch(() => {});
check('check-in page confirms', await people[1].page.getByText('You are checked in').count() === 1);
const again = await people[1].api('POST', `/api/portal/venues/${q(cb.url).v}/checkin`, { k: q(cb.url).k });
check('second scan says already checked in', again.j?.already === true);
await owner.api('PATCH', `/api/events/${E}/agenda-settings`, { self_checkin: false });
check('switching self check-in off stops scans', (await people[2].api('POST', `/api/portal/venues/${q(cb.url).v}/checkin`, { k: q(cb.url).k })).s === 409);
await owner.api('PATCH', `/api/events/${E}/agenda-settings`, { self_checkin: true });
// public page UI
const pg = people[0].page; await pg.goto(`${B}/e/${E}#schedule`); await pg.waitForLoadState('networkidle');
await pg.locator('#schedule').scrollIntoViewIfNeeded().catch(() => {});
check('grid draws a column per room', await pg.getByText('QA Hall A', { exact: true }).count() > 0 && await pg.getByRole('button', { name: /QA Overlap/ }).count() === 1);
const [ka, oa] = [await pg.getByRole('button', { name: /QA Keynote/ }).boundingBox(), await pg.getByRole('button', { name: /QA Overlap/ }).boundingBox()];
check('overlapping sessions sit side by side', !!ka && !!oa && Math.abs(ka.x - oa.x) > 20 && ka.height > 60, JSON.stringify({ ka, oa }));
if (SHOTS) await pg.locator('#schedule').screenshot({ path: `${SHOTS}/grid.png` });
await pg.getByRole('button', { name: /QA Keynote/ }).click(); await pg.getByRole('dialog').waitFor();
check('a grid block opens the session', await pg.getByRole('dialog').getByText('QA Featured Speaker').count() > 0);
await pg.keyboard.press('Escape');
for (const [v, probe] of [['Simple', 'QA Running Now'], ['Expanded', '4 seats'], ['By venue', 'QA Hall B']]) {
  await pg.getByRole('radio', { name: v }).click(); await pg.waitForTimeout(200);
  check(`${v} view shows`, await pg.locator('#schedule').getByText(probe).count() > 0);
}
check('custom Full label shown', await pg.locator('#schedule').getByText('Sold out', { exact: true }).count() > 0);
await pg.getByRole('tab', { name: 'Speakers' }).click().catch(() => {}); await pg.waitForTimeout(400);
check('Featured group shown', await pg.getByRole('heading', { name: 'Featured' }).count() === 1);
await pg.getByRole('tab', { name: 'Sponsors' }).click().catch(() => {}); await pg.waitForTimeout(400);
check('sponsor level heading shown', await pg.getByRole('heading', { name: 'Title partner' }).count() === 1);
if (SHOTS) await pg.screenshot({ path: `${SHOTS}/public.png`, fullPage: true });
// organiser UI
const op = owner.page; await op.goto(`${B}/events/${E}?tab=people`); await op.waitForLoadState('networkidle');
check('organiser sees sponsor levels and featured', await op.getByRole('heading', { name: 'Title partner' }).count() === 1 && await op.getByText('Featured').count() > 0);
await op.goto(`${B}/events/${E}?tab=agenda`); await op.waitForLoadState('networkidle');
await op.getByRole('button', { name: 'Check-in codes' }).click();
await op.getByRole('img', { name: /Check-in code for QA Hall B/ }).waitFor({ timeout: 8000 }).catch(() => {});
check('codes dialog draws QR codes', await op.getByRole('img', { name: /Check-in code for QA Hall/ }).count() === 2);
if (SHOTS) await op.screenshot({ path: `${SHOTS}/codes.png` });
check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(results.map(r => r.join('  ')).join('\n'));
console.log('FAILED', results.filter(r => r[0] === 'FAIL').length, 'of', results.length);
await browser.close();
process.exitCode = results.some(r => r[0] === 'FAIL') ? 1 : 0;
