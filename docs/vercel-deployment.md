# Vercel deployment

MJ Studio uses Vercel's Build Output API to package the Vite frontend and an
isolated Express function under one HTTPS origin. The root `vercel.json` builds
both applications; `scripts/package-vercel.mjs` writes routing, static assets,
an explicit `.mjs` API entry, migration assets and production-only dependencies
into `.vercel/output`. `/api` and its descendants reach the API before the SPA
fallback; existing static files are served before frontend deep links.

## Current stage

This configuration supports a protected preview for infrastructure verification.
It is not a complete production photo-service deployment: the existing production
storage and delivery adapters are still unavailable, and no hosted photo worker
has been configured. Do not promote it as a working client delivery service until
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
