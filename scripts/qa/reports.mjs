// Wave 10b QA against a local dev server: event reports (Sched S:15), the badge editor (S:8) and attendee activity (S:10.1).
// Writes rows named "QA ..." and qa-*@test.local users to the local D1 only; run scripts/qa/clean.py afterwards.
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const B = process.env.QA_URL || 'http://127.0.0.1:8787', SHOTS = process.env.QA_SHOTS || '';
const browser = await chromium.launch(); const results = []; const errors = [];
const check = (name, ok, detail = '') => results.push([ok ? 'PASS' : 'FAIL', name, detail]);
const session = async (email, role) => { const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true }); const page = await ctx.newPage();
  page.on('console', m => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text())); page.on('pageerror', e => errors.push(String(e)));
  await page.goto(`${B}/auth/dev?email=${email}&role=${role}&next=/`); await page.waitForLoadState('networkidle');
  const api = (m, p, b) => page.evaluate(async ([m, p, b]) => { const csrf = (await (await fetch('/api/me')).json()).csrf ?? ''; const h = { 'x-csrf': csrf };
    if (b) h['content-type'] = 'application/json'; const r = await fetch(p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; }, [m, p, b]);
  return { page, api }; };
const ist = (min = 0) => new Date(Date.now() + 330 * 60_000 + min * 60_000).toISOString().slice(0, 16);

const owner = await session('qa-owner@test.local', 'owner');
const E = (await owner.api('POST', '/api/events', { title: 'QA Reports Event', category: 'Conference', starts_at: ist(24 * 60), ends_at: ist(26 * 60), timezone: 'Asia/Kolkata' })).j.id;
await owner.api('PUT', `/api/events/${E}/tickets`, { tickets: [{ name: 'Pass', price_rupees: 0, capacity: 50, active: true }, { name: 'VIP', price_rupees: 0, capacity: 5, active: true }] });
await owner.api('PATCH', `/api/events/${E}`, { status: 'published' });

// Empty event: every card reads No data yet.
let c = (await owner.api('GET', `/api/events/${E}/reports`)).j.counts;
check('report counts for all 18 cards', Object.keys(c).length === 18, Object.keys(c).join());
check('an empty event has no data on any card', Object.values(c).every(n => n === 0), JSON.stringify(c));
await owner.page.goto(`${B}/events/${E}?tab=reports`); await owner.page.waitForLoadState('networkidle');
check('page shows No data yet on every card', await owner.page.getByText('No data yet').count() === 18);
check('the four Sched groups are shown', (await Promise.all(['Print-Ready', 'Attendees', 'Schedule', 'Directory'].map(g => owner.page.getByRole('heading', { name: g, exact: true }).count()))).every(n => n === 1));

// Fill it.
const tk = (await owner.api('GET', `/api/events/${E}`)).j.tickets; const pass = tk.find(t => t.name === 'Pass').id, vip = tk.find(t => t.name === 'VIP').id;
const day = ist(24 * 60).slice(0, 10);
const hall = (await owner.api('POST', `/api/events/${E}/venues`, { name: 'QA Hall' })).j.id;
const sp = (await owner.api('POST', `/api/events/${E}/people`, { kind: 'speaker', name: 'QA Speaker', email: 'qa-speaker@test.local' })).j.id;
await owner.api('POST', `/api/events/${E}/people`, { kind: 'sponsor', name: 'QA Sponsor' });
const s1 = (await owner.api('POST', `/api/events/${E}/sessions`, { title: 'QA Talk', starts_at: `${day}T10:00`, ends_at: `${day}T11:00`, venue_id: hall, rsvp: 1, people: [sp] })).j.id;
const a = await session('qa-rep-a@test.local', 'applicant'), b2 = await session('qa-rep-b@test.local', 'applicant');
await a.api('POST', `/api/portal/events/${E}/order`, { lines: [{ ticket_type_id: pass, qty: 1 }], buyer: { name: 'QA Alpha' }, method: 'free' });
await b2.api('POST', `/api/portal/events/${E}/order`, { lines: [{ ticket_type_id: vip, qty: 1 }], buyer: { name: 'QA Beta' }, method: 'free' });
await a.api('POST', `/api/portal/sessions/${s1}/rsvp`);
// A ticket issued by hand to someone who has never signed in.
await owner.api('POST', `/api/events/${E}/attendees`, { ticket_type_id: pass, people: [{ name: 'QA Never', email: 'qa-never-signed@test.local' }] });

c = (await owner.api('GET', `/api/events/${E}/reports`)).j.counts;
check('attendee and directory counts', c.attendees === 3 && c.speakers === 1 && c.sponsors === 1 && c.exhibitors === 0, JSON.stringify(c));
check('empty schedules counts the two who reserved nothing', c.empty_schedules === 2, String(c.empty_schedules));
check('inactive counts only the one who never signed in', c.inactive === 1, String(c.inactive));
check('badges count attendees plus speakers', c.badges === 4, String(c.badges));
const inactive = (await owner.api('GET', `/api/events/${E}/reports/inactive`)).j;
check('inactive report lists the right person', inactive.rows.length === 1 && inactive.rows[0][1] === 'qa-never-signed@test.local', JSON.stringify(inactive.rows));
const links = (await owner.api('GET', `/api/events/${E}/reports/session_links`)).j;
check('session links point at the session', links.rows[0][2].endsWith(`/e/${E}#session-${s1}`), links.rows[0]?.[2]);
const att = (await owner.api('GET', `/api/events/${E}/reports/attendance`)).j;
check('attendance list has a signature column', att.columns.at(-1) === 'Signature' && att.rows.length === 1, JSON.stringify(att.rows));
check('unknown report is 404', (await owner.api('GET', `/api/events/${E}/reports/passwords`)).s === 404);
check('prototype key is not a report', (await owner.api('GET', `/api/events/${E}/reports/constructor`)).s === 404);
check('attendee cannot read reports', (await a.api('GET', `/api/events/${E}/reports`)).s === 403);

await owner.page.reload(); await owner.page.waitForLoadState('networkidle');
check('cards with data offer their file', await owner.page.getByText('No data yet').count() === 18 - Object.values(c).filter(n => n > 0).length);
const dl = owner.page.waitForEvent('download'); await owner.page.getByRole('button', { name: /Download Attendees \(CSV\)/ }).click(); const file = await dl;
const csv = await (await import('fs')).promises.readFile(await file.path(), 'utf8');
check('attendees CSV downloads with the inactive mark', file.suggestedFilename().endsWith('.csv') && csv.includes('qa-never-signed@test.local') && csv.includes('Inactive'), file.suggestedFilename());
if (SHOTS) await owner.page.screenshot({ path: `${SHOTS}/reports.png`, fullPage: true });

// Attendees: newest activity first, Inactive marked.
const regs = (await owner.api('GET', `/api/events/${E}`)).j.registrations;
check('attendees carry last activity and the inactive flag', regs.find(r => r.email === 'qa-never-signed@test.local')?.inactive === true && regs.filter(r => r.inactive).length === 1);
check('attendees sorted by last activity, newest first', regs.every((r, i) => i === 0 || regs[i - 1].last_activity >= r.last_activity));
await owner.page.goto(`${B}/events/${E}?tab=attendees`); await owner.page.waitForLoadState('networkidle');
check('attendee table shows Inactive', await owner.page.getByText('Inactive', { exact: true }).count() === 1);

// Badges: design saved, validated, filtered by role and ticket, back printed.
const bad = await owner.api('PATCH', `/api/events/${E}/agenda-settings`, { badge_layout: { template: 'neon', size: '9x9', theme: 'pink', roles: ['admins', 'ticket:not-a-uuid'], back: { on: true, text: 'x'.repeat(900) } } });
let bd = (await owner.api('GET', `/api/events/${E}/badges`)).j.layout;
check('unknown badge values fall back to defaults', bad.s === 200 && bd.template === 'classic' && bd.size === '3x4' && bd.theme === 'black' && bd.roles.length === 0 && bd.back.text.length === 600, JSON.stringify(bd));
await owner.api('PATCH', `/api/events/${E}/agenda-settings`, { badge_layout: { template: 'banner', size: '4x3', medium: 'perforated', theme: 'red', roles: [`ticket:${vip}`, 'speakers'], front: { qr: true, org: true, ticket: true, event: true }, back: { on: true, heading: 'QA Wi-Fi', text: 'Network: QA', qr_event: true } } });
bd = (await owner.api('GET', `/api/events/${E}/badges`)).j.layout;
check('badge design saved', bd.template === 'banner' && bd.size === '4x3' && bd.front.qr && !bd.front.barcode && bd.back.on && bd.roles.length === 2, JSON.stringify(bd));
await owner.page.goto(`${B}/events/${E}?tab=badges`); await owner.page.waitForLoadState('networkidle'); await owner.page.waitForTimeout(800);
check('roles and tickets limit who gets a badge (VIP and the speaker)', await owner.page.getByRole('button', { name: 'Print 2 badges with backs' }).count() === 1);
check('QR code on the front, back printed', await owner.page.getByRole('img', { name: /Check-in code for QA Beta/ }).count() === 1 && await owner.page.getByText('QA Wi-Fi').count() === 2);
await owner.page.getByRole('button', { name: 'Badge templates' }).click();
check('template gallery shows four designs', await owner.page.getByRole('button', { name: /^(Classic|Banner|Footer band|Minimal)/ }).count() === 4);
await owner.page.getByRole('button', { name: /^Minimal/ }).click();
check('choosing a template opens the editor', await owner.page.getByText('Badge editor').count() === 1);
await owner.page.getByRole('radio', { name: 'Back' }).click();
await owner.page.getByLabel('Heading').fill('QA Help desk');
check('preview follows the back heading as it is typed', await owner.page.getByText('QA Help desk').count() === 1);
if (SHOTS) await owner.page.screenshot({ path: `${SHOTS}/badge-editor.png`, fullPage: true });
await owner.page.getByRole('button', { name: 'Save', exact: true }).click(); await owner.page.waitForTimeout(800);
bd = (await owner.api('GET', `/api/events/${E}/badges`)).j.layout;
check('editor saves the template and back', bd.template === 'minimal' && bd.back.heading === 'QA Help desk');
check('staff who cannot manage the event cannot change badges', (await a.api('PATCH', `/api/events/${E}/agenda-settings`, { badge_layout: {} })).s === 403);

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
for (const r of results) console.log(r[0], '', r[1], '', r[2]);
console.log('FAILED', results.filter(r => r[0] === 'FAIL').length, 'of', results.length);
