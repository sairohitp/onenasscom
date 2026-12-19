import { slug } from './fields';
import { Env, now, uid } from './util';

type Stage = [name: string, color: string, kind?: 'open' | 'active' | 'done' | 'closed', publicLabel?: string];
// [label, type, options?, flags?]  flags: c = show on card, r = required, p = on the public application form
type FieldDef = [string, string, Record<string, unknown>?, string?];
export interface Template {
  id: string; name: string; key: string; kind: 'tracker' | 'directory' | 'crm' | 'program';
  icon: string; color: string; description: string; stages: Stage[]; fields: FieldDef[];
  settings?: Record<string, unknown>;
}

const SECTORS = ['Financial Services', 'Technology', 'Automotive', 'IT Services', 'Retail', 'Healthcare', 'Manufacturing', 'Conglomerate', 'Telecommunications', 'FMCG', 'Industrials', 'Energy', 'Business Services', 'Real Estate', 'Venture Capital', 'Consumer Goods', 'Professional Services', 'Aerospace', 'Logistics', 'Government / Public Sector', 'Agriculture', 'Non-Profit'];
const DELIVERABLES = ['Enterprise Connect', 'NIPP Curated Connect', 'Roundtable', 'Pitch Session', 'Startup Curation', 'NASSCOM Events participation', 'Speaker opportunity', 'Research Report Sharing', 'Jury Participation', 'Eco-System Outreach', 'Leadership Delegation', 'Invites', 'Thought Leadership', 'Workshop/ Webinar', 'Partner Events', 'Mentorship', 'Innovation Challenge', 'Research Co-create', 'Peer connect', 'Hackathon'];
const sel = (choices: string[]) => ({ choices });
const link = (space: string, multiple = false) => ({ space, multiple });

export const TEMPLATES: Template[] = [
  {
    id: 'startups', name: 'Startups', key: 'STU', kind: 'directory', icon: 'rocket', color: 'orange',
    description: 'Every startup we work with, once. Connects, deliverables and programs link here.',
    stages: [['Active', 'green', 'open'], ['Flagged for review', 'yellow', 'active'], ['Deadpooled', 'gray', 'closed']],
    fields: [['Founder / SPOC', 'text', {}, 'c'], ['Designation', 'text'], ['Email', 'email'], ['Phone', 'phone'], ['Website', 'url'], ['Sector', 'select', sel(SECTORS), 'c'], ['Tags', 'multiselect', sel([])], ['Notes', 'longtext']],
    settings: { titleLabel: 'Startup', defaultView: 'list' },
  },
  {
    id: 'corporates', name: 'Corporates', key: 'COR', kind: 'directory', icon: 'building-2', color: 'blue',
    description: 'Corporates and NIPP partners, with sector, status and signatory.',
    stages: [['Prospective', 'blue', 'open'], ['Current', 'green', 'active'], ['Past', 'gray', 'done'], ['Dropped', 'red', 'closed']],
    fields: [['NIPP SPOC', 'user', {}, 'c'], ['Sector', 'select', sel(SECTORS), 'c'], ['Sub sector', 'text'], ['Website', 'url'], ['Global HQ', 'text'], ['India HQ', 'text'], ['Partnership term', 'text'],
      ['NIPP partner', 'checkbox'], ['Nasscom member', 'checkbox'], ['Vertical / technology focus', 'text'], ['Signatory', 'text'], ['Signatory designation', 'text'], ['Signatory email', 'email'], ['Signatory phone', 'phone'], ['LinkedIn', 'url'], ['Notes', 'longtext']],
    settings: { titleLabel: 'Organization', defaultView: 'list' },
  },
  {
    id: 'contacts', name: 'Contacts', key: 'CNT', kind: 'directory', icon: 'contact', color: 'teal',
    description: 'People at corporates and partners, including speakers.',
    stages: [['Active', 'green', 'open'], ['Left organization', 'gray', 'closed']],
    fields: [['Organization', 'link', link('COR'), 'c'], ['Designation', 'text', {}, 'c'], ['Email', 'email'], ['Phone 1', 'phone'], ['Phone 2', 'phone'], ['LinkedIn', 'url'], ['Domain expertise', 'text'], ['Engagement / source', 'text'], ['Sub activity', 'text'], ['Location', 'text'], ['Speaker', 'checkbox']],
    settings: { titleLabel: 'Name', defaultView: 'list' },
  },
  {
    id: 'connects', name: 'Enterprise Connects', key: 'ECN', kind: 'tracker', icon: 'handshake', color: 'green',
    description: 'Startup to corporate introductions and where each one stands.',
    stages: [['To connect', 'gray', 'open'], ['Follow-up', 'yellow', 'active'], ['In talks', 'orange', 'active'], ['NDA', 'blue', 'active'], ['POC', 'indigo', 'active'], ['Deployment', 'green', 'done'], ['Partnership / GTM', 'teal', 'done'], ['No synergy', 'gray', 'closed'], ['Unreachable', 'red', 'closed']],
    fields: [['Startup', 'link', link('STU'), 'c'], ['Corporate', 'link', link('COR'), 'c'], ['Event / use case', 'text', {}, 'c'], ['Connect date', 'date'], ['Source', 'select', sel(['Masterfile', 'Daily Sheet', 'NTLF 2025'])], ['Date of information', 'date'],
      ['Startup SPOC', 'text'], ['Startup SPOC email', 'email'], ['Startup SPOC phone', 'phone'], ['Corporate SPOC', 'text'], ['Corporate SPOC email', 'email'], ['Corporate SPOC phone', 'phone'],
      ['Action / comments', 'longtext'], ['Corporate feedback', 'longtext'], ['Startup feedback', 'longtext']],
    settings: { titleLabel: 'Connect', titleFrom: ['startup', 'corporate'], defaultView: 'kanban' },
  },
  {
    id: 'deliverables', name: 'Partner Deliverables', key: 'DLV', kind: 'tracker', icon: 'calendar-check', color: 'pink',
    description: 'What we deliver to each partner: connects, roundtables, pitch sessions and events.',
    stages: [['Planned', 'gray', 'open'], ['In progress', 'orange', 'active'], ['Delivered', 'green', 'done'], ['Cancelled', 'red', 'closed']],
    fields: [['Partner', 'link', link('COR'), 'c'], ['Deliverable', 'select', sel(DELIVERABLES), 'c'], ['Event details', 'longtext'], ['Use case detail', 'longtext'], ['Use case sector', 'text'], ['Use case technology', 'text'],
      ['Number of startups', 'number', {}, 'c'], ['Startups', 'link', link('STU', true)], ['Contact person', 'text'], ['Attendance', 'select', sel(['Attended', 'Virtual', 'Not attended', 'Cancelled'])], ['Location', 'text'], ['Outcome', 'text']],
    settings: { titleLabel: 'Event or activity', defaultView: 'kanban' },
  },
  {
    id: 'partnerships', name: 'Partnerships', key: 'PRT', kind: 'tracker', icon: 'briefcase', color: 'indigo',
    description: 'NIPP partner leads, renewals and revenue.',
    stages: [['Lead', 'gray', 'open'], ['Proposal sent', 'yellow', 'active'], ['Negotiation', 'orange', 'active'], ['Active partner', 'green', 'done'], ['Renewal due', 'red', 'active'], ['Not responsive', 'gray', 'closed'], ['Dropped', 'gray', 'closed']],
    fields: [['Corporate', 'link', link('COR'), 'c'], ['Next action', 'longtext', {}, 'c'], ['Start date', 'date'], ['Engagement period', 'text'], ['Revenue per year (lakh)', 'number', {}, 'c'], ['Collection month', 'text']],
    settings: { titleLabel: 'Partner', defaultView: 'kanban' },
  },
  {
    id: 'mailing', name: 'Mailing List', key: 'MLS', kind: 'crm', icon: 'mail', color: 'red',
    description: 'Upload a sheet of names, organizations and emails, then write one email to all of them.',
    stages: [['Contacts', 'gray', 'open']],
    fields: [['Organization', 'text', {}, 'c'], ['Email', 'email', {}, 'cr'], ['Designation', 'text'], ['Tags', 'multiselect', sel([]), 'c']],
    settings: { titleLabel: 'Name', defaultView: 'list', emailField: 'email' },
  },
  {
    id: 'program', name: 'Innovation Challenge', key: 'PRG', kind: 'program', icon: 'trophy', color: 'yellow',
    description: 'Startups apply through a public form; the team screens, evaluates and moves them through rounds.',
    stages: [['Submitted', 'gray', 'open', 'Submitted'], ['Screening', 'blue', 'active', 'Under review'], ['Round 1', 'orange', 'active', 'Under review'], ['Jury round', 'indigo', 'active', 'Under review'], ['Winners', 'green', 'done', 'Selected'], ['Not selected', 'gray', 'closed', 'Not selected']],
    fields: [['Startup name', 'text', {}, 'rp'], ['Founder name', 'text', {}, 'rpc'], ['Email', 'email', {}, 'rp'], ['Phone', 'phone', {}, 'p'], ['Website', 'url', {}, 'p'], ['Sector', 'select', sel(SECTORS), 'pc'],
      ['Startup stage', 'select', sel(['Idea', 'MVP', 'Early revenue', 'Scaling']), 'p'], ['Team size', 'number', {}, 'p'], ['Problem you solve', 'longtext', {}, 'rp'], ['Your solution', 'longtext', {}, 'rp'], ['Pitch deck link', 'url', {}, 'p'], ['Internal notes', 'longtext']],
    settings: {
      titleLabel: 'Application', titleFrom: ['startup_name'], defaultView: 'kanban', open: true,
      intro: 'Tell us about your startup. You can follow your application here after you submit it.',
      criteria: [{ key: 'innovation', label: 'Innovation', max: 10 }, { key: 'market', label: 'Market potential', max: 10 }, { key: 'team', label: 'Team', max: 10 }, { key: 'feasibility', label: 'Feasibility', max: 10 }],
    },
  },
];

/** Creates a space from a template. Link fields point at the space whose key matches, if it exists. */
export async function createFromTemplate(env: Env, t: Template, o: { name?: string; key?: string } = {}) {
  const spaceId = uid();
  let key = (o.key || t.key).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'SPACE';
  for (let n = 2; await env.DB.prepare('SELECT 1 FROM spaces WHERE key = ?').bind(key).first(); n++) key = `${(o.key || t.key).slice(0, 5)}${n}`;
  const pos = (await env.DB.prepare('SELECT COALESCE(MAX(position),0)+1 AS p FROM spaces').first<any>())!.p;
  const { results: spaces } = await env.DB.prepare('SELECT id, key FROM spaces').all<any>();
  const byKey = Object.fromEntries(spaces.map(s => [s.key, s.id]));
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare('INSERT INTO spaces (id,key,name,kind,icon,color,description,settings,position,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(spaceId, key, o.name || t.name, t.kind, t.icon, t.color, t.description, JSON.stringify(t.settings || {}), pos, now()),
  ];
  t.stages.forEach(([name, color, kind = 'open', pub = ''], i) => stmts.push(
    env.DB.prepare('INSERT INTO stages (id,space_id,name,color,kind,public_label,position) VALUES (?,?,?,?,?,?,?)').bind(uid(), spaceId, name, color, kind, pub || name, i)));
  t.fields.forEach(([label, type, opts = {}, flags = ''], i) => {
    let ty = type, op: Record<string, unknown> = opts;
    if (type === 'link') {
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
