-- Per-device shipping API sessions. Revocation is immediate and scoped to one device.
CREATE TABLE IF NOT EXISTS actor_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  device_label text NOT NULL DEFAULT 'جهاز غير مسمى' CHECK (char_length(device_label) BETWEEN 1 AND 120),
  user_agent_hash char(64) NOT NULL CHECK (user_agent_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS actor_sessions_active_idx
  ON actor_sessions (actor_id, last_seen_at DESC)
  WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS actor_sessions_expiry_idx
  ON actor_sessions (expires_at)
  WHERE revoked_at IS NULL;
