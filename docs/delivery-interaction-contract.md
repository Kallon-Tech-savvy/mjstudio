# Photo downloads and optional final delivery

A `view_download` invitation authorizes individual downloads of published,
processed gallery originals. Clients can accept the first uploads without
submitting favourites or waiting for proofing, preparation or final release.
Final delivery remains an optional curated set with its own explicit release.

## Client boundaries

| Situation | Action and feedback |
| --- | --- |
| Download-enabled invitation, ready published uploads | Download photos → Download all, Download selected, or the named photograph. Each file downloads separately; no ZIP. |
| Final set released | Download final photos opens the curated final set. Invitation permission still controls downloading. |
| View-only invitation | Photos can be viewed; download controls are hidden and direct download requests are rejected. Ask the photographer for download access. |
| No ready uploads | Explain that files appear once uploaded, processed and published. No selection is required. |
| Expired/revoked access, unpublished/archived gallery, deleted/unfinished or foreign photo | The server rejects the individual download request without issuing a storage capability. |
| Final-delivery status cannot be checked | Offer a status retry. Download-enabled clients can still open Download photos, whose availability and file requests are independently verified. |

Saved favourites are preselected on the download page when available. Download
checkboxes are local choices and do not change the favourites sent to the studio.
Selections sent for proofing remain locked, but downloads do not require editing
or resubmitting those selections. The download page lists the complete available
set, rather than only the currently loaded gallery page.

Multiple-file downloads use the existing paced queue, pause/resume, rate-limit
countdown and permission-specific errors. Progress reports files handed to the
browser, not confirmed disk saves. Browsers may require permission for multiple
downloads. A failed request stops the queue; the client can resume remaining files
or download one file individually.

## Studio mapping

| Action | Prerequisite | Feedback |
| --- | --- | --- |
| Publish and issue download access | Ready uploaded photos and a download-enabled invitation | Clients can download the first published uploads immediately. Share the invitation with the client. |
| Save proofing review | Selected photo eligible for review | Refresh readiness; distinguish a saved review from a failed readiness refresh. |
| Prepare optional finals | All selected photos approved | `preparing` with ready items means Prepared · not released. Enable Release to client for that prepared set. |
| Release optional finals | Prepared nonempty set; every item remains ready and approved | Server marks the final set released; viewing/downloading follows invitation permission. |
| Reset access | Choose view-only or download permission explicitly | Share the replacement invitation. Old access is revoked. |

Preparation returns `preparing`; `ready` is assigned upon release. The interface
must accept the prepared state rather than waiting for the post-release status
before enabling Release to client. Failed readiness refresh still blocks studio
mutations until successfully checked. The server revalidates prepared items.

## Verification and limits

Browser regressions cover prepare → release using the actual `preparing` status,
first-upload downloads without release, selected files excluding unticked photos,
individual files, both invitation permissions, narrow/mobile and desktop layouts,
queue recovery, and preserving favourites while refreshing release status.
PostgreSQL regressions verify downloads before any selection/delivery record and
reject view-only, expired/revoked sessions and invitations, expired galleries,
unpublished/archived galleries, deleted/unfinished photos and foreign photos.
The real local-storage pipeline verifies an original can be served before final
release, while keeping explicit final preparation/release operational.

These checks do not certify production storage or confirm operating-system saves.
No database migration is needed for this policy and interface change.
