-- Setup (SRS 9, 9.6): site-wide settings, the holiday calendar and per-person preferences (setup hub pins).
CREATE TABLE site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,                 -- JSON
  updated_by TEXT,
  updated_at INTEGER NOT NULL
);
CREATE TABLE holidays (
  id TEXT PRIMARY KEY,
  on_date TEXT NOT NULL,               -- YYYY-MM-DD
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'holiday' CHECK (kind IN ('holiday','optional')),
  created_by TEXT,
  at INTEGER NOT NULL,
  UNIQUE (on_date, name)
);
CREATE INDEX holidays_date ON holidays(on_date);
CREATE TABLE user_prefs (
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,                 -- JSON
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
);
