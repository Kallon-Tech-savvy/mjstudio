ALTER TABLE public.clients
  ADD COLUMN preferred_contact_channel TEXT NOT NULL DEFAULT 'none'
    CHECK (preferred_contact_channel IN ('none', 'whatsapp', 'email')),
  ADD COLUMN contact_consent_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (contact_consent_status IN ('unknown', 'opted_in', 'opted_out')),
  ADD COLUMN contact_consent_recorded_at TIMESTAMPTZ,
  ADD COLUMN contact_consent_source TEXT
    CHECK (contact_consent_source IS NULL OR char_length(contact_consent_source) <= 120);

ALTER TABLE public.clients
  ADD CONSTRAINT clients_contact_opt_in_has_channel
  CHECK (contact_consent_status <> 'opted_in' OR preferred_contact_channel <> 'none');

CREATE INDEX IF NOT EXISTS idx_clients_studio_contact_preference
  ON public.clients (studio_id, preferred_contact_channel, contact_consent_status);
