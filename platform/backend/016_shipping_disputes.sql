-- R92: shipping disputes with append-only resolution history.
CREATE TABLE IF NOT EXISTS shipping_disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL REFERENCES carrier_shipments(id),
  opened_by uuid NOT NULL REFERENCES actors(id),
  category text NOT NULL CHECK (category IN ('delay','damage','missing_item','payment','conduct','other')),
  subject text NOT NULL CHECK (length(subject) BETWEEN 5 AND 160),
  description text NOT NULL CHECK (length(description) BETWEEN 10 AND 4000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_review','resolved','rejected')),
  resolution_note text NOT NULL DEFAULT '',
  resolved_by uuid REFERENCES actors(id),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shipping_disputes_status_idx ON shipping_disputes(status,created_at DESC);
CREATE INDEX IF NOT EXISTS shipping_disputes_shipment_idx ON shipping_disputes(shipment_id,created_at DESC);
CREATE TABLE IF NOT EXISTS shipping_dispute_events (
  id bigserial PRIMARY KEY,
  dispute_id uuid NOT NULL REFERENCES shipping_disputes(id),
  actor_id uuid REFERENCES actors(id),
  event_type text NOT NULL CHECK (event_type IN ('opened','status_changed','note_added')),
  from_status text,
  to_status text,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shipping_dispute_events_dispute_idx ON shipping_dispute_events(dispute_id,created_at);
CREATE OR REPLACE FUNCTION reject_shipping_dispute_event_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'shipping_dispute_events_are_append_only'; END; $$;
DROP TRIGGER IF EXISTS shipping_dispute_events_immutable ON shipping_dispute_events;
CREATE TRIGGER shipping_dispute_events_immutable
BEFORE UPDATE OR DELETE ON shipping_dispute_events
FOR EACH ROW EXECUTE FUNCTION reject_shipping_dispute_event_mutation();
