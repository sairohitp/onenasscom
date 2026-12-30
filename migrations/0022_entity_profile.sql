-- Wave 8: the organisation profile at the depth of the Tracxn company profile (feature repository: directory.profile,
-- directory.profile-actions). Every figure names its legal entity, currency, date and source where the SRS asks for it.

-- Facts shown in About, Coverage Areas, IPO and Public Market Fundamentals that have no column yet. One row per organisation.
CREATE TABLE org_facts (
  org_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','acquired','acqui_hired','deadpooled','public')),
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  twitter TEXT NOT NULL DEFAULT '',
  short_description TEXT NOT NULL DEFAULT '',
  ticker TEXT NOT NULL DEFAULT '',
  exchange TEXT NOT NULL DEFAULT '',
  ipo_on TEXT,                                   -- listing date
  ipo_price REAL,
  ipo_raised REAL,
  ipo_currency TEXT NOT NULL DEFAULT 'INR',
  ipo_notes TEXT NOT NULL DEFAULT '',
  other_markets TEXT NOT NULL DEFAULT '[]',      -- JSON: further taxonomy paths, "Fintech > Payments"
  geographies TEXT NOT NULL DEFAULT '[]',        -- JSON: countries or regions served
  mobile_apps TEXT NOT NULL DEFAULT '[]',        -- JSON: [{ name, platform, url }]
  vendors TEXT NOT NULL DEFAULT '[]',            -- JSON: names
  capture_file_id TEXT,                          -- dated image of the website
  capture_on TEXT,
  key_metrics TEXT NOT NULL DEFAULT '[]',        -- JSON: metric keys chosen for Key Metrics; empty means the default set
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL
);

-- Legal entities behind an organisation, as a tree (Corporate Structure) and as the owners of financial statements.
CREATE TABLE org_entities (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  registration_no TEXT NOT NULL DEFAULT '',      -- CIN, LLPIN or the local equivalent
  location TEXT NOT NULL DEFAULT '',
  incorporated_on TEXT,
  parent_entity_id TEXT REFERENCES org_entities(id) ON DELETE SET NULL,
  shares_held REAL,                              -- per cent of this entity held by its parent entity
  employees INTEGER,
  employees_on TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX org_entities_org ON org_entities(org_id);

-- Financial statements: one row per legal entity and reporting period, figures in the row's currency.
CREATE TABLE org_financials (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entity_id TEXT NOT NULL REFERENCES org_entities(id) ON DELETE CASCADE,
  period TEXT NOT NULL,                          -- label, "FY 2024-25"
  period_end TEXT NOT NULL,                      -- date the period ends
  currency TEXT NOT NULL DEFAULT 'INR',
  revenue REAL, other_income REAL, expenses REAL, employee_cost REAL, ebitda REAL, depreciation REAL, finance_cost REAL,
  profit_before_tax REAL, net_profit REAL, total_assets REAL, total_liabilities REAL, equity REAL, cash REAL, borrowings REAL,
  estimated INTEGER NOT NULL DEFAULT 0,          -- modelled, not from a filing; hidden by "curated only"
  file_id TEXT,                                  -- the filing behind the figures
  source_url TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (entity_id, period_end)
);
CREATE INDEX org_financials_org ON org_financials(org_id, period_end);

-- Cap tables: dated, with the event behind them, and their holders in groups.
CREATE TABLE org_cap_tables (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  as_of TEXT NOT NULL,
  event TEXT NOT NULL,                           -- "Series A allotment", "Annual return 2024"
  round_id TEXT REFERENCES org_rounds(id) ON DELETE SET NULL,
  file_id TEXT,
  source_url TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX org_cap_tables_org ON org_cap_tables(org_id, as_of);
CREATE TABLE org_cap_holders (
  id TEXT PRIMARY KEY,
  cap_table_id TEXT NOT NULL REFERENCES org_cap_tables(id) ON DELETE CASCADE,
  holder TEXT NOT NULL,
  holder_org_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
  holder_group TEXT NOT NULL DEFAULT 'other' CHECK (holder_group IN ('founder','fund','angel','corporate','esop','public','other')),
  shares REAL,
  pct REAL,                                      -- per cent, fully diluted
  rounds TEXT NOT NULL DEFAULT ''                -- rounds in which the holder bought or sold
);
CREATE INDEX org_cap_holders_table ON org_cap_holders(cap_table_id);

-- Measures over time: employees by source, market data, engagement and share. Feeds Key Metrics, People counts,
-- Public Market Fundamentals, Market Share & Retention and the Metrics tab.
CREATE TABLE org_metrics (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  metric TEXT NOT NULL,
  as_of TEXT NOT NULL,
  value REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT '',             -- set for money measures
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('annual_report','labour_filing','social_media','website','app_store','exchange','filing','survey','manual')),
  estimated INTEGER NOT NULL DEFAULT 0,
  source_url TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX org_metrics_org ON org_metrics(org_id, metric, as_of);

-- Milestones for the Metrics tab timeline.
CREATE TABLE org_milestones (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  on_date TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX org_milestones_org ON org_milestones(org_id, on_date);

-- News in the seven Tracxn tabs.
CREATE TABLE org_news (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  publisher TEXT NOT NULL DEFAULT '',
  published_on TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('company_update','transaction','partnership','people_movement','legal','other')),
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX org_news_org ON org_news(org_id, published_on);

CREATE TABLE org_trademarks (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  mark TEXT NOT NULL,
  number TEXT NOT NULL DEFAULT '',
  class TEXT NOT NULL DEFAULT '',
  jurisdiction TEXT NOT NULL DEFAULT 'India',
  status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('filed','objected','registered','abandoned','expired')),
  filed_on TEXT,
  registered_on TEXT,
  source_url TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX org_trademarks_org ON org_trademarks(org_id);

-- Competitors, with staff feedback on whether each is relevant.
CREATE TABLE org_competitors (
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  competitor_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  relevant INTEGER,                              -- 1 relevant, 0 not relevant, NULL not rated
  added_by TEXT,
  at INTEGER NOT NULL,
  PRIMARY KEY (org_id, competitor_id)
);
CREATE INDEX org_competitors_rev ON org_competitors(competitor_id);

-- Acquisitions; with linked investors on rounds they make up Investments & Acquisitions.
CREATE TABLE org_acquisitions (
  id TEXT PRIMARY KEY,
  acquirer_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
  target_name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'acquisition' CHECK (kind IN ('acquisition','acqui_hire','merger')),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('announced','completed','cancelled')),
  announced_on TEXT,
  amount REAL,
  currency TEXT NOT NULL DEFAULT 'INR',
  source_url TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX org_acquisitions_acq ON org_acquisitions(acquirer_id);
CREATE INDEX org_acquisitions_tgt ON org_acquisitions(target_id);

-- Rounds gain valuations, multiples, lead and facilitators, grants and their sources; investors link to the directory.
ALTER TABLE org_rounds ADD COLUMN pre_money REAL;
ALTER TABLE org_rounds ADD COLUMN post_money REAL;
ALTER TABLE org_rounds ADD COLUMN revenue_ttm REAL;
ALTER TABLE org_rounds ADD COLUMN ev_ebitda REAL;
ALTER TABLE org_rounds ADD COLUMN lead_investors TEXT NOT NULL DEFAULT '';
ALTER TABLE org_rounds ADD COLUMN facilitators TEXT NOT NULL DEFAULT '';
ALTER TABLE org_rounds ADD COLUMN is_grant INTEGER NOT NULL DEFAULT 0;
ALTER TABLE org_rounds ADD COLUMN file_id TEXT;
CREATE TABLE org_round_investors (
  round_id TEXT NOT NULL REFERENCES org_rounds(id) ON DELETE CASCADE,
  investor_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  lead INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (round_id, investor_id)
);
CREATE INDEX org_round_investors_inv ON org_round_investors(investor_id);

-- People: founders and former roles.
ALTER TABLE people ADD COLUMN is_founder INTEGER NOT NULL DEFAULT 0;
ALTER TABLE people ADD COLUMN former INTEGER NOT NULL DEFAULT 0;

-- Helpful or not, per profile section.
CREATE TABLE org_section_feedback (
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  section TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  helpful INTEGER NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  PRIMARY KEY (org_id, section, user_id)
);

-- Update requests can name the section they are about.
ALTER TABLE org_requests ADD COLUMN section TEXT NOT NULL DEFAULT '';

-- Founders claim their company's profile; staff review the claim.
CREATE TABLE org_claims (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_title TEXT NOT NULL,
  work_email TEXT NOT NULL,
  evidence TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  review_note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  UNIQUE (org_id, user_id)
);
CREATE INDEX org_claims_status ON org_claims(status, created_at);
