-- R7 API foundation. Apply schema.sql, 002_atomic_workflows.sql, then this migration.
ALTER TABLE actors ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE actors ADD COLUMN IF NOT EXISTS last_login_at timestamptz;
ALTER TABLE actors ADD CONSTRAINT actors_password_hash_format CHECK (password_hash IS NULL OR password_hash LIKE 'scrypt$%');
CREATE INDEX IF NOT EXISTS actors_login_phone_idx ON actors(phone_e164) WHERE phone_e164 IS NOT NULL;
CREATE INDEX IF NOT EXISTS actors_login_email_idx ON actors(email) WHERE email IS NOT NULL;

-- Private tracking code lookup; public endpoint must return only state and timestamps.
CREATE INDEX IF NOT EXISTS carrier_shipments_tracking_idx ON carrier_shipments(tracking_code);

-- Idempotency records expire after 24 hours; cleanup can be scheduled by the operator.
COMMENT ON TABLE idempotency_keys IS 'Per-actor API idempotency keys; prune expired rows periodically.';
