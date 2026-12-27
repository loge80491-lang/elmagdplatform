-- R119: serialize captain acceptance with administrative suspension.
-- Lock order shared with the admin state route: trip -> actor -> presence -> offer.
CREATE OR REPLACE FUNCTION accept_mobility_trip(p_trip_id uuid, p_captain_id uuid)
RETURNS mobility_trips LANGUAGE plpgsql AS $$
DECLARE
  v_trip mobility_trips;
  v_actor_state record_state;
BEGIN
  PERFORM 1 FROM mobility_trips
   WHERE id=p_trip_id AND captain_id IS NULL AND state='offered'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'trip_unavailable' USING ERRCODE='40001';
  END IF;

  SELECT state INTO v_actor_state
    FROM actors
   WHERE id=p_captain_id AND kind='captain'
   FOR UPDATE;
  IF NOT FOUND OR v_actor_state<>'approved' THEN
    RAISE EXCEPTION 'captain_not_approved' USING ERRCODE='42501';
  END IF;

  PERFORM 1 FROM mobility_captain_presence
   WHERE captain_id=p_captain_id
     AND is_online=true
     AND last_seen_at>now()-interval '90 seconds'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'captain_not_online' USING ERRCODE='40001';
  END IF;

  PERFORM 1 FROM mobility_trip_offers
   WHERE trip_id=p_trip_id AND captain_id=p_captain_id
     AND status='offered' AND expires_at>now()
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'captain_offer_not_active' USING ERRCODE='40001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM mobility_trips
     WHERE captain_id=p_captain_id
       AND id<>p_trip_id
       AND state IN ('accepted','arriving','in_progress')
  ) THEN
    RAISE EXCEPTION 'captain_already_assigned' USING ERRCODE='40001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM mobility_trip_offers
     WHERE captain_id=p_captain_id
       AND trip_id<>p_trip_id
       AND status='offered'
       AND expires_at>now()
  ) THEN
    RAISE EXCEPTION 'captain_has_other_offer' USING ERRCODE='40001';
  END IF;

  UPDATE mobility_trips
     SET captain_id=p_captain_id, state='accepted', accepted_at=now(), updated_at=now()
   WHERE id=p_trip_id AND captain_id IS NULL AND state='offered'
  RETURNING * INTO v_trip;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'trip_unavailable' USING ERRCODE='40001';
  END IF;

  UPDATE mobility_trip_offers SET status='accepted',responded_at=now()
   WHERE trip_id=p_trip_id AND captain_id=p_captain_id AND status='offered';
  INSERT INTO service_events(service_code,record_id,actor_id,event_type)
  VALUES('mobility',p_trip_id,p_captain_id,'trip.accepted');
  RETURN v_trip;
END; $$;
