-- R93: route-based mobility fare quotes and auditable pricing configuration.
ALTER TABLE mobility_trips
  ADD COLUMN IF NOT EXISTS distance_meters integer CHECK (distance_meters IS NULL OR distance_meters >= 0),
  ADD COLUMN IF NOT EXISTS duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds >= 0);

CREATE TABLE IF NOT EXISTS mobility_fare_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id=1),
  base_fare numeric(10,2) NOT NULL CHECK (base_fare >= 0),
  per_km numeric(10,2) NOT NULL CHECK (per_km >= 0),
  per_minute numeric(10,2) NOT NULL CHECK (per_minute >= 0),
  minimum_fare numeric(10,2) NOT NULL CHECK (minimum_fare >= 0),
  currency char(3) NOT NULL DEFAULT 'EGP' CHECK (currency='EGP'),
  updated_by uuid NOT NULL REFERENCES actors(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE mobility_fare_settings IS
  'Single active admin-managed fare formula. No default rates are inserted; service remains unavailable until configured.';
