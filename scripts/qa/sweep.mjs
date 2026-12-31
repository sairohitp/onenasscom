// Visual sweep: opens every route, every tab on it and every menu or dialog a visible button opens, takes a picture, and
// measures what is drawn against the design rules (docs/DESIGN.md). It only looks: it presses no button that saves,
// sends or deletes. Seed a local server first (scripts/qa/seed.mjs) so pages have content.
//   node scripts/qa/sweep.mjs <ids.json> <out dir> [group,...]
// Environment: QA_WIDTH (1280), QA_HEIGHT (900), QA_THEME (light or dark), QA_LAYERS=0 to skip menus and dialogs.
import { createRequire } from 'module'; import { mkdirSync, readFileSync, writeFileSync } from 'fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const B = process.env.QA_URL || 'http://127.0.0.1:8787', W = +(process.env.QA_WIDTH || 1280), H = +(process.env.QA_HEIGHT || 900), THEME = process.env.QA_THEME || 'light';
const LAYERS = process.env.QA_LAYERS !== '0', PHONE = W < 600;
const [idsFile, out, only] = process.argv.slice(2);
const x = JSON.parse(readFileSync(idsFile, 'utf8'));

// [name, path, extra tab names that are not drawn as tabs]
const GROUPS = {
  work: ['owner', [['home', '/'], ['programs', '/programs'], ['program', `/programs/${x.programs.NIPP}`], ['program-dtc', `/programs/${x.programs['DeepTech Club']}`], ['functions', '/functions'], ['tasks', '/tasks'], ['notifications', '/notifications'], ['inbox', '/inbox'], ['space-tasks', `/s/${x.teamTasks}`], ['space-tracker', `/s/${x.tracker}`]]],
  campaigns: ['owner', [['campaigns', '/campaigns'], ['campaign-2025', `/campaigns/${x.mic}`], ['campaign-2026', `/campaigns/${x.mic26}`], ['campaign-empty', `/campaigns/${x.ric}`], ['campaign-settings', `/campaigns/${x.mic26}?settings=1`], ['campaign-advanced', `/campaigns/${x.mic26}?panel=settings`], ['application', `/campaigns/${x.mic26}?item=${x.app}`]]],
  startups: ['owner', [['startups', '/startups'], ['cohort', `/startups/${x.cohort}`], ['cohort-record', `/startups/${x.cohort}?item=${x.startupItem}`], ['mentoring', '/mentoring'], ['mentoring-cohort', `/mentoring/${x.cohort}`], ['funding', '/funding'], ['fund', `/funding/${x.fund}`], ['deals', '/deals'], ['deal', `/deals/${x.deal}`]]],
  directory: ['owner', [['organizations', '/organizations'], ['people', '/people'], ['person', `/people/${x.person}`], ['teams', '/teams'], ['lists', '/directory/lists'], ['list', `/directory/lists/${x.list}`], ['pipeline', '/directory/pipeline'], ['compare', '/directory/compare'], ['sectors', '/directory/sectors'], ['membership', '/directory/membership'], ['requests', '/directory/requests']]],
  profile: ['owner', [['organization', `/organizations/${x.org}`], ['corporate', `/organizations/${x.corporate}`]]],
  spaces: ['owner', [['deliverables', `/s/${x.deliverables}`], ['partnerships', `/s/${x.partnerships}`], ['engagements', `/s/${x.engagements}`], ['usecases', '/usecases'], ['grants', '/grants'], ['mail', '/mail'], ['space-settings', `/s/${x.partnerships}?panel=settings`], ['deliverable-record', `/s/${x.teamTasks}?item=${x.teamTaskItem ?? ''}`]]],
  events: ['owner', [['events', '/events'], ['event', `/events/${x.event}`], ['event-rsvp', `/events/${x.event2}`], ['forms', '/forms'], ['form', `/forms/${x.forms[0]}`], ['form-survey', `/forms/${x.forms[1]}`]]],
  comms: ['owner', [['announcements', '/announcements'], ['announcement', `/announcements/${x.announcement}`], ['announcement-new', '/announcements/new'], ['groups', '/groups'], ['group', `/groups/${x.group}`], ['templates', '/mail-templates'], ['template', `/mail-templates/${x.template}`], ['template-new', '/mail-templates/new']]],
  tools: ['owner', [['grievances', '/grievances'], ['noticeboard', '/noticeboard'], ['resources', '/resources'], ['learning', '/learning'], ['learning-sessions', '/learning/sessions'], ['learning-session', `/learning/sessions/${x.learningSession}`], ['learning-courses', '/learning/courses'], ['learning-course', `/learning/courses/${x.course}`], ['learning-library', '/learning/library'], ['insights', '/insights'], ['insight-new', '/insights/new'], ['insight', `/insights/${x.report}`], ['assistant', '/assistant'], ['assistant-files', '/assistant/files']]],
  manage: ['owner', [['setup', '/setup'], ['setup-site', '/setup/site'], ['setup-calendar', '/setup/calendar'], ['setup-usage', '/setup/usage'], ['setup-public', '/setup/public-site'], ['setup-domains', '/setup/domains'], ['setup-developers', '/setup/developers'], ['setup-privacy', '/setup/privacy'], ['access', '/admin/access'], ['duplicates', '/admin/duplicates'], ['audit', '/admin/audit'], ['account', '/account'], ['not-found', '/nothing-here']]],
  portal: ['founder', [['portal', '/portal'], ['portal-home', '/'], ['portal-account', '/account'], ['apply', `/apply/${x.micKey ?? ''}`], ['no-access', '/campaigns']]],
  mentor: ['mentor', [['portal-mentor', '/portal']]],
  public: ['visitor', [['public-home', '/'], ['explore', '/explore'], ['login', '/login'], ['public-event', `/e/${x.event}`], ['public-event-rsvp', `/e/${x.event2}`], ['public-form', `/f/${x.forms[2]}`], ['public-support', '/support'], ['public-calendar', '/calendar'], ['public-mentors', '/explore/mentors'], ['public-startups', '/explore/startups'], ['public-status', '/status'], ['public-page', '/p/about'], ['public-signage', `/e/${x.event}/signage`], ['public-print', `/e/${x.event}/print`]]],
};
const WHO = { owner: ['qa-owner@test.local', 'owner'], founder: ['qa-arjun@test.local', 'applicant'], mentor: ['qa-suresh@test.local', 'applicant'], visitor: null };

/** Runs in the page. Returns findings as [rule, detail]; `scope` limits it to an open menu or dialog. */
function inspect({ scope, width, phone }) {
  const found = [], seen = new Set();
  const add = (rule, detail) => { const k = rule + '|' + detail; if (!seen.has(k)) { seen.add(k); found.push([rule, String(detail).replace(/\s+/g, ' ').slice(0, 180)]); } };
  const layers = [...document.querySelectorAll('[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[data-slot=popover-content]')].filter(e => e.getBoundingClientRect().width);
  const root = scope ? layers.at(-1) : document.body; if (!root) return found;
  const cv = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }), cache = new Map();
  const rgba = c => { if (!cache.has(c)) { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; cache.set(c, [d[0], d[1], d[2], d[3] / 255]); } return cache.get(c); };
  const chroma = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b);
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const backing = el => { const stack = []; for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) { stack.push(c); if (c[3] >= 1) break; } } let c = [255, 255, 255, 1]; for (const s of stack.reverse()) c = over(s, c); return c; };
  const shown = el => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let e = el; e && e !== document.body; e = e.parentElement) { const s = getComputedStyle(e); if (s.visibility === 'hidden' || +s.opacity < .05 || s.clipPath === 'inset(50%)' || (s.position === 'absolute' && e.offsetWidth <= 1)) return false; } return true; };
  const label = el => `${el.dataset?.slot || el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 70)}"`;
  const inView = r => r.bottom > 0 && r.top < innerHeight;

  if (!scope) {
    if (document.documentElement.scrollWidth > innerWidth + 1) add('page-overflow', `${document.documentElement.scrollWidth} px wide in ${innerWidth}`);
    const h1 = [...document.querySelectorAll('h1')].filter(shown); if (h1.length !== 1) add('h1-count', h1.length + ': ' + h1.map(h => h.textContent.trim().slice(0, 30)).join(' | '));
    if (!document.title || document.title === 'onenasscom') add('page-title', document.title || 'none');
    if ([...document.querySelectorAll('[data-slot=skeleton]')].some(shown)) add('stuck-loading', 'skeletons are still showing');
  } else {
    const r = root.getBoundingClientRect();
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) add('layer-offscreen', `${label(root)} ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
    if (/^(menu|listbox)$/.test(root.getAttribute('role')) && root.scrollHeight > root.clientHeight + 4) add('menu-scrolls', `${root.scrollHeight} px in ${root.clientHeight}: ${root.querySelectorAll('[role=menuitem],[role=option]').length} choices`);
    if (/dialog/.test(root.getAttribute('role') || '') && root.dataset.slot !== 'popover-content' && ![...root.querySelectorAll('button')].some(b => /close|cancel|done|back/i.test(b.textContent + (b.getAttribute('aria-label') || '')))) add('no-close', label(root));
  }

  const texts = [];
  for (const el of root.querySelectorAll('*')) {
    const tag = el.tagName; if (/^(SCRIPT|STYLE|PATH|G|CIRCLE|LINE|RECT|POLYLINE|DEFS|TITLE|OPTION)$/i.test(tag)) continue;
    const own = [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim()).join(' ');
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;

    if (tag === 'svg' || tag === 'SVG') {
      if (el.closest('[data-chart],[role=img],.recharts-wrapper') || r.width > 40) continue;
      if (!shown(el)) continue;
      const c = rgba(cs.color); if (chroma(c) > 40 && c[3] > .3 && !el.closest('[data-variant=destructive],[data-slot=button][class*=bg-primary]')) add('icon-colour', `${el.getAttribute('class')?.match(/lucide-[\w-]+/)?.[0] || 'svg'} in ${label(el.parentElement)}`);
      continue;
    }
    if (r.width <= 12 && r.height <= 12 && r.width >= 4 && parseFloat(cs.borderRadius) >= r.width / 2 - 1 && chroma(rgba(cs.backgroundColor)) > 40 && rgba(cs.backgroundColor)[3] > .3 && shown(el)) add('coloured-dot', label(el.parentElement));

    const scrolls = /(auto|scroll)/;
    if (scrolls.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1 && el.clientHeight < 90 && el.clientHeight > 0 && tag !== 'TEXTAREA' && shown(el)) add('strip-scrolls-down', `${label(el)} ${el.scrollHeight} in ${el.clientHeight}`);

    const control = el.matches('button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=combobox],[role=checkbox],[role=switch],[role=tab],[role=menuitem]');
    if (control && shown(el)) {
      const id = el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      const named = (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.textContent.trim() || el.getAttribute('title') || id || el.closest('label') || el.querySelector('img[alt]:not([alt=""])'));
      if (!named) add('no-name', `${tag.toLowerCase()} ${el.getAttribute('type') || ''} ${el.getAttribute('placeholder') || ''} ${el.className.toString().slice(0, 60)}`);
      if (tag === 'SELECT') add('native-select', label(el));
      if (phone && (r.height < 24 || r.width < 24) && !el.closest('p,li,td') && inView(r) && !/sr-only/.test(el.className)) add('small-target', `${label(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (/^(INPUT|TEXTAREA)$/.test(tag) || /select-trigger|combobox/.test(el.dataset.slot || '')) { if (r.width > 1000 && width > 1600) add('stretched-control', `${label(el)} ${el.getAttribute('placeholder') || el.id} ${Math.round(r.width)} px`); }
      if (tag === 'INPUT' && el.value && el.scrollWidth > el.clientWidth + 2 && !/date|time/.test(el.type)) add('input-clipped', `${id?.textContent || el.getAttribute('aria-label') || el.id}: ${el.value.slice(0, 60)}`);
      if (/^(BUTTON|A)$/.test(tag) && own && r.height > parseFloat(cs.lineHeight) * 2.1 && el.matches('[data-slot=button],[data-slot=tabs-trigger],[data-slot=badge]') && !el.querySelector('div,p') && r.height > 44) add('wrapped-control', `${label(el)} ${Math.round(r.height)} px high`);
    }
    if (!own) continue;
    if (!shown(el)) continue;
    texts.push([el, r]);
    const size = parseFloat(cs.fontSize);
    if (![14.6667, 18.6667, 21.3333, 16].some(s => Math.abs(s - size) < .15) && !el.closest('[data-chart],.recharts-wrapper')) add('font-size', `${size.toFixed(1)} px: ${label(el)}`);
    if (cs.textTransform === 'uppercase' && own.length > 3) add('uppercase', label(el));
    if (!cs.fontFamily.startsWith('Inter') && !/mono/i.test(cs.fontFamily)) add('font', `${cs.fontFamily.slice(0, 30)}: ${label(el)}`);

    const table = el.closest('table');
    if (el.scrollWidth > el.clientWidth + 1 && /(hidden|clip)/.test(cs.overflowX) && el.clientWidth > 0) {
      const full = el.title || el.closest('[title]')?.title || el.closest('[data-slot=tooltip-trigger]') || el.closest('[aria-label]');
      if (cs.textOverflow !== 'ellipsis' && !cs.webkitLineClamp?.match(/\d/)) add('clipped', `${label(el)} ${el.scrollWidth} in ${el.clientWidth}`);
      else if (!full) add('ellipsis-no-full-text', `${el.closest('th') ? 'th ' : ''}${label(el)}`);
    }
    if (r.right > innerWidth + 2 && inView(r)) { let e = el.parentElement, ok = false; while (e) { const o = getComputedStyle(e).overflowX; if (/(auto|scroll|hidden|clip)/.test(o) && e.getBoundingClientRect().right <= innerWidth + 2) { ok = true; break; } e = e.parentElement; } if (!ok) add('offscreen', label(el)); }

    if (!el.closest('[data-disabled],[disabled],[aria-disabled=true]') && inView(r)) {
      const bg = backing(el), fg = over(rgba(cs.color), bg), a = lum(fg), b = lum(bg), ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      if (ratio < (size >= 21 || (size >= 18.6 && +cs.fontWeight >= 700) ? 3 : 4.5)) add('contrast', `${ratio.toFixed(1)}: ${label(el)}`);
    }
    if (/\b[A-Z]{2,5}-\d{1,6}\b/.test(own) && !/COVID|ISO-|SHA-|UTF-|GPT-|AES-|RSA-|MIL-/.test(own) && !table?.closest('[data-codes]')) add('record-id', own.match(/\b[A-Z]{2,5}-\d{1,6}\b/)[0] + ' in ' + label(el));
    if (/\bundefined\b|\bNaN\b|\[object|Invalid Date|\{\{\w+\}\}/.test(own) && !el.closest('[contenteditable],textarea,[data-tokens]')) add('raw-value', label(el));
    if (/^[a-z]+(_[a-z]+)+$/.test(own)) add('raw-value', own);
    if (/\b\d{4}-\d{2}-\d{2}\b/.test(own)) add('iso-date', label(el));
    const muted = Math.abs(lum(rgba(cs.color)) - lum(backing(el))) < .75;
    const slot = el.closest('[data-slot$=description]');
    if (slot && !/sr-only/.test(slot.className)) add('hint', `[${slot.dataset.slot}] ${slot.textContent.trim()}`);
    else if (muted && !el.closest('td,th,[role=menu],[data-comment],[contenteditable],[data-slot=sidebar]') && own.split(/\s+/).length >= 5 && /[.…]$/.test(own)) add('hint', own);
  }

  // Text drawn over other text.
  const leaves = texts.filter(([e, r]) => inView(r) && !e.closest('[data-slot=toast],[aria-hidden=true]')).slice(0, 700);
  const boxes = leaves.map(([e]) => { const g = document.createRange(); g.selectNodeContents(e); const b = g.getBoundingClientRect(); return [e, b]; });
  const layerOf = e => { for (let p = e; p; p = p.parentElement) if (/(fixed|sticky)/.test(getComputedStyle(p).position)) return p; return null; };
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, ra] = boxes[i], [b, rb] = boxes[j];
    const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
    if (w > 6 && h > 6 && !a.contains(b) && !b.contains(a) && layerOf(a) === layerOf(b) && !a.closest('svg') && !b.closest('svg')) {
      const clip = e => { for (let p = e.parentElement; p; p = p.parentElement) if (/(hidden|auto|scroll|clip)/.test(getComputedStyle(p).overflow)) return p.getBoundingClientRect(); return null; };
      const ca = clip(a), cb = clip(b); if ((ca && (ra.right > ca.right + 1 || ra.bottom > ca.bottom + 1)) || (cb && (rb.right > cb.right + 1 || rb.bottom > cb.bottom + 1))) continue;
      add('text-overlap', `${label(a)} over ${label(b)}`);
    }
  }

  // Tables: columns with nothing in them, headings cut off, rows of uneven height.
  for (const t of root.querySelectorAll('table')) {
    if (!shown(t)) continue;
    const heads = [...t.querySelectorAll('thead th')], rows = [...t.querySelectorAll('tbody tr')].filter(r => r.children.length === heads.length);
    if (rows.length < 5) continue;
    heads.forEach((th, i) => { const n = th.textContent.trim(); if (n && rows.every(r => /^[-–]?$/.test(r.children[i].textContent.trim()) && !r.children[i].querySelector('svg,img,button,input'))) add('empty-column', n); });
    const hs = rows.map(r => Math.round(r.getBoundingClientRect().height)), lo = Math.min(...hs), hi = Math.max(...hs); if (hi > lo * 1.35) add('uneven-rows', `${lo} to ${hi} px: ${heads.map(h => h.textContent.trim()).filter(Boolean).slice(0, 4).join(', ')}`);
  }
  return found;
}

const NO = /delete|remove|archive|send|sign out|revoke|discard|withdraw|reject|restore|download|export|copy|print|publish|close event|end |issue|switch|turn|merge|duplicate|unlist|follow|star|favourite|pin|reload|refresh|retry|collapse|toggle sidebar|undo|test/i;
const OPENS = /^(new|add|create|edit|import|invite|settings|view|filter|sort|more|change|manage|choose|select|upload|options|columns|customi[sz]e|share|move|assign|schedule|log|record|raise|request|save view|save as|actions|open)/i;
const browser = await chromium.launch(), report = [];
const run = async group => {
  const [who, pages] = GROUPS[group], dir = `${out}/${W}-${THEME}/${group}`; mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, colorScheme: THEME, hasTouch: PHONE, isMobile: PHONE, reducedMotion: 'reduce' }), page = await ctx.newPage();
  if (WHO[who]) await page.goto(`${B}/auth/dev?email=${WHO[who][0]}&role=${WHO[who][1]}&next=/support`);
  let view = ''; const say = (rule, detail) => report.push({ group, view, rule, detail });
  page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) say('console', m.text().slice(0, 200)); });
  page.on('pageerror', e => say('page-error', String(e).slice(0, 200)));
  page.on('response', r => { if (r.status() >= 400 && r.url().includes('/api/') && !(who === 'visitor' && r.status() === 401)) say('api-error', `${r.status()} ${r.request().method()} ${r.url().replace(B, '').slice(0, 120)}`); });
  const settle = async () => { await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {}); await page.waitForFunction(() => ![...document.querySelectorAll('[data-slot=skeleton]')].some(e => e.getBoundingClientRect().width), null, { timeout: 4000 }).catch(() => {}); await page.waitForTimeout(120); };
  let n = 0; const shoot = async (name, scope) => {
    const o = { path: `${dir}/${String(++n).padStart(3, '0')}${scope ? 'L' : 'P'}-${name.replace(/[^\w-]+/g, '_').slice(0, 70)}.jpg`, type: 'jpeg', quality: 80 };
    const clip = await page.evaluate(({ scope, W, H }) => {
      if (!scope) return { x: 0, y: 0, width: W, height: Math.min(2600, Math.max(H, document.documentElement.scrollHeight)) };
      const l = [...document.querySelectorAll('[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[data-slot=popover-content]')].filter(e => e.getBoundingClientRect().width).at(-1); if (!l) return null;
      const r = l.getBoundingClientRect(), x = Math.max(0, r.left - 10), y = Math.max(0, r.top - 34); return { x, y, width: Math.min(W, r.right + 10) - x, height: Math.min(H, r.bottom + 10) - y };
    }, { scope, W, H });
    if (!clip || clip.width < 5 || clip.height < 5) return;
    await page.screenshot({ ...o, clip, fullPage: !scope });
  };
  const look = async (name, scope) => { view = name; for (const [r, d] of await page.evaluate(inspect, { scope, width: W, phone: PHONE })) say(r, d); await shoot(name, scope); };
  const triggered = new Set();
  const mark = first => page.evaluate(first => [...document.querySelectorAll(first ? 'header button, #main button, main button, [role=combobox]' : (document.querySelector('#main') ? '#main button, #main [role=combobox]' : 'main button, main [role=combobox]'))].forEach((b, i) => { b.dataset.sweep = i; }), first);
  const layers = async (name, first) => {
    if (!LAYERS) return;
    await mark(first);
    const list = await page.evaluate(() => [...document.querySelectorAll('[data-sweep]')].map(b => { const i = +b.dataset.sweep, r = b.getBoundingClientRect(); return { i, t: (b.getAttribute('aria-label') || b.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60), pop: b.getAttribute('aria-haspopup') || (b.getAttribute('role') === 'combobox' ? 'listbox' : ''), ok: r.width > 0 && r.height > 0 && !b.disabled && b.getAttribute('role') !== 'tab' && r.top < innerHeight * 3, row: !!b.closest('tbody,[role=row]') }; }));
    const rowDone = new Set();
    for (const b of list) {
      if (!b.ok || NO.test(b.t) || !(b.pop || OPENS.test(b.t))) continue;
      const key = b.row ? 'row:' + b.t.replace(/ .*/, '') : b.t; if (b.row ? rowDone.has(key) : triggered.has(name.split(' ')[0] + key)) continue; rowDone.add(key); triggered.add(name.split(' ')[0] + key);
      const url = page.url(), before = await page.locator('[role=dialog],[role=menu],[role=listbox],[role=alertdialog]').count();
      const el = page.locator(`[data-sweep="${b.i}"]`).first();
      if (!await el.click({ timeout: 1200 }).then(() => true, () => false)) continue;
      await page.waitForTimeout(160);
      if (page.url() !== url && !(await page.locator('[role=dialog],[role=menu],[role=listbox]').count())) { await page.goto(url); await settle(); await mark(first); continue; }
      if (await page.locator('[role=dialog],[role=menu],[role=listbox],[role=alertdialog]').count() > before) { await settle(); await look(`${name} > ${b.t || 'button'}`, true); }
      for (let k = 0; k < 3 && await page.locator('[role=dialog],[role=menu],[role=listbox],[role=alertdialog]').count() > before; k++) { await page.keyboard.press('Escape'); await page.waitForTimeout(140); const leave = page.getByRole('button', { name: /^(discard|leave|close without saving)/i }); if (await leave.count()) await leave.first().click().catch(() => {}); }
      if (await page.locator('[role=dialog],[role=menu],[role=listbox],[role=alertdialog]').count() > before) { view = `${name} > ${b.t}`; say('escape-does-not-close', b.t); await page.goto(url); await settle(); await mark(first); }
    }
  };
  for (const [name, path] of pages) {
    view = name; const t0 = Date.now();
    await page.goto(B + path, { waitUntil: 'domcontentloaded' }).catch(e => say('page-error', String(e))); await settle();
    if (Date.now() - t0 > 4000) say('slow', `${Date.now() - t0} ms`);
    await look(name); await layers(name, path === pages[0][1]);
    // Every tab of the first two tab strips.
    const strips = await page.evaluate(() => [...document.querySelectorAll('[role=tablist]')].filter(t => t.getBoundingClientRect().width).slice(0, 2).map((t, i) => { t.dataset.strip = i; return [...t.querySelectorAll('[role=tab]')].map(b => [b.textContent.trim().replace(/\s+/g, ' '), b.getAttribute('aria-selected') === 'true']); }));
    for (const [i, tabs] of strips.entries()) for (const [k, [tab, on]] of tabs.entries()) {
      if (on) continue;
      const t = page.locator('[role=tablist]').nth(i).locator('[role=tab]').nth(k);
      if (!await t.click({ timeout: 1500 }).then(() => true, () => false)) { say('tab-not-clickable', tab); continue; }
      await settle(); await look(`${name} / ${tab}`); await layers(`${name} / ${tab}`);
      if (await page.locator('[role=tablist]').count() <= i) { await page.goto(B + path); await settle(); }
    }
  }
  await ctx.close(); return n;
};
const names = only ? only.split(',') : Object.keys(GROUPS), t0 = Date.now(), counts = [];
for (const g of names) counts.push(`${g} ${await run(g).catch(e => { report.push({ group: g, view: '', rule: 'sweep-error', detail: String(e).slice(0, 300) }); return 0; })}`);
await browser.close();
writeFileSync(`${out}/${W}-${THEME}/${names.join('+')}.json`, JSON.stringify(report));
console.log(`${counts.join(', ')} views in ${Math.round((Date.now() - t0) / 1000)} s, ${report.length} findings`);
