-- Wave 7: exports prepared in the background keep their file for 30 days.
ALTER TABLE exports ADD COLUMN file_id TEXT;
ALTER TABLE exports ADD COLUMN status TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('preparing','done','failed'));
CREATE INDEX files_owner_kind_at ON files(owner_kind, at);
