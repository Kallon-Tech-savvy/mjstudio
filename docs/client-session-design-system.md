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

## Purposeful visual refinement and drift boundaries

The client gallery now uses a compact heading and next-action panel. Routine
refresh lives inside permissions/delivery details; a failed delivery check still
presents its retry control immediately. Photographs become visible sooner on
narrow screens, while status and permissions remain explicit. No action, access
policy or business prompt is added by this refinement.

| Principle | Concrete boundary |
| --- | --- |
| Hierarchy and simplicity | One next action leads; routine maintenance and explanatory text stay secondary. |
| Proximity and consistency | Status, its action and supporting feedback share the same panel and existing tokens. |
| Recognition and mapping | Download, selection and retouch labels keep their existing meanings. |
| Error recovery | Long errors wrap visibly; failed retouch requests preserve their drafts. |
| Reflow and robust content | Long gallery names, filenames and labels wrap within their containers; controls and forms can shrink to the available width. |
| Reachability | The selection bar accounts for the safe area and can scroll vertically when space is limited. |
| Scope control | Styles target client gallery/delivery surfaces. Backend permissions, invitation scope, expiry, revocation and first-upload downloads remain unchanged. |

A regression reproduced horizontal overflow **inside the native photo viewer**
with long unbroken errors at every tested viewport. The outer page still passed
its width check. The fix gives the feedback grid a shrinkable track and wraps
its error text, without hiding horizontal overflow to mask the problem.
Viewer inspection also exposed muted light-theme help text on a dark surface;
a dedicated on-dark token now keeps that guidance readable, with a rendered
text/background contrast assertion.

Boundary tests exercise 320, 390, 768 and 1440px widths, with 16px and 32px root
text sizes; gallery, selection bar, viewer error recovery and final delivery are
checked. Root text enlargement is not a substitute for real browser zoom or
screen-reader testing. Full accessibility compliance and real-device Safari
acceptance are not established by these synthetic Chromium tests.

## Space and breathing room

Client sections use a responsive 20–40px separation and 20–32px panel inset.
Photo columns have 20–32px gutters and rows have 24–40px gaps. Related photo
actions remain together with 12px internal spacing; note forms and viewer
fields have 16px gaps. Spacing uses existing tokens and stays smaller on phones
to keep the main action and photographs within easy reach. This is a client-only
visual refinement; it adds no interaction, policy, request or dependency.

## Client access inset correction

`/client/access` uses the authentication shell, not the gallery shell. It now
has a dedicated `client-access-shell` scope: card padding increases by 8px to
32–48px, and input horizontal padding increases from 14px to 24px. The card
retains its 540px maximum width and fits its available parent width on phones.
Heading/card geometry, field padding, invitation/manual entry, expanded help
and horizontal bounds are checked at 320, 390, 768 and 1440px. Photographer
sign-in and other authentication screens do not inherit this override.
