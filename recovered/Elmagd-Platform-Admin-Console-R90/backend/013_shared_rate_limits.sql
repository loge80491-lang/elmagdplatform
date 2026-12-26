-- Shared, atomic rate-limit windows for horizontally scaled API instances.
-- client_key is a SHA-256 digest; raw client IP addresses are not persisted.
CREATE TABLE IF NOT EXISTS api_rate_limits (
  scope text NOT NULL CHECK (length(scope) BETWEEN 1 AND 80),
  client_key char(64) NOT NULL CHECK (client_key ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (scope, client_key)
);
CREATE INDEX IF NOT EXISTS api_rate_limits_expires_at_idx ON api_rate_limits(expires_at);
