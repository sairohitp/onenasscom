-- Funding (SRS 9.3): funds with their corpus, startup fundings linked to a fund, disbursement tranches and founder requests.
-- Additive only: existing fundings keep their free-text fund name and gain an optional link.
CREATE TABLE funds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,                 -- lower case, spacing normalised: a second fund with the same name is refused
  kind TEXT NOT NULL CHECK (kind IN ('grant','equity','debt')),
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming','open','closed')),
  source_type TEXT NOT NULL DEFAULT 'nasscom' CHECK (source_type IN ('nasscom','government','corporate','investor','other')),
  source TEXT NOT NULL DEFAULT '',
  corpus REAL CHECK (corpus IS NULL OR corpus >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  description TEXT NOT NULL DEFAULT '',
  eligibility TEXT NOT NULL DEFAULT '',
  opens_on TEXT,
  closes_on TEXT,
  program_id TEXT REFERENCES programs(id) ON DELETE SET NULL,
  archived INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX funds_list ON funds(archived, status, kind);

ALTER TABLE fundings ADD COLUMN fund_id TEXT REFERENCES funds(id) ON DELETE SET NULL;
CREATE INDEX fundings_fund ON fundings(fund_id);

CREATE TABLE funding_tranches (
  id TEXT PRIMARY KEY,
  funding_id TEXT NOT NULL REFERENCES fundings(id) ON DELETE CASCADE,
  amount REAL NOT NULL CHECK (amount > 0),
  on_date TEXT NOT NULL,
  conditions TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX tranches_funding ON funding_tranches(funding_id, on_date);

CREATE TABLE funding_requests (
  id TEXT PRIMARY KEY,
  fund_id TEXT REFERENCES funds(id) ON DELETE SET NULL,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  amount REAL CHECK (amount IS NULL OR amount >= 0),
  purpose TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  response TEXT NOT NULL DEFAULT '',
  funding_id TEXT REFERENCES fundings(id) ON DELETE SET NULL,   -- the nomination created on approval
  requested_by TEXT,
  at INTEGER NOT NULL,
  decided_by TEXT,
  decided_at INTEGER
);
CREATE INDEX funding_requests_fund ON funding_requests(fund_id, status, at);
CREATE INDEX funding_requests_item ON funding_requests(item_id, at);
CREATE INDEX funding_requests_status ON funding_requests(status, at);
