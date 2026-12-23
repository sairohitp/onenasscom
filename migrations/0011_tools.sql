-- Tools (SRS 10.2, FR-GEN-03, FR-GEN-06): grievances on the existing tickets table, the public support form and the noticeboard.
-- Additive only.
ALTER TABLE tickets ADD COLUMN issue_type TEXT NOT NULL DEFAULT 'other';
ALTER TABLE tickets ADD COLUMN assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE tickets ADD COLUMN name TEXT NOT NULL DEFAULT '';          -- the raiser's name when they are not signed in
ALTER TABLE tickets ADD COLUMN source TEXT NOT NULL DEFAULT 'app';     -- app | public (the support form)
ALTER TABLE tickets ADD COLUMN updated_at INTEGER;
UPDATE tickets SET updated_at = COALESCE((SELECT MAX(r.at) FROM ticket_replies r WHERE r.ticket_id = tickets.id), at);
CREATE INDEX tickets_list ON tickets(status, updated_at);
CREATE INDEX tickets_assignee ON tickets(assignee_id, status);
CREATE INDEX tickets_user ON tickets(user_id, at);

CREATE TABLE notices (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Others',
  url TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all','staff','users')),
  active INTEGER NOT NULL DEFAULT 1,
  ends_on TEXT,                                  -- shown until the end of this day; empty means until switched off
  created_by TEXT,
  at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX notices_active ON notices(active, at);
