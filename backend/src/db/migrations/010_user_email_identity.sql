-- Sign-in resolves users with lower(email); enforce the same identity at write time.
-- Preserve stored spelling and account ownership. Conflicts require explicit repair.
LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM users GROUP BY lower(email) HAVING COUNT(*) > 1) THEN
    RAISE EXCEPTION 'Resolve case-insensitive user email duplicates before applying migration 010.';
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_identity_unique ON users (lower(email));
