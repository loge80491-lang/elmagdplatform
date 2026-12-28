-- Customer-owned quote requests use a one-time returned access token; only its HMAC digest is stored.
ALTER TABLE shipping.quote_requests
  ADD COLUMN customer_access_token_hash text;

CREATE UNIQUE INDEX quote_requests_customer_access_token_uq
  ON shipping.quote_requests(customer_access_token_hash)
  WHERE customer_access_token_hash IS NOT NULL;

CREATE INDEX quote_offers_request_status_idx
  ON shipping.quote_offers(request_id,status,amount);
