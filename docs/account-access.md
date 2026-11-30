# Account creation and recovery

Photographers start at **Create account** on the sign-in screen. Email verification precedes choosing a password and creating a new private studio. Studio names are labels, never proof of ownership. Each new owner receives a new studio ID and owner membership; existing memberships are never reassigned. Existing users can continue signing in without re-verification.

**Forgot password?** sends a private, one-use recovery link. Passwords are salted Scrypt hashes and cannot be retrieved. Recovery replaces the password and revokes all existing photographer sessions, including remembered sessions. Client invitation sessions are separate. Losing access to the email requires contacting the site operator and independent ownership verification; there is no automatic recovery by studio name.

## Configure later with Resend

Existing login works without email configuration. Account email requests return an honest service-unavailable error until all settings are supplied. No verification, account creation or recovery email is simulated in production.

1. Apply the repository migrations to the intended database: `npm run migrate --prefix backend`. This includes **014_verified_account_actions.sql** and all prerequisites. Do this before deploying this release; startup readiness checks reject missing migrations. Do not run only migration 014 against an empty database.
2. In Resend, verify a sending domain and create a sending API key. Disable click/open tracking for account emails so private links are not rewritten or tracked.
3. Set these **server-only** variables in Vercel for each environment being used:
   - `RESEND_API_KEY`: Resend sending key.
   - `ACCOUNT_EMAIL_FROM`: verified sender, such as `Your Studio <accounts@your-domain.example>`.
   - `APP_BASE_URL`: the canonical HTTPS application origin, with no path, query or fragment.
   - `FRONTEND_ORIGINS`: the exact allowed frontend origin(s), following the existing deployment guide.
4. Redeploy after configuring variables. Do not use a production email configuration with an unrelated preview origin.
5. Verify with an account you control: request verification, open the email, create a studio, sign in, request recovery, reset the password, confirm previous sign-ins have ended, and confirm the new password works. Delivery has not been tested with live Resend credentials in this change.

Local development permits an HTTP loopback `APP_BASE_URL` only with `NODE_ENV=development`. Never place the provider key in a `VITE_` variable, client code, screenshots or support messages.

## Boundaries and feedback

Requests have the same public response and delivery attempt for registered and unregistered addresses. Account state is shown only after possession of the emailed secret. Signup links expire after 30 minutes; recovery links after 15. Only SHA-256 token hashes are stored. Tokens are purpose-bound and consumed atomically; reset requests for unknown addresses cannot affect accounts created later. A shared email lock serializes sign-in with password changes so an old password cannot create a surviving session during recovery.

The email link puts its secret in the URL fragment. The screen removes it before inspecting it with a POST body; it is never saved to browser storage. Opening or inspecting a link does not consume it. Refreshing after the fragment is removed requires reopening the original email. Successful completion consumes outstanding action links for that email. If a response is lost after saving, try signing in before requesting another link.

Buttons announce pending work, prevent duplicate submission and show success only after the API confirms it. Errors retain entered values and receive keyboard focus. A failed password-change notification does not turn an already committed password reset into a failure. Rate limits apply per IP and email. The token table has RLS enabled with no browser policies; only the trusted API database role should access it.

Expired account-action rows contain email metadata. Operators should periodically delete expired rows after their support retention window (for example seven days):

```sql
DELETE FROM public.account_action_tokens
WHERE expires_at < NOW() - INTERVAL '7 days';
```

Do not give browser roles access to this table or use tokens/emails as log fields. Tests use synthetic addresses and a capturing or fake email transport; they never send real email.

## Signup entry and Supabase SQL Editor

Use **Sign up** in the homepage navigation (available on mobile and desktop), **Create account** on sign-in, or `/signup`. The form explains two steps: verify the email, then choose a password and create a new private studio. Signup does not automatically join an existing studio or give client-gallery access.

If you cannot run the repository migration command, open [the complete migration 014 SQL file](sql/014_account_signup_supabase.sql), copy the **entire file**, and run it in the intended Supabase project's SQL Editor. This file requires the existing application schema and recorded migrations through 013. It creates the signup tables and records migration 014 in one transaction, using the same migration lock as the runner. It can be rerun after success. It stops on missing prerequisites or unrecorded existing signup objects instead of overwriting them or guessing their history.

Regenerate this SQL export from the canonical migration with `node scripts/export-account-migration.mjs`. After applying it, verify the API is available. Redeploy to pick up any environment settings saved after the current deployment. A full photo-service readiness result may still be unavailable while private storage or its worker is not configured; account signup still requires database and migration readiness.
