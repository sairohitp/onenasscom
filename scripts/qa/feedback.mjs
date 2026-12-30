// QA for the 13-point UI feedback round, against a local dev server: padding, subtitles, Home at 27 inch, the program
// card link, picker modals, campaign settings and admission rules, Add filter, the View panel, the status bar and tabs.
// Writes "QA ..." campaigns and qa-*@test.local users to the local D1 only; run scripts/qa/clean.py afterwards.
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const B = process.env.QA_URL || 'http://127.0.0.1:8787', SHOTS = process.env.QA_SHOTS || '';
const browser = await chromium.launch(); const results = []; const errors = [];
const check = (name, ok, detail = '') => results.push([ok ? 'PASS' : 'FAIL', name, detail]);
const session = async (email, role, opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts }); const page = await ctx.newPage();
  page.on('console', m => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text())); page.on('pageerror', e => errors.push(String(e)));
  await page.goto(`${B}/auth/dev?email=${email}&role=${role}&next=/`); await page.waitForLoadState('networkidle');
  const api = (m, p, b) => page.evaluate(async ([m, p, b]) => { const csrf = (await (await fetch('/api/me')).json()).csrf ?? ''; const h = { 'x-csrf': csrf };
    if (b) h['content-type'] = 'application/json'; const r = await fetch(p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; }, [m, p, b]);
  return { page, api, ctx };
};
const go = async (page, path) => { await page.goto(`${B}${path}`); await page.waitForLoadState('networkidle'); };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/fb-${name}.png` }); };

const owner = await session('qa-owner@test.local', 'owner');
const { page, api } = owner;
const boot = (await api('GET', '/api/bootstrap')).j;
const mic = boot.spaces.find(s => s.role === 'campaign' && /Mobility Innovation Challenge 2025/.test(s.name));
const nipp = boot.programs.find(p => p.short === 'NIPP');
try {

// 1, 2: no side padding, no subtitles.
await go(page, '/');
const main = await page.evaluate(() => { const m = document.querySelector('[data-slot=sidebar-inset]'); const p = m?.querySelector(':scope > div > div, :scope > div'); const r = m.getBoundingClientRect();
  const first = [...m.querySelectorAll('h1')][0]?.getBoundingClientRect(); return { left: first ? first.left - r.left : -1 }; });
check('working area has at most a small gutter', main.left >= 0 && main.left <= 16, `h1 is ${Math.round(main.left)} px from the working area edge`);
check('Home has no subtitle', !(await page.getByText('Your tasks and follow-ups').count()));
for (const p of ['/programs', '/campaigns', '/events', '/forms']) {
  await go(page, p);
  const sub = await page.evaluate(() => { const h = document.querySelector('h1'); const n = h?.parentElement?.querySelector('p'); return n ? n.textContent : ''; });
  check(`no page subtitle on ${p}`, !sub, sub);
}

// 3: Home at 27 inch (2560 wide): widgets flow in one grid, no fixed 3-column checklist.
const wide = await session('qa-owner@test.local', 'owner', { viewport: { width: 2560, height: 1440 } });
await go(wide.page, '/');
const cols = await wide.page.evaluate(() => { const g = [...document.querySelectorAll('div')].find(d => getComputedStyle(d).gridTemplateColumns.split(' ').length > 3 && d.textContent.includes('Setup')); return g ? getComputedStyle(g).gridTemplateColumns.split(' ').length : 0; });
check('Home widgets flow across a 27 inch screen', cols >= 4, `${cols} columns at 2560 px`);
await shot(wide.page, 'home-2560');

// 4: the NIPP card opens NIPP.
await go(page, '/programs');
await page.getByRole('link', { name: nipp.short, exact: true }).first().click(); await page.waitForLoadState('networkidle');
check('NIPP card opens NIPP', page.url().includes(`/programs/${nipp.id}`), page.url());

// 5: program picker is a centred modal with search, status and favourites.
await page.getByRole('button', { name: 'Change program' }).click();
const dlg = page.getByRole('dialog');
check('program picker opens as a dialog', await dlg.count() === 1);
const box = await dlg.boundingBox();
check('picker is centred', box && Math.abs(box.x + box.width / 2 - 640) < 4, JSON.stringify(box));
check('picker has All, Active and Inactive', (await Promise.all(['All', 'Active', 'Inactive'].map(n => dlg.getByRole('radio', { name: n, exact: true }).count()))).every(n => n === 1));
await dlg.getByRole('button', { name: /^Add .* to favourites$/ }).first().click(); await page.waitForTimeout(400);
const favs = (await api('GET', '/api/programs?fav=1')).j;
check('starring a program saves it as a favourite', (favs.programs ?? favs.rows ?? []).length >= 1, JSON.stringify(favs).slice(0, 120));
await dlg.getByRole('textbox').fill('InnoTrek'); await page.waitForTimeout(400);
check('search narrows the list', await dlg.getByRole('option').count() >= 1 && !(await dlg.getByRole('option', { name: /NIPP/ }).count()));
await shot(page, 'program-picker');
await page.keyboard.press('Escape');

// 7, 11, 12, 13: campaign header and tabs.
await go(page, `/campaigns/${mic.id}`);
check('no Next edition button', !(await page.getByRole('button', { name: 'Next edition' }).count()));
check('no Accepting applications switch in the header', !(await page.getByRole('switch', { name: 'Accepting applications' }).count()));
check('no trophy icon on the campaign', !(await page.locator('[data-slot=sidebar-inset] svg.lucide-trophy').count()));
const tabs = await page.evaluate(() => { const l = document.querySelector('[role=tablist]'); const w = l.parentElement; return { v: w.scrollHeight - w.clientHeight, oy: getComputedStyle(w).overflowY }; });
check('tab strip cannot scroll vertically', tabs.oy === 'hidden', JSON.stringify(tabs));
await page.getByRole('button', { name: 'Change campaign' }).click();
check('campaign picker opens as a dialog', await page.getByRole('dialog').count() === 1);
await shot(page, 'campaign-picker'); await page.keyboard.press('Escape');

// 10: one status bar, at the table foot, inside the window.
const bar = await page.evaluate(() => { const f = [...document.querySelectorAll('[aria-live=polite]')].filter(e => /applications?/.test(e.textContent) && /loaded|application/.test(e.textContent));
  return f.map(e => ({ t: e.textContent, bottom: e.getBoundingClientRect().bottom, h: innerHeight })); });
check('exactly one status line', bar.length === 1, JSON.stringify(bar.map(b => b.t)));
check('status bar is visible without scrolling', bar[0] && bar[0].bottom <= bar[0].h, bar[0] && `${Math.round(bar[0].bottom)} of ${bar[0].h}`);
check('no separate Showing line', !(await page.getByText(/^Showing \d/).count()));
await shot(page, 'campaign');

// 9: the View panel.
await page.getByRole('button', { name: 'View', exact: true }).click();
const view = page.locator('[data-slot=popover-content]');
check('View panel groups layout, sort, rows and columns', (await Promise.all(['Layout', 'Sort by', 'Row height', 'Show columns'].map(t => view.getByRole('heading', { name: t }).count()))).every(n => n === 1));
const over = await view.evaluate(el => [...el.querySelectorAll('button, label')].filter(b => b.scrollWidth > b.clientWidth + 1 && getComputedStyle(b).overflow !== 'hidden').map(b => b.textContent));
check('nothing in the View panel overflows', !over.length, over.join(', '));
check('rows default to Compact', await view.getByRole('radio', { name: 'Compact' }).getAttribute('data-state') === 'on');
check('Board sits with the other layouts', await view.getByRole('button', { name: 'Board' }).count() === 1);
await shot(page, 'view-panel');
await page.keyboard.press('Escape');

// 8: Add filter over any field.
await page.getByRole('button', { name: 'Add filter' }).click();
const opts = await page.getByRole('option').count();
check('Add filter lists every field', opts >= 15, `${opts} fields`);
await page.getByRole('option', { name: 'Status', exact: true }).click();
await page.getByRole('checkbox', { name: 'Active' }).click();
await page.getByRole('button', { name: 'Apply' }).click(); await page.waitForLoadState('networkidle');
check('filter goes into the address', page.url().includes('status=active'), page.url());
let statusAfter = 'no status bar';
for (let i = 0; i < 20; i++) { statusAfter = await page.locator('[aria-live=polite]').filter({ hasText: /application/ }).first().textContent({ timeout: 2000 }).catch(() => 'no status bar'); if (!/^Loading|no status/.test(statusAfter)) break; await page.waitForTimeout(250); }
check('status bar counts the filter', /1 filter/.test(statusAfter), statusAfter);
check('hardcoded filter chips are gone', !(await page.getByRole('button', { name: 'Technology readiness' }).count()));
await shot(page, 'filter');

// 7: campaign Settings and its rules, on a QA campaign.
const created = await api('POST', `/api/programs/${mic.program_id}/spaces`, { name: 'QA Retail 2027 challenge', role: 'campaign' });
check('a campaign can be created from the wizard endpoint', created.s === 200, JSON.stringify(created.j));
const C = created.j.id;
const copied = await api('POST', `/api/spaces/${mic.id}/duplicate`, { name: 'QA Copy 2027', program_id: nipp.id });
const cb = (await api('GET', '/api/bootstrap')).j.spaces.find(s => s.id === copied.j?.id);
check('a copied campaign can go to another program', cb?.program_id === nipp.id, cb?.program_id);
await go(page, `/campaigns/${C}?settings=1`);
const sd = page.getByRole('dialog');
check('Settings opens as a centred sheet', await sd.count() === 1);
const roundTabs = await sd.getByRole('tab').count();
check('Settings shows the campaign and each round as tabs', roundTabs >= 3, `${roundTabs} tabs`);
await sd.getByRole('switch', { name: 'Accepting applications' }).click();
await sd.getByText('Saved').waitFor({ timeout: 5000 }).catch(() => {});
check('changes save at once and say Saved', await sd.getByText('Saved').count() === 1);
await sd.getByRole('tab').nth(1).click();
for (const n of ['Add applications', 'Auto move application', 'Application auto promote', 'Allow multiple applications']) check(`round has ${n}`, await sd.getByRole('switch', { name: n }).count() === 1);
check('round has start and end dates and no end date', await sd.getByLabel('Start date', { exact: true }).count() === 1 && await sd.getByLabel('End date', { exact: true }).count() === 1 && await sd.getByText('This form has no end date').count() === 1);
check('round has the reapplication waiting period', await sd.getByLabel('Reapplication waiting period (days)').count() === 1);
await sd.getByRole('tab', { name: 'Communications' }).click();
for (const n of ['Promotional email', 'Rejection email', 'Withdraw email', 'Edit application access email', 'Onboarding email', 'Submission email', 'Onboarding SMS']) check(`communications has ${n}`, await sd.getByText(n, { exact: true }).count() === 1);
check('Advanced settings and Close are there', await sd.getByRole('button', { name: 'Advanced settings' }).count() === 1 && await sd.getByRole('button', { name: 'Close' }).count() >= 1);
await shot(page, 'campaign-settings');
await sd.getByRole('button', { name: 'Advanced settings' }).click(); await page.waitForLoadState('networkidle');
const h = await page.evaluate(() => { const e = [...document.querySelectorAll('h1')].find(x => x.textContent.includes('Advanced settings')); return e ? parseFloat(getComputedStyle(e).fontSize) : 0; });
check('Advanced settings title is a normal page title size', h > 0 && h <= 22, `${h}px`);

// Admission rules on the QA campaign (portal apply path).
const meta = (await api('GET', `/api/spaces/${C}/meta`)).j;
const first = meta.stages.find(s => s.settings?.add) ?? meta.stages[0];
const key = (await api('GET', '/api/bootstrap')).j.spaces.find(s => s.id === C).key;
const applicant = await session('qa-fb-applicant@test.local', 'applicant');
const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
await api('PATCH', `/api/stages/${first.id}/settings`, { opens: tomorrow });
let r = await applicant.api('POST', `/api/portal/${key}/apply`, { data: {} });
check('applying before the start date is refused', r.s === 403 && /open/i.test(r.j?.error ?? ''), JSON.stringify(r.j));
r = await api('PATCH', `/api/stages/${first.id}/settings`, { opens: '2027-02-01', closes: '2027-01-01' });
check('an end date before the start date is refused', r.s === 400);
await api('PATCH', `/api/stages/${first.id}/settings`, { opens: '', closes: '' });
const fields = meta.fields.filter(f => f.public && f.required);
const data = Object.fromEntries(fields.map(f => [f.key, f.type === 'email' ? 'qa-fb-applicant@test.local' : f.type === 'number' ? 1 : f.type === 'select' ? f.options?.choices?.[0] : f.type === 'url' ? 'https://example.com' : f.type === 'date' ? '2027-01-01' : 'QA answer']));
r = await applicant.api('POST', `/api/portal/${key}/apply`, { data });
check('a first application is accepted', r.s === 200, JSON.stringify(r.j));
r = await applicant.api('POST', `/api/portal/${key}/apply`, { data });
check('a second application is refused by default', r.s === 409, JSON.stringify(r.j));
await api('PATCH', `/api/stages/${first.id}/settings`, { multiApply: true });
r = await applicant.api('POST', `/api/portal/${key}/apply`, { data });
check('Allow multiple applications lets a second one in', r.s === 200, JSON.stringify(r.j));
await api('PATCH', `/api/stages/${first.id}/settings`, { reapplyDays: 30 });
r = await applicant.api('POST', `/api/portal/${key}/apply`, { data });
check('the reapplication waiting period holds', r.s === 409 && /30 days/.test(r.j?.error ?? ''), JSON.stringify(r.j));
await api('PATCH', `/api/stages/${first.id}/settings`, { reapplyDays: 0, autoMove: true });
r = await applicant.api('POST', `/api/portal/${key}/apply`, { data });
const moved = (await api('GET', `/api/items/${r.j?.id}`)).j;
check('Auto move sends a new application to the next round', r.s === 200 && moved?.item?.stage_id && moved.item.stage_id !== first.id, JSON.stringify(moved?.item?.stage_id));
await api('PATCH', `/api/spaces/${C}`, { settings: { open: false } });
r = await applicant.api('POST', `/api/portal/${key}/apply`, { data });
check('a closed campaign refuses applications', r.s === 403);

// Dark mode, card view tooltip.
const dark = await session('qa-owner@test.local', 'owner', { colorScheme: 'dark' });
await dark.page.evaluate(() => localStorage.setItem('theme', 'dark'));
await go(dark.page, `/campaigns/${mic.id}?layout=cards`);
await shot(dark.page, 'campaign-cards-dark');
let tip = null;
for (const el of await dark.page.locator('[data-slot=sidebar-inset] ul .line-clamp-1, [data-slot=sidebar-inset] ul .line-clamp-2').all()) {
  await el.hover(); await dark.page.waitForTimeout(150); await el.hover({ position: { x: 2, y: 2 } }); await dark.page.waitForTimeout(500);
  tip = await dark.page.evaluate(() => { const t = document.querySelector('[data-slot=tooltip-content]'); if (!t) return null; const s = getComputedStyle(t); return { bg: s.backgroundColor, fg: s.color }; });
  if (tip) break;
}
check('card tooltip uses popover colours, not a white block', !!tip && tip.bg !== tip.fg && tip.bg !== 'rgb(255, 255, 255)', JSON.stringify(tip));
if (tip) await shot(dark.page, 'tooltip-dark');
} catch (e) { check('script ran to the end', false, String(e).split('\n')[0]); }
check('no console errors', !errors.length, errors.slice(0, 3).join(' | '));
await browser.close();
for (const [s, n, d] of results) console.log(s, n, d ? `(${d})` : '');
console.log(`${results.filter(r => r[0] === 'PASS').length} passed, ${results.filter(r => r[0] === 'FAIL').length} failed`);
