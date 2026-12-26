-- R92: nearest-online-captain dispatch with expiring single-captain offers.
CREATE TABLE IF NOT EXISTS mobility_trip_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES mobility_trips(id) ON DELETE CASCADE,
  captain_id uuid NOT NULL REFERENCES actors(id),
  distance_meters integer NOT NULL CHECK (distance_meters >= 0),
  status text NOT NULL CHECK (status IN ('offered','accepted','declined','expired')),
  offered_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  responded_at timestamptz,
  UNIQUE(trip_id,captain_id),
  CHECK (expires_at > offered_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS mobility_one_live_offer_per_trip
  ON mobility_trip_offers(trip_id) WHERE status='offered';
CREATE INDEX IF NOT EXISTS mobility_offers_captain_pending_idx
  ON mobility_trip_offers(captain_id,expires_at) WHERE status='offered';

CREATE OR REPLACE FUNCTION dispatch_mobility_trip(p_trip_id uuid)
RETURNS mobility_trip_offers LANGUAGE plpgsql AS $$
DECLARE
  v_trip mobility_trips;
  v_offer mobility_trip_offers;
  v_lat double precision;
  v_lng double precision;
  v_candidate uuid;
  v_distance integer;
BEGIN
  SELECT * INTO v_trip FROM mobility_trips
   WHERE id=p_trip_id AND captain_id IS NULL AND state IN ('requested','offered')
   FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  UPDATE mobility_trip_offers SET status='expired',responded_at=now()
   WHERE trip_id=p_trip_id AND status='offered' AND expires_at<=now();

  SELECT * INTO v_offer FROM mobility_trip_offers
   WHERE trip_id=p_trip_id AND status='offered' AND expires_at>now()
   LIMIT 1;
  IF FOUND THEN RETURN v_offer; END IF;

  BEGIN
    v_lat := (v_trip.pickup->>'latitude')::double precision;
    v_lng := (v_trip.pickup->>'longitude')::double precision;
  EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
    RETURN NULL;
  END;
  IF v_lat IS NULL OR v_lng IS NULL OR v_lat NOT BETWEEN -90 AND 90 OR v_lng NOT BETWEEN -180 AND 180 THEN
    RETURN NULL;
  END IF;

  SELECT p.captain_id,
    round(6371000 * 2 * asin(sqrt(
      power(sin(radians((p.latitude::double precision-v_lat)/2)),2) +
      cos(radians(v_lat))*cos(radians(p.latitude::double precision))*
      power(sin(radians((p.longitude::double precision-v_lng)/2)),2)
    )))::integer
  INTO v_candidate,v_distance
  FROM mobility_captain_presence p
  JOIN actors a ON a.id=p.captain_id AND a.kind='captain' AND a.state='approved'
  WHERE p.is_online=true AND p.last_seen_at>now()-interval '90 seconds'
    AND p.latitude IS NOT NULL AND p.longitude IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM mobility_trip_offers old
      WHERE old.trip_id=p_trip_id AND old.captain_id=p.captain_id)
    AND NOT EXISTS (SELECT 1 FROM mobility_trips active
      WHERE active.captain_id=p.captain_id AND active.state IN ('accepted','arriving','in_progress'))
    AND NOT EXISTS (SELECT 1 FROM mobility_trip_offers pending
      WHERE pending.captain_id=p.captain_id AND pending.status='offered' AND pending.expires_at>now())
  ORDER BY
    power(sin(radians((p.latitude::double precision-v_lat)/2)),2) +
    cos(radians(v_lat))*cos(radians(p.latitude::double precision))*
    power(sin(radians((p.longitude::double precision-v_lng)/2)),2),
    p.last_seen_at DESC
  LIMIT 1
  FOR UPDATE OF p SKIP LOCKED;

  IF v_candidate IS NULL THEN
    UPDATE mobility_trips SET state='requested',updated_at=now()
     WHERE id=p_trip_id AND state='offered';
    RETURN NULL;
  END IF;

  INSERT INTO mobility_trip_offers(trip_id,captain_id,distance_meters,status,expires_at)
  VALUES(p_trip_id,v_candidate,v_distance,'offered',now()+interval '30 seconds')
  RETURNING * INTO v_offer;
  UPDATE mobility_trips SET state='offered',updated_at=now() WHERE id=p_trip_id;
  INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload)
  VALUES('mobility',p_trip_id,v_candidate,'trip.offer_sent',
    jsonb_build_object('captain_id',v_candidate,'distance_meters',v_distance,'expires_at',v_offer.expires_at));
  RETURN v_offer;
END; $$;

CREATE OR REPLACE FUNCTION dispatch_expired_mobility_offers()
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE v_trip uuid; v_count integer := 0;
BEGIN
  FOR v_trip IN
    SELECT DISTINCT trip_id FROM mobility_trip_offers
    WHERE status='offered' AND expires_at<=now()
    ORDER BY trip_id
  LOOP
    PERFORM dispatch_mobility_trip(v_trip);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END; $$;

CREATE OR REPLACE FUNCTION accept_mobility_trip(p_trip_id uuid, p_captain_id uuid)
RETURNS mobility_trips LANGUAGE plpgsql AS $$
DECLARE v_trip mobility_trips;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM actors WHERE id=p_captain_id AND kind='captain' AND state='approved') THEN
    RAISE EXCEPTION 'captain_not_approved' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM mobility_trip_offers
      WHERE trip_id=p_trip_id AND captain_id=p_captain_id
        AND status='offered' AND expires_at>now() FOR UPDATE) THEN
    RAISE EXCEPTION 'captain_offer_not_active' USING ERRCODE='40001';
  END IF;
  UPDATE mobility_trips
     SET captain_id=p_captain_id, state='accepted', accepted_at=now(), updated_at=now()
   WHERE id=p_trip_id AND captain_id IS NULL AND state='offered'
  RETURNING * INTO v_trip;
  IF NOT FOUND THEN RAISE EXCEPTION 'trip_unavailable' USING ERRCODE='40001'; END IF;
  UPDATE mobility_trip_offers SET status='accepted',responded_at=now()
   WHERE trip_id=p_trip_id AND captain_id=p_captain_id AND status='offered';
  INSERT INTO service_events(service_code,record_id,actor_id,event_type)
  VALUES('mobility',p_trip_id,p_captain_id,'trip.accepted');
  RETURN v_trip;
END; $$;
