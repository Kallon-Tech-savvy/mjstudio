# Accessible asynchronous error recovery

The native photograph dialog makes its background page inert. Previously a failed
favourite save appeared only in that background, so the client could miss both the
failure and the rollback. The active viewer now receives and announces action
errors, while its background copy is suppressed until the viewer closes. Opening
or navigating to another photograph clears the old action error. Failed saves still
restore the previous favourite state and support retry.

During a favourite save, the viewer disables selection, navigation, close and note
controls, including arrow keys, Escape and swipe navigation, until the result is
known. This keeps the result attached to the photograph being acted on. After
submission, the selection control is disabled and labelled "Selection sent";
photograph browsing and notes remain available.

Photograph-load errors, studio review errors, gallery-settings errors and general
studio action errors now have alert semantics. Existing text and revision drafts
remain in place on failure. There is no forced focus jump when an alert appears;
existing dialog focus containment and opener restoration remain in effect.

Browser regressions verify favourite rollback/retry inside the active dialog,
blocked navigation during saving, error context when changing photographs, failed
photograph-load alerts and opener focus, settings/revision draft preservation and
retry, and a submitted viewer with notes still available. These are DOM semantics
and keyboard checks in Chromium, not a manual screen-reader certification.
