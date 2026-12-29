ALTER TABLE shipping.quote_requests
  ADD CONSTRAINT quote_customer_access_token_hash_format
  CHECK (customer_access_token_hash IS NULL OR customer_access_token_hash ~ '^[0-9a-f]{64}$');

CREATE INDEX quote_requests_customer_open_idx
  ON shipping.quote_requests(status,expires_at,created_at DESC)
  WHERE status='open';
