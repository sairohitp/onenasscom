-- Wave 5: Insights Studio reports, the assistant, the deal room and the public mentor and startup directories.

CREATE TABLE insight_reports (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  spec TEXT NOT NULL,                  -- {source, dims, measure, filters, chart, sort, limit}
  shared INTEGER NOT NULL DEFAULT 0,   -- 1: every staff member can open it
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  result TEXT,                         -- last result, so a pin on Home does not query on every visit
  computed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX insight_reports_owner ON insight_reports(owner_id, updated_at);
CREATE INDEX insight_reports_shared ON insight_reports(shared, updated_at);

CREATE TABLE insight_pins (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  report_id TEXT NOT NULL REFERENCES insight_reports(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  PRIMARY KEY (user_id, report_id)
);

CREATE TABLE assistant_chats (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX assistant_chats_user ON assistant_chats(user_id, updated_at);

CREATE TABLE assistant_messages (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES assistant_chats(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  text TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',     -- sources, table and the plan the answer came from
  provider TEXT NOT NULL DEFAULT 'records',
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX assistant_messages_chat ON assistant_messages(chat_id, created_at);

CREATE TABLE assistant_files (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chat_id TEXT REFERENCES assistant_chats(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  columns TEXT NOT NULL,               -- JSON list of column names
  rows TEXT NOT NULL,                  -- JSON rows, at most 1,000; downloaded in any format from the browser
  created_at INTEGER NOT NULL
);
CREATE INDEX assistant_files_user ON assistant_files(user_id, created_at);

CREATE TABLE deal_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  stages TEXT NOT NULL,                -- JSON list of stage names, in order
  position INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
INSERT INTO deal_groups (id, name, stages, position, created_at)
  VALUES ('00000000-0000-4000-8000-00000000d001', 'Live deals', '["Listed","In conversation","Due diligence","Term sheet","Closed"]', 0, CAST(strftime('%s','now') AS INTEGER) * 1000);

CREATE TABLE deals (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES deal_groups(id),
  stage TEXT NOT NULL,
  org_id TEXT REFERENCES organizations(id),
  title TEXT NOT NULL,                 -- the company as listed
  round TEXT NOT NULL DEFAULT '',
  amount INTEGER,                      -- sought, in the currency's minor unit
  currency TEXT NOT NULL DEFAULT 'INR',
  summary TEXT NOT NULL DEFAULT '',
  traction TEXT NOT NULL DEFAULT '',
  use_of_funds TEXT NOT NULL DEFAULT '',
  deck_url TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  contact_name TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'review' CHECK (status IN ('review','live','closed','withdrawn')),
  listed_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX deals_group ON deals(group_id, status, updated_at);
CREATE INDEX deals_lister ON deals(listed_by);

CREATE TABLE deal_interest (
  deal_id TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  firm TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  PRIMARY KEY (deal_id, user_id)
);

-- Public directories: a person or startup appears only after consent, recorded with who gave it and when.
CREATE TABLE mentor_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  listed INTEGER NOT NULL DEFAULT 0,
  headline TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  linkedin TEXT NOT NULL DEFAULT '',
  consented_at INTEGER,
  updated_at INTEGER NOT NULL
);
ALTER TABLE startup_profiles ADD COLUMN listed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE startup_profiles ADD COLUMN listed_by TEXT;       -- the founder, or the staff member who recorded the startup's consent
ALTER TABLE startup_profiles ADD COLUMN listed_at INTEGER;
CREATE INDEX startup_profiles_listed ON startup_profiles(listed);
