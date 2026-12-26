-- Elmagd Platform R4 proposed PostgreSQL schema.
-- Migration blueprint only: not applied to a live database.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE TYPE actor_kind AS ENUM ('customer','captain','courier','carrier','merchant','admin');
CREATE TYPE record_state AS ENUM ('pending','approved','suspended','active','inactive');
CREATE TABLE actors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind actor_kind NOT NULL,
  display_name text NOT NULL,
  phone_e164 text,
  email citext,
  state record_state NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(kind, phone_e164), UNIQUE(kind, email)
);
CREATE TABLE actor_profiles (
  actor_id uuid PRIMARY KEY REFERENCES actors(id) ON DELETE CASCADE,
  profile jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE TABLE service_commission_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_code text NOT NULL CHECK (service_code IN ('mobility','carrier_delivery','marketplace')),
  rate_percent numeric(5,2) NOT NULL CHECK (rate_percent >= 0 AND rate_percent <= 100),
  currency char(3) NOT NULL DEFAULT 'EGP',
  effective_from timestamptz NOT NULL DEFAULT now(),
  effective_until timestamptz,
  created_by uuid REFERENCES actors(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_until IS NULL OR effective_until > effective_from)
);
CREATE TABLE mobility_trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES actors(id),
  captain_id uuid REFERENCES actors(id),
  pickup jsonb NOT NULL,
  destination jsonb NOT NULL,
  fare_amount numeric(12,2) CHECK (fare_amount >= 0),
  currency char(3) NOT NULL DEFAULT 'EGP',
  state text NOT NULL CHECK (state IN ('requested','offered','accepted','arriving','in_progress','completed','cancelled')) DEFAULT 'requested',
  accepted_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mobility_trips_dispatch_idx ON mobility_trips(state, created_at) WHERE state IN ('requested','offered');
CREATE TABLE carrier_shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  carrier_id uuid NOT NULL REFERENCES actors(id),
  courier_id uuid REFERENCES actors(id),
  tracking_code text NOT NULL UNIQUE,
  sender jsonb NOT NULL,
  recipient jsonb NOT NULL,
  pickup jsonb NOT NULL,
  destination jsonb NOT NULL,
  delivery_fee numeric(12,2) CHECK (delivery_fee >= 0),
  cod_amount numeric(12,2) CHECK (cod_amount >= 0),
  state text NOT NULL CHECK (state IN ('created','assigned','picked_up','in_transit','delivered','failed','returned')) DEFAULT 'created',
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE marketplace_stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id uuid NOT NULL REFERENCES actors(id),
  name text NOT NULL,
  category text NOT NULL,
  state record_state NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE marketplace_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES actors(id),
  store_id uuid NOT NULL REFERENCES marketplace_stores(id),
  courier_id uuid REFERENCES actors(id),
  items jsonb NOT NULL,
  subtotal numeric(12,2) NOT NULL CHECK (subtotal >= 0),
  delivery_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  total_amount numeric(12,2) NOT NULL CHECK (total_amount >= 0),
  state text NOT NULL CHECK (state IN ('placed','confirmed','preparing','ready','assigned','delivered','cancelled','returned')) DEFAULT 'placed',
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE commission_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_code text NOT NULL CHECK (service_code IN ('mobility','carrier_delivery','marketplace')),
  source_record_id uuid NOT NULL,
  gross_amount numeric(12,2) NOT NULL CHECK (gross_amount >= 0),
  commission_rate numeric(5,2) NOT NULL CHECK (commission_rate >= 0 AND commission_rate <= 100),
  commission_amount numeric(12,2) NOT NULL CHECK (commission_amount >= 0),
  provider_net_amount numeric(12,2) NOT NULL CHECK (provider_net_amount >= 0),
  currency char(3) NOT NULL DEFAULT 'EGP',
  settlement_state text NOT NULL CHECK (settlement_state IN ('unsettled','pending','settled','reversed')) DEFAULT 'unsettled',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(service_code, source_record_id)
);
CREATE TABLE service_events (
  id bigserial PRIMARY KEY,
  service_code text NOT NULL,
  record_id uuid NOT NULL,
  actor_id uuid REFERENCES actors(id),
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX service_events_record_idx ON service_events(service_code, record_id, created_at);
