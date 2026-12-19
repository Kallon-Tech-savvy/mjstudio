-- MJ Studio: account signup/recovery migration for an existing application database.
-- Run this COMPLETE file in Supabase SQL Editor. Never run it against auth.users.
-- It requires migrations 001 through 013 (there is no 009), changes no existing
-- passwords or memberships, records 014 atomically, and can safely be rerun.
BEGIN;
SET LOCAL search_path TO public;
SELECT pg_advisory_xact_lock(741029);
DO $mj_signup_014$
DECLARE missing_versions TEXT[];
BEGIN
  IF to_regclass('public.users') IS NULL OR to_regclass('public.schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'Application tables or migration history are missing. Apply the complete repository migrations first; Supabase auth.users is a separate table.';
  END IF;
  SELECT array_agg(required.version ORDER BY required.version) INTO missing_versions
    FROM (VALUES ('001_init_core_schema.sql'),
                 ('002_application_service_invariants.sql'),
                 ('003_asset_pipeline_and_jobs.sql'),
                 ('004_photo_asset_dimensions.sql'),
                 ('005_gallery_selection_domain.sql'),
                 ('006_gallery_proofing_reviews.sql'),
                 ('007_gallery_deliveries.sql'),
                 ('008_gallery_creation_requests.sql'),
                 ('010_user_email_identity.sql'),
                 ('011_gallery_interaction_controls.sql'),
                 ('012_private_photo_runtime.sql'),
                 ('013_gallery_client_access_scope.sql')) AS required(version)
   WHERE NOT EXISTS (SELECT 1 FROM public.schema_migrations applied WHERE applied.version = required.version);
  IF missing_versions IS NOT NULL THEN
    RAISE EXCEPTION 'Apply prerequisite application migrations before signup: %', array_to_string(missing_versions, ', ');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.schema_migrations WHERE version = '014_verified_account_actions.sql') THEN
    IF to_regclass('public.account_action_tokens') IS NOT NULL OR EXISTS (
      SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='email_verified_at'
    ) THEN
      RAISE EXCEPTION 'Signup objects already exist without migration 014 history. Inspect their schema before repair; this script will not overwrite data or mark an unverified migration.';
    END IF;
    -- Existing identities remain intact. New owners verify email before provisioning.
    ALTER TABLE public.users ADD COLUMN email_verified_at timestamptz;
    CREATE TABLE public.account_action_tokens (
      id UUID PRIMARY KEY,
      email TEXT NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
      purpose TEXT NOT NULL CHECK (purpose IN ('signup','password_reset')),
      user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
      created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      expires_at timestamptz NOT NULL,
      consumed_at timestamptz,
      CHECK (expires_at > created_at),
      CHECK (consumed_at IS NULL OR consumed_at >= created_at),
      CHECK (purpose <> 'signup' OR user_id IS NULL)
    );
    CREATE INDEX account_actions_email ON public.account_action_tokens(email,purpose);
    CREATE INDEX account_actions_expiry ON public.account_action_tokens(expires_at);
    ALTER TABLE public.account_action_tokens ENABLE ROW LEVEL SECURITY;

    INSERT INTO public.schema_migrations(version) VALUES ('014_verified_account_actions.sql');
  END IF;
  IF to_regclass('public.account_action_tokens') IS NULL OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='email_verified_at'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid=to_regclass('public.account_action_tokens') AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Migration history and signup schema disagree. Inspect the database before release.';
  END IF;
END;
$mj_signup_014$;
COMMIT;
SELECT version, applied_at FROM public.schema_migrations WHERE version = '014_verified_account_actions.sql';
