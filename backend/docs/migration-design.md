# Database Migration Design

**Audit date:** 2026-12-06  
**Source of truth:** `backend/src/db/migrations/*.sql` and the migration runner.

## 1. Migration execution model

- `src/db/migration-files.ts` discovers all `.sql` files in the migrations directory and sorts their filenames.
- `src/db/migrate.ts` applies each migration in a transaction.
- A transaction-scoped PostgreSQL advisory lock serialises migration execution.
- The runner creates `schema_migrations`, skips filenames already recorded and inserts the filename after successful SQL execution.
- `src/db/readiness.ts` checks the migration ledger against the currently packaged SQL files. The readiness check is read-only and does not apply migrations.

The repository contains 15 migration files:
`001`–`008` and `010`–`016`. Migration 009 is absent. The runner does not require consecutive numbering. Do not renumber applied migrations or add a placeholder migration solely to close the numbering gap.

## 2. Tables introduced by the migration set

The following table inventory is derived from CREATE TABLE statements in the current SQL migration files.

### Identity and studio
- `users`
- `studios`
- `studio_members`
- `photographer_sessions`
- `account_action_tokens`

### Client and gallery
- `clients`
- `galleries`
- `gallery_members`
- `gallery_access`
- `client_sessions`
- `gallery_creation_requests`

### Photographs and assets
- `photos`
- `photo_assets`

### Client interaction and delivery
- `photo_selections` (legacy selection representation)
- `gallery_selections`
- `gallery_selection_items`
- `recommendations` (photo recommendations within a gallery; not customer referral tracking)
- `gallery_feedback`
- `photo_feedback`
- `gallery_proofing_reviews`
- `gallery_deliveries`
- `gallery_delivery_items`
- `photo_downloads`

### Processing and operations
- `photo_processing_jobs` (legacy/earlier processing representation)
- `storage_cleanup_jobs` (legacy/earlier cleanup representation)
- `application_jobs` (current durable application job queue)
- `api_rate_limit_buckets`
- `photo_worker_heartbeats`

This is a 28-table inventory. It does not include PostgreSQL system objects or the `schema_migrations` ledger created by the runner.

## 3. Migration history by responsibility

| Migration | Responsibility |
|---|---|
| 001 | Core users, studios, clients, galleries, gallery members, photos, assets, access and initial client interactions |
| 002 | Photographer sessions, rate-limit buckets, download/job tables and cross-studio gallery/client invariant |
| 003 | Asset lifecycle states and durable application job queue |
| 004 | Photo asset dimensions |
| 005 | Gallery selections and selection-item migration |
| 006 | Gallery proofing reviews |
| 007 | Gallery deliveries and delivery items |
| 008 | Idempotent gallery creation requests |
| 010 | Case-insensitive email identity uniqueness |
| 011 | Gallery selection/download controls and feedback request type |
| 012 | Upload capability expiry and photo worker heartbeat |
| 013 | Bind gallery access to its gallery client and make access identity immutable |
| 014 | Verified account-action tokens and email verification timestamp |
| 015 | Client contact channel and contact-consent fields |
| 016 | Reconcile account-action token constraints for drifted databases |

## 4. Important relational invariants

The migration set enforces or introduces:
- Unique studio membership per user/studio.
- Unique gallery membership per user/gallery.
- Gallery client must belong to the same studio as the gallery.
- Gallery access is bound to the gallery's client using a composite foreign key.
- Gallery access identity cannot be reassigned to a different gallery/client.
- Gallery access secret hashes are unique.
- One active gallery access row per gallery is enforced by a partial unique index.
- Photo asset storage keys are unique and current asset type is constrained.
- Selection rows are unique per selection/photo.
- Gallery delivery is unique per gallery.
- User email identity is unique case-insensitively.
- Account-action token hashes and expiry are constrained.
- Client contact channel and consent status use enumerated constraints.

For exact details, inspect the SQL migration rather than relying on this summary. Some invariants are enforced in service transactions in addition to database constraints.

## 5. Known schema-history complexity

- The repository contains both legacy `photo_selections` and newer `gallery_selections` / `gallery_selection_items` structures.
- Earlier job tables coexist with `application_jobs`.
- Migration 013 deliberately binds access grants to a gallery's client and prevents identity reassignment.
- Migration 015 reconciles contact-consent columns across fresh and partially provisioned databases.
- Migration 016 adds missing account-action constraints without replacing existing rows or RLS settings.

These are reasons to inspect the live schema and migration ledger before any production DDL. Do not infer that every database has the exact state of a clean database built from scratch.

## 6. Schema representation drift

`src/db/schema.ts` contains a separate SQL array and marker list used by `tests/db-schema.test.ts`. The production migration runner uses files in `src/db/migrations/`, not this array.

This creates two representations that can diverge. The current schema test checks expected SQL markers but is not a full equivalence test between the SQL array and the migration sequence.

Recommendation: in a separate engineering task, either remove the duplicate schema representation if it is no longer needed, or generate/check it from the migrations. Do not treat it as the authoritative production schema.

## 7. Production migration safeguards

Before applying any new migration to production:

1. Confirm the exact database host/project and database role.
2. Read the production `schema_migrations` ledger.
3. Compare applied versions with the 15 packaged migration filenames.
4. Inspect actual columns, constraints, indexes, triggers, functions and RLS state for affected tables.
5. Check row counts and existing data conditions for any new constraint.
6. Test the migration against a production-like copy and a clean PostgreSQL database.
7. Make a verified backup and document the restore point.
8. Apply one reviewed migration at a time through the established runner.
9. Verify post-migration constraints and application workflows.
10. Do not manually rerun SQL fragments from an already-recorded migration unless performing a separately reviewed repair.

The latest inspected CI run successfully applied migrations twice to a PostgreSQL service and ran database tests. This verifies the CI migration path at that commit, not the state of the production database.

## Conclusion

The migration system is ordered, ledger-based and protected by a transaction advisory lock. The immediate risk is not missing migration 009; it is schema-history drift between environments and duplicate schema representations. Inspect production state before designing ecosystem tables.
