-- R12: server-priced marketplace catalog and stock reservation foundation.
ALTER TABLE marketplace_stores ADD COLUMN IF NOT EXISTS delivery_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0);
CREATE TABLE IF NOT EXISTS marketplace_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES marketplace_stores(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 2 AND 180),
  category text NOT NULL,
  price numeric(12,2) NOT NULL CHECK (price > 0),
  stock integer NOT NULL DEFAULT 0 CHECK (stock >= 0),
  state record_state NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketplace_products_store_state_idx ON marketplace_products(store_id,state,name);
CREATE INDEX IF NOT EXISTS marketplace_products_stock_idx ON marketplace_products(store_id,stock) WHERE state='active';
