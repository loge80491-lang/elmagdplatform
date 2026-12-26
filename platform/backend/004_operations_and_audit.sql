-- R9: operational state-machine indexes and event audit hardening.
-- Apply after 003_api_foundation.sql.
ALTER TABLE marketplace_orders DROP CONSTRAINT IF EXISTS marketplace_orders_state_check;
ALTER TABLE marketplace_orders ADD CONSTRAINT marketplace_orders_state_check
  CHECK (state IN ('placed','confirmed','preparing','ready','assigned','picked_up','in_transit','delivered','cancelled','returned'));

CREATE INDEX IF NOT EXISTS service_events_actor_idx ON service_events(actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS carrier_shipments_courier_state_idx ON carrier_shipments(courier_id, state, updated_at DESC);
CREATE INDEX IF NOT EXISTS marketplace_orders_courier_state_idx ON marketplace_orders(courier_id, state, updated_at DESC);
CREATE INDEX IF NOT EXISTS marketplace_orders_customer_idx ON marketplace_orders(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS marketplace_stores_merchant_idx ON marketplace_stores(merchant_id, state);

-- Events are an audit trail: application roles should receive INSERT/SELECT only.
COMMENT ON TABLE service_events IS 'Append-only operational audit events. Restrict UPDATE/DELETE privileges for application DB role.';
COMMENT ON COLUMN service_events.payload IS 'Do not store passwords, tokens, full payment data, or unnecessary personal data.';

-- Keep updated_at reliable even for administrative SQL changes.
CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;
DROP TRIGGER IF EXISTS actors_touch_updated_at ON actors;
CREATE TRIGGER actors_touch_updated_at BEFORE UPDATE ON actors FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS trips_touch_updated_at ON mobility_trips;
CREATE TRIGGER trips_touch_updated_at BEFORE UPDATE ON mobility_trips FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS shipments_touch_updated_at ON carrier_shipments;
CREATE TRIGGER shipments_touch_updated_at BEFORE UPDATE ON carrier_shipments FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS orders_touch_updated_at ON marketplace_orders;
CREATE TRIGGER orders_touch_updated_at BEFORE UPDATE ON marketplace_orders FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
