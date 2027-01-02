-- R108: private captain document metadata. No document bytes or public URLs are stored here.
CREATE TABLE partner_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_actor_id uuid NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  document_type text NOT NULL CHECK (document_type IN ('identity_document','vehicle_document','driving_license')),
  object_key text NOT NULL UNIQUE CHECK (length(object_key) BETWEEN 20 AND 512),
  expected_content_type text NOT NULL CHECK (expected_content_type IN ('application/pdf','image/jpeg','image/png')),
  byte_size bigint NOT NULL CHECK (byte_size > 0 AND byte_size <= 10485760),
  checksum_sha256 char(64),
  state text NOT NULL DEFAULT 'upload_pending' CHECK (state IN ('upload_pending','submitted','verified','rejected')),
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewer_actor_id uuid REFERENCES actors(id),
  rejection_reason text CHECK (rejection_reason IS NULL OR length(rejection_reason) BETWEEN 3 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((state NOT IN ('verified','rejected') AND reviewed_at IS NULL AND reviewer_actor_id IS NULL) OR (state IN ('verified','rejected') AND reviewed_at IS NOT NULL AND reviewer_actor_id IS NOT NULL)),
  CHECK ((state <> 'rejected') OR (reviewed_at IS NOT NULL AND reviewer_actor_id IS NOT NULL AND rejection_reason IS NOT NULL)),
  CHECK ((state <> 'submitted') OR submitted_at IS NOT NULL)
);
CREATE INDEX partner_documents_applicant_state_idx ON partner_documents(applicant_actor_id,state,created_at DESC);
CREATE INDEX partner_documents_review_queue_idx ON partner_documents(state,created_at) WHERE state='submitted';
CREATE UNIQUE INDEX partner_documents_one_open_type_idx ON partner_documents(applicant_actor_id,document_type)
  WHERE state IN ('upload_pending','submitted','verified');
