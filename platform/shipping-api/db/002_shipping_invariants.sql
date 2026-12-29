-- Enforce Shipping lifecycle invariants at the database boundary.
-- Applied only by platform/shipping-api/scripts/migrate.js to a Shipping-only database.

ALTER TABLE shipping.quote_offers
  ADD CONSTRAINT quote_offers_id_request_unique UNIQUE (id, request_id);
ALTER TABLE shipping.quote_requests
  DROP CONSTRAINT quote_winning_offer_fk,
  ADD CONSTRAINT quote_winning_offer_same_request_fk
    FOREIGN KEY (winning_offer_id, id)
    REFERENCES shipping.quote_offers(id, request_id)
    DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE shipping.delivery_locations
  ADD CONSTRAINT delivery_location_consent_state_ck CHECK (
    (sharing_enabled = true AND consented_at IS NOT NULL AND stopped_at IS NULL)
    OR
    (sharing_enabled = false AND latitude IS NULL AND longitude IS NULL AND location_at IS NULL)
  );

CREATE OR REPLACE FUNCTION shipping.enforce_operator_roles()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE carrier_role text;
DECLARE courier_role text;
BEGIN
  SELECT role INTO carrier_role FROM shipping.operators WHERE id=NEW.carrier_id;
  IF carrier_role IS DISTINCT FROM 'carrier' THEN
    RAISE EXCEPTION 'shipment carrier_id must reference a carrier operator' USING ERRCODE='23514';
  END IF;
  IF NEW.courier_id IS NOT NULL THEN
    SELECT role INTO courier_role FROM shipping.operators WHERE id=NEW.courier_id;
    IF courier_role IS DISTINCT FROM 'courier' THEN
      RAISE EXCEPTION 'shipment courier_id must reference a courier operator' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER shipments_operator_roles_trg
BEFORE INSERT OR UPDATE OF carrier_id,courier_id ON shipping.shipments
FOR EACH ROW EXECUTE FUNCTION shipping.enforce_operator_roles();

CREATE OR REPLACE FUNCTION shipping.enforce_shipment_state_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.state = OLD.state THEN RETURN NEW; END IF;
  IF NOT (
    (OLD.state='created' AND NEW.state IN ('assigned','cancelled'))
    OR (OLD.state='assigned' AND NEW.state IN ('picked_up','failed','cancelled'))
    OR (OLD.state='picked_up' AND NEW.state IN ('in_transit','failed','returned'))
    OR (OLD.state='in_transit' AND NEW.state IN ('delivered','failed','returned'))
    OR (OLD.state='failed' AND NEW.state='returned')
  ) THEN
    RAISE EXCEPTION 'invalid shipment state transition: % -> %', OLD.state, NEW.state
      USING ERRCODE='23514';
  END IF;
  IF NEW.state='delivered' THEN
    NEW.delivered_at := COALESCE(NEW.delivered_at, now());
  ELSIF OLD.state='delivered' THEN
    RAISE EXCEPTION 'delivered shipments are immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER shipments_state_transition_trg
BEFORE UPDATE OF state ON shipping.shipments
FOR EACH ROW EXECUTE FUNCTION shipping.enforce_shipment_state_transition();

CREATE OR REPLACE FUNCTION shipping.prevent_event_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'shipping event history is append-only' USING ERRCODE='55000';
END $$;

CREATE TRIGGER shipment_events_append_only_trg
BEFORE UPDATE OR DELETE ON shipping.shipment_events
FOR EACH ROW EXECUTE FUNCTION shipping.prevent_event_mutation();

CREATE TRIGGER dispute_events_append_only_trg
BEFORE UPDATE OR DELETE ON shipping.dispute_events
FOR EACH ROW EXECUTE FUNCTION shipping.prevent_event_mutation();

CREATE TRIGGER integration_inbox_append_only_trg
BEFORE UPDATE OR DELETE ON shipping.integration_inbox
FOR EACH ROW EXECUTE FUNCTION shipping.prevent_event_mutation();
