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
