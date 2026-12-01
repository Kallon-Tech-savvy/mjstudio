# Client session design system

This iteration applies the existing photographic style to a clearer client
session. Warm paper, forest ink, serif headings and restrained depth stay the
visual reference. It adds no new framework, tracking, API or migration.

## Foundations and patterns

`mj_shoot-it/src/styles/tokens.css` is the canonical colour, spacing, radius,
control-size and feedback-duration source. The duplicate forest-theme override
was removed from `styles.css`; this consolidates the current theme rather than
introducing a new palette. `styles/client-session.css` owns the session patterns
and is imported after the general styles. Use semantic state colours rather
than putting another palette into page components.

| Pattern | Rule |
| --- | --- |
| `StatusBadge` | Neutral, success and warning states have readable words and a supporting symbol. Colour is supplementary. This is persistent state, not an automatic live announcement. |
| Next action | Review saved choices when selection is open; otherwise prioritise available downloads or browsing. A verified final release takes precedence. Saving never presents a premature review link. |
| Feedback | Existing pending, success and failure announcements remain server/browser-backed. An enquiry confirms only after the existing feedback API succeeds. |
| Progressive disclosure | The four-step review journey is behind selection/retouch guidance and explicitly optional. Permissions, file-link expiry and final-release details remain available. |
| Controls | Session primary/secondary actions use a 44px minimum target, visible focus and brief press feedback. Reduced-motion mode removes the new transition and press movement. |
| Gallery scale | Auto-fill keeps a sparse desktop gallery at the same card scale as a full collection; empty-state messages span the grid. |
| Depth | Paper surfaces, a subtle tonal gradient and the existing layered shadow provide depth without a 3D rendering dependency. |

## Design rationale

Norman's visibility, mapping and constraints are applied to the same actions:
clients can distinguish selecting, submitting and downloading; a saved shortlist
is not a submitted shortlist. Text and state badges show what the invitation
permits and what the photographer has closed. The optional journey no longer
occupies the top of the gallery as if every client must retouch and wait for a
final release. Submission confirmation no longer incorrectly says all downloads
are unavailable.

The repeat-session prompt is secondary and appears only after final-release
status was successfully verified. It opens an editable gallery note, sends
nothing automatically and explains that availability and pricing require the
photographer's confirmation. The existing photographer feedback feed receives
`New session enquiry: ` followed by the client's message. There is no booking,
payment, discount, public review, referral requirement or change to download
permissions. The client can cancel, keep a failed draft and explicitly retry.
The 20-character prefix is included in the existing 5,000-character server limit.
Focus returns to the control that opened the form.

## Business hypothesis and evaluation

Helping clients retrieve files and understand when their choices are sent should
reduce coordination messages. A relevant, optional enquiry after release may
encourage repeat business without interrupting delivery. These are hypotheses,
not measured conversion or productivity gains. Test with photographers and
clients: first-upload download completion, wrong turns before sending a
shortlist, support contacts per delivery, and voluntary repeat-session enquiries.
Do not add identifiable client tracking to measure these without a separate
product/privacy decision.

## Boundaries and verification

Server-side studio/gallery ownership, invitation permissions, download pauses,
selection locks, expiry and revocation remain authoritative. Existing file links
can remain usable until expiry. No fixture test establishes live inbox delivery,
real iOS/Safari behavior, WCAG compliance or full production acceptance.

Browser regression coverage adds client states at 320px and 1440px, optional
review disclosure, enquiry cancellation/focus, explicit send, failure/draft
recovery, correct photographer message context, release-check failure and truthful
selection confirmation. Existing download and access-boundary checks remain.
