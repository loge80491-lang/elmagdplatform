-- R6: atomic assignment, immutable commission snapshots and idempotency.
-- Apply only after reviewing schema.sql on a PostgreSQL staging database.

CREATE TABLE IF NOT EXISTS idempotency_keys (
  actor_id uuid NOT NULL REFERENCES actors(id),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 200),
  request_hash text NOT NULL,
  response_body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  PRIMARY KEY(actor_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idempotency_expiry_idx ON idempotency_keys(expires_at);

-- A captain can win a trip only once. UPDATE's row lock makes competing accepts serialize.
CREATE OR REPLACE FUNCTION accept_mobility_trip(p_trip_id uuid, p_captain_id uuid)
RETURNS mobility_trips LANGUAGE plpgsql AS $$
DECLARE v_trip mobility_trips;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM actors WHERE id=p_captain_id AND kind='captain' AND state='approved') THEN
    RAISE EXCEPTION 'captain_not_approved' USING ERRCODE='42501';
  END IF;
  UPDATE mobility_trips
     SET captain_id=p_captain_id, state='accepted', accepted_at=now(), updated_at=now()
   WHERE id=p_trip_id AND captain_id IS NULL AND state IN ('requested','offered')
  RETURNING * INTO v_trip;
  IF NOT FOUND THEN RAISE EXCEPTION 'trip_unavailable' USING ERRCODE='40001'; END IF;
  INSERT INTO service_events(service_code,record_id,actor_id,event_type)
  VALUES('mobility',p_trip_id,p_captain_id,'trip.accepted');
  RETURN v_trip;
END; $$;

-- Company/merchant ownership is checked by the API layer; this function guarantees
-- that two couriers cannot be assigned to the same shipment/order concurrently.
CREATE OR REPLACE FUNCTION assign_shipment_courier(p_shipment_id uuid, p_courier_id uuid)
RETURNS carrier_shipments LANGUAGE plpgsql AS $$
DECLARE v_row carrier_shipments;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM actors WHERE id=p_courier_id AND kind='courier' AND state='approved') THEN
    RAISE EXCEPTION 'courier_not_approved' USING ERRCODE='42501';
  END IF;
  UPDATE carrier_shipments SET courier_id=p_courier_id,state='assigned',updated_at=now()
   WHERE id=p_shipment_id AND courier_id IS NULL AND state IN ('created','assigned')
  RETURNING * INTO v_row;
  IF NOT FOUND THEN RAISE EXCEPTION 'shipment_unavailable' USING ERRCODE='40001'; END IF;
  INSERT INTO service_events(service_code,record_id,actor_id,event_type)
  VALUES('carrier_delivery',p_shipment_id,p_courier_id,'shipment.courier_assigned');
  RETURN v_row;
END; $$;

CREATE OR REPLACE FUNCTION assign_order_courier(p_order_id uuid, p_courier_id uuid)
RETURNS marketplace_orders LANGUAGE plpgsql AS $$
DECLARE v_row marketplace_orders;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM actors WHERE id=p_courier_id AND kind='courier' AND state='approved') THEN
    RAISE EXCEPTION 'courier_not_approved' USING ERRCODE='42501';
  END IF;
  UPDATE marketplace_orders SET courier_id=p_courier_id,state='assigned',updated_at=now()
   WHERE id=p_order_id AND courier_id IS NULL AND state IN ('ready','confirmed')
  RETURNING * INTO v_row;
  IF NOT FOUND THEN RAISE EXCEPTION 'order_unavailable' USING ERRCODE='40001'; END IF;
  INSERT INTO service_events(service_code,record_id,actor_id,event_type)
  VALUES('marketplace',p_order_id,p_courier_id,'order.courier_assigned');
  RETURN v_row;
END; $$;

-- One financial snapshot per completed source record. No setting means no accrual.
CREATE OR REPLACE FUNCTION accrue_service_commission(p_service_code text, p_record_id uuid)
RETURNS commission_ledger LANGUAGE plpgsql AS $$
DECLARE
  v_gross numeric(12,2); v_currency char(3); v_rate numeric(5,2);
  v_result commission_ledger; v_done boolean := false;
BEGIN
  CASE p_service_code
    WHEN 'mobility' THEN
      SELECT fare_amount,currency,(state='completed') INTO v_gross,v_currency,v_done
        FROM mobility_trips WHERE id=p_record_id FOR UPDATE;
    WHEN 'carrier_delivery' THEN
      SELECT delivery_fee,'EGP'::char(3),(state='delivered') INTO v_gross,v_currency,v_done
        FROM carrier_shipments WHERE id=p_record_id FOR UPDATE;
    WHEN 'marketplace' THEN
      SELECT total_amount,'EGP'::char(3),(state='delivered') INTO v_gross,v_currency,v_done
        FROM marketplace_orders WHERE id=p_record_id FOR UPDATE;
    ELSE RAISE EXCEPTION 'unsupported_service_code';
  END CASE;
  IF NOT FOUND THEN RAISE EXCEPTION 'source_record_not_found'; END IF;
  IF NOT v_done OR v_gross IS NULL THEN RAISE EXCEPTION 'source_record_not_completed'; END IF;

  SELECT rate_percent INTO v_rate FROM service_commission_settings
   WHERE service_code=p_service_code AND effective_from <= now()
     AND (effective_until IS NULL OR effective_until > now())
   ORDER BY effective_from DESC LIMIT 1;
  IF v_rate IS NULL THEN RAISE EXCEPTION 'commission_rate_not_configured'; END IF;

  INSERT INTO commission_ledger(service_code,source_record_id,gross_amount,commission_rate,
    commission_amount,provider_net_amount,currency)
  VALUES(p_service_code,p_record_id,v_gross,v_rate,
    round(v_gross*v_rate/100,2),v_gross-round(v_gross*v_rate/100,2),v_currency)
  ON CONFLICT(service_code,source_record_id) DO NOTHING
  RETURNING * INTO v_result;
  IF NOT FOUND THEN
    SELECT * INTO v_result FROM commission_ledger
     WHERE service_code=p_service_code AND source_record_id=p_record_id;
  END IF;
  RETURN v_result;
END; $$;

-- Financial snapshots are append-only; corrections must be represented as reversals.
CREATE OR REPLACE FUNCTION reject_commission_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'commission_ledger_is_append_only';
END; $$;
DROP TRIGGER IF EXISTS commission_ledger_immutable ON commission_ledger;
CREATE TRIGGER commission_ledger_immutable
BEFORE UPDATE OR DELETE ON commission_ledger
FOR EACH ROW EXECUTE FUNCTION reject_commission_mutation();

-- Prevent overlapping effective periods for the same service (requires btree_gist).
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE service_commission_settings
  ADD CONSTRAINT commission_settings_no_overlap
  EXCLUDE USING gist (
    service_code WITH =,
    tstzrange(effective_from, effective_until, '[)') WITH &&
  );

COMMENT ON FUNCTION accept_mobility_trip(uuid,uuid) IS 'Atomic single-captain acceptance; API must also enforce customer/admin visibility.';
COMMENT ON FUNCTION accrue_service_commission(text,uuid) IS 'Creates one immutable snapshot; does not collect or settle money.';
