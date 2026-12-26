-- Studio approval: new studios are admitted by the platform operator.
-- Existing studios stay active; suspended studios cannot sign in.
ALTER TABLE studios
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active'
  CHECK (status IN ('active', 'suspended'));

CREATE TABLE IF NOT EXISTS signup_applications (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  studio_name TEXT NOT NULL,
  about TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied')),
  source TEXT NOT NULL DEFAULT 'application' CHECK (source IN ('application', 'invitation')),
  decided_by TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS signup_applications_email_key ON signup_applications (lower(email));
CREATE INDEX IF NOT EXISTS signup_applications_status_created_idx ON signup_applications (status, created_at);
ALTER TABLE signup_applications ENABLE ROW LEVEL SECURITY;
