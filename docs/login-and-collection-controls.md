# Sign-in preferences and collection views

The login screen can reveal or hide the password the photographer has entered.
The toggle changes only that input's display; it never retrieves a stored password
or sends a request. Labels, pressed state and native password-manager autocomplete
remain available to keyboard and assistive-technology users.

“Keep me signed in” is off by default. An ordinary sign-in uses a browser-session
cookie and an eight-hour server expiry. Opting in issues a persistent cookie and
a fixed thirty-day server expiry. Both use the same opaque Secure/HttpOnly,
SameSite=Lax cookie and hashed server token. Passwords and session tokens are not
stored in localStorage. Logout still revokes the server session. Browser session
restore can retain session cookies, so explicitly sign out on shared devices.
Client gallery invitation sessions are unchanged by this photographer preference.

## Collection controls

| Collection | Search / filter | View order |
| --- | --- | --- |
| Photographer galleries | Gallery or client name; published/unpublished visibility | Newest, oldest, name A–Z/Z–A |
| Saved studio photographs | Filename; ready/processing/failed status | Gallery order, newest/oldest upload, filename A–Z/Z–A |
| Client gallery photographs | Filename; only already-authorized ready photos are eligible | Gallery order, newest/oldest upload, filename A–Z/Z–A |

Use Apply filters to submit the draft criteria; Clear filters restores defaults.
Photo controls are disclosed under “Filter and sort photographs” to keep the
initial gallery focused on images. Counts and an applied-filter indicator provide
feedback. Failed requests retain the previous results and choices for retry.

Filtering and ordering happen in PostgreSQL **before** pagination. Search is
case-insensitive literal substring matching, with a 200-character limit; percent
and underscore are not wildcard operators. Sort values come from an allowlist,
user values remain bound parameters, and stable ID tie-breakers keep pages
consistent. Gallery queries retain studio/gallery membership scope. Client photo
queries retain session, grant, publication, archive and expiry checks and require
ready thumbnails. Client queries cannot request processing/failed photo states.

These are display controls: they never reorder stored gallery positions, change
permissions, clear selections or submit choices to the photographer. Filtering
resets the view to page one; pagination and load-more retain the applied criteria.
The gallery-review shortlist still resolves all saved choices, including photos
hidden by a display filter. Existing archived-gallery exclusion remains unchanged.
Upload sorting uses record creation time, not EXIF capture date.

Client thumbnail links now use the storage adapter's supported ten-minute maximum;
the previous thirty-minute request could fail with the Supabase adapter. Images
retain the existing expiry/retry recovery flow.

No database migration is required. Deploy the matching frontend and backend so
new query parameters and the rememberMe boolean are recognized together.
