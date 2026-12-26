-- R94: encrypted one-time rider pickup code required to start an accepted trip.
ALTER TABLE mobility_trips
  ADD COLUMN IF NOT EXISTS pickup_code_hash text,
  ADD COLUMN IF NOT EXISTS pickup_code_ciphertext text,
  ADD COLUMN IF NOT EXISTS pickup_code_iv text,
  ADD COLUMN IF NOT EXISTS pickup_code_tag text,
  ADD COLUMN IF NOT EXISTS pickup_code_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS started_at timestamptz;

ALTER TABLE mobility_trips
  DROP CONSTRAINT IF EXISTS mobility_pickup_code_bundle_check;
ALTER TABLE mobility_trips
  ADD CONSTRAINT mobility_pickup_code_bundle_check CHECK (
    (pickup_code_hash IS NULL AND pickup_code_ciphertext IS NULL AND pickup_code_iv IS NULL AND pickup_code_tag IS NULL AND pickup_code_expires_at IS NULL)
    OR
    (pickup_code_hash IS NOT NULL AND pickup_code_ciphertext IS NOT NULL AND pickup_code_iv IS NOT NULL AND pickup_code_tag IS NOT NULL AND pickup_code_expires_at IS NOT NULL)
  );
CREATE INDEX IF NOT EXISTS mobility_pickup_code_expiry_idx
  ON mobility_trips(pickup_code_expires_at)
  WHERE pickup_code_hash IS NOT NULL;
COMMENT ON COLUMN mobility_trips.pickup_code_ciphertext IS
  'AES-256-GCM encrypted pickup code; only the owning rider endpoint may decrypt it.';
