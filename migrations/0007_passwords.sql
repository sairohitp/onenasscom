-- Email and password sign-in. PBKDF2-SHA256 hashes only; the password itself is never stored.
ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN password_at INTEGER;
