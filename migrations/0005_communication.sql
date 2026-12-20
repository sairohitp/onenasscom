-- Accubate SRS bare minimum, part 1: roles as audience labels, groups, cohorts, mail templates,
-- announcements with per-recipient delivery, notifications, tasks, comments, login history and files.

-- Roles are labels used to address announcements and assign work (Mentor, Evaluator, ...).
-- Access stays users.role (Superadmin, Admin, User).
ALTER TABLE users ADD COLUMN roles TEXT NOT NULL DEFAULT '[]';

CREATE TABLE groups (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX groups_title ON groups(title COLLATE NOCASE);
CREATE TABLE group_members (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  email TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL DEFAULT '',
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, email)
);
CREATE INDEX group_members_email ON group_members(email);

CREATE TABLE cohorts (
  id TEXT PRIMARY KEY,
  program_id TEXT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  intake TEXT NOT NULL DEFAULT '',
  starts_on TEXT,
  ends_on TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX cohorts_program ON cohorts(program_id);
ALTER TABLE spaces ADD COLUMN cohort_id TEXT;

CREATE TABLE mail_templates (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  subject TEXT NOT NULL DEFAULT '',
  design TEXT NOT NULL DEFAULT '{}',   -- designer blocks and styles
  html TEXT NOT NULL DEFAULT '',       -- rendered from design in the browser
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active')),
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE announcements (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL DEFAULT '',
  design TEXT NOT NULL DEFAULT '{}',
  html TEXT NOT NULL DEFAULT '',
  sender TEXT,
  cc TEXT NOT NULL DEFAULT '[]',
  bcc TEXT NOT NULL DEFAULT '[]',
  audience TEXT NOT NULL DEFAULT '{}', -- {kind: role|access|group|space|custom, ...}; label is kept for the list
  attachment_id TEXT,
  template_id TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sending','sent','cancelled')),
  created_by TEXT,
  created_at INTEGER NOT NULL,
  sent_at INTEGER
);
CREATE INDEX announcements_created ON announcements(created_at);
CREATE TABLE announcement_recipients (
  announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  email TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL DEFAULT '',
  vars TEXT NOT NULL DEFAULT '{}',
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','suppressed')),
  error TEXT,
  sent_at INTEGER,
  opened_at INTEGER,
  clicked_at INTEGER,
  PRIMARY KEY (announcement_id, email)
);
CREATE INDEX recipients_status ON announcement_recipients(status, announcement_id);
CREATE INDEX recipients_email ON announcement_recipients(email, sent_at);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                  -- applications | startups | meetings | events | mentoring | tasks | mail
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  read_at INTEGER
);
CREATE INDEX notifications_user ON notifications(user_id, id);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  item_id TEXT REFERENCES items(id) ON DELETE CASCADE,   -- the startup or application record it is about
  assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_by TEXT,
  due_on TEXT,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','done')),
  priority TEXT NOT NULL DEFAULT 'low' CHECK (priority IN ('low','medium','high')),
  checklist TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX tasks_assignee ON tasks(assignee_id, status);
CREATE INDEX tasks_creator ON tasks(created_by, status);
CREATE INDEX tasks_item ON tasks(item_id);

CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  stage_id TEXT,
  user_id TEXT,
  body TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'admins' CHECK (visibility IN ('admins','staff','applicant')),
  file_id TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX comments_item ON comments(item_id, at);

CREATE TABLE logins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method TEXT NOT NULL,                -- microsoft | google | email
  ua TEXT, ip TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX logins_at ON logins(at);
CREATE INDEX logins_user ON logins(user_id, at);

-- Objects in the FILES bucket; owner says what a file belongs to (announcement, item, library, event, ...).
CREATE TABLE files (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size INTEGER NOT NULL,
  owner_kind TEXT NOT NULL,
  owner_id TEXT,
  folder TEXT NOT NULL DEFAULT '',
  uploaded_by TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX files_owner ON files(owner_kind, owner_id);
