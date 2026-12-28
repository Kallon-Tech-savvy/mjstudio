# Production rollout plan: migrations 020–033 and the current app

Status: plan only. Nothing here has been run against production. Do not start without a fresh backup and your explicit go-ahead.
Never paste connection strings, keys or client data into chat, issues or this file.

## What ships
- Database: migrations 020–033 (gallery sharing, access history, consent, referral links, studio settings, email change, inquiry indexes, row-level security on every public table).
- App: everything merged to `main` through PR #116 (PR #117, inquiry emails, only if merged first).
- New optional settings: `RESEND_API_KEY`, `ACCOUNT_EMAIL_FROM`, `APP_BASE_URL` (email alerts, invitations and email change need them; without them those features report "unavailable" and nothing else breaks).

## Go / no-go (all must be true)
1. A database backup taken after the last data change, and its file opens and lists tables.
2. A second copy of the photo originals exists outside Supabase (Storage is not in database backups).
3. `docs/sql/production_audit_readonly.sql` has been run in the Supabase SQL editor:
   - query 1 (tables without RLS) is understood: migration 033 fixes it;
   - query 7 (galleries with more than one owner) returns **zero rows**. Migration 021 needs this; fix the data first if not;
   - query 6 (ledger) shows which migrations are pending.
4. `DATABASE_URL` uses the owner (`postgres`) role through the pooler. Migration 033 enables RLS without policies; a role that does not bypass RLS would see empty tables. The readiness check refuses to continue otherwise.
5. The same steps have succeeded on a staging Supabase project (copy of production schema).
6. CI is green on the merge commit (all six checks).

## Steps
1. Announce a short quiet window (clients opening links during migration is safe, but avoid uploads).
2. In your shell only, set `DATABASE_URL` to production. From `backend/`:
   - `npm ci && npm run build`
   - `npm run migrate:built` (applies pending migrations in order)
   - `npm run migrate:built` again: the second run must apply nothing
   - `npm run db:check:built`: must pass, including the RLS role check
3. Re-run audit queries 1, 2, 3 and 6: query 1 returns zero rows; query 6 shows every migration file.
4. Deploy through Vercel (promote only after step 2 succeeded).
5. Smoke test on the live domain:
   - `/api/health` is ready;
   - studio sign-in and sign-out;
   - create a draft gallery with a new client (pick a country code in the phone box);
   - create a client link, open it with its PIN; confirm the selection works;
   - upload one photograph; confirm a download only works when the gallery allows it;
   - open Inquiries; submit a test inquiry through a referral link; confirm the email alert if mail is configured;
   - Studio settings: the "turn off all client links" panel is visible to the owner only. Do not press it during the smoke test.
6. Watch Vercel function logs and Supabase logs for 30 minutes.

## Rollback
- Code fault: promote the previous Vercel deployment. Migrations are additive and stay.
- If the previous build reports 503 because it does not know the newer migrations, fix forward rather than editing the ledger.
- Data loss only: restore from the backup, never for a code fault.
- Migration 033 only: if the app cannot read data, the cause is the connection role. Switch `DATABASE_URL` to the owner role; do not disable RLS.

## After
- Re-run `production_audit_readonly.sql`; keep the output (counts only, no content) with the date.
- Record the date, the commit and the migration ledger in the runbook's contacts section.

## Studio approval (migration 038)

New studios are admitted by the platform operator. Before deploying:

1. Run migration `038_signup_approval.sql` (additive: `studios.status` defaults to `active`, new table `signup_applications`).
2. Set `PLATFORM_ADMIN_EMAILS` (comma-separated valid email addresses) to one or more platform operator accounts that already exist. Empty or malformed values are rejected.
3. Set `RESEND_API_KEY`, `ACCOUNT_EMAIL_FROM` and `APP_BASE_URL`. In production, `SIGNUP_MODE=approval` now fails configuration validation if recipients or any of these email settings are missing, rather than silently accepting applications with no operator notification path.
4. `SIGNUP_MODE` defaults to `approval`. Set `open` only to turn approval off.

The operator reviews applications at `/photographer/admin/applications` (also linked from the application alert email). Approving emails a 7-day signup link. Suspending a studio removes it from its members' sessions at their next request; clients holding a gallery link to a suspended studio are **not** blocked by this change.

## Sharper thumbnails (no migration)

New uploads now get 960px / q80 thumbnails (was 480px / q78). Existing photos keep their old thumbnail until regenerated.
After deploying, on your own machine with production env set:

1. `npm run backfill:thumbnails` (dry run, prints how many photos qualify)
2. `npm run backfill:thumbnails -- --apply --limit=200` (queues regeneration through the normal worker; repeat until it reports 0)

The old thumbnail stays current until the new one is verified. Storage grows by roughly 3x for thumbnails.
