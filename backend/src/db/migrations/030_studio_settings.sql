-- Studio-wide identity and default gallery settings managed by studio owners and admins.
ALTER TABLE studios
  ADD COLUMN IF NOT EXISTS default_selection_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS default_downloads_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS default_link_expiry_days INTEGER
    CHECK (default_link_expiry_days IS NULL OR (default_link_expiry_days >= 1 AND default_link_expiry_days <= 365)),
  ADD COLUMN IF NOT EXISTS default_contact_country_code TEXT NOT NULL DEFAULT '+232'
    CHECK (default_contact_country_code ~ '^\+[1-9]\d{0,3}$');
