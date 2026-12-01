# Photographer productivity: first simplification

The goal is a fast, understandable route from uploaded photographs to client
access. First-upload delivery stays valid; review/retouch and a final set are
optional when the client and photographer need them. This change keeps the
existing visual language and server-enforced permissions.

| Principle | Applied behaviour |
| --- | --- |
| Norman: visible state and conceptual model | A compact status explains whether the gallery is private, live, awaiting review or finally delivered. |
| Norman: signifiers and mapping | One prominent next-step link leads to the corresponding upload, access, review, release or feedback section. |
| Norman: constraints and error prevention | Known unresolved uploads block publication. A filter with zero matches no longer changes the underlying gallery count used by setup guidance. The server remains authoritative. |
| Recognition rather than recall | Setup progress remains visible during setup and can be reopened after publication; the photographer does not need to remember the previous stage. |
| Progressive disclosure | Completed setup, optional final delivery, explanatory delivery steps and blank optional link expiry are folded away until relevant. Configured expiry stays visible. |
| Visual hierarchy and safe affordances | Preparing and releasing no longer compete as equal primary buttons. Replacing an existing invitation is secondary and explicitly says Replace. |
| Feedback and closure | Existing saved/failed/loading feedback is preserved. Published, submitted, prepared and released states each give a relevant next task. |

Expected gains are hypotheses, not measured user-study results. Test busy-day
tasks with photographers: open an unfinished gallery and identify the next task;
share ready first-upload photos without requiring selections; handle client
requests; prepare and release a selected final set; recover an interrupted upload.
Measure completion, wrong turns and assistance before claiming time savings.

Verification uses synthetic browser fixtures on 320 px and desktop layouts,
existing publication/permission/release regression tests, and a screenshot of
the implemented workspace. It does not establish full accessibility compliance
or include a new moderated study with real photographers.

Next slices, outside this change: prioritise the gallery list by work needing
attention, then streamline client invitation handoff. Keep each independently
reviewable and preserve expiry, revocation and download constraints.
