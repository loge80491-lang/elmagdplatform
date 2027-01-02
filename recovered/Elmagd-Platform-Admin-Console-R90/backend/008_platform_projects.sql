-- R43: project/service request management foundation (non-technical workflow only).
CREATE TABLE IF NOT EXISTS platform_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES actors(id),
  service_group text NOT NULL CHECK (service_group IN ('engineering','construction','supply')),
  category text NOT NULL CHECK (category IN ('hvac','fire','elevators','structural','electrical','plumbing','general_construction','materials_supply')),
  title text NOT NULL CHECK (length(title) BETWEEN 3 AND 180),
  description text NOT NULL CHECK (length(description) BETWEEN 5 AND 10000),
  state text NOT NULL DEFAULT 'requested' CHECK (state IN ('requested','under_review','quoted','approved','in_progress','completed','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_projects_owner_history_idx ON platform_projects(owner_id,created_at DESC);
CREATE INDEX IF NOT EXISTS platform_projects_queue_idx ON platform_projects(service_group,state,created_at);
