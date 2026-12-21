-- MJ Studio production safety audit (READ ONLY).
-- Run in the intended Supabase project's SQL Editor. Every statement is a SELECT;
-- nothing is changed. Expected result is stated above each query. Any unexpected
-- row is a finding to resolve deliberately, never to "fix" blindly in production.
-- Do not paste results containing client data into chat, issues or documents.

-- 1. Tables in public WITHOUT row-level security. Expected: zero rows.
--    Supabase exposes public tables through its API with a browser key; the backend
--    connects directly, so RLS with no policies is what keeps that API closed.
SELECT n.nspname AS schema, c.relname AS table_name
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity
ORDER BY 2;

-- 2. Policies that let browser roles (anon / authenticated) touch public tables.
--    Expected: zero rows, unless a policy is deliberate and documented.
SELECT schemaname, tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname = 'public' AND (roles && ARRAY['anon','authenticated']::name[] OR 'public' = ANY (roles))
ORDER BY 1, 2, 3;

-- 3. Direct table privileges held by browser roles. Expected: zero rows
--    (RLS is the second lock; revoked grants are the first).
SELECT table_name, grantee, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND grantee IN ('anon','authenticated')
GROUP BY 1, 2 ORDER BY 1, 2;

-- 4. Storage buckets. Expected: every bucket public = false, file_size_limit
--    <= 52428800 (now 50 MB; a 25 MB bucket is still accepted), and an image-only allowed_mime_types list.
SELECT id, public, file_size_limit, allowed_mime_types
FROM storage.buckets ORDER BY id;

-- 5. Storage policies for browser roles. Expected: zero rows. Photos must leave
--    only through server-issued, expiring signed URLs.
SELECT policyname, roles, cmd
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
  AND (roles && ARRAY['anon','authenticated']::name[] OR 'public' = ANY (roles));

-- 6. Migration ledger. Compare against the files in backend/src/db/migrations.
--    The app reports 503 if the ledger and shipped files disagree.
SELECT * FROM schema_migrations ORDER BY 1;

-- 7. PRECONDITION for migration 021: galleries with more than one owner.
--    Expected: zero rows. If any appear, stop and resolve them with the studio
--    before migrating.
SELECT gallery_id, count(*) AS owners
FROM gallery_members WHERE role = 'owner'
GROUP BY gallery_id HAVING count(*) > 1;

-- 8. Rough size of what a backup must cover (counts only, no content).
SELECT 'studios' AS item, count(*) FROM studios
UNION ALL SELECT 'galleries', count(*) FROM galleries
UNION ALL SELECT 'clients', count(*) FROM clients;

-- 9. Roles that can log in and their key attributes. Expected: only the roles you
--    recognise; no superuser beyond Supabase's own.
SELECT rolname, rolsuper, rolcanlogin, rolbypassrls
FROM pg_roles WHERE rolcanlogin ORDER BY 1;
