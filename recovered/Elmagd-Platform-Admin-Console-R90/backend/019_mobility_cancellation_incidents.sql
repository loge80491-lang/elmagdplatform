-- R96: auditable trip cancellation and emergency incident reporting.
ALTER TABLE mobility_trips
  ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES actors(id),
  ADD COLUMN IF NOT EXISTS cancellation_reason text,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE mobility_trips
  DROP CONSTRAINT IF EXISTS mobility_cancellation_bundle_check;
ALTER TABLE mobility_trips
  ADD CONSTRAINT mobility_cancellation_bundle_check CHECK (
    (cancelled_by IS NULL AND cancellation_reason IS NULL AND cancelled_at IS NULL)
    OR (cancelled_by IS NOT NULL AND cancellation_reason IS NOT NULL AND char_length(cancellation_reason) BETWEEN 3 AND 500 AND cancelled_at IS NOT NULL)
  );

CREATE TABLE IF NOT EXISTS mobility_trip_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES mobility_trips(id),
  reporter_id uuid NOT NULL REFERENCES actors(id),
  category text NOT NULL CHECK (category IN ('emergency','safety','vehicle','other')),
  description text NOT NULL CHECK (char_length(description) BETWEEN 3 AND 2000),
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open','acknowledged','resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  resolved_by uuid REFERENCES actors(id),
  resolved_at timestamptz,
  CHECK ((state='resolved' AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL) OR (state<>'resolved' AND resolved_by IS NULL AND resolved_at IS NULL))
);
CREATE INDEX IF NOT EXISTS mobility_trip_incidents_open_idx
  ON mobility_trip_incidents(state,created_at DESC) WHERE state<>'resolved';
CREATE INDEX IF NOT EXISTS mobility_trip_incidents_trip_idx
  ON mobility_trip_incidents(trip_id,created_at DESC);
