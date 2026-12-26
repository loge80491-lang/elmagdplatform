-- R32: privacy-scoped captain location snapshots for active mobility trips.
ALTER TABLE mobility_trips ADD COLUMN IF NOT EXISTS captain_lat numeric(10,7);
ALTER TABLE mobility_trips ADD COLUMN IF NOT EXISTS captain_lng numeric(10,7);
ALTER TABLE mobility_trips ADD COLUMN IF NOT EXISTS captain_location_at timestamptz;
ALTER TABLE mobility_trips ADD CONSTRAINT mobility_captain_location_pair CHECK ((captain_lat IS NULL AND captain_lng IS NULL) OR (captain_lat IS NOT NULL AND captain_lng IS NOT NULL));
CREATE INDEX IF NOT EXISTS mobility_trip_location_lookup_idx ON mobility_trips(id,customer_id,state) WHERE captain_lat IS NOT NULL;
