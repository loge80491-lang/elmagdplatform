-- R93: auditable manual carrier settlements; no payment processing is performed.
CREATE TABLE IF NOT EXISTS shipping_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  commission_ledger_id uuid NOT NULL UNIQUE REFERENCES commission_ledger(id),
  shipment_id uuid NOT NULL REFERENCES carrier_shipments(id),
  carrier_id uuid NOT NULL REFERENCES actors(id),
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency char(3) NOT NULL DEFAULT 'EGP',
  status text NOT NULL DEFAULT 'prepared' CHECK (status IN ('prepared','paid','voided')),
  payment_reference text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  created_by uuid NOT NULL REFERENCES actors(id),
  paid_by uuid REFERENCES actors(id),
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status='paid' AND length(payment_reference) BETWEEN 4 AND 120 AND paid_by IS NOT NULL AND paid_at IS NOT NULL) OR status<>'paid')
);
CREATE INDEX IF NOT EXISTS shipping_settlements_carrier_idx ON shipping_settlements(carrier_id,status,created_at DESC);
CREATE TABLE IF NOT EXISTS shipping_settlement_events (
  id bigserial PRIMARY KEY,
  settlement_id uuid NOT NULL REFERENCES shipping_settlements(id),
  actor_id uuid NOT NULL REFERENCES actors(id),
  event_type text NOT NULL CHECK (event_type IN ('prepared','marked_paid','voided')),
  from_status text,
  to_status text NOT NULL,
  payment_reference text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shipping_settlement_events_idx ON shipping_settlement_events(settlement_id,created_at);
CREATE OR REPLACE FUNCTION reject_shipping_settlement_event_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'shipping_settlement_events_are_append_only'; END; $$;
DROP TRIGGER IF EXISTS shipping_settlement_events_immutable ON shipping_settlement_events;
CREATE TRIGGER shipping_settlement_events_immutable
BEFORE UPDATE OR DELETE ON shipping_settlement_events
FOR EACH ROW EXECUTE FUNCTION reject_shipping_settlement_event_mutation();
