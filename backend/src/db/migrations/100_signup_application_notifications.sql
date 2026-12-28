-- Durable delivery state for platform-operator alerts about studio applications.
CREATE TABLE IF NOT EXISTS signup_application_notifications (
  id UUID PRIMARY KEY,
  application_id UUID NOT NULL REFERENCES signup_applications(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_attempt_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  failure_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (application_id, recipient_email)
);
CREATE INDEX IF NOT EXISTS signup_application_notifications_retry_idx
  ON signup_application_notifications (application_id, status, updated_at);
ALTER TABLE signup_application_notifications ENABLE ROW LEVEL SECURITY;
