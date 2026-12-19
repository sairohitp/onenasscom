-- Programs own pipelines (campaigns) and trackers (engagements, deliverables, partnerships, team tasks).
CREATE TABLE programs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  lead_id TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE program_members (
  program_id TEXT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  PRIMARY KEY (program_id, user_id)
);
-- role: engagements | deliverables | partnerships | tasks | tracker | campaign | startups | corporates | contacts | mailing | grants | usecases | legacy
ALTER TABLE spaces ADD COLUMN program_id TEXT;
ALTER TABLE spaces ADD COLUMN role TEXT NOT NULL DEFAULT '';
CREATE INDEX spaces_program ON spaces(program_id);

-- Forms: applications, evaluations, surveys, registrations, feedback.
CREATE TABLE forms (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'general' CHECK (type IN ('application','evaluation','survey','registration','feedback','general')),
  program_id TEXT,
  space_id TEXT,
  description TEXT NOT NULL DEFAULT '',
  questions TEXT NOT NULL DEFAULT '[]',
  settings TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','open','closed')),
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX forms_space ON forms(space_id);
CREATE TABLE form_responses (
  id TEXT PRIMARY KEY,
  form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  user_id TEXT,
  email TEXT,
  item_id TEXT,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX responses_form ON form_responses(form_id, created_at);
CREATE INDEX responses_user ON form_responses(user_id);

-- Events and tickets
CREATE TABLE events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  program_id TEXT,
  starts_at TEXT,
  ends_at TEXT,
  venue TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'in_person' CHECK (mode IN ('in_person','online','hybrid')),
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','closed')),
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE ticket_types (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,      -- paise
  capacity INTEGER,                      -- NULL = unlimited
  active INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE registrations (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  ticket_type_id TEXT NOT NULL,
  user_id TEXT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  organization TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','cancelled','checked_in')),
  amount INTEGER NOT NULL DEFAULT 0,
  payment_ref TEXT,                      -- Razorpay payment link id
  payment_id TEXT,
  code TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  checked_in_at INTEGER
);
CREATE INDEX registrations_event ON registrations(event_id, status);
CREATE INDEX registrations_user ON registrations(user_id);

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
