// Fills every section of a LOCAL dev server with believable, invented data, so pages can be reviewed the way a person will
// see them and not only in their empty state. All people are invented and use @test.local addresses; nothing is emailed.
// Take a copy of the local D1 file first and put it back afterwards: this writes to about 60 tables.
//   node scripts/qa/seed.mjs [ids.json]
import { writeFileSync } from 'fs';
const B = process.env.QA_URL || 'http://127.0.0.1:8787';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(B)) throw new Error('The seed only runs against a local server');
let failed = 0;
const fail = (what, r) => { failed++; console.log('  FAILED', what, r.s, JSON.stringify(r.j)?.slice(0, 200)); };

async function signIn(email, role = 'applicant', name = '') {
  const r = await fetch(`${B}/auth/dev?email=${encodeURIComponent(email)}&role=${role}&next=/`, { redirect: 'manual' });
  const cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const me = await (await fetch(`${B}/api/me`, { headers: { cookie } })).json();
  const api = async (m, p, b, quiet) => {
    const x = await fetch(B + p, { method: m, headers: { cookie, 'x-csrf': me.csrf ?? '', origin: B, ...(b ? { 'content-type': 'application/json' } : {}) }, body: b ? JSON.stringify(b) : undefined });
    const out = { s: x.status, j: await x.json().catch(() => null) };
    if (out.s >= 300 && !quiet) fail(`${m} ${p}`, out);
    return out;
  };
  const upload = async (owner, ownerId, fileName, type, bytes, folder = '') => {
    const x = await fetch(`${B}/api/files?owner=${owner}&owner_id=${ownerId || ''}&name=${encodeURIComponent(fileName)}&folder=${encodeURIComponent(folder)}`, { method: 'POST', headers: { cookie, 'x-csrf': me.csrf ?? '', origin: B, 'content-type': type }, body: bytes });
    const j = await x.json().catch(() => null); if (x.status >= 300) fail(`upload ${fileName}`, { s: x.status, j });
    return j?.id;
  };
  if (name) await api('PATCH', '/api/me', { name }, true);
  return { id: me.user?.id ?? me.id, email, name, api, upload };
}
const pick = (a, i) => a[i % a.length];
const day = (d = 0) => new Date(Date.now() + 330 * 60_000 + d * 86400e3).toISOString().slice(0, 10);
const at = (d, hm) => `${day(d)}T${hm}`;
const ms = (d, h = 11) => Date.parse(`${day(d)}T${String(h).padStart(2, '0')}:00:00+05:30`);
// The smallest valid PDF, and a plain PNG drawn row by row, so file lists and banners have something real to show.
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\nxref\n0 4\n0000000000 65535 f \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n180\n%%EOF');

const ids = {};
const o = await signIn('qa-owner@test.local', 'owner', 'Kavya Raman');
ids.owner = o.id;

// ------------------------------------------------------------------------------------------------ people with accounts
const STAFF = [['ananya', 'Ananya Krishnamurthy'], ['vikram', 'Vikram Subramaniam'], ['meera', 'Meera Deshpande'], ['farhan', 'Farhan Qureshi'], ['priya', 'Priya Venkatesh'], ['rohan', 'Rohan Bhattacharya']];
const staff = [];
for (const [k, n] of STAFF) staff.push(await signIn(`qa-${k}@test.local`, 'admin', n));
const FOUNDERS = [['arjun', 'Arjun Mehta'], ['nandini', 'Nandini Raghunathan'], ['sameer', 'Sameer Kulkarni'], ['ishita', 'Ishita Banerjee'], ['karthik', 'Karthik Narayanan'], ['zoya', 'Zoya Ansari'], ['devika', 'Devika Pillai'], ['harsh', 'Harsh Vardhan Singh'],
  ['leela', 'Leela Chandrasekaran'], ['omkar', 'Omkar Patil'], ['tanvi', 'Tanvi Agarwal'], ['joseph', 'Joseph Kurian']];
const founders = [];
for (const [k, n] of FOUNDERS) founders.push(await signIn(`qa-${k}@test.local`, 'applicant', n));
ids.staff = staff.map(s => s.id); ids.founders = founders.map(f => f.id);
console.log('accounts', staff.length + founders.length + 1);

const boot = (await o.api('GET', '/api/bootstrap')).j;
const prog = Object.fromEntries(boot.programs.map(p => [p.short, p.id]));
const space = (name, program) => boot.spaces.find(s => s.name === name && (!program || s.program_id === prog[program]));
ids.programs = prog;
const startups = (await o.api('GET', '/api/organizations?kind=startup&limit=120')).j;
const corporates = (await o.api('GET', '/api/organizations?kind=corporate&limit=60')).j;
const rowsOf = r => r?.rows ?? r?.organizations ?? r?.items ?? [];
const S = rowsOf(startups), C = rowsOf(corporates);
if (S.length < 40 || C.length < 20) throw new Error(`Not enough directory rows: ${S.length} startups, ${C.length} corporates`);

// ------------------------------------------------------------------------------------------------ programs, spaces
for (const [short, members] of [['NIPP', [0, 1, 2]], ['DeepTech Club', [2, 3, 4]], ['InnoTrek', [1, 5]], ['AI CoE', [0, 4]], ['IoT CoE', [3]]])
  await o.api('PUT', `/api/programs/${prog[short]}/members`, { members: members.map((m, i) => ({ user_id: staff[m].id, role: i ? 'member' : 'lead' })) });
const cohort = (await o.api('POST', `/api/programs/${prog['DeepTech Club']}/spaces`, { name: 'DeepTech Club cohort 9', role: 'cohort' })).j.id;
const cohort2 = (await o.api('POST', `/api/programs/${prog.InnoTrek}/spaces`, { name: 'InnoTrek 2026 delegation', role: 'cohort' })).j.id;
const tracker = (await o.api('POST', `/api/programs/${prog.NIPP}/spaces`, { name: 'Enterprise proof of concept tracker', role: 'tracker' })).j.id;
Object.assign(ids, { cohort, cohort2, tracker });
const cohortSpace = (await o.api('GET', `/api/spaces/${cohort}`)).j;
const fkey = l => (cohortSpace.fields ?? cohortSpace.space?.fields ?? []).find(f => f.label === l)?.key;

const DOMAINS = ['Computer vision for manufacturing', 'Edge AI and embedded systems', 'Semiconductor design automation', 'Quantum-safe cryptography', 'Industrial robotics', 'Synthetic biology', 'Satellite imagery analytics', 'Battery management systems'];
const items = [];
for (let i = 0; i < 24; i++) {
  const org = S[i * 3], f = founders[i % founders.length];
  const data = { [fkey('Startup')]: [org.id], [fkey('Founder name')]: f.name, [fkey('Email')]: f.email, [fkey('Phone')]: `+91 98${String(45000000 + i * 137311).slice(0, 8)}`, [fkey('Onboarding date')]: day(-90 + i),
    [fkey('Expected graduation date')]: day(270 + i), [fkey('Domain and sectors')]: pick(DOMAINS, i), [fkey('Stage of startup')]: pick(['Ideation', 'Validation', 'Early traction', 'Scaling'], i),
    [fkey('Funding stage')]: pick(['Bootstrapped', 'Pre-seed', 'Seed', 'Series A', 'Grant funded'], i), [fkey('Team size')]: pick(['0-10', '10-25', '25-50', '50+'], i), [fkey('TRL')]: pick(['TRL 3-4', 'TRL 5-6', 'TRL 7-8', 'TRL 9'], i) };
  const r = await o.api('POST', `/api/spaces/${i < 18 ? cohort : cohort2}/items`, { data, owner_id: staff[i % 6].id });
  if (r.j?.id) items.push({ id: r.j.id, org, space: i < 18 ? cohort : cohort2 });
}
ids.startupItem = items[0]?.id; ids.startupItems = items.map(i => i.id);
console.log('cohort startups', items.length);
for (const [i, it] of items.slice(0, 18).entries()) {
  if (i % 7 === 5) await o.api('PUT', `/api/items/${it.id}/status`, { status: 'graduated' }, true);
  for (const [k, t] of ['Sign the program agreement', 'Complete the technology readiness assessment', 'Two enterprise introductions', 'Pilot statement of work signed'].slice(0, 2 + i % 3).entries())
    await o.api('POST', `/api/items/${it.id}/milestones`, { title: t, due_on: day(-20 + k * 25 + i), status: pick(['done', 'in_progress', 'todo'], k + i), description: k === 2 ? 'Introductions to two corporates in manufacturing or logistics, with notes added to the engagement history.' : '' });
}
for (const [i, k] of ['mentor', 'investor', 'market', 'mentor', 'investor'].entries()) await o.api('POST', `/api/items/${items[i].id}/connects`, { kind: k, message: pick(['Looking for a mentor who has taken an industrial computer vision product from pilot to ten factories.', 'Raising a seed round of 6 crore and would like introductions to deep tech funds.', 'We would like to meet two automotive OEMs in the Pune region.'], i) }, true);

// ------------------------------------------------------------------------------------------------ campaigns
const mic = space('Mobility Innovation Challenge 2025'), mic26 = space('Mobility Innovation Challenge 2026'), ric = space('Retail Innovation Challenge 2026');
Object.assign(ids, { mic: mic.id, mic26: mic26.id, ric: ric.id });
await o.api('PATCH', `/api/spaces/${mic26.id}`, { settings: { open: true, intro: 'Startups with a working mobility product are invited to solve problem statements set by six automotive and logistics companies. Selected teams run a paid pilot of up to twelve weeks.' } });
const micSpace = (await o.api('GET', `/api/spaces/${mic26.id}`)).j, micFields = micSpace.fields ?? micSpace.space?.fields ?? [];
const micStages = micSpace.stages ?? micSpace.space?.stages ?? [];
const apps = [];
for (let i = 0; i < 34; i++) {
  const org = S[60 + i] ?? S[i], f = founders[i % founders.length], data = {};
  for (const x of micFields) {
    if (x.type === 'link' && x.options?.target === 'organizations') data[x.key] = [org.id];
    else if (x.type === 'email') data[x.key] = f.email;
    else if (x.type === 'phone') data[x.key] = '+91 98450 12345';
    else if (x.type === 'url') data[x.key] = `https://${org.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24) || 'startup'}.example`;
    else if (x.type === 'select') data[x.key] = (x.options?.choices ?? x.options?.options ?? [])[i % ((x.options?.choices ?? x.options?.options ?? []).length || 1)];
    else if (x.type === 'multiselect') data[x.key] = (x.options?.choices ?? x.options?.options ?? []).slice(i % 2, i % 2 + 2);
    else if (x.type === 'longtext') data[x.key] = 'We detect road surface defects from dashboard cameras and rank them by repair cost. The product runs on 140 buses in two cities and has flagged 11,300 defects since March, of which 8,900 were confirmed by the municipal teams.';
    else if (x.type === 'text') data[x.key] = /founder|name/i.test(x.label) ? f.name : /startup|company/i.test(x.label) ? org.name : /city|location/i.test(x.label) ? pick(['Bengaluru', 'Pune', 'Chennai', 'Hyderabad', 'Gurugram'], i) : 'Predictive maintenance for mixed commercial fleets';
    else if (x.type === 'number') data[x.key] = 5 + i * 3;
    else if (x.type === 'date') data[x.key] = day(-400 + i);
    else if (x.type === 'checkbox') data[x.key] = i % 3 === 0;
  }
  for (const k of Object.keys(data)) if (data[k] === undefined) delete data[k];
  const r = await o.api('POST', `/api/spaces/${mic26.id}/items`, { title: org.name, data, stage_id: micStages[Math.min(5, Math.floor(i / 7))]?.id });
  if (r.j?.id) apps.push(r.j.id);
}
ids.micKey = mic26.key; ids.app = apps[14]; ids.apps = apps;
if (apps.length) {
  await o.api('POST', `/api/spaces/${mic26.id}/bulk`, { ids: apps.slice(0, 3), action: 'reject' });
  await o.api('POST', `/api/spaces/${mic26.id}/bulk`, { ids: apps.slice(3, 4), action: 'withdraw' });
  await o.api('POST', `/api/spaces/${mic26.id}/bulk`, { ids: apps.slice(5, 12), action: 'tag', add: ['Fleet', 'Pune cluster'] }, true);
  for (const id of apps.slice(12, 20)) {
    await o.api('PUT', `/api/items/${id}/evaluators`, { user_ids: staff.slice(0, 3).map(s => s.id), ids: staff.slice(0, 3).map(s => s.id) }, true);
    for (const [n, s] of staff.slice(0, 2).entries()) await s.api('PUT', `/api/items/${id}/evaluation`, { scores: Object.fromEntries((micSpace.settings?.criteria ?? micSpace.space?.settings?.criteria ?? []).map((c, k) => [c.key, Math.max(1, c.max - ((n + k) % 4))])), comment: 'Clear problem definition and a product already in daily use. The unit economics at 500 vehicles need a second look.' }, true);
    await staff[2].api('POST', `/api/items/${id}/comments`, { body: 'Spoke to the founder on Monday. They can start the pilot in the first week of March if the vehicle data is shared by mid February.', visibility: 'internal' }, true);
  }
  for (const [i, id] of apps.slice(14, 20).entries()) await o.api('POST', `/api/items/${id}/meetings`, { title: pick(['Jury presentation', 'Technical review with the plant team', 'Pilot scoping call'], i), starts_at: ms(3 + i * 2, 11 + i % 4), minutes: 45, link: 'https://meet.example.com/mic-2026', notes: 'Bring the deployment architecture and two customer references.' });
}
// Real applications from founders, so the applicant's portal and the edit requests have content.
const pubFields = micFields.filter(x => x.public);
for (const f of founders.slice(0, 5)) {
  const data = {}; for (const x of pubFields) data[x.key] = x.type === 'email' ? f.email : x.type === 'phone' ? '+91 98450 12345' : x.type === 'url' ? 'https://www.example.com' : ['select', 'multiselect'].includes(x.type) ? ((c) => x.type === 'select' ? c[0] : c.slice(0, 1))(x.options?.choices ?? x.options?.options ?? []) : x.type === 'number' ? 12 : x.type === 'date' ? '2021-06-01' : x.type === 'checkbox' ? true : x.type === 'longtext' ? 'We reduce empty return trips for regional carriers by matching loads in advance. Eleven carriers use it today.' : /founder|contact|name/i.test(x.label) && !/startup|company/i.test(x.label) ? f.name : `${f.name.split(' ')[0]} Mobility Labs`;
  const r = await f.api('POST', `/api/portal/${mic26.key}/apply`, { data });
  if (r.j?.id && f !== founders[0]) await f.api('POST', `/api/portal/items/${r.j.id}/edit-request`, { reason: 'We signed a larger customer this week and would like to update the traction section.' });
  if (r.j?.id) ids.portalApp ??= r.j.id;
}
console.log('applications', apps.length);

// ------------------------------------------------------------------------------------------------ forms
const Q = (id, type, label, extra = {}) => ({ id, type, label, required: true, ...extra });
const formIds = [];
for (const [i, f] of [
  ['InnoTrek 2026 delegate feedback', 'feedback', 'InnoTrek', [Q('q1', 'rating', 'How useful were the enterprise meetings?'), Q('q2', 'single', 'Which city visit was the most valuable?', { options: ['San Francisco', 'Austin', 'New York'] }), Q('q3', 'multi', 'Which sessions did you attend?', { options: ['Investor roundtable', 'Corporate innovation day', 'University visit', 'Alumni dinner'] }), Q('q4', 'long', 'What should we change next year?', { required: false })]],
  ['State of enterprise AI adoption survey 2026', 'survey', 'AI CoE', [Q('q1', 'section', 'About your organization'), Q('q2', 'short', 'Organization'), Q('q3', 'dropdown', 'Annual revenue', { options: ['Under 100 crore', '100 to 500 crore', '500 to 5,000 crore', 'Over 5,000 crore'] }), Q('q4', 'score', 'How ready is your data for machine learning?', { max: 10 }), Q('q5', 'yesno', 'Do you have a named owner for AI risk?')]],
  ['DeepTech Club membership interest', 'registration', 'DeepTech Club', [Q('q1', 'short', 'Startup name'), Q('q2', 'email', 'Email'), Q('q3', 'phone', 'Phone'), Q('q4', 'url', 'Website', { required: false }), Q('q5', 'date', 'Date of incorporation')]],
].entries()) {
  const r = await o.api('POST', '/api/forms', { title: f[0], type: f[1], program_id: prog[f[2]], questions: f[3], description: i === 1 ? 'Eight questions, about four minutes. Answers are reported only in aggregate.' : '', settings: { login_required: true, one_response: true } });
  if (r.j?.id) { formIds.push(r.j.id); await o.api('PATCH', `/api/forms/${r.j.id}`, { status: 'open' }); }
}
const respond = (who, id, answers) => who.api('POST', `/api/public/form/${id}/submit`, { answers });
let responded = 0;
for (const [i, f] of founders.entries()) {
  const r = await respond(f, formIds[0], { q1: 3 + i % 3, q2: pick(['San Francisco', 'Austin', 'New York'], i), q3: ['Investor roundtable', ...(i % 2 ? ['Alumni dinner'] : ['University visit'])], q4: i % 3 ? '' : 'More time with the corporate innovation teams, and the meeting schedule a week earlier.' });
  if (r.s < 300) responded++;
  if (i < 7) await respond(f, formIds[1], { q2: C[i].name, q3: pick(['Under 100 crore', '100 to 500 crore', '500 to 5,000 crore', 'Over 5,000 crore'], i), q4: 3 + i, q5: i % 2 ? 'Yes' : 'No' });
}
ids.forms = formIds; console.log('form responses', responded);

// ------------------------------------------------------------------------------------------------ events
const mk = async (e) => (await o.api('POST', '/api/events', e)).j?.id;
const ev = await mk({ title: 'Nasscom Future Forge 2027', category: 'Conference', subcategory: 'Annual summit', program_id: prog['DeepTech Club'], starts_at: at(24, '09:00'), ends_at: at(25, '18:00'), timezone: 'Asia/Kolkata', mode: 'in_person', event_type: 'ticketing',
  venue: 'Taj Yeshwantpur, 2275 Tumakuru Road, Bengaluru 560022', description: 'Two days for founders, corporate innovation teams and investors working on deep technology. Forty sessions across four rooms, a startup showcase of sixty companies and scheduled one-to-one meetings.', organiser_name: 'Meera Deshpande', organiser_email: 'futureforge@test.local', organiser_phone: '+91 80 4000 1000',
  offline_payment: true, offline_instructions: 'Transfer to the Nasscom events account and quote the order number.', attendee_limit: 1200, tags: 'flagship, bengaluru', chat_on: true, directory_on: true, certificate_on: true, credit_label: 'Learning hours', signatory: 'Program Director', visibility: 'public', show_speakers: true });
ids.event = ev;
await o.api('PUT', `/api/events/${ev}/tickets`, { tickets: [{ name: 'Startup founder pass', price_rupees: 0, capacity: 400, description: 'For founders of startups registered with DPIIT' }, { name: 'Corporate delegate', price_rupees: 14500, capacity: 500, description: 'Both days, lunch and the networking dinner' }, { name: 'Investor pass', price_rupees: 0, capacity: 120 }, { name: 'Student', price_rupees: 1500, capacity: 150, paused: true }] });
await o.api('PATCH', `/api/events/${ev}`, { status: 'published' });
const rooms = [];
for (const [n, c] of [['Grand Ballroom', 800], ['Orchid', 120], ['Jasmine', 80], ['Workshop studio', 40]]) rooms.push((await o.api('POST', `/api/events/${ev}/venues`, { name: n, capacity: c })).j?.id);
const speakers = [];
for (const [i, [n, t, c]] of [['Dr. Radhika Menon', 'Chief Scientist', 'Helix Semiconductors'], ['Siddharth Rao', 'Vice President, Innovation', 'Bharat Motors'], ['Aditi Sharma', 'General Partner', 'Northline Capital'], ['Prof. Anand Iyer', 'Head, Robotics Laboratory', 'Institute of Science'], ['Fatima Sheikh', 'Founder and CEO', 'Terraform Labs'], ['Nikhil Joshi', 'Director, Advanced Manufacturing', 'Sahyadri Steel'], ['Grace Thomas', 'Principal Architect', 'Cloudspire'], ['Manoj Pillai', 'Joint Secretary', 'Department of Electronics']].entries())
  speakers.push((await o.api('POST', `/api/events/${ev}/people`, { kind: 'speaker', name: n, title: t, company: c, featured: i < 3, bio: 'Leads a team of forty engineers and has taken two products from the laboratory to volume production. Speaks regularly on moving from pilots to purchase orders.', email: `qa-speaker${i}@test.local` })).j?.id);
for (const [i, [n, l]] of [['Bharat Motors', 1], ['Cloudspire', 1], ['Helix Semiconductors', 2], ['Sahyadri Steel', 2], ['Northline Capital', 3], ['Karnataka Digital Mission', 4]].entries()) await o.api('POST', `/api/events/${ev}/people`, { kind: 'sponsor', name: n, level: l, url: 'https://sponsor.example.com', position: i });
for (const [i, n] of ['Terraform Labs', 'Aeroscan', 'Mitti Robotics', 'Voltcell'].entries()) await o.api('POST', `/api/events/${ev}/people`, { kind: 'exhibitor', name: n, booth: `A${i + 1}` }, true);
const sessions = [];
const SES = [['Opening keynote: the next decade of Indian deep technology', '09:30', '10:15', 0, [0], 'Keynote'], ['From pilot to purchase order: what procurement teams look for', '10:30', '11:15', 0, [1, 5], 'Panel'], ['Funding hardware companies before revenue', '10:30', '11:15', 1, [2], 'Panel'], ['Workshop: writing a statement of work that protects both sides', '11:30', '13:00', 3, [6], 'Workshop'],
  ['Robotics on the factory floor', '11:30', '12:15', 1, [3, 5], 'Talk'], ['Semiconductor design with open tools', '11:30', '12:15', 2, [0], 'Talk'], ['Startup showcase: mobility and manufacturing', '14:00', '15:30', 0, [1, 4], 'Showcase'], ['Government schemes for deep technology, explained', '14:00', '14:45', 1, [7], 'Talk'], ['Closing remarks and awards', '17:00', '17:45', 0, [7, 0], 'Keynote']];
for (const d of [24, 25]) for (const [t, a, b, r, p, ty] of SES.slice(d === 24 ? 0 : 2)) { const x = await o.api('POST', `/api/events/${ev}/sessions`, { title: d === 24 ? t : `${t} (day two)`, starts_at: at(d, a), ends_at: at(d, b), venue_id: rooms[r], people: p.map(i => speakers[i]), type: ty, track: pick(['Technology', 'Capital', 'Policy'], r), rsvp: ty === 'Workshop', capacity: ty === 'Workshop' ? 40 : null, description: 'An hour with people who have done this more than once, with time for questions at the end.' }); if (x.j?.id) sessions.push(x.j.id); }
ids.sessions = sessions;
await o.api('PATCH', `/api/events/${ev}/agenda-settings`, { schedule_view: 'simple', self_checkin: true, schedule_public: true, cfp_open: true, cfp_deadline: day(12), cfp_guidelines: 'Talks of 30 minutes from people who have shipped. Product pitches are not selected.', feedback_open: true, sponsor_levels: [{ name: 'Title partner', size: 'xl' }, { name: 'Gold', size: 'l' }, { name: 'Silver', size: 'm' }, { name: 'Community', size: 's' }] });
const tickets = (await o.api('GET', `/api/events/${ev}`)).j?.tickets ?? [];
for (const f of founders) {
  await f.api('POST', `/api/portal/events/${ev}/order`, { lines: [{ ticket_type_id: tickets[0]?.id, qty: 1 }], buyer: { name: f.name, phone: '+91 98450 12345', organization: S[3].name }, method: 'free' });
  if (sessions[3]) await f.api('POST', `/api/portal/sessions/${sessions[3]}/rsvp`, {}, true);
}
await o.api('POST', `/api/events/${ev}/attendees`, { ticket_type_id: tickets[2]?.id, notify: false, people: Array.from({ length: 46 }, (_, i) => ({ name: `${pick(['Aarav', 'Diya', 'Kabir', 'Myra', 'Reyansh', 'Saanvi', 'Vihaan', 'Anika'], i)} ${pick(['Shetty', 'Kapoor', 'Reddy', 'Fernandes', 'Ghosh', 'Malhotra', 'Nambiar'], i)}`, email: `qa-guest${i}@test.local`, phone: '+91 98450 00000', organization: C[i % C.length].name })) });
await o.api('POST', `/api/events/${ev}/discounts`, { kind: 'code', code: 'EARLYFORGE', percent: 20, max_uses: 100, ends_on: day(10) });
await o.api('POST', `/api/events/${ev}/discounts`, { kind: 'bulk', percent: 15, min_qty: 5 });
await o.api('POST', `/api/events/${ev}/affiliates`, { name: 'Karnataka Digital Mission', code: 'kdm' }, true);
await o.api('POST', `/api/events/${ev}/team`, { user_id: staff[1].id, email: staff[1].email }, true);
await o.api('POST', `/api/events/${ev}/pages`, { title: 'Travel and hotels', body: '<p>The venue is a fourteen minute walk from Yeshwantpur station. A shuttle runs from the airport every hour.</p>' }, true);
for (const [i, e] of [
  { title: 'Founders and procurement heads roundtable', category: 'Networking', starts_at: at(6, '16:00'), ends_at: at(6, '18:30'), venue: 'Nasscom office, Noida', event_type: 'rsvp', requires_approval: true, attendee_limit: 30 },
  { title: 'How to file a provisional patent', category: 'Webinar', starts_at: at(-12, '15:00'), ends_at: at(-12, '16:00'), mode: 'online', venue: 'https://meet.example.com/patents', event_type: 'registration' },
  { title: 'InnoTrek 2026 pre-departure briefing', category: 'Workshop', starts_at: at(-40, '10:00'), ends_at: at(-40, '13:00'), venue: 'Bengaluru', event_type: 'rsvp', program_id: prog.InnoTrek },
  { title: 'Retail Innovation Challenge 2026 demo day', category: 'Demo day', starts_at: at(58, '09:30'), ends_at: at(58, '17:00'), venue: 'World Trade Centre, Mumbai', program_id: prog.NIPP },
].entries()) { const id = await mk(e); if (id && i !== 3) await o.api('PATCH', `/api/events/${id}`, { status: 'published' }); if (id && !ids.event2) ids.event2 = id; if (id && i === 1) for (const f of founders.slice(0, 7)) await f.api('POST', `/api/portal/events/${id}/order`, { lines: [{ ticket_type_id: (await o.api('GET', `/api/events/${id}`)).j?.tickets?.[0]?.id, qty: 1 }], buyer: { name: f.name }, method: 'free' }, true); }
for (const [i, f] of founders.slice(0, 6).entries()) {
  await f.api('PUT', `/api/portal/events/${ev}/profile`, { listed: true, title: 'Founder', company: S[i * 3].name, bio: 'Building tools for people who run factories.', about: 'Building tools for people who run factories.', links: [] }, true);
  await f.api('POST', `/api/portal/events/${ev}/chat`, { body: pick(['Is there parking at the venue for two cars?', 'The gate on Tumakuru Road has parking, take the service lane.', 'Who else is coming in from Pune on the evening before?', 'Looking forward to the robotics session.'], i) }, true);
  await f.api('POST', `/api/portal/events/${ev}/proposals`, { title: pick(['Shipping a robot to twelve factories in a year', 'What we learned from a failed pilot', 'Selling to the plant head, not the innovation team'], i), abstract: 'A plain account of what worked, what broke and what it cost, with the numbers. The audience leaves with the checklist we now use before accepting a pilot.', format: 'Talk', track: 'Technology', speaker_bio: 'Founder, twelve years in manufacturing.', company: S[i * 3].name }, true);
  await f.api('POST', `/api/public/event/${ev}/ask`, { kind: 'question', name: f.name, email: f.email, phone: '+91 98450 12345', body: 'Can a delegate pass be moved to a colleague before the event?' }, true);
}
console.log('event sessions', sessions.length);

// ------------------------------------------------------------------------------------------------ communicate
const groups = [];
for (const t of ['Automotive innovation leads', 'DeepTech Club alumni', 'Jury panel 2026', 'Investors: seed and pre-Series A']) groups.push((await o.api('POST', '/api/groups', { title: t, people: [], emails: [] })).j?.id);
await o.api('POST', `/api/groups/${groups[1]}/members`, { user_ids: founders.map(f => f.id), members: founders.map(f => ({ name: f.name, email: f.email })), emails: founders.map(f => f.email) });
await o.api('POST', `/api/groups/${groups[0]}/members`, { emails: staff.map(f => f.email), members: staff.map(f => ({ name: f.name, email: f.email })) });
ids.group = groups[1];
const tpls = [];
for (const [i, [t, c, s]] of [['Shortlisted for the jury round', 'Promotion', 'You are through to the jury round of {{program}}'], ['Application received', 'Submission', 'We have your application for {{program}}'], ['Not selected this time', 'Rejection', 'An update on your application'], ['Event reminder, one day before', 'Reminder', 'Tomorrow: {{event}}'], ['Welcome to the cohort', 'Onboarding', 'Welcome to {{program}}']].entries())
  tpls.push((await o.api('POST', '/api/mail-templates', { title: t, category: c, subject: s, html: '<p>Hello {{name}},</p><p>Thank you for the time you put into this. The next step and the date are below.</p>', design: { blocks: [{ type: 'text', html: '<p>Hello {{name}},</p>' }] }, status: i === 4 ? 'draft' : 'active' })).j?.id);
ids.template = tpls[0];
const anns = [];
for (const [s, g] of [['Applications for the Mobility Innovation Challenge 2026 close on Friday', 0], ['DeepTech Club alumni meet in Hyderabad', 1]]) anns.push((await o.api('POST', '/api/announcements', { subject: s, html: '<p>Hello {{name}},</p><p>The application window closes at 6 pm on Friday.</p>', design: { blocks: [{ type: 'text', html: '<p>Hello {{name}},</p>' }] }, audience: { groups: [groups[g]] } })).j?.id);
ids.announcement = anns[0];

// ------------------------------------------------------------------------------------------------ tools
for (const [i, [t, d, st, pr, who]] of [['Send the jury pack for Mobility 2026', 1, 'in_progress', 'high', null], ['Call Bharat Motors about the pilot budget', 0, 'todo', 'high', null], ['Prepare the monthly DeepTech Club review', 4, 'todo', 'medium', 2], ['Update the venue contract for Future Forge', -3, 'todo', 'high', 1], ['Collect travel documents from the InnoTrek delegation', 9, 'todo', 'low', 5], ['Archive the 2024 partnership agreements', -20, 'done', 'low', null], ['Share the evaluation summary with the leadership team before the quarterly review meeting', 2, 'todo', 'medium', null]].entries())
  await o.api('POST', '/api/me/tasks', { title: t, due_on: day(d), status: st, priority: pr, assignee_id: who == null ? o.id : staff[who].id, description: i % 2 ? '' : 'Use the version signed off last week.', checklist: i === 0 ? [{ text: 'Applications shortlist', done: true }, { text: 'Scoring sheet', done: false }, { text: 'Travel details', done: false }] : [] });
for (const [t, c, a, b] of [['Office closed on 14 and 15 January', 'Holidays', 'staff', 'The Noida and Bengaluru offices are closed for Pongal and Makar Sankranti.'], ['Applications open: Mobility Innovation Challenge 2026', 'Programs', 'all', 'Six problem statements from automotive and logistics companies. Applications close on the last Friday of January.'], ['New expense policy from 1 February', 'Policy', 'staff', 'Travel claims are filed within ten working days of the trip.']]) await o.api('POST', '/api/notices', { title: t, category: c, audience: a, body: b, url: '/explore', active: true, ends_on: day(40) });
for (const [i, [k, it, s, b]] of [['grievance', 'application', 'My application shows the wrong startup name', 'The name was corrected with the registrar in October but the application still shows the earlier one.'], ['help', 'technical', 'Cannot upload the pitch deck', 'The upload stops at about half and shows an error. The file is 8 MB.'], ['help', 'events', 'Need an invoice in the company name', 'Please issue the invoice for our two delegate passes with our GST number.'], ['grievance', 'funding', 'Second tranche not received', 'The first tranche arrived on 12 October. The second was due on 30 November.']].entries()) {
  const r = await founders[i].api('POST', '/api/portal/tickets', { kind: k, issue_type: it, subject: s, body: b });
  if (r.j?.id) { ids.ticket ??= r.j.id; await o.api('POST', `/api/tickets/${r.j.id}/assign`, { assignee_id: staff[i].id, to: staff[i].id }, true); if (i < 2) await o.api('POST', `/api/tickets/${r.j.id}/replies`, { body: 'Thank you for writing in. We have checked the record and will confirm the correction by tomorrow evening.' }); if (i === 2) await o.api('POST', `/api/tickets/${r.j.id}/status`, { status: 'closed' }, true); }
}
for (const [t, c, u] of [['Brand guidelines 2026', 'Brand', 'https://docs.example.com/brand'], ['Partnership agreement, standard form', 'Legal', 'https://docs.example.com/partnership'], ['How to run a jury day', 'Playbooks', 'https://docs.example.com/jury'], ['Pitch deck template for founders', 'Startups', 'https://docs.example.com/pitch']]) await o.api('POST', '/api/resources', { title: t, category: c, url: u, description: 'Reviewed every quarter by the program operations team.', audience: c === 'Startups' ? 'founders' : 'staff' });
for (const [d, n, k] of [['2027-01-26', 'Republic Day', 'holiday'], ['2027-03-22', 'Holi', 'holiday'], ['2027-03-26', 'Good Friday', 'optional'], ['2027-08-15', 'Independence Day', 'holiday']]) await o.api('POST', '/api/holidays', { on_date: d, name: n, kind: k }, true);

// ------------------------------------------------------------------------------------------------ funding
const funds = [];
for (const [n, k, st, c, src, so, ds] of [['Deep Tech Seed Grant 2026', 'grant', 'open', 50000000, 'government', 'Department of Electronics', 'Up to 25 lakh for each startup, paid in two tranches against milestones.'], ['Mobility pilot fund', 'grant', 'open', 12000000, 'corporate', 'Six partner companies', 'Covers the cost of paid pilots selected in the Mobility Innovation Challenge.'], ['Growth equity co-investment', 'equity', 'upcoming', 200000000, 'nasscom', '', 'Co-invests alongside a lead investor from the Series A stage.'], ['Women founders working capital line', 'debt', 'closed', 30000000, 'nasscom', '', '']]) {
  const r = await o.api('POST', '/api/funds', { name: n, kind: k, status: st, corpus: c, source_type: src, source: so, description: ds, eligibility: 'Registered with DPIIT, less than ten years old, and at technology readiness level 5 or above.', opens_on: day(-60), closes_on: day(60), program_id: prog['DeepTech Club'] });
  if (r.j?.id) funds.push(r.j.id);
}
ids.fund = funds[0];
for (const [i, it] of items.slice(0, 10).entries()) {
  const r = await o.api('POST', `/api/spaces/${it.space}/fundings`, { item_id: it.id, fund: 'Deep Tech Seed Grant 2026', fund_id: funds[i % 2], amount: 1500000 + i * 125000, kind: i < 5 ? 'recipient' : 'nomination', status: i < 5 ? 'approved' : 'nominated', on_date: day(-50 + i), notes: '' });
  if (r.j?.id && i < 3) await o.api('POST', `/api/fundings/${r.j.id}/tranches`, { amount: 750000, on_date: day(-30 + i), conditions: 'Prototype accepted by the review panel' });
}
for (const [i, it] of items.slice(10, 14).entries()) { const r = await o.api('POST', `/api/items/${it.id}/funding-requests`, { fund_id: funds[0], amount: 1800000, purpose: 'Tooling for the first fifty production units and certification at an accredited laboratory.' }); if (i === 3 && r.j?.id) await o.api('POST', `/api/funding-requests/${r.j.id}`, { status: 'rejected', response: 'Please apply again after the certification quote is in hand.' }, true); }

// ------------------------------------------------------------------------------------------------ learning and library
const ls = [];
for (const [i, [t, d, m, h]] of [['Reading a term sheet, clause by clause', 5, 'online', 'Aditi Sharma'], ['Selling to large companies: the first ninety days', 12, 'in_person', 'Siddharth Rao'], ['Office hours: intellectual property', 1, 'online', 'Grace Thomas'], ['Building a data room investors trust', 20, 'online', 'Aditi Sharma']].entries()) ls.push((await o.api('POST', '/api/learning/sessions', { title: t, description: 'Bring one live example from your own company. The first half is a walk through, the second half is questions.', mode: m, starts_at: at(d, '15:00'), duration_min: 60 + 30 * (i % 2), venue: m === 'online' ? 'https://meet.example.com/learning' : 'Nasscom office, Bengaluru', host: h, capacity: i === 1 ? 25 : null, audience: 'everyone', program_id: prog['DeepTech Club'] })).j?.id);
ids.learningSession = ls[0];
for (const f of founders.slice(0, 9)) await f.api('POST', `/api/portal/learning/sessions/${ls[0]}/register`, {}, true);
const courses = [];
for (const [t, n] of [['Enterprise readiness for startups', 5], ['Responsible AI in practice', 4], ['Evaluation basics for jury members', 3]]) {
  const c = (await o.api('POST', '/api/learning/courses', { title: t, description: 'A short course to work through at your own pace, with a checklist at the end of each lesson.', audience: 'everyone', program_id: prog['AI CoE'] })).j?.id;
  if (!c) continue; courses.push(c);
  await o.api('PUT', `/api/learning/courses/${c}/lessons`, { lessons: ['Why this matters to a buyer', 'Security questionnaires without the panic', 'Pricing a pilot', 'Contracts, liability and data', 'Handing over to operations'].slice(0, n).map((x, i) => ({ title: x, body: 'Large buyers ask the same twelve questions. Answer them once, keep the answers in one place and review them every quarter.', minutes: 12 + i * 3, url: i === 1 ? 'https://docs.example.com/security' : '' })) });
  await o.api('PATCH', `/api/learning/courses/${c}`, { status: courses.length < 3 ? 'published' : 'draft' });
}
ids.course = courses[0];
const cLessons = (await founders[0].api('GET', `/api/portal/learning/courses/${courses[0]}`, null, true)).j?.lessons ?? (await o.api('GET', `/api/learning/courses/${courses[0]}`, null, true)).j?.lessons ?? [];
for (const [i, f] of founders.slice(0, 6).entries()) for (const l of cLessons.slice(0, i)) await f.api('POST', `/api/portal/learning/lessons/${l.id}/done`, { done: true }, true);
const folders = [];
for (const n of ['Enterprise sales', 'Fundraising', 'Legal and compliance']) folders.push((await o.api('POST', '/api/learning/library/folders', { name: n })).j?.id);
for (const [i, [t, f]] of [['Sample statement of work', 0], ['Pilot success scorecard', 0], ['Term sheet glossary', 1], ['Data protection checklist for vendors', 2], ['Model shareholder agreement', 2]].entries()) await o.api('POST', '/api/learning/library/items', { folder_id: folders[f], kind: 'link', title: t, url: `https://docs.example.com/library/${i + 1}`, description: 'Checked by the legal team in November.', audience: 'everyone' });
const lib = await o.upload('library', '', 'Enterprise readiness checklist.pdf', 'application/pdf', PDF);
if (lib) await o.api('POST', '/api/learning/library/items', { folder_id: folders[0], kind: 'file', title: 'Enterprise readiness checklist', file_id: lib, audience: 'everyone' });

// ------------------------------------------------------------------------------------------------ mentoring
const MENTORS = [['suresh', 'Suresh Ramanathan', 'Manufacturing operations, supply chain'], ['lakshmi', 'Lakshmi Narasimhan', 'Enterprise sales, pricing'], ['imran', 'Imran Hashmi', 'Computer vision, edge deployment'], ['claire', 'Claire D\'Souza', 'Fundraising, investor relations']];
const mentors = [];
for (const [k, n, x] of MENTORS) { const s = await signIn(`qa-${k}@test.local`, 'applicant', n); const r = await o.api('POST', `/api/spaces/${cohort}/mentors`, { email: s.email, name: n, expertise: x }); if (r.j?.id) mentors.push({ ...s, id: r.j.id }); }
const cohortItems = items.filter(i => i.space === cohort), rels = [];
for (const [i, m] of mentors.entries()) {
  const r = await o.api('POST', `/api/spaces/${cohort}/relationships`, { kind: 'anchor', mentor_id: m.id, item_ids: cohortItems.slice(i * 2, i * 2 + 2).map(x => x.id), notes: 'Monthly review with a focus on the first two enterprise customers.' });
  if (!r.j?.id) continue; rels.push(r.j.id);
  for (const [k, t] of ['Kick-off and goals', 'Pricing review', 'Customer pipeline check'].entries()) { const mt = await o.api('POST', `/api/relationships/${r.j.id}/meetings`, { title: t, starts_at: ms(-14 + k * 14 + i, 15), minutes: 60, link: 'https://meet.example.com/mentoring', agenda: 'Progress since the last meeting, the two largest open deals, and one decision to take.' }); if (k === 0 && mt.j?.id) { await o.api('PATCH', `/api/mentoring-meetings/${mt.j.id}`, { status: 'completed' }, true); await m.api('POST', `/api/mentoring-meetings/${mt.j.id}/feedback`, { rating: 4, body: 'Good preparation and clear numbers.', notes: 'Good preparation and clear numbers.' }, true); } }
  await m.api('POST', `/api/relationships/${r.j.id}/wall`, { body: 'Shared the pricing worksheet we discussed. Please fill in the last three columns before we meet.' }, true);
}
ids.relationships = rels; ids.mentorEmail = mentors[0]?.email;
await o.api('PATCH', '/api/settings', { directory_mentors: true, directory_startups: true }, true);
for (const [i, m] of mentors.entries()) await m.api('PUT', '/api/portal/directory-profile', { listed: true, headline: pick(['Thirty years on the factory floor, now helping founders sell to it', 'Priced and closed over two hundred enterprise contracts', 'Builds vision systems that survive dust and vibration', 'Raised four funds and sat on both sides of the table'], i), bio: 'Works with two or three startups at a time and meets each of them every month. Prefers companies with a product already in the hands of a customer.', linkedin: 'https://www.linkedin.com/in/example' }, true);
for (const s of S.slice(0, 14)) await o.api('PUT', `/api/organizations/${s.id}/public-listing`, { listed: true, consent: true }, true);

// ------------------------------------------------------------------------------------------------ directory detail
const rich = S[0]; ids.org = rich.id; ids.orgName = rich.name; ids.corporate = C[0].id;
await o.api('PATCH', `/api/organizations/${rich.id}`, { website: 'https://www.example.com', city: 'Bengaluru', state: 'Karnataka', description: 'Builds inspection systems that find surface defects on moving production lines. The cameras, lighting and models are supplied as one unit, installed in a day and paid for per line per month.', founded_year: 2018 }, true);
await o.api('PUT', `/api/organizations/${rich.id}/facts`, { status: 'active', email: 'hello@test.local', phone: '+91 80 4123 4567', short_description: 'Visual inspection for production lines, sold as a monthly service', geographies: ['India', 'Vietnam', 'Germany'], vendors: ['Cloudspire', 'Helix Semiconductors'], other_markets: ['Food packaging', 'Textiles'], mobile_apps: [{ name: 'Line Monitor', platform: 'android', url: 'https://play.google.com/store/apps' }], key_metrics: ['employees', 'revenue_run_rate', 'customers', 'web_visits', 'valuation'] });
for (const [r, d, a, l, pre, post] of [['Seed', '2019-06-12', 32000000, 'Northline Capital', 128000000, 160000000], ['Pre-Series A', '2021-03-04', 95000000, 'Northline Capital, Kaveri Ventures', 380000000, 475000000], ['Series A', '2023-09-20', 410000000, 'Meridian Growth Partners', 1640000000, 2050000000], ['Series B', '2026-02-11', 1250000000, 'Meridian Growth Partners, Banyan Tree Capital', 6250000000, 7500000000]]) await o.api('POST', `/api/organizations/${rich.id}/rounds`, { round: r, announced_on: d, amount: a, currency: 'INR', lead_investors: l, investors: 'Kaveri Ventures, two angel investors', pre_money: pre, post_money: post });
const ent = (await o.api('POST', `/api/organizations/${rich.id}/profile-items/entities`, { name: `${rich.name} Private Limited`, registration_no: 'U72900KA2018PTC110022', location: 'Bengaluru', incorporated_on: '2018-04-09', employees: 214, employees_on: '2026-03-31' })).j?.id;
if (ent) for (const [i, y] of [2022, 2023, 2024, 2025, 2026].entries()) await o.api('POST', `/api/organizations/${rich.id}/profile-items/financials`, { entity_id: ent, period: `FY ${y - 1}-${String(y).slice(2)}`, period_end: `${y}-03-31`, currency: 'INR', revenue: 41000000 * 1.9 ** i, other_income: 2100000, expenses: 78000000 * 1.55 ** i, employee_cost: 39000000 * 1.5 ** i, ebitda: -31000000 + 24000000 * i, net_profit: -36000000 + 23000000 * i, total_assets: 160000000 * 1.7 ** i, equity: 120000000 * 1.6 ** i, cash: 66000000 * 1.5 ** i });
for (const [m, base, step] of [['employees', 38, 1.45], ['revenue_run_rate', 52000000, 1.8], ['customers', 9, 1.7], ['web_visits', 14000, 1.3], ['valuation', 160000000, 2.4]]) for (let i = 0; i < 6; i++) await o.api('POST', `/api/organizations/${rich.id}/profile-items/metrics`, { metric: m, as_of: `${2021 + i}-06-30`, value: Math.round(base * step ** i), source: 'manual' });
await o.api('POST', `/api/organizations/${rich.id}/profile-items/cap-tables`, { as_of: '2026-02-28', event: 'Series B allotment', holders: [{ holder: 'Arjun Mehta', holder_group: 'founder', pct: 24.5, shares: 245000 }, { holder: 'Nandini Raghunathan', holder_group: 'founder', pct: 21, shares: 210000 }, { holder: 'Meridian Growth Partners', holder_group: 'fund', pct: 19.4, shares: 194000, rounds: 'Series A, Series B' }, { holder: 'Northline Capital', holder_group: 'fund', pct: 14.1, shares: 141000 }, { holder: 'Employee stock options', holder_group: 'esop', pct: 11, shares: 110000 }, { holder: 'Angel investors', holder_group: 'angel', pct: 10, shares: 100000 }] });
for (const [d, t] of [['2018-04-09', 'Incorporated in Bengaluru'], ['2020-11-02', 'First ten production lines live'], ['2023-05-16', 'Opened the Pune service centre'], ['2025-08-21', 'Crossed one thousand cameras in the field']]) await o.api('POST', `/api/organizations/${rich.id}/profile-items/milestones`, { on_date: d, title: t });
for (const [t, p, d, c] of [['Raises 125 crore to expand inspection systems in South-East Asia', 'The Business Ledger', '2026-02-11', 'transaction'], ['Signs three year agreement with Bharat Motors', 'Auto Daily', '2025-10-30', 'partnership'], ['Appoints new chief operating officer', 'Startup Wire', '2025-06-18', 'people_movement'], ['Named in the national list of fifty deep technology companies to watch', 'Tech Observer', '2024-12-03', 'company_update']]) await o.api('POST', `/api/organizations/${rich.id}/profile-items/news`, { title: t, publisher: p, published_on: d, category: c, url: 'https://news.example.com/story' });
await o.api('POST', `/api/organizations/${rich.id}/profile-items/trademarks`, { mark: 'LINESIGHT', number: '4512890', class: '9, 42', status: 'registered', filed_on: '2019-02-01', registered_on: '2020-01-15' });
await o.api('POST', `/api/organizations/${rich.id}/profile-items/acquisitions`, { target_name: 'Prism Optics', announced_on: '2025-01-22', amount: 180000000, currency: 'INR', kind: 'acquisition', status: 'completed' });
await o.api('POST', `/api/organizations/${rich.id}/competitors`, { ids: S.slice(4, 12).map(s => s.id) });
for (const [n, d, f] of [['Arjun Mehta', 'Co-founder and Chief Executive Officer', 1], ['Nandini Raghunathan', 'Co-founder and Chief Technology Officer', 1], ['Omkar Patil', 'Vice President, Sales', 0], ['Leela Chandrasekaran', 'Head of Customer Operations', 0]]) { const r = await o.api('POST', '/api/people', { full_name: n, designation: d, organization_id: rich.id, email: `qa-${n.split(' ')[0].toLowerCase()}.work@test.local`, phone: '+91 98450 23456', team_id: null, spoc_id: null }, true); if (f && r.j?.id) await o.api('PATCH', `/api/organizations/${rich.id}/people/${r.j.id}`, { is_founder: true }, true); ids.person ??= r.j?.id; }
await o.api('POST', `/api/organizations/${rich.id}/notes`, { body: 'Met the founders at the Pune plant visit. They are looking for a food packaging customer in the west and can spare two engineers from April.' });
await o.api('POST', `/api/organizations/${rich.id}/follow`, {}, true);
const doc = await o.upload('organization', rich.id, 'Company overview 2026.pdf', 'application/pdf', PDF, 'Decks');
if (!doc) console.log('  (no document stored)');
const lists = [];
for (const [n, sh, slice] of [['Mobility pilots shortlist', 'edit', [0, 14]], ['Semiconductor companies to visit', 'view', [20, 29]], ['Prospects for Future Forge sponsorship', 'private', [30, 36]]]) lists.push((await o.api('POST', '/api/org-lists', { name: n, sharing: sh, description: '', org_ids: S.slice(...slice).map(s => s.id) })).j?.id);
ids.list = lists[0];
const pipes = (await o.api('GET', '/api/crm/pipelines')).j?.rows ?? [], pipe = pipes[0];
if (pipe) for (const [i, c] of C.slice(0, 16).entries()) await o.api('POST', '/api/crm/deals', { pipeline_id: pipe.id, org_id: c.id, stage: pick(pipe.stages, Math.floor(i / 3)), value: 400000 + i * 90000, owner_id: staff[i % 6].id, next_step: pick(['Send the sponsorship deck', 'Follow up after the board meeting', 'Agree the pilot scope', ''], i), next_date: i % 4 === 3 ? '' : day(i - 4) });
const plans = [];
for (const [n, m, fee] of [['Corporate annual', 12, 250000], ['Startup annual', 12, 15000], ['Associate, two years', 24, 90000]]) plans.push((await o.api('POST', '/api/membership/plans', { name: n, months: m, fee, grace_days: 30, description: '', active: true })).j?.id);
for (const [i, x] of [...C.slice(2, 10), ...S.slice(5, 11)].entries()) await o.api('POST', '/api/memberships', { org_id: x.id, plan_id: plans[i < 8 ? 0 : 1], starts_on: day(-360 + i * 27) });
for (const [i, [k, m, f, p]] of [['research', 'List battery recycling companies with a plant in western India and more than twenty employees.'], ['update', 'The company moved to Hyderabad in October. Please update the address and the contact.'], ['edit', 'Name changed after the rebrand.', 'website', 'https://www.example.org'], ['question', 'Do they still run the Chennai pilot line?'], ['membership', 'Would like the corporate annual plan from April.']].entries()) await staff[i].api('POST', '/api/org-requests', { kind: k, message: m, org_id: k === 'research' ? undefined : S[10 + i].id, field: f, proposed: p });

// ------------------------------------------------------------------------------------------------ deals, insights, developers, site
const dg = (await o.api('GET', '/api/deals/groups', null, true)).j, g0 = (dg?.rows ?? dg?.groups ?? [])[0]?.id;
for (const [i, s] of S.slice(12, 20).entries()) await o.api('POST', '/api/deals', { group_id: g0, org_id: s.id, title: s.name, round: pick(['Seed', 'Pre-Series A', 'Series A'], i), amount: 30000000 + i * 15000000, currency: 'INR', summary: 'Inspection systems for production lines, paid for per line per month. Forty-one paying customers.', traction: 'Revenue run rate of 9.8 crore, growing 11 per cent a month for the last six months.', use_of_funds: 'Two service centres and a team of twelve in field engineering.', website: 'https://www.example.com', contact_name: pick(founders, i).name, contact_email: pick(founders, i).email, status: i < 6 ? 'live' : 'review' }, i > 0);
ids.deal = ((await o.api('GET', '/api/deals', null, true)).j?.rows ?? (await o.api('GET', '/api/deals', null, true)).j?.deals ?? [])[0]?.id;
const reports = [];
for (const [i, [n, source, dims, chart]] of [['Startups by state', 'organizations', ['state'], 'bar'], ['Organizations added by month', 'organizations', ['added_month'], 'column'], ['People by organization sector', 'people', ['sector'], 'bar'], ['Startups by sector and funding stage', 'organizations', ['sector', 'stage'], 'table']].entries()) {
  const r = await o.api('POST', '/api/insights/reports', { name: n, description: '', shared: true, spec: { source, dims, measure: 'count', chart, sort: 'value_desc', limit: 12, filters: i ? [] : [{ field: 'type', op: 'is', value: ['Startup'] }] } });
  if (r.j?.id) { reports.push(r.j.id); if (i < 3) await o.api('PUT', `/api/insights/reports/${r.j.id}/pin`, {}); }
}
ids.report = reports[0];
await o.api('POST', '/api/settings/pages', { slug: 'about', title: 'About the program', body: '<h2>What we do</h2><p>We connect startups that have a working product with companies that have a problem to solve.</p>' }, true);
await o.api('POST', '/api/settings/apps', { name: 'Website event feed', callback_url: 'https://www.example.com/callback', description: 'Shows upcoming events on the public website' }, true);
await o.api('POST', '/api/me/tokens', { name: 'Reporting workbook', scope: 'read' });
await o.api('POST', '/api/settings/webhooks', { url: 'https://hooks.example.com/onenasscom', events: ['registration.created'], name: 'Registration desk' }, true);
for (const [i, w] of [o, ...staff.slice(0, 5)].entries()) await w.api('POST', '/api/feedback', { score: pick([9, 8, 10, 6, 7], i), comment: i % 2 ? '' : 'Please let me copy a table straight into a spreadsheet.', page: '/organizations' });
await o.api('PUT', '/api/directory/fx', { rates: [{ currency: 'USD', inr: 88.4, as_of: day(-3) }, { currency: 'EUR', inr: 101.2, as_of: day(-3) }] });
for (const [n, p, q] of [['Bengaluru startups', '/organizations', 'tab=startups&city=Bengaluru'], ['People I own', '/people', 'mine=1']]) await o.api('POST', '/api/saved-views', { name: n, path: p, query: q, alert: true }, true);
for (const [n, s, b] of [['Pilot introduction', 'Introduction: {{startup}} and {{company}}', 'Hello, I am writing to introduce the two of you.'], ['Meeting follow up', 'Notes from today', 'Thank you for your time today. The three points we agreed are below.']]) await o.api('POST', '/api/me/templates', { name: n, subject: s, body: b });
for (const [a, b, c] of [['Diya', 'Kapoor', 'Finance manager'], ['Kabir', 'Reddy', 'Head of product']]) await founders[0].api('POST', '/api/me/guests', { first_name: a, last_name: b, email: `qa-${a.toLowerCase()}@test.local`, phone: '+91 98450 00000', organization: rich.name, designation: c });
await founders[8].api('POST', '/api/me/deletion', { reason: 'I have moved to another company and no longer need this account.' });
await founders[1].api('POST', `/api/organizations/${rich.id}/claim`, { role_title: 'Co-founder and Chief Technology Officer', work_email: 'qa-nandini@test.local', evidence: 'Listed as a director in the company filings.' });
await o.api('PUT', `/api/organizations/${rich.id}/feedback/funding`, { helpful: true, comment: '' }, true);
for (const [i, d] of ((await o.api('GET', '/api/deals', null, true)).j?.rows ?? []).slice(0, 5).entries()) await founders[i].api('PUT', `/api/portal/deals/${d.id}/interest`, { interested: true, note: 'Would like the data room.' }, true);

// Grants repository: records in the grants space.
const grants = space('Grant Repository');
if (grants) {
  const g = (await o.api('GET', `/api/spaces/${grants.id}`)).j, gf = g.fields ?? g.space?.fields ?? [];
  for (const [i, t] of ['Startup India Seed Fund Scheme', 'NIDHI PRAYAS', 'Karnataka Elevate 100', 'Design Linked Incentive Scheme', 'BIRAC Biotechnology Ignition Grant'].entries()) {
    const data = {};
    for (const x of gf) { const ch = x.options?.choices ?? x.options?.options ?? []; if (x.type === 'select' && ch.length) data[x.key] = ch[i % ch.length]; else if (x.type === 'multiselect' && ch.length) data[x.key] = ch.slice(0, 2); else if (x.type === 'url') data[x.key] = 'https://grants.example.gov.in'; else if (x.type === 'date') data[x.key] = day(30 + i * 20); else if (x.type === 'number' || x.type === 'currency') data[x.key] = 2500000 + i * 500000; else if (x.type === 'longtext') data[x.key] = 'Support for early validation, prototype development, product trials and market entry, paid in tranches against milestones.'; else if (x.type === 'text') data[x.key] = pick(['Government of India', 'Government of Karnataka', 'Ministry of Electronics'], i); }
    const r = await o.api('POST', `/api/spaces/${grants.id}/items`, { title: t, data }); ids.grant ??= r.j?.id;
  }
}
const mailing = space('Mailing List');
if (mailing) {
  const m = (await o.api('GET', `/api/spaces/${mailing.id}`)).j, mf = m.fields ?? m.space?.fields ?? [];
  for (const [i, f] of [...founders, ...staff].entries()) { const data = {}; for (const x of mf) data[x.key] = x.type === 'email' ? f.email : x.type === 'link' ? undefined : /org|company/i.test(x.label) ? S[i].name : x.type === 'text' ? f.name : undefined; for (const k of Object.keys(data)) if (data[k] === undefined) delete data[k]; await o.api('POST', `/api/spaces/${mailing.id}/items`, { title: f.name, data }, i > 0); }
  await o.api('POST', `/api/spaces/${mailing.id}/campaigns`, { subject: 'Invitation: DeepTech Club open house', body: 'Hello {{name}},\n\nJoin us for an open house on the second Friday of February.', filter: {} });
}
// Team tasks and the tracker.
for (const [sp, list] of [[space('Team tasks', 'NIPP')?.id, ['Confirm the jury for the Mobility challenge', 'Draft the pilot agreement', 'Quarterly note to partners', 'Collect outcomes from the 2025 winners', 'Book rooms for the evaluation week']], [tracker, ['Bharat Motors: vision inspection', 'Sahyadri Steel: furnace monitoring', 'Coastal Logistics: route planning']]]) if (sp) {
  const x = (await o.api('GET', `/api/spaces/${sp}`)).j, st = x.stages ?? x.space?.stages ?? [];
  for (const [i, t] of list.entries()) await o.api('POST', `/api/spaces/${sp}/items`, { title: t, stage_id: st[i % st.length]?.id, owner_id: staff[i % 3].id, data: {} });
}
ids.teamTasks = space('Team tasks', 'NIPP')?.id; ids.usecases = space('Use Case Repository')?.id; ids.grants = grants?.id; ids.mailing = space('Mailing List')?.id;
ids.deliverables = space('Deliverables')?.id; ids.partnerships = space('Partnerships')?.id; ids.engagements = space('Enterprise connects')?.id;
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(ids, null, 1));
console.log(failed ? `${failed} calls failed` : 'Everything was accepted');
