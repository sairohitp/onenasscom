-- People and sessions
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('owner','admin','applicant')),  -- shown as Superadmin, Admin, User
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_login INTEGER
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,              -- SHA-256 of the cookie token; the raw token is never stored
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  ip TEXT, ua TEXT
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE auth_flows (
  id TEXT PRIMARY KEY,              -- OAuth state, or SHA-256 of an email-code flow id
  kind TEXT NOT NULL,               -- google | microsoft | email
  verifier TEXT, nonce TEXT, email TEXT, code_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next TEXT, expires_at INTEGER NOT NULL
);

-- Spaces: every tracker, directory, CRM list and program is a space
CREATE TABLE spaces (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('tracker','directory','crm','program')),
  icon TEXT NOT NULL DEFAULT 'layers',
  color TEXT NOT NULL DEFAULT 'blue',
  description TEXT NOT NULL DEFAULT '',
  default_level TEXT NOT NULL DEFAULT 'edit' CHECK (default_level IN ('none','view','edit')),
  settings TEXT NOT NULL DEFAULT '{}',
  position INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE space_members (
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level TEXT NOT NULL CHECK (level IN ('none','view','edit','manage')),
  PRIMARY KEY (space_id, user_id)
);
CREATE TABLE stages (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'gray',
  kind TEXT NOT NULL DEFAULT 'open' CHECK (kind IN ('open','active','done','closed')),
  public_label TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX stages_space ON stages(space_id, position);
CREATE TABLE fields (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  type TEXT NOT NULL,
  options TEXT NOT NULL DEFAULT '{}',
  position INTEGER NOT NULL DEFAULT 0,
  on_card INTEGER NOT NULL DEFAULT 0,
  required INTEGER NOT NULL DEFAULT 0,
  public INTEGER NOT NULL DEFAULT 0,
  UNIQUE (space_id, key)
);
CREATE TABLE items (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  title TEXT NOT NULL,
  stage_id TEXT,
  data TEXT NOT NULL DEFAULT '{}',
  position REAL NOT NULL DEFAULT 0,
  owner_id TEXT,
  due_date TEXT,
  applicant_id TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (space_id, seq)
);
CREATE INDEX items_space ON items(space_id, archived);
CREATE INDEX items_due ON items(due_date) WHERE due_date IS NOT NULL;
CREATE INDEX items_applicant ON items(applicant_id) WHERE applicant_id IS NOT NULL;
CREATE TABLE links (
  from_item TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  field_id TEXT NOT NULL,
  to_item TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  PRIMARY KEY (from_item, field_id, to_item)
);
CREATE INDEX links_to ON links(to_item);
CREATE TABLE history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  user_id TEXT,
  at INTEGER NOT NULL,
  field TEXT NOT NULL,
  before TEXT, after TEXT
);
CREATE INDEX history_item ON history(item_id, at);

-- Programs
CREATE TABLE evaluations (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  stage_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  scores TEXT NOT NULL DEFAULT '{}',
  total REAL NOT NULL DEFAULT 0,
  comment TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  UNIQUE (item_id, stage_id, user_id)
);

-- CRM
CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  filter TEXT NOT NULL DEFAULT '{}',
  sender TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','queued','sending','sent','cancelled')),
  created_by TEXT, created_at INTEGER NOT NULL, sent_at INTEGER
);
CREATE TABLE campaign_recipients (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','skipped')),
  error TEXT, sent_at INTEGER,
  PRIMARY KEY (campaign_id, item_id)
);
CREATE INDEX recipients_pending ON campaign_recipients(status, campaign_id);
CREATE TABLE unsubscribes (email TEXT PRIMARY KEY COLLATE NOCASE, at INTEGER NOT NULL);

-- Audit trail (append-only from the app)
CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  user_id TEXT, action TEXT NOT NULL, target TEXT, detail TEXT, ip TEXT
);
CREATE INDEX audit_at ON audit(at);
