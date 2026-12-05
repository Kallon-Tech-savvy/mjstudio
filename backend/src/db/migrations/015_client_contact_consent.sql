-- Reconcile client contact-consent fields safely across fresh and partially
-- provisioned databases. Existing consent values are preserved. NULL preference
-- values are treated as unknown/no preference; invalid non-NULL values fail
-- constraint validation instead of being silently rewritten.

ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS preferred_contact_channel TEXT,
  ADD COLUMN IF NOT EXISTS contact_consent_status TEXT,
  ADD COLUMN IF NOT EXISTS contact_consent_recorded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS contact_consent_source TEXT;

UPDATE public.clients
SET preferred_contact_channel = 'none'
WHERE preferred_contact_channel IS NULL;

UPDATE public.clients
SET contact_consent_status = 'unknown'
WHERE contact_consent_status IS NULL;

ALTER TABLE public.clients
  ALTER COLUMN preferred_contact_channel SET DEFAULT 'none',
  ALTER COLUMN preferred_contact_channel SET NOT NULL,
  ALTER COLUMN contact_consent_status SET DEFAULT 'unknown',
  ALTER COLUMN contact_consent_status SET NOT NULL;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.clients'::regclass
      AND conname = 'clients_preferred_contact_channel_check'
  ) THEN
    ALTER TABLE public.clients
      ADD CONSTRAINT clients_preferred_contact_channel_check
      CHECK (preferred_contact_channel IN ('none', 'whatsapp', 'email'))
      NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.clients'::regclass
      AND conname = 'clients_contact_consent_status_check'
  ) THEN
    ALTER TABLE public.clients
      ADD CONSTRAINT clients_contact_consent_status_check
      CHECK (contact_consent_status IN ('unknown', 'opted_in', 'opted_out'))
      NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.clients'::regclass
      AND conname = 'clients_contact_consent_source_check'
  ) THEN
    ALTER TABLE public.clients
      ADD CONSTRAINT clients_contact_consent_source_check
      CHECK (
        contact_consent_source IS NULL
        OR char_length(contact_consent_source) <= 120
      )
      NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.clients'::regclass
      AND conname = 'clients_contact_opt_in_has_channel'
  ) THEN
    ALTER TABLE public.clients
      ADD CONSTRAINT clients_contact_opt_in_has_channel
      CHECK (
        contact_consent_status <> 'opted_in'
        OR preferred_contact_channel <> 'none'
      )
      NOT VALID;
  END IF;
END
$migration$;

ALTER TABLE public.clients
  VALIDATE CONSTRAINT clients_preferred_contact_channel_check,
  VALIDATE CONSTRAINT clients_contact_consent_status_check,
  VALIDATE CONSTRAINT clients_contact_consent_source_check,
  VALIDATE CONSTRAINT clients_contact_opt_in_has_channel;

CREATE INDEX IF NOT EXISTS idx_clients_studio_contact_preference
  ON public.clients (studio_id, preferred_contact_channel, contact_consent_status);
