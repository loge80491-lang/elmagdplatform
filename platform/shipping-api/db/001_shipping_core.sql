-- Shipping-only PostgreSQL foundation. Never apply to the shared platform database.
-- Deliberately excludes mobility, marketplace, merchant, engineering, and shared actor tables.
-- PostgreSQL 13+ provides gen_random_uuid() natively; no extension privilege is required.
CREATE SCHEMA IF NOT EXISTS shipping;

CREATE TABLE shipping.operators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NOT NULL CHECK (role IN ('carrier','courier','shipping_admin')),
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 2 AND 160),
  phone_e164 text,
  email text,
  password_hash text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','suspended','inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(role, phone_e164),
  UNIQUE(role, email)
);

CREATE TABLE shipping.operator_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES shipping.operators(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  device_label text NOT NULL DEFAULT '',
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX operator_sessions_active_idx ON shipping.operator_sessions(operator_id, expires_at) WHERE revoked_at IS NULL;

CREATE TABLE shipping.partner_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES shipping.operators(id) ON DELETE CASCADE,
  document_type text NOT NULL CHECK (document_type IN ('commercial_register','tax_card','representative_id','national_id','driving_license','vehicle_registration')),
  storage_key text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/png')),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 4194304),
  expires_on date,
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','accepted','rejected','expired')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX partner_documents_operator_idx ON shipping.partner_documents(operator_id, review_status);

CREATE TABLE shipping.shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tracking_code text NOT NULL UNIQUE,
  carrier_id uuid NOT NULL REFERENCES shipping.operators(id),
  courier_id uuid REFERENCES shipping.operators(id),
  customer_subject text NOT NULL,
  customer_issuer text NOT NULL,
  sender jsonb NOT NULL,
  recipient jsonb NOT NULL,
  pickup jsonb NOT NULL,
  destination jsonb NOT NULL,
  package_description text NOT NULL,
  delivery_fee numeric(12,2) CHECK (delivery_fee >= 0),
  cod_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (cod_amount >= 0),
  state text NOT NULL DEFAULT 'created' CHECK (state IN ('created','assigned','picked_up','in_transit','delivered','failed','returned','cancelled')),
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((customer_subject <> '') AND (customer_issuer <> ''))
);
CREATE INDEX shipments_carrier_state_idx ON shipping.shipments(carrier_id,state,created_at DESC);
CREATE INDEX shipments_courier_state_idx ON shipping.shipments(courier_id,state,created_at DESC) WHERE courier_id IS NOT NULL;

CREATE TABLE shipping.shipment_events (
  id bigserial PRIMARY KEY,
  shipment_id uuid NOT NULL REFERENCES shipping.shipments(id) ON DELETE CASCADE,
  actor_operator_id uuid REFERENCES shipping.operators(id),
  event_type text NOT NULL,
  from_state text,
  to_state text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shipment_events_history_idx ON shipping.shipment_events(shipment_id,created_at,id);

CREATE TABLE shipping.quote_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_subject text NOT NULL,
  customer_issuer text NOT NULL,
  sender jsonb NOT NULL,
  recipient jsonb NOT NULL,
  pickup jsonb NOT NULL,
  destination jsonb NOT NULL,
  package_description text NOT NULL CHECK (length(package_description) BETWEEN 3 AND 1000),
  cod_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (cod_amount >= 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','awarded','cancelled','expired')),
  winning_offer_id uuid,
  shipment_id uuid REFERENCES shipping.shipments(id),
  expires_at timestamptz NOT NULL DEFAULT (now()+interval '24 hours'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quote_requests_open_idx ON shipping.quote_requests(expires_at) WHERE status='open';

CREATE TABLE shipping.quote_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES shipping.quote_requests(id) ON DELETE CASCADE,
  carrier_id uuid NOT NULL REFERENCES shipping.operators(id),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  status text NOT NULL DEFAULT 'offered' CHECK (status IN ('offered','accepted','declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  UNIQUE(request_id,carrier_id)
);
ALTER TABLE shipping.quote_requests ADD CONSTRAINT quote_winning_offer_fk FOREIGN KEY(winning_offer_id) REFERENCES shipping.quote_offers(id);

CREATE TABLE shipping.dispatch_profiles (
  operator_id uuid PRIMARY KEY REFERENCES shipping.operators(id) ON DELETE CASCADE,
  available boolean NOT NULL DEFAULT false,
  service_zones text[] NOT NULL DEFAULT '{}',
  max_active_shipments integer NOT NULL DEFAULT 5 CHECK (max_active_shipments BETWEEN 1 AND 100),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shipping.delivery_locations (
  shipment_id uuid PRIMARY KEY REFERENCES shipping.shipments(id) ON DELETE CASCADE,
  courier_id uuid NOT NULL REFERENCES shipping.operators(id),
  latitude numeric(10,7),
  longitude numeric(10,7),
  location_at timestamptz,
  sharing_enabled boolean NOT NULL DEFAULT false,
  consented_at timestamptz,
  stopped_at timestamptz,
  CHECK ((latitude IS NULL AND longitude IS NULL) OR (latitude IS NOT NULL AND longitude IS NOT NULL))
);

CREATE TABLE shipping.disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL REFERENCES shipping.shipments(id),
  opened_by_operator_id uuid REFERENCES shipping.operators(id),
  customer_subject text,
  category text NOT NULL CHECK (category IN ('delay','damage','missing_item','payment','conduct','other')),
  subject text NOT NULL CHECK (length(subject) BETWEEN 5 AND 160),
  description text NOT NULL CHECK (length(description) BETWEEN 10 AND 4000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_review','resolved','rejected')),
  resolution_note text NOT NULL DEFAULT '',
  resolved_by uuid REFERENCES shipping.operators(id),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE shipping.dispute_events (
  id bigserial PRIMARY KEY,
  dispute_id uuid NOT NULL REFERENCES shipping.disputes(id),
  actor_operator_id uuid REFERENCES shipping.operators(id),
  event_type text NOT NULL,
  from_status text,
  to_status text,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shipping.idempotency_records (
  id bigserial PRIMARY KEY,
  scope text NOT NULL,
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  response_body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(scope,idempotency_key)
);
CREATE TABLE shipping.rate_limit_counters (
  scope text NOT NULL,
  subject_hash text NOT NULL,
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count >= 0),
  PRIMARY KEY(scope,subject_hash,window_started_at)
);

CREATE TABLE shipping.integration_inbox (
  event_id text PRIMARY KEY,
  issuer text NOT NULL,
  event_type text NOT NULL,
  issued_at timestamptz NOT NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE shipping.integration_outbox (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0)
);
