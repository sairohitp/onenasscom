-- Recycle bin (SRS 17.1 gap 3): a deleted record and every row its delete removed, kept 30 days so it can be restored.
CREATE TABLE trash (
  id TEXT PRIMARY KEY,                -- the deleted record's own id; restoring puts it back under the same id
  kind TEXT NOT NULL CHECK (kind IN ('item','organization','person')),
  space_id TEXT,                      -- items: the space it was in (no foreign key: restore checks the space still exists)
  title TEXT NOT NULL,
  deleted_by TEXT,
  deleted_at INTEGER NOT NULL,
  payload TEXT NOT NULL               -- JSON: the row, its dependent rows by table, and the references that were cleared
);
CREATE INDEX trash_space ON trash(space_id, deleted_at);
CREATE INDEX trash_kind ON trash(kind, deleted_at);
