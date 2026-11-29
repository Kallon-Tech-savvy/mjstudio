# Gallery access boundary review

Reviewed 29 November 2026. Goal: each client's gallery access, actions and feedback
must map to the intended gallery without overwriting another gallery's session.
This is a source and automated regression review, not a penetration test of the
live Supabase project or a claim that its infrastructure is configured.

## Fixed in this change

| Boundary | Before | After |
| --- | --- | --- |
| Browser → gallery session | One cookie under `/api/client` was replaced whenever another gallery was verified. Existing gallery checks denied a mismatch, but multi-gallery use broke. | A distinct HttpOnly/Secure cookie name and path for each gallery. Middleware selects only the requested gallery's cookie. A valid token for another gallery still fails the database scope check. |
| Invitation → gallery → client | Grants referenced a gallery but did not store the intended client; PostgreSQL did not enforce that pair. | Migration 013 backfills `gallery_access.client_id` from its gallery, requires it, and adds a composite foreign key. A gallery with invitation history cannot be reassigned to another client. Create a separate gallery for a different client. |
| Invitation identity | Link hashes were random but not database-unique, and a grant could be reassigned by a direct database write. | A unique secret-hash index and immutable gallery/client grant identity. Rotation creates a new grant; it does not repurpose the old grant for someone else. |
| Session → logout | Only a single browser-wide client logout endpoint existed. | `POST /api/client/galleries/:galleryId/logout` revokes the matching session and clears only that gallery's scoped cookie. Other gallery sessions remain valid. |

The current model intentionally permits one client to have multiple galleries.
Each gallery still has one active invitation; resetting A must not reset B.
A six-digit PIN need not be globally unique: the random link secret and its
matching PIN identify the invitation together. Database-generated identity does
not come from a client's name, phone or email.

Old browser-wide cookies are **not** accepted on gallery routes. Existing clients
must verify their gallery link/PIN again once after this rollout. This prevents a
leftover legacy cookie from silently restoring access after scoped logout.
`/api/client/logout` remains only to revoke an old single-cookie session; new
integrations must use the gallery logout route. No frontend session token is
stored in localStorage or returned by verification.

Migration 013 must run before deploying this API. It deliberately fails on
pre-existing duplicate secret hashes rather than silently choosing whose access
to keep. Backfill records the gallery's **current** client; it cannot reconstruct
historical client reassignments that occurred before this constraint existed.
Review such history before migration if direct database reassignment was used.

## Related findings and proposed follow-ups

| Priority | Finding and evidence | Suggested fix | Scope / status |
| --- | --- | --- | --- |
| P1 | `FeedbackService` checks session/grant state, then inserts in a separate statement outside a transaction. Revocation can commit between the check and write. | Perform authorization, photo validation and insertion in one transaction with gallery → grant/session locks compatible with reset/revoke. Add a concurrent revocation regression. | Confirmed code-level race window; concurrent exploitation was not reproduced in this change. Outstanding. |
| P2 | Several tables independently reference a grant/selection and a photo: `photo_feedback`, `photo_selections`, `gallery_selection_items`, and `photo_downloads`. Their foreign keys alone do not require the same gallery; download records also lack a database constraint tying session to grant. | Audit existing rows, then add composite scope keys/foreign keys or constraint triggers for every write path. Keep application checks as well. | Database integrity gap. Existing HTTP services generally check the gallery; this is not evidence of an HTTP cross-gallery leak. Outstanding. |
| P2 | `enforce_gallery_client_same_studio` runs when a gallery changes, but changing a client's `studio_id` does not run that gallery trigger. | Add a composite gallery/client studio foreign key and forbid moving a client with existing galleries between studios. | Database integrity gap; the public client update API does not expose studio reassignment. Outstanding. |
| P2 | A retouch/review request can be submitted without a selection, while `ProofingService.setReview` requires a submitted selected photo. Feedback has a request type but no acknowledgement/completion state. | Give requests their own received → acknowledged → resolved flow, with a photo link and optional response. Keep selection and request resolution independent. | Workflow mapping gap. A received request must not be labelled as completed retouching. Outstanding. |
| P2 | Link + PIN possession authorizes whoever holds them. The application does not authenticate the named individual client. | Keep the invitation wording explicit. If verified personal identity or multiple recipients are required, introduce recipient-specific grants and verified email/OTP sessions; do not share one grant for individual attribution. | Product/authentication limitation, not solved by adding `client_id`. No claim of person verification. |
| P3 | Already signed download/view URLs remain usable until their TTL ends after access is revoked. Downloads use 120 seconds; view links may use a different configured TTL. | Show that expiry boundary clearly. Use an authenticated streaming/proxy route if immediate invalidation is a requirement. | Known capability boundary, not an immediate-revocation guarantee. |

Supabase's private bucket rules, application-table Data API exposure and scheduler
configuration also need a live review before production. See
[the deployment guide](vercel-deployment.md). These cannot be certified from source
or mocked SDK responses alone.

## Regression evidence

Tests cover simultaneous gallery cookies, correct gallery lookup, scoped logout,
wrong-gallery token denial, one client with multiple galleries, independent grant
rotation, database rejection of mismatched gallery/client pairs, immutable grant
scope and duplicate secret hashes. The existing suite continues to cover foreign
photos, expired/revoked grants, publication/archive boundaries, download switches
and feedback/selection preservation during credential rotation.
