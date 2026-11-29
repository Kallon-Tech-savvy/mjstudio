# Vercel deployment

MJ Studio uses Vercel's Build Output API to package the Vite frontend and an
isolated Express function under one HTTPS origin. The root `vercel.json` builds
both applications; `scripts/package-vercel.mjs` writes routing, static assets,
an explicit `.mjs` API entry, migration assets and production-only dependencies
into `.vercel/output`. `/api` and its descendants reach the API before the SPA
fallback; existing static files are served before frontend deep links.

## Current stage

This configuration supports a protected preview for infrastructure verification.
The private Supabase storage adapter and authorized worker endpoint are
implemented, but a working production service still requires the existing
project credentials, private bucket, migrations and a verified worker schedule.
Automated invitation resend remains unavailable; use the documented manual
invitation workflow. Do not promote it as a working client delivery service until
these dependencies and the real studio/client journey have been verified.

## Project and environment

Use the `mjstudio` project in the `kallon-tech-savvys-projects` team. Keep Root
Directory at the repository root and Node.js at 22.x, matching CI. Both applications
install from their own lockfiles. Do not set the root to `mj_shoot-it`, because that
would omit the backend and root routing configuration.

Configure `DATABASE_URL` directly in Vercel's project environment settings. Use the
intended existing database's complete connection string and SSL configuration;
never commit it, paste it into chat, or copy a guessed pooler hostname. Enable the
appropriate Preview and Production targets, then redeploy to apply changes.
Use a separate preview database before testing writes against real client data.

The platform-assigned `VERCEL_URL` is automatically trusted as the current preview
origin. For custom production domains, set `APP_BASE_URL` to the canonical HTTPS
origin and include any additional supported frontend origins in `FRONTEND_ORIGINS`
(comma-separated exact origins). No request `Host` or forwarded header is used to
grant trusted-origin access. Leave `VITE_API_BASE_URL` unset to use same-origin
`/api`; Vite's local development proxy is not a production reverse proxy.

## API lifecycle

`backend/src/index.ts` defines the Express app for Vercel. The backend build
bundles application modules into `dist/vercel/index.mjs`. The packaging script
copies this into the isolated API function with explicit Node.js 22 configuration,
production-only dependencies and SQL assets. No source framework autodetection is
used for runtime packaging. The local development entry remains `backend/src/server.ts`. The hosted entry does not open a listener,
exit the process, use local file storage, apply migrations, or start polling loops.
It initializes the real database-backed services on the first request, shares that
initialization between concurrent requests, and reuses it in the warm instance.
Environment parsing is also deferred inside initialization, so malformed variables
do not crash module loading or expose their values. Startup failures return JSON 503 `DEPLOYMENT_NOT_READY`, `Cache-Control: no-store`
and a 15-second retry hint. Initialization is retried after a bounded cooldown;
logs report safe configuration categories without database URLs or credentials.

SQL migration files are copied beside the bundled entry and explicitly included
in the function bundle for the
read-only migration ledger check. Apply missing migrations deliberately to the
intended database using the existing migration command, then redeploy/retry. The
runtime never silently fixes or marks migration history.

## Before production promotion

1. Verify deployment routes: `/`, studio login, client gallery deep links and
   static assets load. `/api/health` and `/api/auth/me` return API JSON, never the
   SPA HTML. Unconfigured startup must be a truthful 503.
2. Verify the intended database, migration ledger and an existing studio account.
   Confirm sign-in/sign-out over HTTPS and secure cookies with the actual domain.
3. Wire private persistent photo storage, expiring upload/view/download
   capabilities, image validation and direct uploads. Do not store client photos
   on a Vercel function filesystem or make private galleries public Blob objects.
4. Wire a durable, retryable worker for processing/reconciliation/cleanup. Existing
   PostgreSQL jobs and lease rules should remain authoritative. Do not rely on
   the development process's timer surviving a function invocation.
5. Verify credential delivery or a documented manual invitation workflow, plus
   gallery access, upload, publication, optional proofing, prepare/release,
   first-upload/selected individual downloads, expiry/revocation and cleanup.
6. Stage and verify the production build before assigning the live domain.

## Artifact regression check

`npm run build:vercel` builds the deployable output. Run `npm run verify:vercel`
without DATABASE_URL to load the exact isolated function with production-only
dependencies, compare packaged SQL assets with source and check its safe JSON
setup response. CI runs this check independently of the source tests. Generated
output and local Vercel configuration remain ignored by Git.

## Readiness versus liveness

`GET /api/health` checks that the initialized API can answer. It does not certify
photo uploads, processing or downloads. Use `GET /api/readiness` to gate a full
photo-service release. The endpoint returns a safe JSON report with API state and
checks for database, migrations, private photo storage and image processing.
It returns 200 only if API initialization and every required check are ready;
otherwise it returns 503, `Cache-Control: no-store` and a retry hint.

A running API with unavailable photo providers remains `not_ready`. Missing
photo configuration is explicitly `unconfigured`; configured storage is checked
against its live bucket policy, and processing needs a fresh worker heartbeat. Database connectivity and migration
readiness are checked again on each probe after initialization, so a warm function
can detect an outage and later recover. During failed-startup cooldown, diagnostics
reuse safe initialization states instead of repeatedly reconnecting to the database.
Unexpected inspection errors fail closed with `READINESS_UNAVAILABLE` and no
exception text. Reports contain no connection strings, hostnames, credentials,
client information or migration SQL. These public probes do not modify data or
apply migrations, and they do not replace the authenticated studio/client pilot.

For a protected Vercel preview, inspect this endpoint using authenticated Vercel
tools or `vercel curl`; do not remove deployment protection to test readiness.
No database migration is needed for the readiness endpoint itself.

### Supabase private photos

Use the **existing** Supabase project and database. MJ Studio keeps its current
application authentication; this integration does not move users to Supabase Auth.
In Vercel → MJ Studio → Settings → Environment Variables, set these server-only
variables for each intended environment (never prefix them with `VITE_`):

| Variable | Source |
| --- | --- |
| `DATABASE_URL` | Existing project's PostgreSQL connection string |
| `SUPABASE_URL` | Existing project's HTTPS origin, without a path |
| `SUPABASE_SERVICE_ROLE_KEY` | Existing project's server-side service role key |
| `SUPABASE_STORAGE_BUCKET` | Private bucket name, e.g. `mjstudio-photos` |
| `CRON_SECRET` | Independently generated random secret, at least 32 characters |

Create the bucket in Supabase Storage with **Public disabled**, a **25 MB**
(26,214,400 byte) limit, and an explicit MIME allowlist. Recommended:
`image/jpeg`, `image/png`, `image/webp`, `image/avif`, `image/tiff`, `image/gif`.
WebP is required for generated previews. Do not add anonymous/authenticated
Storage policies granting direct read, write, update or delete access to this
bucket. Application authorization issues individual object capabilities; the
service role key bypasses RLS and must stay on the server. Bucket privacy does
not negate separately granted RLS access: review existing policies in Supabase.
MJ Studio uses its own server authentication, so Supabase's public Data API must
not provide a second unauthenticated route to the application tables. Disable
the Data API for this dedicated project, or exclude the application schema and
verify equivalent deny-by-default RLS for existing tables before production.
Do not disable APIs used by other applications without reviewing their needs.
The new worker heartbeat table enables RLS with no browser policies; the server
connection must use its owner or a suitably privileged server role. Checking the
bucket alone does not audit existing database grants or Storage RLS policies.
The application checks privacy, file limits and MIME limits before storage work;
it does not silently change existing bucket settings or policies.

Run `npm run migrate --prefix backend` against the intended database before
restarting/deploying. Migration `012_private_photo_runtime.sql` records upload
expiry and worker heartbeat; it does not create a Supabase bucket or alter
Supabase-managed schemas. Test on a backup/staging database first.

The browser uploads directly to Supabase, avoiding Vercel's request-body limit.
Original upload links cannot overwrite an existing original and have Supabase's
fixed **two-hour** lifetime (the response reports that real expiry). A delayed
cleanup job additionally sweeps a deleted photo after that window, allowing five
minutes for in-flight transfers. This is eventual cleanup, dependent on a running
worker; access to a deleted photo is denied immediately by the application.
Images are checked using their bytes, limited to 60 million pixels, and converted
to WebP previews/thumbnails. Downloads remain individual attachments with the
photo filename and short-lived links, including when no selection was submitted.
Existing download/selection permission switches remain authoritative. Already
issued download links retain their short expiry window.

### Schedule the photo worker

Invoke **GET `/api/internal/photo-jobs`** over HTTPS with
`Authorization: Bearer <CRON_SECRET>` at least once per minute. Neither a query
parameter nor a user session authorizes this endpoint. It attempts up to five
rounds across processing, reconciliation and cleanup queues, checking a soft
40-second budget before each claim. `attempted` counts attempts, not successes;
failures and backoff remain in `application_jobs`. A heartbeat indicates worker
availability, not that every individual photo succeeded. Scale to a dedicated
worker if this bounded batch cannot keep up with studio volume.

An existing Supabase Cron + pg_net installation can call this endpoint. Store
`mjstudio_app_url` and `mjstudio_cron_secret` using Supabase Vault's secure UI;
never put their values in committed SQL or query history. The following optional
schedule reads those secrets at execution time; apply it once in the intended
project after checking for an existing schedule with this name:

```sql
select cron.schedule('mjstudio-photo-jobs', '* * * * *', $$
  select net.http_get(
    url := (select decrypted_secret from vault.decrypted_secrets
            where name = 'mjstudio_app_url') || '/api/internal/photo-jobs',
    headers := jsonb_build_object('Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets
       where name = 'mjstudio_cron_secret')),
    timeout_milliseconds := 120000
  );
$$);
```

Use the stable deployment domain with no trailing slash for `mjstudio_app_url`.
Do not enable paid Vercel minute-level Cron merely to follow this example.
Supabase extensions/scheduling must be available in the existing project; verify
the request's HTTP result, not just that a cron job was registered. Protected
Vercel previews also require an automation protection bypass through a secure
header, independently of `CRON_SECRET`; do not make client galleries public to
work around deployment protection. Keep Vault access and pg_net response history
restricted to operators. Rotating the worker secret requires updating both ends.

After saving variables, redeploy. Then verify a successful worker invocation and
GET `/api/readiness`: processing is only ready with a worker heartbeat less than
three minutes old and a valid private bucket. A reachable database alone does not
make this deployment ready. Complete a real upload → processing → publish →
client view → permitted individual download before promoting production. Mocked
SDK contract tests and local PostgreSQL tests do not prove a live Supabase
project's credentials, policies, CORS or scheduler are configured.


## Missing Vite or TypeScript during deployment

`NODE_ENV=production` makes plain `npm ci` omit development dependencies. Vite,
TypeScript and esbuild are required to build the application, so the root
`install:all` command explicitly uses `--include=dev` for both packages. The final
isolated API function still installs only production dependencies with
`--omit=dev`; build tools are not required at runtime. CI exercises installation
with `NODE_ENV=production` to keep this distinction covered.

Logs saying “Running 2 builds across 2 install scopes” identify the retired
Services configuration. Commit `6531085` used that setup. Redeploying that old
deployment reuses its old source/configuration; choose the latest reviewed
`main` commit to build the current root Build Output API configuration instead.
Do not point Vercel at either subdirectory or move build tools into runtime
dependencies to compensate for an outdated deployment.

## Optional account creation and recovery

See [Account access](account-access.md) for Resend configuration and migration 014. Existing sign-in does not need Resend; verification/recovery requests fail clearly until email delivery is configured. Apply the database migration before deploying this release. Resend remains unconfigured until the operator connects it.
