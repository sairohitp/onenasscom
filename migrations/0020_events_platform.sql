-- Feature wave 6 (feature repository: events.appearance, events.promotion, events.participant, events.preview, events.team,
-- events.pd-hours, setup.api, setup.domains, tools.resources, account.privacy, nfr.reliability).

-- Event page appearance: theme, header and footer images, scoped custom CSS, page tabs in a stored order and a landing tab.
ALTER TABLE events ADD COLUMN theme TEXT NOT NULL DEFAULT 'default' CHECK (theme IN ('default','minimal','split'));
ALTER TABLE events ADD COLUMN header_file TEXT;                    -- files.id, owner_kind 'event'
ALTER TABLE events ADD COLUMN footer_file TEXT;
ALTER TABLE events ADD COLUMN custom_css TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN show_speakers INTEGER NOT NULL DEFAULT 1;
ALTER TABLE events ADD COLUMN page_tabs TEXT NOT NULL DEFAULT '[]';  -- [{key, hidden}] in display order; keys: about, schedule, speakers, sponsors, people, chat, page:<id>
ALTER TABLE events ADD COLUMN landing_tab TEXT NOT NULL DEFAULT 'about';
-- Event team and participants: staff-only tags, participant chat switch, attendance credits.
ALTER TABLE events ADD COLUMN tags TEXT NOT NULL DEFAULT '';         -- comma separated, shown to the event's admins only
ALTER TABLE events ADD COLUMN chat_on INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN directory_on INTEGER NOT NULL DEFAULT 0;  -- registered attendees see each other's opted-in profiles
ALTER TABLE events ADD COLUMN credit_label TEXT NOT NULL DEFAULT '';    -- e.g. CPD hours; empty means no credits
ALTER TABLE events ADD COLUMN credit_rule TEXT NOT NULL DEFAULT 'sessions' CHECK (credit_rule IN ('sessions','event'));
ALTER TABLE events ADD COLUMN credit_rate REAL NOT NULL DEFAULT 1;      -- credits per attended hour (sessions) or for the event
ALTER TABLE events ADD COLUMN certificate_on INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN signatory TEXT NOT NULL DEFAULT '';       -- name and title printed on certificates

CREATE TABLE event_pages (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX event_pages_event ON event_pages(event_id, position);

CREATE TABLE event_admins (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_by TEXT,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX event_admins_user ON event_admins(user_id);
-- Every event's creator is one of its admins.
INSERT OR IGNORE INTO event_admins (event_id, user_id, added_by, added_at)
  SELECT e.id, e.created_by, e.created_by, e.created_at FROM events e JOIN users u ON u.id = e.created_by;

-- Affiliates credit the orders that arrive through their link; widget orders carry utm_source 'widget'.
CREATE TABLE event_affiliates (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL COLLATE NOCASE,
  email TEXT NOT NULL DEFAULT '',
  visits INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (event_id, code)
);
ALTER TABLE orders ADD COLUMN affiliate_id TEXT;
CREATE INDEX orders_affiliate ON orders(affiliate_id);

-- A participant's own settings for one event: profile shown to other attendees (off until they switch it on).
CREATE TABLE event_profiles (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  visible INTEGER NOT NULL DEFAULT 0,
  schedule_visible INTEGER NOT NULL DEFAULT 0,
  headline TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  about TEXT NOT NULL DEFAULT '',
  linkedin TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE event_chat (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  at INTEGER NOT NULL,
  removed_by TEXT
);
CREATE INDEX event_chat_event ON event_chat(event_id, id);

-- API: personal access tokens (only a hash is stored), registered apps and webhooks.
CREATE TABLE api_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('read','write')),
  hash TEXT NOT NULL UNIQUE,
  hint TEXT NOT NULL,                      -- last four characters, for recognising a token in lists and logs
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX api_tokens_user ON api_tokens(user_id, revoked_at);
CREATE TABLE api_apps (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  callback_url TEXT NOT NULL,
  logo_url TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE webhooks (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  event_id TEXT,                           -- NULL means every event
  secret TEXT NOT NULL,                    -- signs each delivery (HMAC-SHA256); shown once
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  last_status INTEGER,
  last_at INTEGER,
  failures INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE webhook_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  status INTEGER,
  error TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL
);
CREATE INDEX webhook_deliveries_hook ON webhook_deliveries(webhook_id, id);

-- Public site: custom domains (verified by a DNS TXT record) and content pages for the public menu.
CREATE TABLE site_domains (
  id TEXT PRIMARY KEY,
  hostname TEXT NOT NULL UNIQUE COLLATE NOCASE,
  title TEXT NOT NULL DEFAULT '',
  is_primary INTEGER NOT NULL DEFAULT 0,
  token TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','failed')),
  checked_at INTEGER,
  verified_at INTEGER,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE site_pages (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Shared resources for staff and founders.
CREATE TABLE resources (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  file_id TEXT,
  audience TEXT NOT NULL DEFAULT 'staff' CHECK (audience IN ('staff','founders','everyone')),
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX resources_audience ON resources(audience, category);

-- Requests to delete an account; an admin carries them out or declines with a reason.
CREATE TABLE deletion_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','done','declined','withdrawn')),
  note TEXT NOT NULL DEFAULT '',
  requested_at INTEGER NOT NULL,
  decided_by TEXT,
  decided_at INTEGER
);
CREATE INDEX deletion_requests_status ON deletion_requests(status, requested_at);
CREATE INDEX notifications_retention ON notifications(at);
