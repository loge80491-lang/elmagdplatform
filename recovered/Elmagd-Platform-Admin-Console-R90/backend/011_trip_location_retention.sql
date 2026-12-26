-- R61: remove precise captain coordinates when a trip becomes terminal.
CREATE OR REPLACE FUNCTION clear_terminal_trip_location()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.state IN ('completed','cancelled') THEN
    NEW.captain_lat := NULL;
    NEW.captain_lng := NULL;
    NEW.captain_location_at := NULL;
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS mobility_clear_terminal_location ON mobility_trips;
CREATE TRIGGER mobility_clear_terminal_location
BEFORE UPDATE OF state ON mobility_trips
FOR EACH ROW EXECUTE FUNCTION clear_terminal_trip_location();
