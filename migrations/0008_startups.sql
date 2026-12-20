-- Accubate SRS bare minimum, part 3: startup pipelines (SRS 6) and mentoring (SRS 7).
-- Startup pipelines are spaces with role 'cohort'; each item is one onboarded startup.
-- items.status gains graduated, dropped and closed for startups (no CHECK on the column).

ALTER TABLE items ADD COLUMN source_item_id TEXT;          -- the application it was onboarded from
ALTER TABLE items ADD COLUMN scope_frozen INTEGER NOT NULL DEFAULT 0;   -- milestones locked for the founder
ALTER TABLE meetings ADD COLUMN status TEXT NOT NULL DEFAULT 'scheduled'
  CHECK (status IN ('scheduled','completed','cancelled','not_happened'));

CREATE TABLE milestones (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  due_on TEXT,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','done')),
  position REAL NOT NULL DEFAULT 0,
  created_by TEXT, at INTEGER NOT NULL, done_at INTEGER
);
CREATE INDEX milestones_item ON milestones(item_id, position);

CREATE TABLE fundings (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('nomination','recipient')),
  fund TEXT NOT NULL,
  amount REAL,
  status TEXT NOT NULL DEFAULT 'nominated' CHECK (status IN ('nominated','approved','rejected','disbursed')),
  on_date TEXT, notes TEXT NOT NULL DEFAULT '',
  created_by TEXT, at INTEGER NOT NULL
);
CREATE INDEX fundings_space ON fundings(space_id, kind, at);
CREATE INDEX fundings_item ON fundings(item_id);

CREATE TABLE connect_requests (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('mentor','investor','market')),
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  response TEXT NOT NULL DEFAULT '',
  requested_by TEXT, at INTEGER NOT NULL, decided_by TEXT, decided_at INTEGER
);
CREATE INDEX connects_space ON connect_requests(space_id, kind, status, at);

-- Help tickets from startups (kind help); phase 4 reuses the table for grievances.
CREATE TABLE tickets (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'help' CHECK (kind IN ('help','grievance')),
  item_id TEXT REFERENCES items(id) ON DELETE CASCADE,
  space_id TEXT REFERENCES spaces(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  email TEXT, subject TEXT NOT NULL, body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  at INTEGER NOT NULL, closed_at INTEGER, closed_by TEXT
);
CREATE INDEX tickets_item ON tickets(item_id, status);
CREATE INDEX tickets_kind ON tickets(kind, status, at);
CREATE TABLE ticket_replies (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  user_id TEXT, body TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE INDEX ticket_replies_ticket ON ticket_replies(ticket_id, at);

-- Mentoring (SRS 7): mentors are users added to a startup pipeline; relationships pair a mentor with startups.
CREATE TABLE mentors (
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expertise TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  added_by TEXT, at INTEGER NOT NULL,
  PRIMARY KEY (space_id, user_id)
);
CREATE TABLE relationships (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('anchor','one_time')),
  mentor_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'ongoing' CHECK (status IN ('ongoing','completed','cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT, at INTEGER NOT NULL
);
CREATE INDEX relationships_space ON relationships(space_id, status, at);
CREATE INDEX relationships_mentor ON relationships(mentor_id);
CREATE TABLE relationship_mentees (
  relationship_id TEXT NOT NULL REFERENCES relationships(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  PRIMARY KEY (relationship_id, item_id)
);
CREATE INDEX relationship_mentees_item ON relationship_mentees(item_id);
CREATE TABLE relationship_posts (
  id TEXT PRIMARY KEY,
  relationship_id TEXT NOT NULL REFERENCES relationships(id) ON DELETE CASCADE,
  user_id TEXT, body TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE INDEX relationship_posts_rel ON relationship_posts(relationship_id, at);
CREATE TABLE mentoring_meetings (
  id TEXT PRIMARY KEY,
  relationship_id TEXT NOT NULL REFERENCES relationships(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  starts_at INTEGER,
  minutes INTEGER NOT NULL DEFAULT 30,
  link TEXT NOT NULL DEFAULT '',
  agenda TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('requested','upcoming','completed','cancelled','not_happened')),
  requested_by TEXT, created_by TEXT, at INTEGER NOT NULL
);
CREATE INDEX mentoring_meetings_rel ON mentoring_meetings(relationship_id, starts_at);
CREATE TABLE mentoring_feedback (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES mentoring_meetings(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('mentor','mentee')),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  UNIQUE (meeting_id, user_id)
);
