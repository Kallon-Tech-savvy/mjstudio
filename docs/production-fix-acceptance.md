# Production recovery and acceptance

These changes improve the public journey. They do not prove that an external
Supabase project, email inbox or scheduler is working. Do not release to clients
until the live acceptance below passes.

## Operator configuration

1. In the intended Supabase project, confirm the Project URL matches Vercel's
   Production `SUPABASE_URL`. Save a server secret/service-role key from that
   same project directly as `SUPABASE_SERVICE_ROLE_KEY`. Never use a browser key,
   put it in `VITE_*`, commit it, or send it to support.
2. Keep `SUPABASE_STORAGE_BUCKET=mjstudio-photos`. Run the complete
   `docs/sql/repair_private_photo_bucket.sql` if the private bucket needs repair.
   If configuration has changed, redeploy before testing.
3. On a trusted local checkout with backend environment configured, run
   `npm run check:storage --prefix backend`. It prints only safe readiness codes,
   never credentials, signed URLs or raw provider responses. A failed check must
   be resolved, not bypassed. Confirm the project is active in Supabase if its
   endpoint is unavailable; a local network failure alone does not prove it is paused.
4. Generate a random worker secret of at least 32 characters using a password
   manager. Save it directly in Vercel Production as `CRON_SECRET` and in Supabase
   Vault as `mjstudio_cron_secret`. Save the stable HTTPS app origin (without a
   trailing slash) in Vault as `mjstudio_app_url`. Do not put values in SQL history.
5. Enable Supabase Cron/pg_net/Vault if available in the intended project. Run
   the complete `docs/sql/configure_photo_worker_cron.sql`. The transaction
   replaces only the named MJ Studio schedule and is safe to run again. It
   refuses missing extensions or missing/invalid Vault entries.
6. Redeploy for Vercel environment changes. Check a successful worker HTTP result
   and `/api/readiness`; schedule registration is insufficient. The worker must
   run every minute, and its heartbeat must remain less than three minutes old.
   Do not expose the worker or galleries publicly to bypass Vercel protection.
7. The public support destination is admin@studio.alhajikallon.com. The operator
   must confirm this mailbox receives mail. No message was sent automatically.

## Live acceptance matrix

Use dedicated test owners in two separate private studios, two client galleries,
a controlled inbox and a small generated image. Never reuse customer sessions.
Record date, deployment commit, expected/actual result and safe request reference;
exclude cookies, PINs, private invitation URLs, account links and credentials.

| Scenario | Required result |
| --- | --- |
| Signup and recovery | Email reaches the controlled inbox; links expire, are one-use and do not claim other studios; reset ends prior sessions |
| Tenant isolation | Owner A cannot list, view, change or download studio B's data |
| Gallery isolation | Gallery A client cannot view/select/comment/download gallery B photos |
| Upload | Valid image uploads and processes; oversized/unsupported files fail clearly; retry does not duplicate photos |
| Publish | Unprocessed photos cannot be presented as ready; published invitation opens as signed-out client |
| First-upload download | Enabled download works without forcing selection or retouch; correct individual filename/content, no ZIP |
| Selection/retouch | Toggle selection off/on, save choices, send a retouch note and confirm it persists for the photographer after refresh |
| Permission boundaries | View-only and paused downloads denied server-side; revoked/expired grants denied; existing short-lived file links expire |
| Preparation/release | Preparation alone does not release; release updates client view; retries do not duplicate state |
| Download feedback | Pending, failure/retry and browser handoff are accurate; partial failure preserves remaining choices |
| Worker health | Successful invocations, current heartbeat, processing/reconciliation/cleanup; per-job failures are not hidden by a healthy heartbeat |
| Accessibility | Keyboard focus and errors; screen reader; real phone/Safari and Chrome; 200% zoom; contrast and target spacing |

## Rollout and monitoring

Merge only the reviewed head with passing CI. Recheck the stable production URL
for readiness and the synthetic journey after deployment. When monitoring,
inspect safe readiness categories, worker HTTP failures, stale heartbeat and
failed/retrying application jobs. Do not log secret values or provider payloads.
If the new UI regresses, revert its release commit; do not drop database tables,
make storage public or disable access checks. When retiring a worker schedule,
unschedule only `mjstudio-photo-jobs`; rotate both copies of its secret together.

## Worker authentication diagnosis

Worker 401 responses do not claim any jobs. Runtime logs include only the safe
`photo_worker.authorization_rejected` reason: `header_missing`,
`header_format_invalid`, `credential_mismatch` or `secret_unconfigured`.
Check schedule header construction for the first two; for a mismatch, check that
Vault and the active production deployment use the exact same value. Matching
lengths alone do not establish equality. No header values, secret lengths,
credential fingerprints or secret values are logged. Do not share full Cron
commands, which may contain credentials in a manually configured schedule.

When processing has a stale heartbeat, readiness also reports the safe
`workerAuthorization` Vault comparison. `vault_match` means the active API secret
matches exactly one entry in the API database's Vault; investigate the schedule's
header or whether it runs from another Supabase project if calls still return 401.
`vault_mismatch`, `vault_missing` and `vault_duplicated` identify configuration
problems in that database. `vault_unavailable` means this role cannot perform the
check or Vault is absent. The check compares hashes inside PostgreSQL and returns
only a category; neither Vault values nor fingerprints appear in responses or
application logs. It is diagnostic only and never changes worker authorization.
