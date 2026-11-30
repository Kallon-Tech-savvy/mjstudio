import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const directory = new URL('backend/src/db/migrations/', root);
const version = '014_verified_account_actions.sql';
const previous = (await readdir(directory)).filter(name => /^\d{3}_[a-z0-9_]+\.sql$/.test(name) && name < version).sort();
const source = await readFile(new URL(version, directory), 'utf8');
if (source.includes('$mj_signup_014$')) throw new Error('Migration conflicts with the export delimiter.');
const sql = `-- MJ Studio: account signup/recovery migration for an existing application database.
-- Run this COMPLETE file in Supabase SQL Editor. Never run it against auth.users.
-- It requires migrations 001 through 013 (there is no 009), changes no existing
-- passwords or memberships, records 014 atomically, and can safely be rerun.
BEGIN;
SET LOCAL search_path TO public;
SELECT pg_advisory_xact_lock(741029);
DO $mj_signup_014$
DECLARE missing_versions TEXT[];
BEGIN
  IF to_regclass('public.users') IS NULL OR to_regclass('public.schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'Application tables or migration history are missing. Apply the complete repository migrations first; Supabase auth.users is a separate table.';
  END IF;
  SELECT array_agg(required.version ORDER BY required.version) INTO missing_versions
    FROM (VALUES ${previous.map(name => `('${name}')`).join(',\n                 ')}) AS required(version)
   WHERE NOT EXISTS (SELECT 1 FROM public.schema_migrations applied WHERE applied.version = required.version);
  IF missing_versions IS NOT NULL THEN
    RAISE EXCEPTION 'Apply prerequisite application migrations before signup: %', array_to_string(missing_versions, ', ');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.schema_migrations WHERE version = '${version}') THEN
    IF to_regclass('public.account_action_tokens') IS NOT NULL OR EXISTS (
      SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='email_verified_at'
    ) THEN
      RAISE EXCEPTION 'Signup objects already exist without migration 014 history. Inspect their schema before repair; this script will not overwrite data or mark an unverified migration.';
    END IF;
${source.split('\n').map(line => line ? '    ' + line : '').join('\n')}
    INSERT INTO public.schema_migrations(version) VALUES ('${version}');
  END IF;
  IF to_regclass('public.account_action_tokens') IS NULL OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='email_verified_at'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid=to_regclass('public.account_action_tokens') AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Migration history and signup schema disagree. Inspect the database before release.';
  END IF;
END;
$mj_signup_014$;
COMMIT;
SELECT version, applied_at FROM public.schema_migrations WHERE version = '${version}';
`;
await mkdir(new URL('docs/sql/', root), { recursive: true });
await writeFile(new URL('docs/sql/014_account_signup_supabase.sql', root), sql);
console.log('Wrote docs/sql/014_account_signup_supabase.sql');
