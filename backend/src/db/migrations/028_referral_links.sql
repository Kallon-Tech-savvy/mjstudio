-- Referral links: a public, revocable link per referral source. Anyone with the
-- link can send an inquiry (name, contact, message) and nothing else; it opens no
-- gallery and reveals nothing about the studio's clients. The code is an
-- identifier meant to be shared publicly (e.g. in an Instagram bio), not a secret.
CREATE TABLE referral_links (
  id UUID PRIMARY KEY,
  studio_id UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  code TEXT NOT NULL UNIQUE CHECK (char_length(code) BETWEEN 10 AND 32),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  source TEXT NOT NULL CHECK (source IN (
    'client_referral', 'partner_referral', 'whatsapp', 'instagram',
    'facebook', 'walk_in', 'website', 'other')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);
CREATE INDEX idx_referral_links_studio ON referral_links (studio_id, created_at DESC);

CREATE TABLE inquiries (
  id UUID PRIMARY KEY,
  studio_id UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  referral_link_id UUID NOT NULL REFERENCES referral_links(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  message TEXT CHECK (message IS NULL OR char_length(message) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_inquiries_studio ON inquiries (studio_id, created_at DESC);
CREATE INDEX idx_inquiries_link ON inquiries (referral_link_id);
