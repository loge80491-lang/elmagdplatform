ALTER TABLE shipping.integration_inbox ADD COLUMN IF NOT EXISTS payload_hash text;
-- Idempotent link between a WordPress store order and exactly one Shipping shipment.
CREATE TABLE shipping.store_order_links (
  issuer text NOT NULL,
  store_order_id text NOT NULL CHECK (length(store_order_id) BETWEEN 1 AND 128),
  store_order_number text,
  shipment_id uuid NOT NULL UNIQUE REFERENCES shipping.shipments(id),
  sync_status text NOT NULL DEFAULT 'linked' CHECK (sync_status IN ('pending','linked','failed','cancelled')),
  last_event_id text NOT NULL REFERENCES shipping.integration_inbox(event_id),
  payload_hash text NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  last_synced_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(issuer,store_order_id)
);
CREATE INDEX shipping_store_order_links_status_idx ON shipping.store_order_links(sync_status,updated_at DESC);
