-- R95: quote requests expire automatically after 24 hours unless awarded or cancelled.
ALTER TABLE shipping_quote_requests
  ADD COLUMN IF NOT EXISTS expires_at timestamptz NOT NULL DEFAULT (now()+interval '24 hours');
CREATE INDEX IF NOT EXISTS shipping_quote_requests_expiry_idx
  ON shipping_quote_requests(expires_at)
  WHERE status='open';
