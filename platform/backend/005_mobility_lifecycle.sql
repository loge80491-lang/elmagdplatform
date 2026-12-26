-- R11: indexes supporting customer/captain trip history and dispatch status.
CREATE INDEX IF NOT EXISTS mobility_trips_customer_history_idx ON mobility_trips(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS mobility_trips_captain_history_idx ON mobility_trips(captain_id, created_at DESC) WHERE captain_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS mobility_trips_state_updated_idx ON mobility_trips(state, updated_at DESC);
COMMENT ON TABLE mobility_trips IS 'Mobility workflow. State transitions are enforced by API conditional updates; fare and commission remain unset until pricing is approved.';
