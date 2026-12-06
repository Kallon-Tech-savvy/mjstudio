# MJ Studio Security Review

**Audit date:** 2026-12-06  
**Review type:** Static source, migration, test and CI inspection.  
**Not performed:** Live penetration test, production configuration review, Supabase project inspection, production database inspection or secret-history scan.

## Executive assessment

The backend has meaningful security controls already implemented: server-derived sessions, hashed session credentials, scoped client access, explicit resource policies, strict request schemas, origin checks, private storage readiness checks, signed media capabilities, rate limiting and structured-log sanitisation.

These controls reduce risk but do not establish that the deployed service is secure. Production configuration and provider behaviour remain unverified.

## 1. Verified controls in source

### Identity and sessions
- Photographer passwords are verified using scrypt.
- Photographer session tokens are random; only SHA-256 hashes are persisted.
- Client gallery secrets and session tokens are hashed before persistence.
- Client PINs use salted scrypt and constant-time comparison.
- Session expiry and revocation are checked during resolution.
- Authentication cookies are HTTP-only and Secure.
- Photographer cookie uses the `__Host-` prefix, path `/`, and no Domain attribute in the inspected route.

### Authorization
- Photographer identity is resolved from a database-backed session.
- Gallery operations resolve studio and gallery membership.
- Gallery roles map to explicit permissions.
- Client sessions are bound to a gallery access record and gallery.
- Client access resolution verifies the gallery/client relationship, publication state, archive state and expiry.
- Download permission is separately checked.
- Request schemas use strict parsing for sensitive payloads.

### Request and browser boundary
- Mutating methods pass through trusted-origin validation.
- CORS uses configured allowed origins and credentials.
- Helmet configures security headers and a Content Security Policy.
- API responses are marked private/no-store.
- Request logging sanitises paths and avoids logging request bodies in the inspected app bootstrap.

### Media
- Production storage uses server-only credentials.
- Storage readiness rejects a public bucket.
- File size and MIME policies are checked.
- Object keys are constrained.
- Image content is inspected with Sharp and derivative images are generated.
- View/download signed capabilities are capped at 600 seconds in the adapter.
- Upload capabilities have a different provider-reported lifetime; see open issue below.

### Operational controls
- Database migrations are applied through a transaction and advisory lock.
- Readiness checks compare the migration ledger with packaged SQL files without applying migrations.
- Background jobs use durable rows, deduplication, leases and retry handling.
- Worker endpoints require a configured secret of at least 32 characters and compare bearer credentials using constant-time comparison.
- Error and readiness responses avoid exposing raw database connection details.
- Rate limiting is database-backed in the service layer.

## 2. High-priority items to resolve

### H1 — Active studio selection is implicit
Photographer session resolution selects the first studio membership by creation time. Define explicit studio selection before enabling users to participate in multiple studios.

### H2 — Existing gallery access is not a multi-recipient invitation system
There is one active gallery access credential per gallery, bound to the gallery's client. It is rotated as a unit. Do not use this as a guest invitation mechanism. Design independent grants for named or link-based guests.

### H3 — Upload capability lifetime mismatch
The photo service requests a 600-second upload capability, while the Supabase adapter returns an expiry two hours later and comments that Supabase fixes this duration. Confirm provider semantics and document the real bearer-token exposure window. Do not merely change the returned timestamp without changing the provider capability.

### H4 — Live production configuration is not verified
The source contains readiness checks, but this audit did not inspect:
- Production `DATABASE_URL` target and role.
- Supabase bucket visibility, size and MIME settings.
- Supabase service credential scope and rotation.
- Resend sender/domain configuration.
- HTTPS and reverse-proxy trust configuration.
- Vercel function and scheduled-worker settings.
- Backup retention and restore procedure.

### H5 — Repository visibility
GitHub reports the repository as public at audit time. Confirm that this is intentional. Review current files and full Git history for secrets before deciding whether visibility should change. If a credential was ever committed, making the repository private is not sufficient; rotate/revoke the credential.

## 3. Additional design risks

- A signed URL is a bearer capability until expiry. Revoking the database grant may not invalidate an already-issued signed URL immediately.
- A two-hour upload URL may remain usable after an application-side upload state change, subject to provider semantics.
- The existing client cookie model is scoped per gallery; test all browser logout, cookie-clear and cross-gallery cases, including any legacy cookie path.
- `schema.ts` duplicates schema markers while production migrations live in separate SQL files. Add consistency checks to reduce schema drift.
- The app's deployment readiness endpoint reports configured dependency states, but a green response is not a substitute for backup/restore testing or end-to-end media verification.
- Contact-consent fields cover client contact channel and consent status. They are not a complete consent record for public portfolio use, social sharing, guest access or publication of identifiable photographs.
- Referral tracking must not silently disclose client identities or private project details to referral recipients.

## 4. Minimum trust requirements for the ecosystem

1. Private by default; no public gallery discovery by default.
2. Separate client ownership from guest access.
3. Separate permissions for viewing, selecting, commenting, downloading, inviting and onward sharing.
4. Every grant has a defined scope, issuer, recipient/token identity, expiry and revocation state.
5. Store only hashed invitation secrets.
6. Check permissions server-side on every request.
7. Ensure database relationships prevent cross-studio and cross-gallery linkage.
8. Never use a public social platform as the authorization authority.
9. Do not include gallery secrets in analytics, logs, referrer headers or link-preview metadata.
10. Keep marketing consent separate from access permission.
11. Provide access history and revocation controls to the studio.
12. Test concurrent revocation, expiry and delivery/download races.

## 5. Test evidence and limitations

The repository contains authorization, security-hardening, storage, cookie-scope, session, job-recovery and deployment-readiness tests.

The latest visible GitHub Actions run inspected was:
https://github.com/Kallon-Tech-savvy/mjstudio/actions/runs/47584645788

All five jobs reported success, including backend tests/build, frontend lint/typecheck/build/Playwright, PostgreSQL migration smoke tests and Vercel artifact verification.

This is evidence that the CI suite passed at that commit. It is not evidence of a live penetration test or production provider validation.

## 6. Immediate security actions

1. Decide whether public repository visibility is intentional; scan history for exposed credentials and rotate any found.
2. Verify the deployed readiness endpoint and production provider settings.
3. Confirm upload URL lifetime and actual provider enforcement.
4. Specify and test explicit studio context selection.
5. Design guest grants as a new authorization domain rather than modifying the existing client credential in place.
6. Add a separate consent model for portfolio/publication and guest sharing before implementing social distribution.

## Conclusion

The codebase already has a meaningful private-gallery security foundation. Preserve it. The most consequential risks for the proposed ecosystem are ambiguous multi-studio context, the single-client gallery credential model, upload-capability lifetime and unverified production configuration.
