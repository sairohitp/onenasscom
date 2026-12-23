-- Wave 4: personal account (profile, time zone, preferences, two-step sign-in), saved searches, export log, saved guests, personal message templates.
ALTER TABLE users ADD COLUMN time_zone TEXT NOT NULL DEFAULT 'Asia/Kolkata';
ALTER TABLE users ADD COLUMN prefs TEXT NOT NULL DEFAULT '{}';          -- {mute: [categories], quick: [paths], theme, onboarding_hidden}
ALTER TABLE users ADD COLUMN totp_secret TEXT;                          -- sealed with SESSION_SECRET (AES-GCM)
ALTER TABLE users ADD COLUMN totp_pending TEXT;                         -- sealed; set while the person scans the code
ALTER TABLE users ADD COLUMN totp_on INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN totp_step INTEGER NOT NULL DEFAULT 0;      -- last step used, so a code works once
ALTER TABLE users ADD COLUMN recovery TEXT NOT NULL DEFAULT '[]';       -- SHA-256 of unused recovery codes

CREATE TABLE saved_views (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  path TEXT NOT NULL,                 -- the list page, e.g. /organizations
  query TEXT NOT NULL DEFAULT '',     -- its address query: filters, search, tab
  name TEXT NOT NULL,
  alert INTEGER NOT NULL DEFAULT 0,   -- notify when a new record matches
  seen_at INTEGER,                    -- last opened, for "new since"
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (user_id, path, name)
);
CREATE INDEX saved_views_alert ON saved_views(path, alert);

CREATE TABLE exports (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  table_id TEXT NOT NULL,
  label TEXT NOT NULL,                -- what was exported, e.g. "Organizations: Startups"
  path TEXT NOT NULL,                 -- page and filters, to repeat it
  fields TEXT NOT NULL DEFAULT '[]',
  rows INTEGER NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('csv','xlsx')),
  scope TEXT NOT NULL CHECK (scope IN ('all','selected')),
  at INTEGER NOT NULL
);
CREATE INDEX exports_user ON exports(user_id, at);
CREATE INDEX exports_at ON exports(at);

CREATE TABLE saved_guests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  phone TEXT NOT NULL DEFAULT '',
  organization TEXT NOT NULL DEFAULT '',
  designation TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (user_id, email)
);

CREATE TABLE personal_templates (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX personal_templates_user ON personal_templates(user_id);

CREATE TABLE product_feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 10),
  comment TEXT NOT NULL DEFAULT '',
  page TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL
);
CREATE INDEX product_feedback_at ON product_feedback(at);
