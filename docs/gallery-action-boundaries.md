# Gallery actions and feedback

Keep the photo and its actions together: Select builds an optional review
shortlist; Download saves that file; Request retouch opens a note for that exact
photo. Details about permissions and final delivery stay collapsed until needed.
Subtle saved/sent feedback, persistent selection styling and spoken status messages
confirm actions without implying that retouching is complete. Reduced-motion
preferences disable the feedback animation.

Photographers independently save Allow photo selection and Allow downloads in
Gallery settings → Client actions. Draft checkbox changes have no server effect
until Save settings succeeds. The server enforces settings on every edit,
submission and file capability request, alongside ownership, session, publication,
expiry and invitation permission checks.

- Closing selection preserves stored choices, blocks edits and submission and
  leaves photo notes/retouch requests available. Reopening selection restores
  draft editing; an already-submitted shortlist stays locked.
- Downloads require both the gallery switch and a `view_download` invitation.
  Turning the gallery switch on never upgrades a view-only invitation. Files
  download individually, without ZIP archives or mandatory final release.
- A paused-download response stops further file actions on the current page;
  a selection-disabled response closes selection controls immediately and restores
  the last saved choice. Reopen the gallery to load newly enabled settings.
- Previously issued storage links may remain valid for up to 120 seconds.
  Neither blocking downloads nor revoking access recalls already saved files.
- Retouch and review questions require 1–5,000 characters. Their request type,
  photo, author invitation and timestamp are persisted. Studio feedback labels
  the request type, and Check new requests refreshes incoming feedback without
  reloading or falsely completing a request. Success means the request was stored, not accepted or finished
  by the photographer; failures retain the draft for an explicit retry.
- Existing notes remain ordinary notes. Client download checkboxes remain separate
  from the shortlist sent for review.

Apply `011_gallery_interaction_controls.sql` through the normal migration runner
before running this version against an existing database. Both gallery switches
default to true to preserve existing behavior, and historic photo notes default to
`note`. No selections, permissions, invitations or feedback rows are deleted.

Verification covers photographer settings, preserved selections, request type
persistence, foreign-studio denial, pause/re-enable behavior, mobile/desktop file
handoff and bytes, retouch failure/retry, live control changes and reduced-motion
browser journeys. Production hosting still needs its database/storage/worker setup.
