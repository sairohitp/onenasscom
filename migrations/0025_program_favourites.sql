-- Favourite programs, per person, for the program picker (favourites list first).
CREATE TABLE program_favourites (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  program_id TEXT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  PRIMARY KEY (user_id, program_id)
);
