# MJ Studio Architecture Audit

**Audit type:** Read-only source and CI inspection  
**Branch baseline:** `main` at `884e9e953be64d5058577aea389a8fa9ccc57e9a`  
**Audit date:** 2026-12-06  
**Scope:** Repository implementation, migrations, tests and latest visible GitHub Actions run. No production database, deployed environment, Supabase project or user data was accessed.

## Executive assessment

MJ Studio is not an empty backend scaffold. It is an established private-gallery and photo-proofing application with real photographer and client authentication services, PostgreSQL-backed domain services, authorization policies, a Supabase Storage adapter, image processing, durable background jobs, account email workflows and a substantial test suite.

The existing architecture should be extended. Rebuilding authentication, gallery access, photo storage or the service layer would create unnecessary risk.

The current product domain is primarily **studio → client → gallery → photo/delivery**, not yet a general project-centred ecosystem. There is no verified first-class `projects` entity in the migration set inspected.

## 1. Actual application stack

### Frontend: `mj_shoot-it/`

- React 19 and TypeScript.
- Vite 7 build and development tooling.
- React Router 7.
- Tailwind CSS 4 via Vite plugin.
- Radix UI components and Lucide icons.
- Biome lint/format.
- Vitest is used in backend; frontend browser workflows use Playwright.

The frontend package scripts use `vite`, not Next.js. Older documentation referring to a Next.js frontend is inaccurate.

### Backend: `backend/`

- Node.js 22 in CI.
- TypeScript 5.
- Express 4.
- PostgreSQL via `pg`.
- Zod validation.
- Pino and Pino HTTP logging.
- Helmet, CORS and cookie-parser.
- Supabase Storage JS adapter.
- Sharp image processing.
- Resend-backed account email adapter.
- Vitest and Supertest.

### Deployment shape

- The repository contains a Vercel build-artifact workflow and serverless app initialization support.
- The backend also has a Node server entry point in `backend/src/server.ts`.
- Runtime configuration requires `DATABASE_URL`.
- Database readiness is checked at startup; the application does not silently apply migrations during readiness checks.
- Production storage is configured through Supabase environment settings. Local filesystem storage is selected for development when Supabase storage is not configured.
- The latest visible CI run inspected was run 47584645788 on 2026-12-05; all five jobs completed successfully. This is CI evidence, not proof that the live deployment or production provider configuration is healthy.

## 2. Current backend structure

The source is organised around:

- `src/routes/`: HTTP routes for auth, clients, galleries, photos, recommendations, studio and health.
- `src/services/`: application/domain operations such as account, gallery, client access, photo, selection, feedback, proofing, delivery, catalog, rate-limit and job services.
- `src/application/policies/`: gallery, client-gallery, photo and studio policy functions.
- `src/auth/`: trusted photographer/client context types and basic authorization helpers.
- `src/middleware/`: authentication, origin validation, error handling and request IDs.
- `src/infrastructure/`: Supabase/local photo storage, serverless startup, deployment readiness, email and worker runtime.
- `src/db/`: PostgreSQL client, ordered SQL migration discovery, migration runner and readiness checks.
- `src/logging/`: structured logs, privacy sanitisation and audit helpers.

This is a service-oriented modular backend. Formal repository interfaces and a fully separate domain package are not established consistently. Do not introduce extra layers merely for architectural fashion; add abstractions where they reduce coupling or make security invariants testable.

## 3. Existing product capabilities verified in source

- Photographer account creation and email verification workflows.
- Password reset and account-action token handling.
- Photographer sessions persisted as hashed tokens.
- Studio membership and gallery-level membership roles.
- Client gallery access using a secret token and six-digit PIN.
- Client sessions persisted as hashed tokens.
- Gallery publication, expiry, archive and access revocation.
- Photo upload capabilities, object verification and asset metadata.
- Original, preview and thumbnail asset lifecycle.
- Background processing, cleanup and reconciliation jobs with leases.
- Client selections, feedback and recommendations.
- Proofing review and delivery workflows.
- Client contact channel and contact-consent fields.

These are source-level findings. Production behaviour still depends on deployed code, configuration, database state and external providers.

## 4. Database and migrations

The runtime migration runner discovers sorted SQL files in `src/db/migrations/`, records filenames in `schema_migrations`, and uses a transaction-scoped advisory lock while applying each migration.

The repository contains **15 SQL migration files**:

- 001–008
- 010–016

Migration 009 is absent. This is not itself a migration defect: discovery is based on files present, and readiness compares the applied ledger with that same discovered set. Do not add a dummy 009 or renumber deployed migrations.

The migration set establishes studio/client/gallery/photo records, sessions, access grants, asset metadata, job queues, selection/proofing/delivery records, idempotent gallery creation, account-action tokens, private photo runtime readiness and client contact-consent fields.

Important: `src/db/schema.ts` contains a separate SQL marker/schema representation used by `tests/db-schema.test.ts`; the production migration runner reads SQL files from `src/db/migrations/`. Treat the migration files as the migration authority. The duplicate schema representation can drift and should be clarified or replaced by generated/automated consistency checks in a separate task.

## 5. Storage and processing

The production Supabase adapter:

- Uses server-side credentials.
- Requires a private bucket.
- Checks bucket size and MIME configuration.
- Restricts storage keys to expected studio-scoped paths.
- Verifies object content using Sharp.
- Creates previews and thumbnails.
- Issues signed viewing and download capabilities with a maximum configured lifetime of 600 seconds.

The adapter's upload capability path currently returns an expiry of two hours, while the photo service requests 600 seconds. The code comments that the provider fixes this lifetime. Verify this against the actual Supabase API and provider behaviour before changing it.

The job system has durable database records, deduplication, claim leases, retry handling and worker heartbeats. Live recovery and cleanup behaviour still needs production-like provider testing.

## 6. Authentication and authorization summary

Photographer authentication uses a secure, HTTP-only `__Host-mj_session` cookie, database-backed sessions, hashed session tokens and password verification. Client gallery access uses a separate secret/PIN verification flow and gallery-scoped client cookies.

Authorization is not just a frontend concern. Services resolve database membership and apply explicit gallery/photo/client policies. See `authorization-audit.md` for the flow and identified gaps.

## 7. CI and test evidence

The inspected CI workflow contains:
- Repository hygiene and root package audit.
- Backend tests, dependency audit and build.
- Frontend lint, typecheck, production build and Playwright workflows.
- PostgreSQL migration smoke test, including applying migrations twice and running database tests.
- Vercel artifact build and verification.

Latest inspected run: https://github.com/Kallon-Tech-savvy/mjstudio/actions/runs/47584645788

All five jobs and their listed steps reported success. This audit did not independently rerun tests or access the live deployment.

## 8. Material documentation discrepancies

The previous version of this document incorrectly described:
- The frontend as Next.js; the package is React/Vite.
- Photographer authentication as a development placeholder; a database-backed production service exists.
- Storage as absent; local and Supabase adapters exist.
- The backend as having only health/auth/studio routes; client, gallery, photo and recommendation routes exist.
- The schema as not yet implemented; 15 migrations establish a substantial domain.

The `DEV_AUTH_CONTEXT` and context-builder defaults in `auth/context.ts` are test/helper fixtures. The production middleware resolves sessions through application services. Do not confuse the presence of test fixtures with production authentication behaviour.

## 9. Architecture risks and decisions

1. **Studio context selection:** photographer session resolution currently chooses the first studio membership with `ORDER BY sm.created_at LIMIT 1`. If a user belongs to multiple studios, the active studio is implicit. Add explicit studio selection before building a multi-studio ecosystem.
2. **Project domain:** the current schema associates galleries directly with clients. A first-class project model is not verified. Decide whether a project is a real domain need before adding it.
3. **Guest identity:** current gallery access is a gallery/client credential model, not a set of named, independently permissioned guest invitations.
4. **Schema source duplication:** `schema.ts` and ordered migration files can diverge.
5. **Upload capability expiry:** service-requested TTL and adapter-reported expiry differ.
6. **Live provider verification:** storage, email, cron worker, reverse-proxy and production deployment settings require live checks not available in this source audit.
7. **Repository visibility:** GitHub reports this repository as public at audit time. Confirm that this is intentional and review repository history for accidentally committed credentials. Public source visibility is not a substitute for protecting runtime secrets.

## 10. Recommended sequence

1. Resolve explicit active-studio context semantics.
2. Verify production readiness, storage configuration and capability expiry.
3. Define the project/client/gallery relationship from real photographer workflows.
4. Design named collaborator and guest invitations separately from the existing client gallery credential.
5. Add the smallest additive schema/API slice with adversarial authorization tests.
6. Only then introduce referral attribution and other growth capabilities.

## Final assessment

Keep the current modular backend, authentication, gallery access, storage and job infrastructure. The next safe work is not a rewrite. It is to resolve the studio-context ambiguity, verify live security assumptions and model the missing relationship concepts without weakening the current private-gallery boundary.
