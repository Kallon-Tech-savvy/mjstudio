-- Operator setup: first save mjstudio_app_url (stable HTTPS origin, no trailing
-- slash) and mjstudio_cron_secret (same >=32-character CRON_SECRET as Vercel)
-- using Supabase Vault's secure UI. Never paste secret values into this SQL.
-- Requires existing Supabase Cron/pg_net/Vault. Does not install extensions.
BEGIN;
DO $mj_worker$
DECLARE
  existing_id bigint;
  app_url text;
  worker_secret text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
    OR NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net')
    OR to_regclass('vault.decrypted_secrets') IS NULL THEN
    RAISE EXCEPTION 'Enable Supabase Cron, pg_net and Vault before configuring the photo worker.';
  END IF;
  IF (SELECT count(*) FROM vault.decrypted_secrets WHERE name = 'mjstudio_app_url') <> 1
    OR (SELECT count(*) FROM vault.decrypted_secrets WHERE name = 'mjstudio_cron_secret') <> 1 THEN
    RAISE EXCEPTION 'Save one mjstudio_app_url and one mjstudio_cron_secret in Vault first.';
  END IF;
  SELECT decrypted_secret INTO app_url FROM vault.decrypted_secrets WHERE name = 'mjstudio_app_url';
  SELECT decrypted_secret INTO worker_secret FROM vault.decrypted_secrets WHERE name = 'mjstudio_cron_secret';
  IF app_url IS NULL OR app_url !~ '^https://[a-zA-Z0-9][a-zA-Z0-9.-]*[a-zA-Z0-9]$'
    OR worker_secret IS NULL OR length(worker_secret) < 32 THEN
    RAISE EXCEPTION 'Vault needs a stable HTTPS origin without a trailing slash and a worker secret of at least 32 characters.';
  END IF;
  -- Only replace the named MJ Studio schedule. Transaction rollback preserves
  -- the existing schedule if registration fails. No secret is embedded in it.
  FOR existing_id IN SELECT jobid FROM cron.job WHERE jobname = 'mjstudio-photo-jobs' LOOP
    PERFORM cron.unschedule(existing_id);
  END LOOP;
  PERFORM cron.schedule('mjstudio-photo-jobs', '* * * * *', $mj_command$
    SELECT net.http_get(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'mjstudio_app_url') || '/api/internal/photo-jobs',
      headers := jsonb_build_object('Authorization', 'Bearer ' ||
        (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'mjstudio_cron_secret')),
      timeout_milliseconds := 120000
    );
  $mj_command$);
END;
$mj_worker$;
COMMIT;
-- Safe metadata only. Registration is not proof of successful HTTP execution.
SELECT jobname, schedule, active FROM cron.job WHERE jobname = 'mjstudio-photo-jobs';
