# MJ Studio Ecosystem Readiness

**Audit date:** 2026-12-06  
**Strategic target:** Independent photographers; ecosystem differentiation; private by default.

## Executive assessment

MJ Studio has a substantial private-gallery and photo-delivery foundation. It does not yet have a verified full project-centred relationship ecosystem. The safest approach is to extend the existing domain in small slices and keep external social platforms as distribution channels, never as the source of authorization.

## 1. Existing foundations

| Capability | Current evidence | Ecosystem relevance |
|---|---|---|
| Studio membership | `studios`, `studio_members` | Studio identity and staff scope |
| Gallery collaboration | `gallery_members` and gallery-role policy | Existing per-gallery internal roles |
| Client records | `clients` with contact preference/consent | Client relationship base |
| Gallery access | `gallery_access`, `client_sessions` | Private client delivery |
| Proofing and selection | Gallery selections, feedback and proofing services | Client participation |
| Delivery | Gallery delivery services/tables | Completion and retention |
| Photo processing | Private storage and durable jobs | Reliable media experience |
| Recommendations | `recommendations` | Photo recommendations, not referral marketing |

## 2. Missing or unverified capabilities

### First-class project object
The inspected migration set links galleries directly to clients and studios. A first-class `projects` entity was not found. Determine from real photographer workflows whether projects need to group multiple galleries, sessions, deliverables, collaborators and commercial records. Do not add a project table solely to match an abstract architecture diagram.

### Named guest invitations
The current gallery access model is one active credential per gallery, tied to the gallery's client. It is not a set of independent named guest invitations. Guest invitations need their own grant identity, recipient binding (where appropriate), scope, expiry, revocation and audit history.

### Collaborator invitation lifecycle
Gallery membership and role policies exist. A complete collaborator invitation and acceptance lifecycle was not verified in the routes/services inspected. Verify existing routes before adding another invitation mechanism.

### Referral attribution
The existing `recommendations` table refers to photographs within a gallery. It must not be reused for customer referrals. Referral links, referral events and inquiry attribution would be new domain concepts.

### Consent model
Client contact-consent fields exist for email/WhatsApp preferences. They do not establish consent to publish identifiable photographs, allow guest onward-sharing, use images in a portfolio, or include promotional attribution. Those purposes require separate, explicit controls and records.

## 3. Recommended conceptual model

Keep current studio/client/gallery/photo entities. Add new entities only after workflow validation:

- `projects`: optional grouping object between studio/client and one or more galleries.
- `project_participants`: internal staff and external participants attached to a project with defined roles.
- `gallery_guest_grants`: independent guest access grants; do not overload `gallery_access`.
- `gallery_activity`: minimal, privacy-aware events useful to the studio and client.
- `referral_links` and `referral_events`: separate referral attribution from photo recommendations.
- `consent_records`: purpose-specific consent for portfolio/publication/sharing where required.

These are proposals, not existing schema objects or approved migrations.

## 4. Private-first access rules

- Studio and client records remain private by default.
- A client is not required to create a photographer/studio account to view their gallery.
- Guest access is a separate, narrowly scoped grant.
- Viewing, selecting, commenting, downloading, inviting and onward sharing are separate capabilities.
- No public gallery discovery by default.
- A gallery secret or guest token is never included in analytics, logs, public link previews or referrer data.
- A shareable link is a bearer capability and must have expiry, revocation and least-privilege scope.
- External social platforms only distribute links; MJ Studio independently authorizes every request.

## 5. Recommended delivery order

1. Resolve explicit active-studio selection.
2. Verify current client access and storage behaviour in production-like tests.
3. Interview independent photographers about whether one assignment can include multiple galleries and multiple collaborators.
4. Decide whether a first-class project entity is needed.
5. Design and test named collaborator invitations separately from client gallery access.
6. Design a separate guest grant model and its permission matrix.
7. Add privacy-aware gallery activity.
8. Validate client sharing with a small pilot.
9. Add referral attribution only after the sharing experience produces genuine inquiries.
10. Consider public portfolio discovery only as an opt-in feature with purpose-specific consent.

## 6. Acceptance criteria for the first ecosystem slice

The first release should not attempt to build the whole ecosystem. A safe first slice should demonstrate:

- A photographer can explicitly operate within the intended studio context.
- A client retains access only to their own authorized gallery.
- A guest receives access to one specific gallery without receiving studio membership.
- Guest access can be revoked and expires as configured.
- A guest cannot download, comment, select or invite unless explicitly granted.
- Cross-studio and cross-gallery access attempts are denied.
- Original assets remain private.
- Revocation and expiry are covered by integration tests.
- Existing client gallery access, selections and delivery continue to work.

## Conclusion

The ecosystem opportunity is real, but it is not a reason to build a public social network. The next product investment should be a clear separation between studio members, the client who owns the assignment relationship, and invited guests. Build referral growth only after that private relationship model works reliably.
