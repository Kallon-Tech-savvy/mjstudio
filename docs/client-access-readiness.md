# Client access reliability — first production-readiness slice

The client must be able to recover a private invitation without creating an account,
and an expired gallery must never appear to verify successfully.

## Reference and scope

Reviewed the public [SendPhoto homepage](https://sendphoto.io/) on 2026-11-29.
Its account-free gallery access, favourites and explicit download controls inform
this slice's focus on a clear invitation handoff. This is public product evidence,
not a usability study or a review of its signed-in application. No SendPhoto assets,
code, accounts or services are incorporated.

## Implemented behavior

- The server checks both gallery and invitation expiry before PIN verification and
  again before creating a session. Session resolution enforces gallery expiry too.
- Session creation locks the gallery before its access grant, matching issuance's
  lock order. Concurrent gallery expiry, archive or publication changes are checked
  before a new session is authorized.
- Invalid access keeps the existing generic error and does not set a session cookie.
- Refresh removes the in-memory invitation key, so the manual-entry form explains
  how to reopen the original invitation. Keys and PINs are not persisted in browser
  storage; this change does not restore them automatically.
- A client can replace a mismatched invitation key. The old key, PIN and error clear,
  and focus moves to the editable key field. Replacement is disabled during verification.
- Responses from an abandoned access route cannot redirect the client.

## Acceptance evidence

PostgreSQL tests cover expired galleries and grants, existing-session denial,
no extra session records, and an overlapping gallery-expiry transaction. HTTP checks
cover successful verification before expiry, generic rejection without a cookie
after expiry, and rejection of the formerly authenticated session. Browser checks
cover refresh guidance, replacement, keyboard focus, failed retry and no horizontal
overflow at 390px and 1440px. Existing delayed-response tests cover abandoned routes.

## Remaining release work

This slice is not production certification. Production storage and worker wiring,
email identity uniqueness, full-roster client search, paced download recovery,
feedback provenance and the broader accessibility/readability findings remain.
The prior session's uncommitted migration and live-browser harness were absent from
the replacement workspace and are not included in this recovered checkout.

## Studio roster follow-up

Gallery creation now loads every reported client page (100 records per request)
before making the picker available. An error discards the incomplete attempt;
retry restarts loading. Client IDs are deduplicated across pages, and an empty or
repeated page before the reported total produces an error rather than an unbounded
loop or an incomplete roster. Existing request-version checks prevent abandoned
loads from overwriting the active gallery page.

Browser regressions select client 101 at phone and desktop widths, verify that
creation submits `clientId` without `newClient`, and exercise a later-page failure,
retry and a repeated-page response. This removes the first-100 limit. It loads the
whole roster into memory and is not a snapshot across concurrent roster changes;
server-side search remains the next scalability improvement for large studios.

## User email identity and rollout

Migration `010_user_email_identity.sql` enforces uniqueness of `lower(email)`,
matching the password verifier's lookup. It preserves spelling, credentials and
ownership. Existing case-only duplicates stop the migration with a generic message;
they require an explicit account-resolution decision before retrying. The migration
never auto-merges accounts or prints their addresses. A table lock prevents writes
between the duplicate check and index creation; schedule the migration when a brief
pause in user writes is acceptable. Reads can continue.

Apply migration 010 before relying on the new uniqueness guarantee. Database tests
cover case-only insert rejection, preservation of a mixed-case account and successful
case-insensitive password verification, migration replay, and atomic rejection of
an ambiguous upgrade without changing its records. Migration 009 is intentionally
unused in this checkout to avoid reusing the number of the ownership migration
from the earlier, unrecovered workspace.

The integration with main preserves its studio workflow overview and styling,
resolves shortlist guidance according to submitted state, and restores the
repository-check script still referenced by package commands and CI. Formatting
and import ordering from the integrated studio files are normalized by Biome.

Merge verification also reproduced an initial-photo-count regression: the studio
loaded photographs but left the total at zero. The initial load now stores the API
total so saved-photo pagination, publishing prerequisites and workflow guidance agree.
The new-gallery confirmation and upload focus are retained. Client guidance keeps
both autosave context and explicit selection instructions.

GitHub's rolling Ubuntu runner changed to an OS unsupported by the locked Playwright
installer. The frontend CI job is pinned to Ubuntu 24.04; the browser checks remain
required and are not skipped.
