-- R90: customer-requested shipping quotes with one atomic winner.
CREATE TABLE IF NOT EXISTS shipping_quote_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES actors(id),
  sender jsonb NOT NULL,
  recipient jsonb NOT NULL,
  pickup jsonb NOT NULL,
  destination jsonb NOT NULL,
  package_description text NOT NULL CHECK (length(package_description) BETWEEN 3 AND 1000),
  cod_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (cod_amount >= 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','awarded','cancelled','expired')),
  winning_offer_id uuid,
  shipment_id uuid REFERENCES carrier_shipments(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shipping_quote_requests_open_idx ON shipping_quote_requests(status,created_at) WHERE status='open';
CREATE TABLE IF NOT EXISTS shipping_quote_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES shipping_quote_requests(id) ON DELETE CASCADE,
  carrier_id uuid NOT NULL REFERENCES actors(id),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  status text NOT NULL DEFAULT 'offered' CHECK (status IN ('offered','accepted','declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  UNIQUE(request_id,carrier_id)
);
CREATE INDEX IF NOT EXISTS shipping_quote_offers_request_idx ON shipping_quote_offers(request_id,created_at);
ALTER TABLE shipping_quote_requests
  ADD CONSTRAINT shipping_quote_winning_offer_fk
  FOREIGN KEY (winning_offer_id) REFERENCES shipping_quote_offers(id);
