-- Master directory as real relations (docs/SCHEMA.md). Data moves from the old Startups, Corporates and Contacts
-- spaces in worker/upgrade.ts, which keeps record ids so every existing link stays valid.

CREATE TABLE teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,              -- alternate key
  description TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- Supertype: every organisation once. Subtypes below may overlap (an organisation can be a startup and a corporate).
CREATE TABLE organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,                         -- alternate key: lower-cased, single-spaced name
  kind TEXT NOT NULL DEFAULT 'other' CHECK (kind IN ('startup','corporate','investor','government','academia','association','nasscom','other')),
  legal_name TEXT NOT NULL DEFAULT '',
  parent_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,   -- group entity (unary relationship)
  relation TEXT NOT NULL DEFAULT '' CHECK (relation IN ('','subsidiary','gcc','indian_entity','division','affiliate')),
  sector TEXT NOT NULL DEFAULT '',
  sub_sector TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  linkedin TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  nasscom_member INTEGER NOT NULL DEFAULT 0,
  team_id TEXT REFERENCES teams(id) ON DELETE SET NULL,  -- Nasscom team that owns the relationship
  spoc_id TEXT REFERENCES people(id) ON DELETE SET NULL, -- Nasscom person who handles it
  tags TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX organizations_parent ON organizations(parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX organizations_team ON organizations(team_id) WHERE team_id IS NOT NULL;
CREATE INDEX organizations_spoc ON organizations(spoc_id) WHERE spoc_id IS NOT NULL;
CREATE INDEX organizations_kind ON organizations(kind, name_key);

CREATE TABLE startup_profiles (
  org_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  founded_year INTEGER,
  business_model TEXT NOT NULL DEFAULT '',
  technology TEXT NOT NULL DEFAULT '[]',
  funding_stage TEXT NOT NULL DEFAULT '',
  total_funding TEXT NOT NULL DEFAULT '',
  last_round TEXT NOT NULL DEFAULT '',
  last_round_date TEXT NOT NULL DEFAULT '',
  investors TEXT NOT NULL DEFAULT '',
  employees TEXT NOT NULL DEFAULT '',
  annual_revenue TEXT NOT NULL DEFAULT '',
  dpiit INTEGER NOT NULL DEFAULT 0,
  groups TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE corporate_profiles (
  org_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  global_hq TEXT NOT NULL DEFAULT '',
  india_hq TEXT NOT NULL DEFAULT '',
  focus TEXT NOT NULL DEFAULT '',                        -- vertical / technology focus
  partner_status TEXT NOT NULL DEFAULT '' CHECK (partner_status IN ('','current','past','prospective','dropped','on_hold')),  -- NIPP partnership
  partnership_term TEXT NOT NULL DEFAULT ''
);

CREATE TABLE people (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
  designation TEXT NOT NULL DEFAULT '',
  email TEXT UNIQUE COLLATE NOCASE,                      -- alternate key when known
  phone TEXT NOT NULL DEFAULT '',
  phone_alt TEXT NOT NULL DEFAULT '',
  linkedin TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  expertise TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  is_speaker INTEGER NOT NULL DEFAULT 0,
  is_signatory INTEGER NOT NULL DEFAULT 0,
  team_id TEXT REFERENCES teams(id) ON DELETE SET NULL,  -- Nasscom team that owns the contact (or the staff member's own team)
  spoc_id TEXT REFERENCES people(id) ON DELETE SET NULL, -- Nasscom person who handles them
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,  -- set for Nasscom staff who sign in
  tags TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (organization_id, name_key)                     -- alternate key: one name per organisation
);
CREATE INDEX people_org ON people(organization_id);
CREATE INDEX people_team ON people(team_id) WHERE team_id IS NOT NULL;
CREATE INDEX people_spoc ON people(spoc_id) WHERE spoc_id IS NOT NULL;
CREATE INDEX people_name ON people(name_key);
CREATE UNIQUE INDEX people_user ON people(user_id) WHERE user_id IS NOT NULL;

-- Links and history may now point at organisations and people as well as records, so the foreign keys to items go;
-- triggers keep them clean instead.
CREATE TABLE links_v2 (
  from_item TEXT NOT NULL,
  field_id TEXT NOT NULL,
  to_item TEXT NOT NULL,
  PRIMARY KEY (from_item, field_id, to_item)
);
INSERT INTO links_v2 SELECT from_item, field_id, to_item FROM links;
DROP TABLE links;
ALTER TABLE links_v2 RENAME TO links;
CREATE INDEX links_to ON links(to_item);

CREATE TABLE history_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id TEXT NOT NULL,
  user_id TEXT,
  at INTEGER NOT NULL,
  field TEXT NOT NULL,
  before TEXT, after TEXT
);
INSERT INTO history_v2 (id, item_id, user_id, at, field, before, after) SELECT id, item_id, user_id, at, field, before, after FROM history;
DROP TABLE history;
ALTER TABLE history_v2 RENAME TO history;
CREATE INDEX history_item ON history(item_id, at);

-- A deleted record takes its links and history with it, unless the same id now lives on as an organisation or person
-- (the directory move keeps ids).
CREATE TRIGGER items_cleanup AFTER DELETE ON items
WHEN NOT EXISTS (SELECT 1 FROM organizations WHERE id = OLD.id) AND NOT EXISTS (SELECT 1 FROM people WHERE id = OLD.id)
BEGIN
  DELETE FROM links WHERE to_item = OLD.id;
  DELETE FROM history WHERE item_id = OLD.id;
END;
CREATE TRIGGER items_cleanup_from AFTER DELETE ON items
BEGIN
  DELETE FROM links WHERE from_item = OLD.id;
END;
CREATE TRIGGER organizations_cleanup AFTER DELETE ON organizations
BEGIN
  DELETE FROM links WHERE to_item = OLD.id;
  DELETE FROM history WHERE item_id = OLD.id;
END;
CREATE TRIGGER people_cleanup AFTER DELETE ON people
BEGIN
  DELETE FROM links WHERE to_item = OLD.id;
  DELETE FROM history WHERE item_id = OLD.id;
END;

CREATE INDEX evaluations_item ON evaluations(item_id);
CREATE INDEX recipients_item ON campaign_recipients(item_id);
CREATE INDEX responses_item ON form_responses(item_id) WHERE item_id IS NOT NULL;
CREATE INDEX items_updated ON items(space_id, archived, updated_at);
