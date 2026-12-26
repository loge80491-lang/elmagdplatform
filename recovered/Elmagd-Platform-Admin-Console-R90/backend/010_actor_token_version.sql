-- R54: database-backed token version for password-change session invalidation.
ALTER TABLE actors ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 0 CHECK (token_version >= 0);
