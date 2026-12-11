-- Private record of which photographs a client has agreed the studio may show
-- in its portfolio. Nothing here is public: it is permission, not publication.
-- Default is no consent; a client approves per photograph and can withdraw, and
-- the studio can record a withdrawal (e.g. asked by phone) but never an approval.
CREATE TABLE photo_portfolio_consents (
  id UUID PRIMARY KEY,
  gallery_id UUID NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
  photo_id UUID NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('approved', 'withdrawn')),
  decided_by TEXT NOT NULL CHECK (decided_by IN ('client', 'studio')),
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (gallery_id, photo_id)
);

CREATE TABLE portfolio_consent_events (
  id UUID PRIMARY KEY,
  gallery_id UUID NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
  photo_id UUID NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('approved', 'withdrawn')),
  decided_by TEXT NOT NULL CHECK (decided_by IN ('client', 'studio')),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_portfolio_consent_events_gallery ON portfolio_consent_events (gallery_id, created_at DESC);
