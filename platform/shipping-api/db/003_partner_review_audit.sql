CREATE TABLE shipping.partner_review_events (
  id bigserial PRIMARY KEY,
  operator_id uuid NOT NULL REFERENCES shipping.operators(id),
  reviewer_operator_id uuid NOT NULL REFERENCES shipping.operators(id),
  decision text NOT NULL CHECK (decision IN ('approved','suspended','deactivated')),
  note text NOT NULL DEFAULT '' CHECK (length(note)<=1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX partner_review_events_operator_idx
  ON shipping.partner_review_events(operator_id,created_at DESC);

CREATE TRIGGER partner_review_events_append_only_trg
BEFORE UPDATE OR DELETE ON shipping.partner_review_events
FOR EACH ROW EXECUTE FUNCTION shipping.prevent_event_mutation();
