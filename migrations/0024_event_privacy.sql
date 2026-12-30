-- Event privacy (Sched S:16.4): four levels, kept in their own column because the old visibility column only allows
-- 'public' or 'private' and rebuilding the events table would cascade into registrations. visibility stays in step:
-- 'public' for the open level, 'private' for the other three.
-- 'private' used to mean "anyone reads, invited people register", which is the new 'public_invite' level, so existing
-- private events keep exactly the behaviour they had.
ALTER TABLE events ADD COLUMN privacy TEXT NOT NULL DEFAULT 'public' CHECK (privacy IN ('public','public_invite','private','password'));
UPDATE events SET privacy = 'public_invite' WHERE visibility = 'private';
-- The shared password of a password-walled event, kept only as a keyed hash.
ALTER TABLE events ADD COLUMN view_password TEXT NOT NULL DEFAULT '';
