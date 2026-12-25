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

## Performance and overload settings
- `DB_POOL_MAX` (optional): connections per server instance. Default is 4 on Vercel and 20 elsewhere. Serverless starts many instances, so keep it small and use Supabase's pooled connection string (transaction pooler, port 6543).
- `DB_STATEMENT_TIMEOUT_MS` (optional): cancel runaway queries. It is sent as a connection startup parameter; if your pooler rejects it, set it on the database role instead: `ALTER ROLE postgres SET statement_timeout = '15s';`.
- Keep the Supabase project and the Vercel functions in the same region; each query is a network round trip.
- After a very large import or backfill, run `ANALYZE;` so the query planner has fresh statistics.
- Migration 037 adds plain (non-concurrent) indexes. They are small and quick today; on a much larger database, create them with `CREATE INDEX CONCURRENTLY` by hand first.
