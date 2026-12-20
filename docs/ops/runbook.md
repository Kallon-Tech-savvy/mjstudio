# MJ Studio operations runbook

For the sole maintainer. Short on purpose: use it when something is wrong or before a release.
Never paste connection strings, keys, tokens, PINs or client data into chat, issues or this file.
Hosting: Vercel (frontend and API function). Data: PostgreSQL and private Storage on Supabase.

## 0. Principles
- Migrate first, then deploy. The API reports 503 when the migration ledger and the shipped SQL files disagree.
- Migrations are additive. Rolling back a deployment does not require rolling back the database.
- Run anything new against a staging Supabase project before production.
- Nothing runs against production without a fresh backup and an explicit decision.

## 1. Backups (set up once, then verify)
| What | Where it lives | Protection | Check |
| --- | --- | --- | --- |
| Database | Supabase Postgres | Supabase backups (plan dependent; confirm in the dashboard) plus a weekly `pg_dump` kept off Supabase | Monthly: dump file opens and lists tables |
| Photo files | Supabase Storage bucket | Database backups do not contain the files. Keep a second copy of originals at another provider | Monthly: compare object counts |
| Secrets | Vercel project settings | Keep an offline note of which variables exist (names only) | After each rotation |

Restore drill, each quarter: restore the latest dump into a scratch project, run `npm run db:check:built` against it, open one gallery in a preview deployment pointed at it, then delete the scratch project.

## 2. Pre-release checklist
1. Run `docs/sql/production_audit_readonly.sql` in the SQL editor; resolve findings 1 to 5 and 7.
2. Confirm a backup newer than the last data change.
3. CI green on the merge commit (all six checks).
4. Apply migrations to staging, run the smoke journey, then continue.

## 3. Release (migrate, then deploy)
1. Take a database backup.
2. With production `DATABASE_URL` set only in your shell: `npm run build`, then `npm run migrate:built` (run it twice; the second run must change nothing), then `npm run db:check:built`.
3. Deploy through Vercel. Do not promote before step 2 succeeds.
4. Smoke test on the live domain: `/api/health`, studio sign-in and sign-out, create a draft gallery, open a client link with its PIN, upload one photo, confirm a download only works when the gallery permits it.
5. Watch error logs for 30 minutes.

## 4. Rollback
1. Vercel: promote the previous deployment (instant).
2. Leave the migrations in place; they are additive. If the old build reports 503 for a ledger mismatch, that means the old build does not know a newer migration: redeploy the previous build only together with a readiness check decision, or fix forward.
3. Restore data from backup only for data loss, never for a code fault.

## 5. Incident playbook
| Situation | First actions |
| --- | --- |
| Gallery link or PIN leaked | In the studio app, revoke the gallery link and issue a new one; check the access history for that gallery; tell the photographer |
| Suspected key leak | Rotate the Supabase service key and database password, update Vercel variables, redeploy, then review access events |
| Site returns 503 | Check `/api/health`, Vercel function logs, and Supabase status; the cause is usually configuration, migration ledger or a paused project |
| Photos missing | Do not delete anything; compare Storage objects to database rows; restore from the second copy |
| Spam on the inquiry form | Turn off the flooded referral link in the app. Each link takes 50 messages a day (the studio total is 200), and the owner is emailed when a link pauses |

To stop every client link at once, the owner uses Studio settings, Turn off all client links (it signs every client out and keeps all photos).

For the migration 020–033 cutover, follow `docs/ops/rollout-plan.md`.

## 6. Contacts and access (fill in, keep offline)
Supabase project owner login, Vercel team owner, domain registrar, email provider.
