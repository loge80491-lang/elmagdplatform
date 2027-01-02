-- R62: formal offers for customer project requests.
CREATE TABLE IF NOT EXISTS platform_project_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES platform_projects(id),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  currency char(3) NOT NULL DEFAULT 'EGP' CHECK (currency='EGP'),
  description text NOT NULL CHECK (length(description) BETWEEN 5 AND 5000),
  state text NOT NULL DEFAULT 'offered' CHECK (state IN ('offered','accepted','declined')),
  created_by uuid NOT NULL REFERENCES actors(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz
);
CREATE INDEX IF NOT EXISTS platform_project_quotes_history_idx ON platform_project_quotes(project_id,created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS platform_project_one_accepted_quote_idx ON platform_project_quotes(project_id) WHERE state='accepted';
