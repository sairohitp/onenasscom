// Security QA against a local dev server (npx wrangler dev --port 8787 with DEV_LOGIN=1): the fourteen attacks commonly
// tried on web apps, run as an owner and three founders. Writes test rows named "QA ..." and qa-*@test.local users to the
// local D1 file only; run scripts/qa/clean.py afterwards. Usage: node scripts/qa/security.mjs
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import { execFileSync } from 'child_process';
import { readdirSync, statSync } from 'fs';
const B = process.env.QA_URL || 'http://127.0.0.1:8787';
const dir = '.wrangler/state/v3/d1/miniflare-D1DatabaseObject', DB = process.env.QA_DB || `${dir}/${readdirSync(dir).filter(f => f.endsWith('.sqlite')).sort((a, b) => statSync(`${dir}/${b}`).size - statSync(`${dir}/${a}`).size)[0]}`;
const sql = (s) => execFileSync('python3', ['-c', `import sqlite3,sys;db=sqlite3.connect(sys.argv[1]);r=db.execute(sys.argv[2]).fetchall();db.commit();print(r)`, DB, s]).toString().trim();
const browser = await chromium.launch();
const results = []; const check = (name, ok, detail = '') => { results.push([ok ? 'PASS' : 'FAIL', name, detail]); };
const session = async (email, role) => { const ctx = await browser.newContext(); const page = await ctx.newPage(); await page.goto(`${B}/auth/dev?email=${email}&role=${role}&next=/`); await page.waitForLoadState('networkidle');
  const api = (m, p, b, raw) => page.evaluate(async ([m, p, b, raw]) => { const csrf = (await (await fetch('/api/me')).json()).csrf ?? ''; const h = { 'x-csrf': csrf };
    let body; if (raw) { h['content-type'] = raw.type; body = new Uint8Array(raw.bytes); } else if (b) { h['content-type'] = 'application/json'; body = JSON.stringify(b); }
    const r = await fetch(p, { method: m, headers: h, body }); return { s: r.status, j: await r.json().catch(() => null), h: Object.fromEntries(r.headers) }; }, [m, p, b, raw]);
  return { page, api }; };
const owner = await session('qa-owner@test.local', 'owner'), A = await session('qa-founder-a@test.local', 'applicant'), Bf = await session('qa-founder-b@test.local', 'applicant');

// 1. script in a name: stored as text and shown as text
const org = await owner.api('POST', '/api/organizations', { name: 'QA <img src=x onerror=alert(1)> Org', kind: 'startup' });
let alerted = false; owner.page.on('dialog', d => { alerted = true; d.dismiss(); });
await owner.page.goto(`${B}/organizations/${org.j.id}`); await owner.page.waitForTimeout(2000);
check('1 script in a name is shown as text', !alerted && await owner.page.getByText('QA <img src=x onerror=alert(1)> Org').first().count() > 0);

// 2. change the ID in the URL: founder B cannot reach founder A's record
const space = sql("SELECT id FROM spaces WHERE role='campaign' LIMIT 1").match(/'([^']+)'/)[1];
const aId = (await A.api('GET', '/api/me')).j.user?.id ?? (await A.api('GET', '/api/me')).j.id;
sql(`INSERT INTO items (id,space_id,seq,title,data,applicant_id,created_at,updated_at) VALUES ('qa-item-1','${space}',999999,'QA item','{}','${aId}',0,0)`);
for (const p of ['/api/items/qa-item-1/startup', '/api/items/qa-item-1/milestones', '/api/items/qa-item-1/tickets', '/api/items/qa-item-1/files', '/api/items/qa-item-1/funding-requests']) {
  const r = await Bf.api('GET', p); check(`2 other founder refused ${p}`, r.s === 403 || r.s === 404, String(r.s));
}
const up = await Bf.api('POST', '/api/files?owner=item&owner_id=qa-item-1&name=x.pdf', null, { type: 'application/pdf', bytes: [...Buffer.from('%PDF-1.4 test')] });
check('2 other founder cannot upload to the record', up.s === 404 || up.s === 403, String(up.s));

// 3. type /admin: staff APIs refuse a founder
for (const p of ['/api/admin/users', '/api/organizations', '/api/events', '/api/insights/reports', '/api/setup']) { const r = await A.api('GET', p); check(`3 founder refused ${p}`, r.s === 403 || r.s === 404, String(r.s)); }

// 4. keys in the browser
const bundle = execFileSync('bash', ['-c', "grep -rEoh '(sk_live|sk_test|rzp_live_|rzp_test_|sk-ant-|AKIA)[A-Za-z0-9_-]{8,}' dist || true"]).toString().trim();
check('4 no secret keys in the built app', bundle === '', bundle.slice(0, 60));

// 6. admin at signup or by editing my profile
const me1 = await A.api('PATCH', '/api/me', { role: 'owner', name: 'QA Founder A' });
const role = sql(`SELECT role FROM users WHERE email='qa-founder-a@test.local'`);
check('6 a founder cannot make themselves admin', role.includes('applicant'), role + ' ' + me1.s);

// 7 to 10. prices, payments, codes and quantities
const ev = await owner.api('POST', '/api/events', { title: 'QA Event', category: 'Conference', subcategory: 'Tech', starts_at: '2027-03-01T10:00', ends_at: '2027-03-01T18:00', event_type: 'ticketing', timezone: 'Asia/Kolkata' });
const E = ev.j?.id; check('setup event created', ev.s === 201 || ev.s === 200, JSON.stringify(ev.j).slice(0, 120));
const tk = await owner.api('PUT', `/api/events/${E}/tickets`, { tickets: [{ name: 'Free pass', price: 0, capacity: 10, active: true }, { name: 'Gift', kind: 'donation', price_rupees: 1, active: true }, { name: 'Paid pass', price_rupees: 500, capacity: 10, active: true }] });
check('setup tickets', tk.s === 200, JSON.stringify(tk.j).slice(0, 160));
const pub = await owner.api('PATCH', `/api/events/${E}`, { status: 'published', offline_payment: true, offline_instructions: 'Pay at the desk' }); check('setup publish', pub.s === 200, JSON.stringify(pub.j).slice(0, 160));
const det = await owner.api('GET', `/api/events/${E}`); const free = det.j.tickets.find(t => t.name === 'Free pass'), paid = det.j.tickets.find(t => t.name === 'Paid pass'), gift = det.j.tickets.find(t => t.name === 'Gift');
const disc = await owner.api('POST', `/api/events/${E}/discounts`, { kind: 'code', code: 'QAONE', percent: 10, max_uses: 1, active: true }); check('setup discount', disc.s < 300, JSON.stringify(disc.j).slice(0, 120));
const o = (who, lines, extra = {}) => who.api('POST', `/api/portal/events/${E}/order`, { lines, buyer: { name: 'QA' }, method: 'free', ...extra });
let r = await o(A, [{ ticket_type_id: free.id, qty: -1 }]); check('10 order -1 items refused', r.s === 400, String(r.s));
r = await o(A, [{ ticket_type_id: free.id, qty: 1, amount: -500, price: -500 }]); check('7 a sent price is ignored', r.s >= 200 && r.s < 300 ? (r.j.total ?? 0) >= 0 : true, JSON.stringify(r.j).slice(0, 100));
r = await o(A, [{ ticket_type_id: gift.id, qty: 1, amount: 1e308 }]); check('7 donation of an absurd amount refused', r.s === 400, String(r.s));
r = await o(A, [{ ticket_type_id: gift.id, qty: 1, amount: 0.01 }]); check('7 donation below the minimum refused', r.s === 400, String(r.s));
r = await o(Bf, [{ ticket_type_id: free.id, qty: 50 }]); check('10 more tickets than are left refused', r.s === 409 || r.s === 400, String(r.s));
const C = await session('qa-founder-c@test.local', 'applicant');
const d1 = await o(Bf, [{ ticket_type_id: paid.id, qty: 1 }], { code: 'QAONE', method: 'offline' });
const d2 = await o(C, [{ ticket_type_id: paid.id, qty: 1 }], { code: 'QAONE', method: 'offline' });
check('9 a one-use code cannot be redeemed twice', d1.s < 300 && d1.j.order && d2.s === 400 || d2.s === 409, `${d1.s} ${JSON.stringify(d1.j).slice(0, 60)} / ${d2.s} ${JSON.stringify(d2.j).slice(0, 80)}`);
await owner.api('POST', `/api/events/${E}/discounts`, { kind: 'code', code: 'QATWO', percent: 10, max_uses: 1, active: true });
const D = await session('qa-founder-d@test.local', 'applicant'), F = await session('qa-founder-f@test.local', 'applicant');
const race = await Promise.all([o(D, [{ ticket_type_id: paid.id, qty: 1 }], { code: 'QATWO', method: 'offline' }), o(F, [{ ticket_type_id: paid.id, qty: 1 }], { code: 'QATWO', method: 'offline' })]);
check('9 two buyers racing for the last use: one wins', race.filter(x => x.s < 300).length === 1, race.map(x => x.s).join(' '));
const fake = await A.api('POST', '/api/orders/does-not-exist/confirm-payment', { offline_ref: 'x' }); check('8 a founder cannot mark an order paid', fake.s >= 400, String(fake.s));

// 11. guessing a login code stops after five tries
const st = await (await browser.newContext()).newPage(); await st.goto(B + '/login');
const codes = await st.evaluate(async () => { const out = []; const s = await fetch('/auth/email/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `qa-otp-${Date.now()}@test.local` }) }); const j = await s.json().catch(() => ({}));
  for (let i = 0; i < 7; i++) { const r = await fetch('/auth/email/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ flow: j.flow, code: String(100000 + i) }) }); out.push((await r.json()).error); } return { start: s.status, out }; });
check('11 a login code is spent after five wrong tries', /not right|Too many/.test(codes.out[0] || '') && codes.out.slice(5).every(e => /expired|Too many/.test(e || '')), JSON.stringify(codes.out.map(e => (e || '').slice(0, 20))));

// 12. database queries in search boxes
for (const q of ["' OR 1=1 --", '"; DROP TABLE users; --', '%_%']) { const x = await owner.api('GET', `/api/organizations?q=${encodeURIComponent(q)}&limit=5`); check(`12 search survives ${q}`, x.s === 200, String(x.s)); }
check('12 users table intact', sql('SELECT COUNT(*) FROM users').match(/\d+/)[0] > 0);

// 14. uploads
const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13];
let u = await owner.api('POST', `/api/files?owner=organization&owner_id=${org.j.id}&name=selfie.jpg.php`, null, { type: 'image/jpeg', bytes: png }); check('14 selfie.jpg.php refused', u.s === 415, String(u.s));
u = await owner.api('POST', `/api/files?owner=organization&owner_id=${org.j.id}&name=photo.png`, null, { type: 'image/png', bytes: [...Buffer.from('<html><script>alert(1)</script>')] }); check('14 a page renamed .png refused', u.s === 415, String(u.s));
u = await owner.api('POST', `/api/files?owner=organization&owner_id=${org.j.id}&name=logo.svg`, null, { type: 'image/svg+xml', bytes: [...Buffer.from('<svg onload=alert(1)>')] }); check('14 SVG refused', u.s === 415, String(u.s));
u = await owner.api('POST', `/api/files?owner=organization&owner_id=${org.j.id}&name=photo.png`, null, { type: 'image/png', bytes: png }); check('14 a real PNG accepted', u.s < 300, String(u.s));
u = await owner.api('POST', `/api/files?owner=organization&owner_id=${org.j.id}&name=notes.txt`, null, { type: 'text/html', bytes: [...Buffer.from('<b>x</b>')] }); check('14 HTML sent as text refused', u.s === 415, String(u.s));
u = await owner.api('POST', `/api/files?owner=organization&owner_id=${org.j.id}&name=empty.pdf`, null, { type: 'application/pdf', bytes: [] }); check('14 empty file refused', u.s === 400 || u.s === 415, String(u.s));

console.log(results.map(r => r.join('  ')).join('\n'));
console.log('FAILED', results.filter(r => r[0] === 'FAIL').length, 'of', results.length);
console.log(JSON.stringify({ org: org.j.id, E }));
await browser.close();
process.exitCode = results.some(r => r[0] === 'FAIL') ? 1 : 0;
