-- R91: explicit online/offline presence for approved mobility captains.
CREATE TABLE IF NOT EXISTS mobility_captain_presence (
  captain_id uuid PRIMARY KEY REFERENCES actors(id) ON DELETE CASCADE,
  is_online boolean NOT NULL DEFAULT false,
  latitude numeric(10,7),
  longitude numeric(10,7),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mobility_presence_coordinate_pair CHECK (
    (latitude IS NULL AND longitude IS NULL) OR
    (latitude IS NOT NULL AND longitude IS NOT NULL)
  ),
  CONSTRAINT mobility_presence_latitude_range CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  CONSTRAINT mobility_presence_longitude_range CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180)
);
CREATE INDEX IF NOT EXISTS mobility_captain_presence_online_idx
  ON mobility_captain_presence(last_seen_at DESC)
  WHERE is_online = true;
COMMENT ON TABLE mobility_captain_presence IS
  'Private current online state and last known location for approved mobility captains.';
