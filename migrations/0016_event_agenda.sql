-- Event agenda and participants (feature repository: events.agenda, venues, people, capacity, checkin, feedback, cfp,
-- badges, messages, public-site, participant). Sessions sit in venues, carry speakers, and take RSVPs with waitlists.

ALTER TABLE events ADD COLUMN schedule_public INTEGER NOT NULL DEFAULT 1;    -- show published sessions on the public page
ALTER TABLE events ADD COLUMN allow_overlap INTEGER NOT NULL DEFAULT 0;      -- 0 refuses a room or speaker booked twice
ALTER TABLE events ADD COLUMN schedule_frozen INTEGER NOT NULL DEFAULT 0;    -- 1 stops edits to sessions
ALTER TABLE events ADD COLUMN cfp_open INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN cfp_deadline TEXT;                            -- YYYY-MM-DD in the event's zone
ALTER TABLE events ADD COLUMN cfp_guidelines TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN feedback_open INTEGER NOT NULL DEFAULT 1;
ALTER TABLE events ADD COLUMN badge_layout TEXT NOT NULL DEFAULT '{}';       -- which fields the badge prints

CREATE TABLE event_venues (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  capacity INTEGER,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX event_venues_event ON event_venues(event_id, position);

CREATE TABLE event_people (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('speaker','moderator','sponsor','exhibitor','partner','artist')),
  name TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',             -- role, or the sponsor's tier
  company TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  photo_file TEXT,
  booth TEXT NOT NULL DEFAULT '',             -- exhibitors
  public INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX event_people_event ON event_people(event_id, kind, position);

CREATE TABLE event_sessions (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  starts_at TEXT NOT NULL,                    -- YYYY-MM-DDTHH:MM in the event's zone
  ends_at TEXT NOT NULL,
  venue_id TEXT REFERENCES event_venues(id) ON DELETE SET NULL,
  type TEXT NOT NULL DEFAULT '',              -- keynote, panel, workshop, break ...
  track TEXT NOT NULL DEFAULT '',
  capacity INTEGER,                           -- NULL = the room's, or no limit
  rsvp INTEGER NOT NULL DEFAULT 0,            -- 1 = attendees reserve a place; waitlist when full
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','cancelled')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX event_sessions_event ON event_sessions(event_id, starts_at);

CREATE TABLE session_people (
  session_id TEXT NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES event_people(id) ON DELETE CASCADE,
  PRIMARY KEY (session_id, person_id)
);
CREATE INDEX session_people_person ON session_people(person_id);

-- A signed-in attendee's place in a session: going, on the waitlist (in order of joining) or checked in.
CREATE TABLE event_session_attendees (
  session_id TEXT NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('going','waitlist','checked_in')),
  at INTEGER NOT NULL,
  checked_in_at INTEGER,
  PRIMARY KEY (session_id, user_id)
);
CREATE INDEX event_session_attendees_user ON event_session_attendees(user_id);
CREATE INDEX event_session_attendees_wait ON event_session_attendees(session_id, status, at);

CREATE TABLE session_feedback (
  session_id TEXT NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  PRIMARY KEY (session_id, user_id)
);

CREATE TABLE event_proposals (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  abstract TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT '',
  track TEXT NOT NULL DEFAULT '',
  speaker_name TEXT NOT NULL,
  speaker_email TEXT NOT NULL,
  speaker_bio TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','accepted','waitlisted','declined','withdrawn')),
  session_id TEXT,
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  decided_by TEXT
);
CREATE INDEX event_proposals_event ON event_proposals(event_id, status);
CREATE TABLE proposal_scores (
  proposal_id TEXT NOT NULL REFERENCES event_proposals(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 5),
  note TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  PRIMARY KEY (proposal_id, user_id)
);

-- Messages to an event's participants, sent now or at a set time by the minute job.
CREATE TABLE event_messages (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  audience TEXT NOT NULL,                     -- confirmed, checked_in, not_checked_in, speakers, ticket:<id>, session:<id>
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  send_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','sending','sent','cancelled')),
  recipients INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX event_messages_due ON event_messages(status, send_at);
