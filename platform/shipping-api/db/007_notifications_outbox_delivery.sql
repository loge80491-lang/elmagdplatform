-- Shipping durable notification inbox and retryable outbox delivery.
ALTER TABLE shipping.integration_outbox
  ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS locked_until timestamptz,
  ADD COLUMN IF NOT EXISTS last_error text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS dead_letter_at timestamptz;

CREATE INDEX IF NOT EXISTS shipping_outbox_ready_idx
  ON shipping.integration_outbox(next_attempt_at,created_at)
  WHERE delivered_at IS NULL AND dead_letter_at IS NULL;

CREATE TABLE IF NOT EXISTS shipping.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES shipping.operators(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES shipping.integration_outbox(event_id) ON DELETE CASCADE,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  UNIQUE(operator_id,event_id)
);
CREATE INDEX IF NOT EXISTS shipping_notifications_inbox_idx
  ON shipping.notifications(operator_id,created_at DESC,id DESC);
