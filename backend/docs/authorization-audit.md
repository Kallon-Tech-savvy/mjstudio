# Authorization Audit

**Audit date:** 2026-12-06  
**Scope:** Source inspection of authentication middleware, session services, policy modules, gallery/client routes and related tests. No live production requests or database data were accessed.

## Executive assessment

MJ Studio has real server-side authentication and resource authorization. The previous document's broad description of the trust boundary was directionally useful but overstated what had been independently verified and omitted important details.

The current system has two distinct actor contexts:

- Photographer context: user, email, display name, studio ID, studio membership ID and studio role.
- Client context: client session ID, gallery access ID, gallery ID and gallery permission.

A browser-supplied role or studio ID is not the source of authority. Middleware resolves the session from an HTTP-only cookie, and application services load resource scope from PostgreSQL before applying policies.

## 1. Photographer authentication

Source path:
- `src/middleware/authentication.ts`
- `src/services/photographer-auth-service.ts`
- `src/routes/auth.ts`
- `src/auth/context.ts`

Flow:

1. Login validates a strict email/password payload.
2. Rate limiting is checked.
3. Password verification reads the user record and verifies a scrypt password hash using constant-time comparison.
4. A random session token is generated; only its SHA-256 hash is stored in `photographer_sessions`.
5. The browser receives the token in the HTTP-only, Secure, SameSite=Lax `__Host-mj_session` cookie with path `/`.
6. Protected middleware resolves the cookie against an unrevoked, unexpired database session.
7. Logout revokes the matching database session and clears the cookie.

The default session lifetime is eight hours; remember-me sessions use 30 days. The cookie is only given an explicit browser expiry for remember-me sessions; the database remains authoritative for session expiry.

## 2. Studio context resolution — unresolved design issue

`PhotographerAuthService.resolve()` joins a user to `studio_members`, orders by membership creation time and applies `LIMIT 1`.

This means the active studio is implicitly the oldest matching membership. There is no explicit studio selection in the inspected resolve flow.

Impact:
- A user who belongs to more than one studio cannot explicitly choose the active studio through this context.
- The selected context may not match the studio the user expects.
- Future multi-studio collaboration should not rely on this implicit selection.

Required design:
- Authenticate the user independently of active studio.
- Resolve the selected studio from a server-validated membership.
- Make studio switching an explicit authenticated operation.
- Revalidate membership on every request or use a short-lived context with clear invalidation semantics.
- Never accept a studio ID from the client without checking membership.

This is a product/authorization design issue, not evidence that an unauthenticated user can arbitrarily choose another studio.

## 3. Photographer resource authorization

The gallery policy defines roles:
- `owner`
- `collaborator`
- `uploader`

It maps these roles to explicit permissions such as gallery view/update/publish/archive, access management, photo operations, activity view and proofing review.

Service operations call `resolveGalleryMembership()`, which joins:
- the requested gallery,
- the authenticated user's studio membership,
- the authenticated user's gallery membership,
- the gallery's studio ID matching the actor's resolved studio ID.

Services then evaluate the required gallery permission. Photo operations additionally check that the photo belongs to the requested gallery.

The studio role and gallery role are separate concepts. The gallery permission map is the operative capability model for the gallery service operations inspected.

Important verification limit: a policy unit test proves the policy function's behaviour, not that every route and service endpoint is correctly wired. Maintain route/service integration tests for every sensitive operation.

## 4. Client gallery access

Source path:
- `src/services/client-access-service.ts`
- `src/application/policies/client-gallery.policy.ts`
- `src/middleware/authentication.ts`
- `src/routes/client.ts`

Flow:

1. Photographer creates a gallery access credential.
2. The service generates a 32-byte random secret and a six-digit PIN.
3. The secret is stored as a SHA-256 hash; the PIN is stored using salted scrypt.
4. The client verifies both credentials. Rate limits are applied by request source and secret.
5. A random client session token is generated and only its hash is stored.
6. The client receives an HTTP-only, Secure, SameSite=Lax cookie scoped to the gallery's client API path.
7. Each client request resolves the session and checks that the session, access grant, gallery and gallery's client relationship remain valid.
8. Access can be revoked; related client sessions are revoked.
9. Session and grant expiry, gallery publication and archive state are checked during resolution.

The client context grants either `view` or `view_download`. Download permission is separately checked.

## 5. Existing access model limitation

The current `gallery_access` record is a gallery/client access credential. The service enforces a single active access row per gallery and rotates the credential on reset. Existing selections and feedback are moved to the replacement access row.

This is not yet a named invitation model for several independent family members or guests.

Do not repurpose the existing client access credential as a general guest invitation. A future guest system should have independently revocable grants, explicit recipient identity where appropriate, scoped permissions and a clear relationship to the client/gallery. Keep client ownership and guest participation distinct.

## 6. Current permission summary

| Actor | Scope | Current capability model |
|---|---|---|
| Photographer | Resolved studio and assigned gallery | Studio membership plus gallery role permissions |
| Client | One gallery | Session-bound `view` or `view_download` |
| Guest | Not verified as a distinct actor type | No separate named guest permission model verified |
| Collaborator | Gallery membership | Existing gallery roles; invitation lifecycle needs further route/service verification |

## 7. Tests found in repository

- `tests/authorization.test.ts`
- `tests/client-gallery-permission.test.ts`
- `tests/security-hardening.test.ts`
- `tests/studio-auth.test.ts`
- `tests/gallery-cookie-scope.test.ts`
- `tests/gallery-access-reset-persistence.test.ts`
- `tests/login-session-options.test.ts`

The latest inspected CI run passed backend tests and the PostgreSQL migration smoke test. This audit did not independently execute the tests.

## 8. Required safeguards for ecosystem expansion

- Explicit active-studio selection and membership revalidation.
- Separate named guest invitations from the existing client gallery access.
- Use deny-by-default permission sets.
- Scope every invitation to one studio and one specific resource.
- Store only token hashes; use cryptographically random tokens.
- Support expiry and revocation.
- Keep guest view, comment, selection, download and onward-invite permissions distinct.
- Check authorization on every API operation, not just on initial invitation.
- Test cross-studio, cross-gallery, revoked, expired and privilege-escalation cases.
- Ensure photo asset access follows the same grant as the gallery.
- Keep external social platforms out of the authorization decision.

## Conclusion

The existing photographer and client trust boundaries should be preserved. The next authorization work is to resolve active studio context and design a separate, narrow guest-grant model. Do not weaken the existing client credential flow or turn client gallery access into public discovery.
