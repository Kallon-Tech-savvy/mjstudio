# MJ Studio: Editing Requests and Photograph Versions

## Summary

This plan adds a narrow, end-to-end editing-request workflow and explicit
photograph-version semantics without introducing family participants,
booking entitlements, archival restoration, or client acknowledgement.

The first implementation keeps the existing logical `photos.id` stable while
recording immutable version rows and an explicit current delivered version.
Clients submit editing requests against a photograph. Studio staff can approve,
reject, or complete them. A completed request can produce a new photograph
version, while the previous version remains available for audit and rollback.

## Actors and outcomes

- **Client:** can ask for a specific photograph change and understand whether
  it is waiting, approved, rejected, or completed.
- **Studio:** can review editing requests, decide whether to act, record
  completion, and upload a revised photograph without losing the previous
  version.
- **Shared outcome:** fewer manual follow-up messages and a reliable history
  of what changed, when, and which version was delivered.

## Technical context

- Backend: Express, PostgreSQL, Zod, TypeScript.
- Frontend: React/Vite, TypeScript.
- Existing logical photograph: `photos`.
- Existing file representations: `photo_assets` with `current`/`superseded`
  state.
- Existing client feedback: `photo_feedback` with `request_type`.
- Existing proofing review: `gallery_proofing_reviews`.
- Existing delivery: `gallery_deliveries` and `gallery_delivery_items`.
- Existing access authority: `gallery_access` and `client_sessions`.

The current `photo_feedback` table is a message log, not a stateful editing
request. Reusing it as the request aggregate would make state transitions,
approval, completion, and version linkage ambiguous. Add a dedicated
`editing_requests` aggregate and keep feedback as a general message history.

The current `photo_assets` table is storage-oriented and has no explicit
version number. Add a `photograph_versions` aggregate that points to the
current asset set for each logical photograph. Keep `photo_assets` as the
storage representation records.

## Requirements

- **REQ-001:** A logical photograph keeps its `photos.id` when a revised file
  is uploaded.
- **REQ-002:** Every photograph version has a monotonic version number,
  creation actor, creation time, and immutable asset references.
- **REQ-003:** Exactly one version is current for a logical photograph.
- **REQ-004:** Previous versions remain queryable and cannot be overwritten.
- **REQ-005:** A client can submit an editing request for one photograph in the
  active gallery session.
- **REQ-006:** Editing requests have explicit `submitted`, `approved`,
  `rejected`, and `completed` states.
- **REQ-007:** Only authorized studio staff can approve, reject, or complete
  requests.
- **REQ-008:** Completing an editing request requires an explicit completed
  action and records the resulting photograph version.
- **REQ-009:** A completed request cannot produce multiple versions.
- **REQ-010:** A new version can be uploaded only for an approved request.
- **REQ-011:** A released delivery cannot silently change its selected asset.
- **REQ-012:** Client and studio UI show request state and current version
  without exposing private access credentials.
- **REQ-013:** Existing feedback, selection, delivery, access, and archive
  behavior remains compatible.

## Explicit non-goals

- Family participants or original-client approval of family requests.
- Booking/package entitlements and confirmed-term snapshots.
- Client acknowledgement or satisfaction confirmation.
- 30-day retention, storage destination transfer, archive verification,
  platform-copy deletion, or restoration.
- Notification preparation/delivery state.
- Bulk downloads or AI curation.

## Decision boundaries

The plan assumes the current client is the request submitter. It does not
attempt to model family participants.

The plan does not decide whether client acknowledgement is required. It keeps
acknowledgement out of scope because selection submission and acknowledgement
are not currently the same business concept.

## Implementation steps

### Phase 1: Database contract and invariants

#### 1.1 Add photograph-version and editing-request tables

Create a new additive migration, for example:

- `backend/src/db/migrations/034_editing_requests_and_photograph_versions.sql`

The migration should add:

- `photograph_versions`
  - `id`
  - `photo_id`
  - `editing_request_id` nullable
  - `version_number`
  - `status` (`processing`, `ready`, `failed`)
  - `original_asset_id`
  - `preview_asset_id`
  - `thumbnail_asset_id`
  - `created_by_user_id`
  - `created_at`
  - `is_current`
- `editing_requests`
  - `id`
  - `gallery_id`
  - `photo_id`
  - `gallery_access_id`
  - `request_type`
  - `message`
  - `status`
  - `decision_note`
  - `decided_by_user_id`
  - `decided_at`
  - `completed_by_user_id`
  - `completed_at`
  - `result_version_id`
  - timestamps

Enforce:

- `version_number > 0`.
- one version number per logical photograph.
- exactly one current version per photograph.
- only a ready version can become current.
- a revision version is linked to exactly one approved editing request.
- request status transition consistency.
- `result_version_id` is present only when status is `completed`.
- request gallery/photo/access relationships are internally consistent.

Use PostgreSQL constraints and a trigger where needed. Do not rely only on
application validation.

**Requirements:** REQ-001, REQ-002, REQ-003, REQ-004, REQ-006, REQ-009.

#### 1.2 Update the test schema and domain types

- Update `backend/src/db/schema.ts` to mirror the migration for test databases.
- Update `backend/src/domain/index.ts` with `PhotographVersion`,
  `EditingRequest`, status unions, and stable photo identity.

Keep these types aligned with the database contract. Do not introduce a
second, incompatible frontend-only request model.

**Requirements:** REQ-001, REQ-002, REQ-006.

### Phase 2: Photograph version service

#### 2.1 Add version creation and current-version resolution

Extend `backend/src/services/photo-service.ts` to:

- create a version record when a new original upload completes;
- assign the next monotonic version number;
- mark the prior version non-current in the same transaction;
- preserve the logical `photos.id`;
- return the version ID and version number.

The existing upload pipeline should continue to create `photo_assets`.
The version row should reference the completed asset set, not copy file bytes.

For a revision, the upload pipeline must:

- verify that the editing request is approved;
- create a new staged original asset and staged derivatives;
- create a `photograph_versions` row with `status='processing'`;
- leave the prior current version unchanged until the new asset set is
  verified and ready;
- promote the staged asset set and mark the prior version non-current in one
  transaction.

The migration should add `version_id` to `photo_assets` and introduce a
staged asset state. Existing `photo_assets` rows should be backfilled to
their existing logical photograph version or treated as legacy current
versions. Do not overwrite an existing current asset set during a failed
revision upload.

**Requirements:** REQ-001, REQ-002, REQ-003, REQ-004, REQ-010.

#### 2.2 Keep delivery tied to an explicit version

Update `backend/src/services/delivery-service.ts` and
`backend/src/db/migrations/007_gallery_deliveries.sql` or a new additive
migration so a delivery item records `photograph_version_id`.

When a delivery is prepared:

- resolve the current version for each selected photograph;
- persist that version ID;
- reject preparation if the selected photograph has no complete current
  version.

When a delivery is released:

- verify that every item still points to the stored version;
- do not silently substitute a newer version.

This preserves the existing `asset_id` for compatibility during migration,
but the version ID becomes the authoritative relationship for new deliveries.

**Requirements:** REQ-003, REQ-011, REQ-013.

#### 2.3 Update catalog reads

Update `backend/src/services/catalog-service.ts` and
`backend/src/services/client-workflow-services.ts` to resolve the current
version and expose a version identifier only where it is useful to the
studio/client contract.

Do not expose storage keys or internal asset IDs.

**Requirements:** REQ-003, REQ-004, REQ-012.

### Phase 3: Editing-request workflow

#### 3.1 Add editing-request service

Add `backend/src/services/editing-request-service.ts`.

The service should support:

- `submit`: client session submits a request for a photograph in its gallery;
- `listForStudio`: authorized staff list requests for a gallery;
- `approve`: authorized staff approve a submitted request;
- `reject`: authorized staff reject a submitted request with a reason;
- `complete`: authorized staff complete an approved request and link a
  resulting version.

Use existing gallery permission policy and access-session checks. Do not add
permission based only on a hidden frontend control.

**Requirements:** REQ-005, REQ-006, REQ-007, REQ-008, REQ-009.

#### 3.2 Define state transitions

Allowed transitions:

- `submitted -> approved`
- `submitted -> rejected`
- `approved -> completed`
- `approved -> rejected` only if a separate explicit cancellation policy is
  added; otherwise reject this transition

Reject:

- approval/rejection of a completed request;
- completion without an approved request;
- completion without a result version;
- multiple completions for one request.

Use database locking and constraints to prevent concurrent double completion.

**Requirements:** REQ-006, REQ-007, REQ-008, REQ-009.

#### 3.3 Add API contracts

Update:

- `backend/src/routes/client.ts`
- `backend/src/routes/galleries.ts`
- `backend/src/services/container.ts`

Suggested API shape:

- `POST /api/galleries/:galleryId/photos/:photoId/editing-requests`
- `POST /api/galleries/:galleryId/photos/:photoId/revisions`
- `POST /api/galleries/:galleryId/photos/:photoId/revisions/:versionId/upload-complete`
- `GET /api/galleries/:galleryId/editing-requests`
- `POST /api/galleries/:galleryId/editing-requests/:requestId/approve`
- `POST /api/galleries/:galleryId/editing-requests/:requestId/reject`
- `POST /api/galleries/:galleryId/editing-requests/:requestId/complete`

Use Zod for request bodies and keep error codes explicit:

- `INVALID_EDITING_REQUEST`
- `EDITING_REQUEST_NOT_FOUND`
- `INVALID_EDITING_REQUEST_STATE`
- `EDITING_REQUEST_ALREADY_COMPLETED`

The completion endpoint must accept a `photographVersionId`, not a file
reference or storage key.

The revision upload endpoint must accept `editingRequestId`. The server must
verify that the request is approved and belongs to the same gallery/photo
before issuing an upload capability.

**Requirements:** REQ-005, REQ-006, REQ-007, REQ-008, REQ-012.

### Phase 4: Frontend integration

#### 4.1 Extend API types and calls

Update `mj_shoot-it/src/lib/api.ts` with:

- `EditingRequestRecord`
- `PhotographVersionRecord`
- submit/list/approve/reject/complete calls
- explicit request state and version ID types

Do not infer request status from feedback text or `request_type`.

**Requirements:** REQ-006, REQ-012.

#### 4.2 Client request experience

Update `mj_shoot-it/src/features/client-gallery/ClientGalleryPages.tsx`:

- show a concise request action for a photograph;
- submit the request against the current photograph identity;
- show submitted, approved, rejected, and completed state;
- preserve the existing general feedback flow.

Keep the existing image-first layout. Avoid adding a second large explanatory
panel.

**Requirements:** REQ-005, REQ-006, REQ-012.

#### 4.3 Studio request experience

Update `mj_shoot-it/src/features/studio/pages/PhotographerGalleryDetailPage.tsx`
and relevant gallery workspace components:

- show a compact request queue;
- show request state, photograph, message, and decision;
- provide approve/reject actions;
- provide completion action only after a new version exists;
- show version number and current-version marker.

Do not expose the client access secret, PIN, or storage key.

**Requirements:** REQ-007, REQ-008, REQ-012.

### Phase 5: Verification and migration safety

#### 5.1 Backend unit and database tests

Add focused tests in:

- `backend/tests/application-services.test.ts`
- `backend/tests/database/gallery-journey.test.ts`
- `backend/tests/database/photo-pipeline.test.ts`
- `backend/tests/proofing-and-delivery.test.ts`

Cover:

- version numbering and current-version uniqueness;
- previous version remains queryable;
- concurrent completion cannot create two versions;
- invalid state transitions;
- request submission through an active client session;
- unauthorized studio action;
- delivery retains the prepared version;
- existing feedback and selection behavior remains unchanged.

**Requirements:** REQ-001 through REQ-013.

#### 5.2 Frontend browser tests

Add or update:

- `mj_shoot-it/tests/client-send-picks.spec.ts`
- `mj_shoot-it/tests/gallery-action-controls.spec.ts`
- `mj_shoot-it/tests/studio-delivery-flow.spec.ts`
- `mj_shoot-it/tests/accessibility-audit.spec.ts`

Verify:

- mobile and desktop layouts;
- keyboard access;
- visible focus;
- WCAG A/AA automated checks;
- loading, error, retry, submitted, rejected, and completed states;
- no horizontal overflow.

**Requirements:** REQ-005, REQ-006, REQ-007, REQ-008, REQ-012.

#### 5.3 Migration verification

Before deployment:

- apply the new migration to an empty database;
- apply it to a database containing existing photos, assets, feedback,
  selections, and deliveries;
- verify existing rows remain usable;
- verify no existing delivery silently changes its version.

Run:

- `npm run lint --prefix backend`
- `npm run test --prefix backend`
- `npm run test:database --prefix backend`
- `npm run typecheck --prefix mj_shoot-it`
- targeted Playwright tests

Do not claim database verification passed unless it was run against a real
PostgreSQL test database.

**Requirements:** REQ-013.

## Task breakdown

- [ ] T001 [Plan:1.1] Create the additive migration
  `backend/src/db/migrations/034_editing_requests_and_photograph_versions.sql`.
- [ ] T002 [Plan:1.1] Add PostgreSQL constraints and transition trigger for
  current versions and request states.
- [ ] T003 [Plan:1.2] Update `backend/src/db/schema.ts` for test databases.
- [ ] T004 [Plan:1.2] Add domain types in `backend/src/domain/index.ts`.
- [ ] T005 [Plan:2.1] Add version creation to
  `backend/src/services/photo-service.ts`.
- [ ] T006 [Plan:2.1] Add a staged revision upload flow that verifies an
  approved editing request and preserves the prior current version on failure.
- [ ] T007 [Plan:2.1] Update upload-completion tests to verify monotonic
  version numbers and stable logical photo IDs.
- [ ] T008 [Plan:2.2] Add `photograph_version_id` to delivery items through
  an additive migration.
- [ ] T009 [Plan:2.2] Update `backend/src/services/delivery-service.ts` to
  persist and verify prepared versions.
- [ ] T010 [Plan:2.3] Update catalog and client workflow reads to resolve
  current versions without exposing storage keys.
- [ ] T011 [Plan:3.1] Add
  `backend/src/services/editing-request-service.ts`.
- [ ] T012 [Plan:3.2] Implement database-locked request transitions.
- [ ] T013 [Plan:3.3] Add Zod request schemas and routes in
  `backend/src/routes/client.ts` and `backend/src/routes/galleries.ts`.
- [ ] T014 [Plan:3.3] Register the editing-request service in
  `backend/src/services/container.ts`.
- [ ] T015 [Plan:4.1] Add request/version types and API calls in
  `mj_shoot-it/src/lib/api.ts`.
- [ ] T016 [Plan:4.2] Add client request submission and state presentation to
  `mj_shoot-it/src/features/client-gallery/ClientGalleryPages.tsx`.
- [ ] T017 [Plan:4.3] Add studio request queue and actions to
  `mj_shoot-it/src/features/studio/pages/PhotographerGalleryDetailPage.tsx`.
- [ ] T018 [Plan:5.1] Add backend unit tests for state transitions and
  authorization.
- [ ] T019 [Plan:5.1] Add PostgreSQL tests for version invariants and delivery
  continuity.
- [ ] T020 [Plan:5.2] Add mobile/desktop browser tests and Axe checks.
- [ ] T021 [Plan:5.3] Run migration, backend, frontend, and targeted browser
  verification.

## Requirement mapping

| Requirement | Plan items | Implementation evidence |
|---|---|---|
| REQ-001 | 1.1, 1.2, 2.1 | `photograph_versions`, `photo-service.ts`, version tests |
| REQ-002 | 1.1, 1.2, 2.1 | version number/actor/time constraints and version records |
| REQ-003 | 1.1, 2.1, 2.3 | current-version constraint and resolver |
| REQ-004 | 1.1, 2.1, 2.3 | immutable version rows and historical read tests |
| REQ-005 | 3.1, 3.3, 4.2 | client submit route/service and gallery UI |
| REQ-006 | 1.1, 1.2, 3.1, 3.2, 3.3, 4.1, 4.2 | explicit request status model and UI |
| REQ-007 | 3.1, 3.2, 3.3, 4.3 | permission checks and studio actions |
| REQ-008 | 3.1, 3.2, 3.3, 4.3 | completion endpoint and version linkage |
| REQ-009 | 1.1, 3.2, 3.3 | database uniqueness/locking and completion tests |
| REQ-010 | 2.1, 2.2 | approved-request version creation and delivery preparation |
| REQ-011 | 2.2, 5.1 | delivery version ID and continuity tests |
| REQ-012 | 2.3, 3.3, 4.1, 4.2, 4.3 | safe API fields and accessible UI |
| REQ-013 | 2.2, 5.1, 5.2, 5.3 | compatibility tests and migration verification |

## Remaining decision

Before implementation begins, confirm whether the first editing-request
workflow should be:

1. **Current-client-only**, as this plan assumes; or
2. **Family-participant-capable**, requiring a separate participant and
   original-client approval model.

The second option is a different, larger scope and should be planned
separately.
