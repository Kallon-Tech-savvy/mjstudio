-- Phase 2: private collaboration. A studio invitation adds a studio member only.
-- It never grants gallery access: gallery visibility still requires gallery_members.
CREATE TABLE studio_invitations (
  id UUID PRIMARY KEY,
  studio_id UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  email TEXT NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
  role TEXT NOT NULL CHECK (role IN ('admin', 'photographer', 'assistant')),
  token_hash TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  invited_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  accepted_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  revoked_at TIMESTAMPTZ,
  revoked_by UUID REFERENCES users(id) ON DELETE SET NULL,
  CHECK (expires_at > created_at),
  CHECK (accepted_at IS NULL OR revoked_at IS NULL)
);

-- One open invitation per studio and email; replaced only after revoke or expiry.
CREATE UNIQUE INDEX studio_invitations_one_open
  ON studio_invitations (studio_id, email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;
CREATE INDEX studio_invitations_studio ON studio_invitations (studio_id, created_at DESC);
ALTER TABLE studio_invitations ENABLE ROW LEVEL SECURITY;

-- Append-only history of who gained, lost or was offered studio access.
CREATE TABLE studio_access_events (
  id UUID PRIMARY KEY,
  studio_id UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'invitation_created', 'invitation_revoked', 'invitation_expired', 'invitation_accepted'
  )),
  invitation_id UUID,
  subject_email TEXT,
  subject_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  role TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX studio_access_events_studio ON studio_access_events (studio_id, created_at DESC, id);
ALTER TABLE studio_access_events ENABLE ROW LEVEL SECURITY;
