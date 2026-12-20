-- SRS phase 2: application pipelines (SRS 5.2 to 5.5, FR-APP, FR-REC).

-- Where an application stands apart from its round: active, rejected, withdrawn or onboarded into a startup pipeline.
ALTER TABLE items ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE items ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
-- Until when the applicant may edit their submitted answers (an approved edit request), epoch ms.
ALTER TABLE items ADD COLUMN edit_until INTEGER;
CREATE INDEX items_status ON items(space_id, status);

-- Round quick settings and automated round mails: {"add": bool, "autoPromote": bool, "mails": {"promotion": {"on", "subject", "html"}, ...}}.
ALTER TABLE stages ADD COLUMN settings TEXT NOT NULL DEFAULT '{}';

-- Evaluators assigned to an application for one round.
CREATE TABLE evaluators (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  stage_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_by TEXT,
  at INTEGER NOT NULL,
  PRIMARY KEY (item_id, stage_id, user_id)
);
CREATE INDEX evaluators_user ON evaluators(user_id, stage_id);

CREATE TABLE meetings (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 30,
  link TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX meetings_item ON meetings(item_id, starts_at);
CREATE INDEX meetings_when ON meetings(starts_at);

CREATE TABLE edit_requests (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
  at INTEGER NOT NULL,
  decided_by TEXT,
  decided_at INTEGER
);
CREATE INDEX edit_requests_item ON edit_requests(item_id, status);

-- Visits to an application link, by marketing source (?ref=), one row per source per day.
CREATE TABLE link_visits (
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  day TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (space_id, source, day)
);

CREATE TABLE favourites (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  PRIMARY KEY (user_id, space_id)
);

-- Which round an automated mail belongs to, so a pipeline's mail log can list it.
ALTER TABLE announcements ADD COLUMN kind TEXT NOT NULL DEFAULT 'manual';
