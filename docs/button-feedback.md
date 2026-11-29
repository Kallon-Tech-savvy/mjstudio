# Button feedback

Buttons should acknowledge contact immediately, show progress while waiting and
confirm only the task the system actually completed. Small visual changes keep
attention on the photographs rather than decorating every interaction.

- Pointer hover lifts an enabled button by one pixel; pressing gives a slight
  compression. Disabled buttons do not respond. Existing keyboard focus stays
  visible and touch users do not depend on hover.
- `ActionButton` shows a progress arc with `aria-busy` and disables repeated
  activation while its action is pending. Existing loading labels remain.
- A confirmed action gets a small check badge and one soft green outline pulse.
  Confirmation lasts 2.4 seconds and then returns to the normal action. Colour
  is supported by a checkmark, labels and the existing live status messages.
- Settings confirm only after a successful API response; editing a field clears
  the confirmation and old saved message. Choices confirm separately from their
  optimistic selected state. Errors retain existing alerts and rollback behavior.
- Photo-note feedback confirms request receipt, not completed retouching.
  Individual download buttons say “Sent to browser”; only the browser can confirm
  that a file was saved. Failed requests never trigger completion feedback.
- Reduced-motion preferences remove the lift, compression, rotation and pulse;
  static indicators, labels and progress messages remain. No animation library,
  new image assets or backend changes are required.

`useSuccessFeedback` scopes confirmation to the relevant gallery or photo, clears
old timers before a new action, and ignores late responses after unmount. A click
alone never constitutes successful completion. Existing navigation and workflow
panels continue to communicate outcomes for actions that leave the current view.

Browser regressions cover delayed success, rollback on failure, automatic reset,
settings edits, note receipt, browser handoff and both motion preferences. Mobile
and desktop photo-action checks also cover layout and keyboard-friendly controls.
