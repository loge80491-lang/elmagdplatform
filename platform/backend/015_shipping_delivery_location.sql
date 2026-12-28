-- R91: consent-based courier location snapshots with terminal-state clearing.
ALTER TABLE carrier_shipments
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES actors(id);
CREATE INDEX IF NOT EXISTS carrier_shipments_customer_idx ON carrier_shipments(customer_id,created_at DESC) WHERE customer_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS shipping_delivery_locations (
  shipment_id uuid PRIMARY KEY REFERENCES carrier_shipments(id) ON DELETE CASCADE,
  courier_id uuid NOT NULL REFERENCES actors(id),
  latitude numeric(10,7),
  longitude numeric(10,7),
  location_at timestamptz,
  sharing_enabled boolean NOT NULL DEFAULT false,
  consented_at timestamptz,
  stopped_at timestamptz,
  CHECK ((latitude IS NULL AND longitude IS NULL) OR (latitude IS NOT NULL AND longitude IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS shipping_delivery_location_courier_idx ON shipping_delivery_locations(courier_id,sharing_enabled,location_at DESC);
CREATE OR REPLACE FUNCTION clear_terminal_shipping_location()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.state IN ('delivered','failed','returned') THEN
    UPDATE shipping_delivery_locations
      SET latitude=NULL,longitude=NULL,location_at=NULL,sharing_enabled=false,stopped_at=now()
      WHERE shipment_id=NEW.id;
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS shipping_clear_terminal_location ON carrier_shipments;
CREATE TRIGGER shipping_clear_terminal_location
AFTER UPDATE OF state ON carrier_shipments
FOR EACH ROW EXECUTE FUNCTION clear_terminal_shipping_location();
