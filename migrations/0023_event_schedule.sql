-- Wave 9b: the public schedule's views and labels, featured speakers, sponsor levels and self check-in
-- (feature repository: events.public-site, events.people, events.checkin).

-- Featured speakers sit in a group of their own; a sponsor belongs to one of the event's eight levels.
ALTER TABLE event_people ADD COLUMN featured INTEGER NOT NULL DEFAULT 0;
ALTER TABLE event_people ADD COLUMN level INTEGER CHECK (level BETWEEN 1 AND 8);

-- The eight sponsor levels: JSON [{ "name": "Platinum", "size": "xl" }, ...]; empty means the standard names.
ALTER TABLE events ADD COLUMN sponsor_levels TEXT NOT NULL DEFAULT '';
-- Shown to an attendee who is placed on a session's waitlist.
ALTER TABLE events ADD COLUMN waitlist_message TEXT NOT NULL DEFAULT '';
-- The view the public schedule opens in: simple, expanded, grid or venue.
ALTER TABLE events ADD COLUMN schedule_view TEXT NOT NULL DEFAULT 'simple';
-- Attendees may check themselves in to a session by scanning the room's code.
ALTER TABLE events ADD COLUMN self_checkin INTEGER NOT NULL DEFAULT 0;

-- The secret in a room's self check-in code; set the first time the codes are printed.
ALTER TABLE event_venues ADD COLUMN checkin_key TEXT;

-- The wording of the place labels on the public schedule: JSON { "limited": "...", "filling": "...", "full": "..." }.
ALTER TABLE events ADD COLUMN place_labels TEXT NOT NULL DEFAULT '';
