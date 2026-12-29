-- R94: private partner document verification. Binary files are stored outside the public web root.
ALTER TABLE actors ADD COLUMN IF NOT EXISTS application_upload_token_hash text;
ALTER TABLE actors ADD COLUMN IF NOT EXISTS application_upload_token_expires_at timestamptz;
ALTER TABLE actors ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'not_required'
  CHECK (verification_status IN ('not_required','required','submitted','verified','rejected'));
ALTER TABLE actors ADD COLUMN IF NOT EXISTS verification_note text NOT NULL DEFAULT '';
ALTER TABLE actors ADD COLUMN IF NOT EXISTS verification_updated_at timestamptz;
UPDATE actors SET verification_status='required'
WHERE kind IN ('carrier','courier') AND state='pending' AND verification_status='not_required';

CREATE TABLE IF NOT EXISTS partner_verification_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES actors(id),
  document_type text NOT NULL CHECK (document_type IN ('national_id','representative_id','driving_license','vehicle_registration','commercial_register','tax_card')),
  storage_key text NOT NULL UNIQUE,
  original_name text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/png')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 8 AND 4194304),
  sha256 text NOT NULL CHECK (length(sha256)=64),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
  review_note text NOT NULL DEFAULT '',
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES actors(id),
  reviewed_at timestamptz
);
CREATE INDEX IF NOT EXISTS partner_verification_documents_actor_idx
  ON partner_verification_documents(actor_id,document_type,uploaded_at DESC);
CREATE INDEX IF NOT EXISTS partner_verification_documents_review_idx
  ON partner_verification_documents(status,uploaded_at);

CREATE TABLE IF NOT EXISTS partner_verification_events (
  id bigserial PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES actors(id),
  document_id uuid REFERENCES partner_verification_documents(id),
  event_type text NOT NULL CHECK (event_type IN ('document_uploaded','document_accepted','document_rejected','partner_verified')),
  actor_admin_id uuid REFERENCES actors(id),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS partner_verification_events_actor_idx
  ON partner_verification_events(actor_id,created_at DESC);
CREATE OR REPLACE FUNCTION reject_partner_verification_event_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'partner_verification_events_are_append_only'; END; $$;
DROP TRIGGER IF EXISTS partner_verification_events_immutable ON partner_verification_events;
CREATE TRIGGER partner_verification_events_immutable
BEFORE UPDATE OR DELETE ON partner_verification_events
FOR EACH ROW EXECUTE FUNCTION reject_partner_verification_event_mutation();
