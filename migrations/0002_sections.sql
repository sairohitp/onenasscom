-- Sidebar section a space belongs to (programs, campaigns, crm, startups, forms, repositories, trackers). Empty = derived from kind.
ALTER TABLE spaces ADD COLUMN section TEXT NOT NULL DEFAULT '';
