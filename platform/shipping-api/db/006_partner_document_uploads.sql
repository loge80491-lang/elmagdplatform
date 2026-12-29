-- One-time partner document upload grants and append-only document review history.
CREATE TABLE shipping.partner_upload_tokens (
  operator_id uuid PRIMARY KEY REFERENCES shipping.operators(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX partner_upload_tokens_expiry_idx
  ON shipping.partner_upload_tokens(expires_at) WHERE revoked_at IS NULL;

CREATE TABLE shipping.partner_document_review_events (
  id bigserial PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES shipping.partner_documents(id),
  operator_id uuid NOT NULL REFERENCES shipping.operators(id),
  reviewer_operator_id uuid NOT NULL REFERENCES shipping.operators(id),
  decision text NOT NULL CHECK (decision IN ('accepted','rejected')),
  note text NOT NULL CHECK (length(note) BETWEEN 5 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX partner_document_review_events_document_idx
  ON shipping.partner_document_review_events(document_id,created_at DESC);

CREATE TRIGGER partner_document_review_events_append_only_trg
BEFORE UPDATE OR DELETE ON shipping.partner_document_review_events
FOR EACH ROW EXECUTE FUNCTION shipping.prevent_event_mutation();
