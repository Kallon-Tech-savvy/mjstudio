# Delivery interaction contract

Download permission and release are separate server-enforced conditions. A
`view_download` invitation authorizes downloads of released final photographs;
it does not release a selection, prepared set or gallery originals.

## Client boundaries

| Invitation | Final set | Visible action | Explanation and recovery |
| --- | --- | --- | --- |
| Download allowed | Released | Download final photos → Download all / individual Download | File names identify each download. Handoff progress reports browser actions, not confirmed disk saves. |
| Download allowed | Not released | Disabled Download final photos + View delivery status | The photographer must approve, prepare and release the final set. Permission alone does not release files. |
| View only | Released | View final photos | The invitation permits viewing. Ask the photographer for download access. |
| View only | Not released | Disabled Download final photos + View delivery status | Release makes finals visible; a download-enabled invitation is also required for files. |
| Either | Check pending/failed | Download unavailable + status retry | An unverified status cannot unlock downloads. A status refresh preserves saved choices and note drafts. |

The gallery always exposes a dedicated Final photographs / Downloads panel near
the title. The journey marks choosing, review/send, photographer review, and final
photographs separately; a released set highlights the final stage. Its primary
action precedes detailed explanation so it is visible on a
phone. Access permission and photographer release have distinct labels. Refreshing
availability announces the result without reloading the selection or notes.

## Studio mapping and feedback

| Action | Before acting | System feedback / next step |
| --- | --- | --- |
| Save review | Approve or request revision against the selected photograph | Saved review updates server-derived delivery readiness immediately. A failed refresh says the review was saved and offers Check delivery status without requiring another review save. |
| Prepare | All selected photographs must be approved | Prepared · not released. The client cannot download the set yet. |
| Release | A prepared set with ready items and current eligibility is required | Final photographs released. The client's invitation still determines viewing versus downloads. |
| Issue/reset access | View only and View + download are distinct permissions | A replacement invitation must be shared with the client. Changing an unsaved form option is not treated as a changed client permission. |
| Download | Open released finals; choose all or an individual named file | Existing paced queue progress, pause/resume and failure recovery remain. Permission failures now direct the client to the latest invitation or photographer. |

Preparation and release controls remain visible with disabled prerequisites rather
than disappearing. Prepared files are never labelled Ready for download before
release. Failed readiness refresh disables both actions until a successful check.
The server remains authoritative; client visibility does not grant permissions.

## Verification and limits

Browser fixtures cover both invitation permissions and both release states at
390px and 1440px, visible primary actions, real browser download events for a
synthetic file, no download requests when blocked, and release refresh without
losing a saved favourite. Studio fixtures cover approval → preparation → release
without reload and refresh-failure recovery without repeating the review write.
Existing database authorization and release policies are unchanged. Screenshots
use synthetic content. This is not confirmation that an operating system saved a
file or that production storage is configured.
