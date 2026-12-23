-- Learning (SRS 8.2): scheduled sessions with registration and attendance, self-paced courses with lessons and
-- progress, a reference library of folders, files and links, and per-person pins on the Learning hub.
CREATE TABLE learning_sessions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'online' CHECK (mode IN ('in_person','online','hybrid')),
  starts_at TEXT NOT NULL,                       -- wall-clock time in IST, YYYY-MM-DDTHH:mm
  duration_min INTEGER NOT NULL DEFAULT 60 CHECK (duration_min BETWEEN 5 AND 1440),
  venue TEXT NOT NULL DEFAULT '',                -- address, or the meeting link for online sessions
  host TEXT NOT NULL DEFAULT '',
  capacity INTEGER,                              -- NULL means no limit
  audience TEXT NOT NULL DEFAULT 'users' CHECK (audience IN ('all','staff','users')),
  program_id TEXT,
  cancelled INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX learning_sessions_start ON learning_sessions(starts_at);

CREATE TABLE session_attendees (
  session_id TEXT NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  registered_at INTEGER NOT NULL,
  attended INTEGER CHECK (attended IN (0,1)),    -- NULL until marked
  marked_by TEXT,
  marked_at INTEGER,
  PRIMARY KEY (session_id, user_id)
);
CREATE INDEX session_attendees_user ON session_attendees(user_id);

CREATE TABLE courses (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  title_key TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  audience TEXT NOT NULL DEFAULT 'users' CHECK (audience IN ('all','staff','users')),
  program_id TEXT,
  created_by TEXT,
  at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE course_lessons (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  file_id TEXT,
  minutes INTEGER
);
CREATE INDEX course_lessons_course ON course_lessons(course_id, position);
CREATE TABLE lesson_progress (
  lesson_id TEXT NOT NULL REFERENCES course_lessons(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  done_at INTEGER NOT NULL,
  PRIMARY KEY (lesson_id, user_id)
);
CREATE INDEX lesson_progress_course ON lesson_progress(course_id, user_id);

CREATE TABLE library_folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  created_by TEXT,
  at INTEGER NOT NULL
);
CREATE TABLE library_items (
  id TEXT PRIMARY KEY,
  folder_id TEXT REFERENCES library_folders(id) ON DELETE RESTRICT,   -- NULL is the top level
  kind TEXT NOT NULL CHECK (kind IN ('file','link')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  file_id TEXT,
  audience TEXT NOT NULL DEFAULT 'users' CHECK (audience IN ('all','staff','users')),
  created_by TEXT,
  at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX library_items_folder ON library_items(folder_id, title);

CREATE TABLE learning_pins (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('session','course','library')),
  ref_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind, ref_id)
);
