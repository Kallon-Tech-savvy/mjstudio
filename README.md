# MJ Studio

MJ Studio helps photographers prepare private galleries, collect client selections and notes, and release approved photographs for delivery. Clients can review on a phone or desktop, with server-enforced access and download permissions.

## Local setup

Use Node.js 22 and npm. The repository contains two independently locked application packages: `backend` (Express, PostgreSQL and Sharp) and `mj_shoot-it` (React and Vite). The root package only provides convenience commands; it has no runtime dependencies. There is no root application server.

From the repository root:

```sh
npm ci
npm run install:all
```

Create `backend/.env` with your development `DATABASE_URL`, `NODE_ENV=development`, `APP_BASE_URL=http://localhost:3001`, `FRONTEND_ORIGINS=http://localhost:3000`, and a private, randomly generated `SESSION_SECRET` of at least 32 characters. Do not commit credentials. Use a separate development database and apply its migrations with `npm run migrate --prefix backend`. See [development fixtures](backend/docs/development-seeding.md) before seeding; seeding is not production account setup.

Start the API and frontend in separate terminals:

```sh
npm run dev:backend
```

```sh
npm run dev:frontend
```

Open http://localhost:3000. The frontend requests `/api` on its own origin; Vite proxies it to `http://localhost:3001`. If the local API uses another address, set `API_PROXY_TARGET` in `mj_shoot-it/.env.local` and restart Vite. Use `VITE_API_BASE_URL` only when intentionally calling a separate API origin. Development mode uses local photo storage and in-process workers. Production storage, delivery providers and worker operations still require configuration and verification.

## Local login troubleshooting

A login request to `http://localhost:3000/api/auth/login` passes through Vite.
An empty HTTP 500 can be Vite failing to reach the API, rather than the login
handler rejecting credentials. Transport failures now return HTTP 503 with
`API_UNAVAILABLE` and a diagnostic message. Real backend error responses retain
their original status, error code and request ID.

1. Start `npm run dev:backend` in its own terminal and leave it running.
2. Check `curl --fail http://localhost:3001/api/health`. This confirms the API is
   reachable; it does not certify migrations or successful authentication.
3. If backend startup fails, check its terminal and the private `backend/.env`
   configuration. The API requires a reachable PostgreSQL database.
4. Apply migrations to the intended development database with
   `npm run migrate --prefix backend`. Confirm the database target before running.
5. Start `npm run dev:frontend`. If login still fails, inspect the Network tab's
   response error code and the matching backend terminal error. Never share
   passwords, session cookies, access keys or full database URLs.

A successful health check does not create an account. Use an existing studio
account or follow the development-fixture guide for an isolated development setup.

Once the connection string is corrected, run this read-only check from the repository root:

```sh
npm run db:check --prefix backend
```

It exits successfully only when the database is reachable and its migration ledger
contains every SQL migration shipped with this backend. Missing versions are listed
with migration instructions; nothing is applied automatically. The API performs the
same check before opening its HTTP port. The application database role needs read
access to `schema_migrations`. This verifies migration history, not manual schema
drift, production storage, account existence, or every runtime dependency.

The backend build includes SQL assets. For a deployment using compiled files, run
`npm run migrate:built --prefix backend` explicitly against the intended database,
then `npm run db:check:built --prefix backend`. Both migration commands require an
explicit `DATABASE_URL`; they do not fall back to PostgreSQL's implicit local target.

### Supabase: tenant/user not found

If API startup reports `FATAL`, SQLSTATE `XX000`, and `tenant/user ... not found`,
the shared pooler cannot match the configured host and username to a project.
In the correct Supabase project, open **Connect → Session pooler**, copy the whole
connection string into `backend/.env` as `DATABASE_URL`, and replace only the
password placeholder. Keep its host, port, database and username together. Shared
pooler usernames include the project reference; a direct connection uses a different
host/username combination. Do not guess the `aws-0` or `aws-1` pooler host prefix.

Restart the API after saving. Apply the intended development database's migrations
once connectivity is restored. A continuing tenant error needs a host/username
configuration check before attempting a password reset. See the
[official Supabase troubleshooting guide](https://supabase.com/kb/troubleshooting/tenant-or-user-not-found).
The API now recognizes this specific fatal pooler error as a connection failure;
unrelated SQLSTATE `XX000` errors remain internal errors.

## Verification

Install the browser once from `mj_shoot-it` with `npx playwright install chromium` (Linux CI uses `--with-deps`). Then run these commands from the repository root:

| Command | Checks |
| --- | --- |
| `npm run check` | Repository hygiene, backend types, frontend lint/types, both builds, backend and browser tests |
| `npm test` | Backend unit/HTTP tests and frontend browser workflows |
| `npm run test:database` | PostgreSQL integration tests; requires explicit isolated test database |
| `npm run audit:all` | All three package manifests, including development dependencies; fails on high/critical advisories |

The database suite is intentionally separate: set `TEST_DATABASE_URL` to a migrated database whose name ends in `_test`. It never falls back to `DATABASE_URL`. See [workflow verification](backend/docs/testing.md) for database setup, coverage and test limitations.

Commit source files and lockfiles. Install dependencies with `npm ci`; do not commit `node_modules`, build output, browser reports, local photo storage or credentials. The repository check runs in CI to prevent generated dependency/output files from returning. Removing tracked dependencies affects the current tree; it does not erase Git history.

## Project guidance

- [Agent and contributor principles](AGENTS.md)
- [Backend API](backend/docs/api.md)
- [Security review](backend/docs/security-review.md)
- [Frontend setup](mj_shoot-it/README.md)

Automated checks cover synthetic image storage and API fixtures; they do not replace a real-client usability pilot or production infrastructure verification.
