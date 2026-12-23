-- Events extras (FR-EVT-01 to 04): category, banner, public listing, attendee limit, address display, optional content
-- blocks, organiser contact, time zone, external registration and registration approval.
ALTER TABLE events ADD COLUMN category TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN subcategory TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN banner_file TEXT;                         -- files.id of an uploaded image (owner_kind 'event')
ALTER TABLE events ADD COLUMN listed INTEGER NOT NULL DEFAULT 1;          -- Public switch: listed on the public site; off means link only
ALTER TABLE events ADD COLUMN attendee_limit INTEGER;                     -- across all ticket types; NULL means no limit
ALTER TABLE events ADD COLUMN show_address INTEGER NOT NULL DEFAULT 1;
ALTER TABLE events ADD COLUMN agenda TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN speakers TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN details TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN organiser_name TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN organiser_email TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN organiser_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata';
ALTER TABLE events ADD COLUMN registration TEXT NOT NULL DEFAULT 'platform' CHECK (registration IN ('platform','external'));
ALTER TABLE events ADD COLUMN external_url TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN requires_approval INTEGER NOT NULL DEFAULT 0;
CREATE INDEX events_public ON events(status, listed, starts_at);

-- Registrations gain the 'awaiting_approval' status. SQLite cannot widen a CHECK in place, so the table is rebuilt
-- with every row and column kept as it was. Nothing references registrations by foreign key.
CREATE TABLE registrations_new (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  ticket_type_id TEXT NOT NULL,
  user_id TEXT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  organization TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','awaiting_approval','confirmed','cancelled','checked_in')),
  amount INTEGER NOT NULL DEFAULT 0,
  payment_ref TEXT,
  payment_id TEXT,
  code TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  checked_in_at INTEGER,
  decided_by TEXT,
  decided_at INTEGER
);
INSERT INTO registrations_new (id,event_id,ticket_type_id,user_id,name,email,phone,organization,status,amount,payment_ref,payment_id,code,created_at,checked_in_at)
  SELECT id,event_id,ticket_type_id,user_id,name,email,phone,organization,status,amount,payment_ref,payment_id,code,created_at,checked_in_at FROM registrations;
DROP TABLE registrations;
ALTER TABLE registrations_new RENAME TO registrations;
CREATE INDEX registrations_event ON registrations(event_id, status);
CREATE INDEX registrations_user ON registrations(user_id);
