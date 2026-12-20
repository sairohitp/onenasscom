import { slug } from './fields';
import { Env, now, uid } from './util';

export const SECTIONS = ['programs', 'campaigns', 'crm', 'startups', 'forms', 'repositories', 'trackers'] as const;
export type Section = typeof SECTIONS[number];
export const sectionFor = (kind: string): Section => kind === 'program' ? 'programs' : kind === 'directory' || kind === 'crm' ? 'crm' : 'trackers';

// publicLabel '' hides the stage (and its records) from applicants and public pages.
type Stage = [name: string, color: string, kind?: 'open' | 'active' | 'done' | 'closed', publicLabel?: string];
// [label, type, options?, flags?]  flags: c = show on card, r = required, p = on the public application form
type FieldDef = [string, string, Record<string, unknown>?, string?];
export interface Template {
  id: string; name: string; key: string; kind: 'tracker' | 'directory' | 'crm' | 'program'; section: Section;
  icon: string; color: string; description: string; stages: Stage[]; fields: FieldDef[];
  settings?: Record<string, unknown>;
}

const SECTORS = ['Financial Services', 'Technology', 'Automotive', 'IT Services', 'Retail', 'Healthcare', 'Manufacturing', 'Conglomerate', 'Telecommunications', 'FMCG', 'Industrials', 'Energy', 'Business Services', 'Real Estate', 'Venture Capital', 'Consumer Goods', 'Professional Services', 'Aerospace', 'Logistics', 'Government / Public Sector', 'Agriculture', 'Non-Profit'];
const DELIVERABLES = ['Enterprise Connect', 'NIPP Curated Connect', 'Roundtable', 'Pitch Session', 'Startup Curation', 'NASSCOM Events participation', 'Speaker opportunity', 'Research Report Sharing', 'Jury Participation', 'Eco-System Outreach', 'Leadership Delegation', 'Invites', 'Thought Leadership', 'Workshop/ Webinar', 'Partner Events', 'Mentorship', 'Innovation Challenge', 'Research Co-create', 'Peer connect', 'Hackathon'];
const STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry', 'All India'];
const TECH = ['AI / ML', 'Generative AI', 'IoT', 'Cybersecurity', 'Cloud / SaaS', 'Blockchain', 'AR / VR', 'Robotics', 'Drones', 'Semiconductors', 'Quantum', 'Biotech', 'Cleantech', 'Space tech', 'Data analytics', 'Computer vision'];
const GROUPS = ['InnoTrek', 'NIPP', 'DeepTech Club', 'Mobility Innovation Challenge', 'Retail Innovation Challenge'];
const sel = (choices: string[]) => ({ choices });
const link = (space: string, multiple = false) => ({ space, multiple });

export const TEMPLATES: Template[] = [
  {
    id: 'startups', section: 'startups', name: 'Startups', key: 'STU', kind: 'directory', icon: 'rocket', color: 'orange',
    description: 'Every startup we work with, once. Connects, deliverables and programs link here.',
    stages: [['Active', 'green', 'open'], ['Flagged for review', 'yellow', 'active'], ['Deadpooled', 'gray', 'closed']],
    fields: [['Founder / SPOC', 'text', {}, 'c'], ['Designation', 'text'], ['Email', 'email'], ['Phone', 'phone'], ['Website', 'url'], ['LinkedIn', 'url'],
      ['Sector', 'select', sel(SECTORS), 'c'], ['Sub sector', 'text'], ['Technology', 'multiselect', sel(TECH)], ['Business model', 'select', sel(['B2B', 'B2C', 'B2B2C', 'B2G', 'D2C'])],
      ['Description', 'longtext'], ['Founded year', 'number'], ['Legal name', 'text'], ['City', 'text'], ['State', 'select', sel(STATES)], ['Country', 'text'],
      ['Funding stage', 'select', sel(['Bootstrapped', 'Pre-seed', 'Seed', 'Series A', 'Series B', 'Series C and later', 'Acquired', 'Listed'])], ['Total funding (USD million)', 'number'],
      ['Last round', 'text'], ['Last round date', 'date'], ['Investors', 'longtext'], ['Employees', 'select', sel(['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'])],
      ['Annual revenue (INR crore)', 'number'], ['Founders', 'longtext'], ['DPIIT recognised', 'checkbox'], ['Nasscom member', 'checkbox'], ['Groups', 'multiselect', sel(GROUPS), 'c'], ['Tags', 'multiselect', sel([])], ['Notes', 'longtext']],
    settings: { titleLabel: 'Startup', defaultView: 'list' },
  },
  {
    id: 'corporates', section: 'crm', name: 'Corporates', key: 'COR', kind: 'directory', icon: 'building-2', color: 'blue',
    description: 'Corporates and NIPP partners, with sector, status and signatory.',
    stages: [['Prospective', 'blue', 'open'], ['Current', 'green', 'active'], ['Past', 'gray', 'done'], ['Dropped', 'red', 'closed']],
    fields: [['NIPP SPOC', 'user', {}, 'c'], ['Sector', 'select', sel(SECTORS), 'c'], ['Sub sector', 'text'], ['Website', 'url'], ['Global HQ', 'text'], ['India HQ', 'text'], ['Partnership term', 'text'],
      ['NIPP partner', 'checkbox'], ['Nasscom member', 'checkbox'], ['Vertical / technology focus', 'text'], ['Signatory', 'text'], ['Signatory designation', 'text'], ['Signatory email', 'email'], ['Signatory phone', 'phone'], ['LinkedIn', 'url'], ['Notes', 'longtext']],
    settings: { titleLabel: 'Organization', defaultView: 'list' },
  },
  {
    id: 'contacts', section: 'crm', name: 'Contacts', key: 'CNT', kind: 'directory', icon: 'contact', color: 'teal',
    description: 'People at corporates and partners, including speakers.',
    stages: [['Active', 'green', 'open'], ['Left organization', 'gray', 'closed']],
    fields: [['Organization', 'link', link('COR'), 'c'], ['Designation', 'text', {}, 'c'], ['Email', 'email'], ['Phone 1', 'phone'], ['Phone 2', 'phone'], ['LinkedIn', 'url'], ['Domain expertise', 'text'], ['Engagement / source', 'text'], ['Sub activity', 'text'], ['Location', 'text'], ['Speaker', 'checkbox'], ['Groups', 'multiselect', sel(GROUPS)]],
    settings: { titleLabel: 'Name', defaultView: 'list' },
  },
  {
    id: 'connects', section: 'crm', name: 'Enterprise Connects', key: 'ECN', kind: 'tracker', icon: 'handshake', color: 'green',
    description: 'Startup to corporate introductions and where each one stands.',
    stages: [['To connect', 'gray', 'open'], ['Follow-up', 'yellow', 'active'], ['In talks', 'orange', 'active'], ['NDA', 'blue', 'active'], ['POC', 'indigo', 'active'], ['Deployment', 'green', 'done'], ['Partnership / GTM', 'teal', 'done'], ['No synergy', 'gray', 'closed'], ['Unreachable', 'red', 'closed']],
    fields: [['Startup', 'link', link('STU'), 'c'], ['Corporate', 'link', link('COR'), 'c'], ['Event / use case', 'text', {}, 'c'], ['Connect date', 'date'], ['Source', 'select', sel(['Masterfile', 'Daily Sheet', 'NTLF 2025'])], ['Date of information', 'date'],
      ['Startup SPOC', 'text'], ['Startup SPOC email', 'email'], ['Startup SPOC phone', 'phone'], ['Corporate SPOC', 'text'], ['Corporate SPOC email', 'email'], ['Corporate SPOC phone', 'phone'],
      ['Action / comments', 'longtext'], ['Corporate feedback', 'longtext'], ['Startup feedback', 'longtext']],
    settings: { titleLabel: 'Connect', titleFrom: ['startup', 'corporate'], defaultView: 'kanban' },
  },
  {
    id: 'deliverables', section: 'programs', name: 'NIPP Deliverables', key: 'DLV', kind: 'tracker', icon: 'calendar-check', color: 'pink',
    description: 'What we deliver to each partner: connects, roundtables, pitch sessions and events.',
    stages: [['Planned', 'gray', 'open'], ['In progress', 'orange', 'active'], ['Delivered', 'green', 'done'], ['Cancelled', 'red', 'closed']],
    fields: [['Partner', 'link', link('COR'), 'c'], ['Deliverable', 'select', sel(DELIVERABLES), 'c'], ['Event details', 'longtext'], ['Use case detail', 'longtext'], ['Use case sector', 'text'], ['Use case technology', 'text'],
      ['Number of startups', 'number', {}, 'c'], ['Startups', 'link', link('STU', true)], ['Contact person', 'text'], ['Attendance', 'select', sel(['Attended', 'Virtual', 'Not attended', 'Cancelled'])], ['Location', 'text'], ['Outcome', 'text']],
    settings: { titleLabel: 'Event or activity', defaultView: 'kanban' },
  },
  {
    id: 'partnerships', section: 'programs', name: 'NIPP Partnerships', key: 'PRT', kind: 'tracker', icon: 'briefcase', color: 'indigo',
    description: 'NIPP partner leads, renewals and revenue.',
    stages: [['Lead', 'gray', 'open'], ['Proposal sent', 'yellow', 'active'], ['Negotiation', 'orange', 'active'], ['Active partner', 'green', 'done'], ['Renewal due', 'red', 'active'], ['Not responsive', 'gray', 'closed'], ['Dropped', 'gray', 'closed']],
    fields: [['Corporate', 'link', link('COR'), 'c'], ['Next action', 'longtext', {}, 'c'], ['Start date', 'date'], ['Engagement period', 'text'], ['Revenue per year (lakh)', 'number', {}, 'c'], ['Collection month', 'text']],
    settings: { titleLabel: 'Partner', defaultView: 'kanban' },
  },
  {
    id: 'engagements', section: 'startups', name: 'Startup Engagements', key: 'ENG', kind: 'tracker', icon: 'calendar-check', color: 'teal',
    description: 'Every touchpoint with a startup: connects, investor meetings, mentoring, events and pitches.',
    stages: [['Planned', 'gray', 'open'], ['Done', 'green', 'done'], ['Cancelled', 'gray', 'closed']],
    fields: [['Startup', 'link', link('STU'), 'c'], ['Engagement', 'text', {}, 'c'], ['Engagement type', 'select', sel(['Enterprise Connect', 'Investor Connect', 'Mentorship / Bootcamp', 'Pitch Session', 'Roundtable', 'Workshop / Webinar', 'Event', 'Use case', 'Incubation', 'Delegation', 'Jury', 'Other']), 'c'],
      ['Date', 'date', {}, 'c'], ['Corporate / investor', 'text'], ['Location', 'text'], ['Topic', 'text'], ['Team', 'select', sel(['DeepTech', 'AI CoE', 'IoT CoE', 'NIPP', 'Innovation'])], ['Nasscom SPOC', 'text'], ['Remarks', 'longtext']],
    settings: { titleLabel: 'Engagement', titleFrom: ['startup', 'engagement'], defaultView: 'list' },
  },
  {
    id: 'mailing', section: 'crm', name: 'Mailing List', key: 'MLS', kind: 'crm', icon: 'mail', color: 'red',
    description: 'Upload a sheet of names, organizations and emails, then write one email to all of them.',
    stages: [['Contacts', 'gray', 'open']],
    fields: [['Organization', 'text', {}, 'c'], ['Email', 'email', {}, 'cr'], ['Designation', 'text'], ['Groups', 'multiselect', sel(GROUPS), 'c'], ['Tags', 'multiselect', sel([])]],
    settings: { titleLabel: 'Name', defaultView: 'list', emailField: 'email' },
  },
  program('innotrek', 'InnoTrek', 'INT', 'globe', 'teal', 'Startup immersion cohorts: shortlisting, onboarding, the programme itself and alumni follow-up.'),
  program('deeptech', 'DeepTech Club', 'DTC', 'lightbulb', 'purple', 'Deep tech startups in the club: applications, screening, membership and engagement.'),
  challenge('mic25', 'Mobility Innovation Challenge 2025', 'MIC25', false),
  challenge('mic26', 'Mobility Innovation Challenge 2026', 'MIC26', true),
  challenge('ric26', 'Retail Innovation Challenge 2026', 'RIC26', true),
  {
    id: 'survey', section: 'forms', name: 'Startup Feedback Survey', key: 'SVY', kind: 'program', icon: 'clipboard-list', color: 'blue',
    description: 'A short public survey. Responses arrive here; respondents can see what they sent.',
    stages: [['Received', 'gray', 'open', 'Received'], ['Reviewed', 'green', 'done', 'Received']],
    fields: [['Startup name', 'text', {}, 'rpc'], ['Email', 'email', {}, 'rp'], ['Program attended', 'select', sel(GROUPS), 'pc'], ['Overall rating (1 to 5)', 'number', {}, 'rp'],
      ['What worked well', 'longtext', {}, 'p'], ['What should we improve', 'longtext', {}, 'p'], ['Internal notes', 'longtext']],
    settings: { titleLabel: 'Response', titleFrom: ['startup_name'], defaultView: 'list', open: true, intro: 'Tell us how the program went. It takes about two minutes.', criteria: [] },
  },
  {
    id: 'grants', section: 'repositories', name: 'Grant Repository', key: 'GRT', kind: 'directory', icon: 'book-open', color: 'green',
    description: 'Government grants and schemes for startups in India, kept current by the team.',
    stages: [['Draft', 'gray', 'open', ''], ['Open', 'green', 'active', 'Open'], ['Rolling', 'teal', 'active', 'Open all year'], ['Upcoming', 'blue', 'active', 'Upcoming'], ['Closed', 'gray', 'closed', 'Closed']],
    fields: [['Ministry / department', 'text', {}, 'cp'], ['Implementing agency', 'text', {}, 'p'], ['Type', 'select', sel(['Grant', 'Seed fund', 'Loan', 'Equity', 'Credit guarantee', 'Subsidy', 'Tax benefit', 'Incubation', 'Market access']), 'cp'],
      ['Sector', 'select', sel(['All sectors', ...SECTORS]), 'cp'], ['Region', 'select', sel(STATES), 'p'], ['Startup stage', 'multiselect', sel(['Idea', 'Prototype', 'Early revenue', 'Growth', 'Scale']), 'p'],
      ['Maximum support (INR lakh)', 'number', {}, 'p'], ['Summary', 'longtext', {}, 'p'], ['Eligibility', 'longtext', {}, 'p'], ['How to apply', 'longtext', {}, 'p'], ['Deadline', 'date', {}, 'cp'],
      ['Official link', 'url', {}, 'rp'], ['Last verified', 'date', {}, 'p'], ['Internal notes', 'longtext']],
    settings: { titleLabel: 'Scheme', defaultView: 'list', publish: true },
  },
  {
    id: 'usecases', section: 'repositories', name: 'Use Case Repository', key: 'UCR', kind: 'directory', icon: 'target', color: 'indigo',
    description: 'Problem statements from industry over the years, by sector.',
    stages: [['Draft', 'gray', 'open', ''], ['Open', 'green', 'active', 'Open'], ['Solved', 'teal', 'done', 'Solved'], ['Archived', 'gray', 'closed', 'Past']],
    // Corporate stays internal: the public page shows the problem, not who raised it.
    fields: [['Corporate', 'link', link('COR'), 'c'], ['Sector', 'select', sel(SECTORS), 'cp'], ['Theme', 'text', {}, 'p'], ['Technology', 'multiselect', sel(TECH), 'p'], ['Year', 'text', {}, 'cp'],
      ['Overview', 'longtext', {}, 'rp'], ['Business requirements and desired outcome', 'longtext', {}, 'p'], ['Prerequisites and constraints', 'longtext', {}, 'p'],
      ['Integration requirements', 'longtext', {}, 'p'], ['Potential impact', 'longtext', {}, 'p'], ['Campaign', 'text', {}, 'c'], ['Source document', 'text'],
      ['Matched startups', 'link', link('STU', true)], ['Internal notes', 'longtext']],
    settings: { titleLabel: 'Use case', defaultView: 'list', publish: true },
  },
];

function program(id: string, name: string, key: string, icon: string, color: string, description: string): Template {
  return {
    id, section: 'programs', name, key, kind: 'program', icon, color, description,
    stages: [['Applied', 'gray', 'open', 'Submitted'], ['Shortlisted', 'blue', 'active', 'Under review'], ['Onboarded', 'orange', 'active', 'Selected'], ['In program', 'indigo', 'active', 'In program'],
      ['Completed', 'green', 'done', 'Completed'], ['Not selected', 'gray', 'closed', 'Not selected']],
    fields: [['Startup', 'link', link('STU'), 'c'], ['Startup name', 'text', {}, 'rp'], ['Founder name', 'text', {}, 'rp'], ['Email', 'email', {}, 'rp'], ['Phone', 'phone', {}, 'p'], ['Website', 'url', {}, 'p'],
      ['Sector', 'select', sel(SECTORS), 'pc'], ['Cohort', 'text', {}, 'c'], ['Why this program', 'longtext', {}, 'p'], ['Program manager', 'user'], ['Internal notes', 'longtext']],
    settings: { titleLabel: 'Participant', titleFrom: ['startup_name'], defaultView: 'kanban', open: false, intro: `Apply to ${name}. You can follow your application here after you submit it.`,
      criteria: [{ key: 'fit', label: 'Program fit', max: 10 }, { key: 'team', label: 'Team', max: 10 }, { key: 'traction', label: 'Traction', max: 10 }] },
  };
}

function challenge(id: string, name: string, key: string, open: boolean): Template {
  return {
    id, section: 'campaigns', name, key, kind: 'program', icon: 'trophy', color: 'yellow',
    description: 'Startups apply against industry problem statements; the team screens, the jury scores, winners go to pilots.',
    stages: [['Submitted', 'gray', 'open', 'Submitted'], ['Screening', 'blue', 'active', 'Under review'], ['Round 1', 'orange', 'active', 'Under review'], ['Jury round', 'indigo', 'active', 'Under review'],
      ['Winners', 'green', 'done', 'Selected'], ['Pilot', 'teal', 'done', 'Selected'], ['Not selected', 'gray', 'closed', 'Not selected']],
    fields: [['Startup name', 'text', {}, 'rp'], ['Founder name', 'text', {}, 'rpc'], ['Email', 'email', {}, 'rp'], ['Phone', 'phone', {}, 'p'], ['Website', 'url', {}, 'p'], ['Sector', 'select', sel(SECTORS), 'pc'],
      ['Problem statement addressed', 'text', {}, 'rpc'], ['Startup stage', 'select', sel(['Idea', 'MVP', 'Early revenue', 'Scaling']), 'p'], ['Team size', 'number', {}, 'p'],
      ['Your solution', 'longtext', {}, 'rp'], ['Pitch deck link', 'url', {}, 'p'], ['Startup', 'link', link('STU')], ['Internal notes', 'longtext']],
    settings: {
      titleLabel: 'Application', titleFrom: ['startup_name'], defaultView: 'kanban', open,
      intro: 'Tell us about your startup and the problem statement you are solving. You can follow your application here after you submit it.',
      criteria: [{ key: 'innovation', label: 'Innovation', max: 10 }, { key: 'market', label: 'Market potential', max: 10 }, { key: 'team', label: 'Team', max: 10 }, { key: 'feasibility', label: 'Feasibility', max: 10 }],
    },
  };
}

/** Creates a space from a template. Link fields point at the space whose key matches, if it exists. */
export const TASKS_TEMPLATE: Template = {
  id: 'tasks', section: 'trackers', name: 'Team tasks', key: 'TSK', kind: 'tracker', icon: 'clipboard-list', color: 'gray',
  description: 'What the team is working on this week. Drag cards across as work moves.',
  stages: [['To do', 'gray', 'open'], ['In progress', 'gray', 'active'], ['Waiting on others', 'gray', 'active'], ['Done', 'gray', 'done']],
  fields: [['Priority', 'select', sel(['High', 'Medium', 'Low']), 'c'], ['Labels', 'multiselect', sel(['Follow-up', 'Event', 'Report', 'Partner', 'Startup', 'Internal']), 'c'], ['Notes', 'longtext']],
  settings: { titleLabel: 'Task', defaultView: 'kanban' },
};

/** A new campaign (pipeline) for a program: rounds as stages, the application form fields, scoring criteria. */
export const campaignTemplate = (name: string): Template => ({ ...challenge('campaign', name, 'CMP', false), section: 'campaigns' });
/** A startup pipeline (SRS 6): one record per onboarded startup, linked to its directory profile; status instead of stages. */
const STARTUP = { target: 'organizations', kind: 'startup', multiple: false };
export const cohortTemplate = (name: string): Template => ({
  id: 'cohort', section: 'startups', name, key: 'STP', kind: 'program', icon: 'rocket', color: 'gray',
  description: 'Startups onboarded into this pipeline, with their milestones, documents, fundings, meetings and mentoring.',
  stages: [['Onboarded', 'gray', 'active']],
  fields: [
    ['Startup', 'link', STARTUP, 'r'], ['Founder name', 'text', {}, 'c'], ['Email', 'email', {}, 'c'], ['Phone', 'phone'],
    ['Onboarding date', 'date', {}, 'c'], ['Expected graduation date', 'date'],
    ['Company description', 'longtext'], ['Domain and sectors', 'text'], ['Keywords', 'text'],
    ['Stage of startup', 'select', sel(['Ideation', 'Validation', 'Early traction', 'Scaling'])],
    ['Legal status', 'select', sel(['Private limited', 'LLP', 'Partnership', 'Sole proprietorship', 'Not registered'])],
    ['Revenue model', 'select', sel(['B2B', 'B2C', 'B2B2C', 'B2G', 'Marketplace'])],
    ['Operation type', 'select', sel(['Product', 'Service', 'Product and service'])],
    ['Market type', 'select', sel(['Domestic', 'International', 'Both'])],
    ['Date of registration', 'date'], ['Women founders', 'checkbox'],
    ['TRL', 'select', sel(['TRL 1-2', 'TRL 3-4', 'TRL 5-6', 'TRL 7-8', 'TRL 9'])],
    ['Revenue generated', 'checkbox'], ['Revenue amount', 'text'],
    ['Funding stage', 'select', sel(['Bootstrapped', 'Pre-seed', 'Seed', 'Series A', 'Series B or later', 'Grant funded'])],
    ['Team size', 'select', sel(['0-10', '10-25', '25-50', '50+'])], ['Website', 'url'], ['LinkedIn', 'url'], ['Address', 'longtext'],
  ],
  settings: { titleLabel: 'Startup', titleFrom: ['startup'], hideStages: true, listOnly: true },
});
export const trackerTemplate = (name: string): Template => ({
  id: 'tracker', section: 'trackers', name, key: 'TRK', kind: 'tracker', icon: 'layers', color: 'gray', description: '',
  stages: [['Open', 'gray', 'open'], ['In progress', 'gray', 'active'], ['Done', 'gray', 'done']], fields: [['Notes', 'longtext']],
  settings: { titleLabel: 'Record', defaultView: 'list' },
});

export async function createFromTemplate(env: Env, t: Template, o: { name?: string; key?: string; programId?: string | null; role?: string } = {}) {
  const spaceId = uid();
  let key = (o.key || t.key).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'SPACE';
  // Keys are internal (never shown); a few random tries keep this to a handful of queries however many spaces exist.
  for (let n = 0; n < 8 && await env.DB.prepare('SELECT 1 FROM spaces WHERE key = ?').bind(key).first(); n++) key = `${(o.key || t.key).slice(0, 2)}${Math.floor(1000 + Math.random() * 9000)}`;
  const pos = (await env.DB.prepare('SELECT COALESCE(MAX(position),0)+1 AS p FROM spaces').first<any>())!.p;
  const { results: spaces } = await env.DB.prepare('SELECT id, key FROM spaces').all<any>();
  const byKey = Object.fromEntries(spaces.map(s => [s.key, s.id]));
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare('INSERT INTO spaces (id,key,name,kind,section,icon,color,description,settings,position,created_at,program_id,role) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(spaceId, key, o.name || t.name, t.kind, t.section || sectionFor(t.kind), t.icon, t.color, t.description, JSON.stringify(t.settings || {}), pos, now(), o.programId ?? null, o.role ?? ''),
  ];
  t.stages.forEach(([name, color, kind = 'open', pub], i) => stmts.push(
    env.DB.prepare('INSERT INTO stages (id,space_id,name,color,kind,public_label,position) VALUES (?,?,?,?,?,?,?)').bind(uid(), spaceId, name, color, kind, pub ?? name, i)));
  t.fields.forEach(([label, type, opts = {}, flags = ''], i) => {
    let ty = type, op: Record<string, unknown> = opts;
    if (type === 'link' && opts.target === 'organizations') { /* directory link: kept as is */ }
    else if (type === 'link') {
      const target = byKey[opts.space as string];
      if (target) op = { ...opts, space: target }; else { ty = 'text'; op = {}; }   // no target space yet: keep as plain text
    }
    stmts.push(env.DB.prepare('INSERT INTO fields (id,space_id,key,label,type,options,position,on_card,required,public) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(uid(), spaceId, slug(label), label, ty, JSON.stringify(op), i, +flags.includes('c'), +flags.includes('r'), +flags.includes('p')));
  });
  await env.DB.batch(stmts);
  return spaceId;
}

/** Order matters: directories first, so trackers can link to them. */
export async function createStarterSpaces(env: Env) {
  const ids: string[] = [];
  for (const t of TEMPLATES) if (!(await env.DB.prepare('SELECT 1 FROM spaces WHERE key = ?').bind(t.key).first())) ids.push(await createFromTemplate(env, t));
  return ids;
}
