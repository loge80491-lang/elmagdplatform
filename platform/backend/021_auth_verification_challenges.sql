-- Shipping authentication challenge storage. Only a keyed hash is stored; plaintext OTPs must never enter this table.
CREATE TABLE IF NOT EXISTS auth_verification_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES actors(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('login','registration','password_recovery','contact_change')),
  channel text NOT NULL CHECK (channel IN ('sms','email')),
  destination_hash char(64) NOT NULL CHECK (destination_hash ~ '^[a-f0-9]{64}$'),
  code_hash char(64) NOT NULL CHECK (code_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 10),
  max_attempts smallint NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  consumed_at timestamptz,
  invalidated_at timestamptz,
  delivery_status text NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending','sent','failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at),
  CHECK (consumed_at IS NULL OR invalidated_at IS NULL)
);
CREATE INDEX IF NOT EXISTS auth_verification_challenges_active_idx
  ON auth_verification_challenges (actor_id, purpose, created_at DESC)
  WHERE consumed_at IS NULL AND invalidated_at IS NULL;
CREATE INDEX IF NOT EXISTS auth_verification_challenges_expiry_idx
  ON auth_verification_challenges (expires_at)
  WHERE consumed_at IS NULL AND invalidated_at IS NULL;
