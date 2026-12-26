-- R95: cash collection confirmation and bilateral trip ratings.
ALTER TABLE mobility_trips
  ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'cash',
  ADD COLUMN IF NOT EXISTS payment_state text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS cash_received_at timestamptz,
  ADD COLUMN IF NOT EXISTS cash_received_by uuid REFERENCES actors(id);
ALTER TABLE mobility_trips
  DROP CONSTRAINT IF EXISTS mobility_payment_method_check;
ALTER TABLE mobility_trips
  ADD CONSTRAINT mobility_payment_method_check CHECK (payment_method='cash');
ALTER TABLE mobility_trips
  DROP CONSTRAINT IF EXISTS mobility_payment_state_check;
ALTER TABLE mobility_trips
  ADD CONSTRAINT mobility_payment_state_check CHECK (payment_state IN ('pending','paid'));
ALTER TABLE mobility_trips
  DROP CONSTRAINT IF EXISTS mobility_cash_receipt_bundle_check;
ALTER TABLE mobility_trips
  ADD CONSTRAINT mobility_cash_receipt_bundle_check CHECK (
    (payment_state='pending' AND cash_received_at IS NULL AND cash_received_by IS NULL)
    OR (payment_state='paid' AND cash_received_at IS NOT NULL AND cash_received_by IS NOT NULL)
  );

CREATE TABLE IF NOT EXISTS mobility_trip_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES mobility_trips(id) ON DELETE CASCADE,
  rater_id uuid NOT NULL REFERENCES actors(id),
  rated_actor_id uuid NOT NULL REFERENCES actors(id),
  score smallint NOT NULL CHECK (score BETWEEN 1 AND 5),
  comment text NOT NULL DEFAULT '' CHECK (char_length(comment)<=500),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (rater_id<>rated_actor_id),
  UNIQUE(trip_id,rater_id)
);
CREATE INDEX IF NOT EXISTS mobility_trip_ratings_target_idx
  ON mobility_trip_ratings(rated_actor_id,created_at DESC);

-- Mobility commission cannot be accrued until the captain confirms cash receipt.
CREATE OR REPLACE FUNCTION accrue_service_commission(p_service_code text, p_record_id uuid)
RETURNS commission_ledger LANGUAGE plpgsql AS $$
DECLARE
  v_gross numeric(12,2); v_currency char(3); v_rate numeric(5,2);
  v_result commission_ledger; v_done boolean := false;
BEGIN
  CASE p_service_code
    WHEN 'mobility' THEN
      SELECT fare_amount,currency,(state='completed' AND payment_state='paid')
        INTO v_gross,v_currency,v_done
        FROM mobility_trips WHERE id=p_record_id FOR UPDATE;
    WHEN 'carrier_delivery' THEN
      SELECT delivery_fee,'EGP'::char(3),(state='delivered')
        INTO v_gross,v_currency,v_done
        FROM carrier_shipments WHERE id=p_record_id FOR UPDATE;
    WHEN 'marketplace' THEN
      SELECT total_amount,'EGP'::char(3),(state='delivered')
        INTO v_gross,v_currency,v_done
        FROM marketplace_orders WHERE id=p_record_id FOR UPDATE;
    ELSE RAISE EXCEPTION 'unsupported_service_code';
  END CASE;
  IF NOT FOUND THEN RAISE EXCEPTION 'source_record_not_found'; END IF;
  IF NOT v_done OR v_gross IS NULL THEN RAISE EXCEPTION 'source_record_not_completed'; END IF;
  SELECT rate_percent INTO v_rate FROM service_commission_settings
   WHERE service_code=p_service_code AND effective_from<=now()
     AND (effective_until IS NULL OR effective_until>now())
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
