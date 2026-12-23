-- Directory intelligence (feature wave 3): lists and sourcing boards, follows, visits, notes, relationship pipelines,
-- funding rounds, membership, data and research requests, currency rates.

CREATE TABLE org_lists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sharing TEXT NOT NULL DEFAULT 'private' CHECK (sharing IN ('private','view','edit')),  -- within Nasscom staff
  rule TEXT NOT NULL DEFAULT '{}',          -- sourcing mandate; '{}' means a plain list
  alert INTEGER NOT NULL DEFAULT 0,         -- notify the owner when a new organisation matches the mandate
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX org_lists_owner ON org_lists(owner_id);

CREATE TABLE org_list_items (
  list_id TEXT NOT NULL REFERENCES org_lists(id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  added_by TEXT,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (list_id, org_id)
);
CREATE INDEX org_list_items_org ON org_list_items(org_id);

CREATE TABLE org_list_alerts (
  list_id TEXT NOT NULL REFERENCES org_lists(id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  PRIMARY KEY (list_id, org_id)
);

CREATE TABLE org_follows (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  PRIMARY KEY (user_id, org_id)
);
CREATE INDEX org_follows_org ON org_follows(org_id);

CREATE TABLE org_visits (
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  visits INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (org_id, user_id)
);

CREATE TABLE org_notes (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  private INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX org_notes_org ON org_notes(org_id, created_at);

CREATE TABLE crm_pipelines (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  stages TEXT NOT NULL,                     -- JSON array of stage names, in order
  is_default INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE crm_deals (
  id TEXT PRIMARY KEY,
  pipeline_id TEXT NOT NULL REFERENCES crm_pipelines(id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  value INTEGER,                            -- paise
  next_step TEXT NOT NULL DEFAULT '',
  next_date TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (pipeline_id, org_id)
);
CREATE INDEX crm_deals_org ON crm_deals(org_id);

CREATE TABLE org_rounds (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  round TEXT NOT NULL,
  announced_on TEXT,
  amount REAL,                              -- in units of `currency`
  currency TEXT NOT NULL DEFAULT 'INR',
  estimated INTEGER NOT NULL DEFAULT 0,
  investors TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX org_rounds_org ON org_rounds(org_id, announced_on);
CREATE INDEX org_rounds_date ON org_rounds(announced_on);

CREATE TABLE membership_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  months INTEGER NOT NULL DEFAULT 12,
  grace_days INTEGER NOT NULL DEFAULT 30,
  fee INTEGER NOT NULL DEFAULT 0,           -- paise
  description TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE memberships (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES membership_plans(id) ON DELETE RESTRICT,
  starts_on TEXT NOT NULL,
  ends_on TEXT NOT NULL,
  renewed_from TEXT,                        -- the membership this one renews
  cancelled INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX memberships_org ON memberships(org_id, ends_on);
CREATE INDEX memberships_end ON memberships(ends_on);

CREATE TABLE org_requests (
  id TEXT PRIMARY KEY,
  org_id TEXT REFERENCES organizations(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('update','edit','question','research','coverage','membership')),
  field TEXT NOT NULL DEFAULT '',
  proposed TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','done','declined')),
  requested_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  assigned_to TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolution TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX org_requests_status ON org_requests(status, created_at);
CREATE INDEX org_requests_org ON org_requests(org_id) WHERE org_id IS NOT NULL;

CREATE TABLE fx_rates (
  currency TEXT PRIMARY KEY,
  inr REAL NOT NULL,                        -- rupees for one unit of the currency
  as_of TEXT NOT NULL,
  updated_by TEXT,
  updated_at INTEGER NOT NULL
);

INSERT INTO crm_pipelines (id, name, stages, is_default, created_at, updated_at)
VALUES ('default-partnerships', 'Partnerships', '["Prospect","In conversation","Proposal","Agreed","Closed"]', 1, 0, 0);
