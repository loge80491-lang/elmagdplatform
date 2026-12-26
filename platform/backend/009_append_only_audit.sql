-- R51: enforce append-only semantics for operational and financial audit tables.
CREATE OR REPLACE FUNCTION reject_append_only_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '%_is_append_only', TG_TABLE_NAME;
END; $$;
DROP TRIGGER IF EXISTS service_events_append_only_row ON service_events;
CREATE TRIGGER service_events_append_only_row
BEFORE UPDATE OR DELETE ON service_events
FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();
DROP TRIGGER IF EXISTS service_events_append_only_truncate ON service_events;
CREATE TRIGGER service_events_append_only_truncate
BEFORE TRUNCATE ON service_events
FOR EACH STATEMENT EXECUTE FUNCTION reject_append_only_mutation();
DROP TRIGGER IF EXISTS commission_ledger_append_only_truncate ON commission_ledger;
CREATE TRIGGER commission_ledger_append_only_truncate
BEFORE TRUNCATE ON commission_ledger
FOR EACH STATEMENT EXECUTE FUNCTION reject_append_only_mutation();
