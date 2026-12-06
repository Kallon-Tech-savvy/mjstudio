# Project Relationship Model

**Status:** Proposed; implementation must follow workflow validation  
**Branch:** `feat/project-relationship-model`  
**Baseline:** `ec7aada839c93671e1da326b933be271d272da0c`

## Problem

The current domain is studio → client → gallery → photo/delivery. A project entity is not present in the migration set. Projects should only be introduced if they represent a real photographer assignment that groups work beyond a single gallery.

The existing schema already protects important invariants:
- Every client belongs to one studio.
- Every gallery belongs to one studio and one client.
- A gallery's client cannot be changed through its gallery access grants.
- Gallery access and client sessions are separate from photographer studio membership.

The project model must extend these invariants, not replace them.

## Proposed domain contract

1. A project belongs to exactly one studio.
2. A project is associated with at most one client record in that studio. A project may be internal/unassigned only if the validated workflow requires it.
3. A client can have many projects within the same studio. Do not create a new client record for each assignment.
4. A project may group multiple galleries when the photographer's workflow requires separate proofing or delivery galleries for one assignment.
5. A gallery remains independently scoped to its existing client. Linking a gallery to a project must not grant project participants access to that gallery.
6. Internal studio membership and external client/gallery access remain separate authorization authorities.
7. Project participation is explicit and least-privilege. Studio membership alone must not silently grant access to every project; client status must not grant access to unrelated projects.
8. No public discovery or social-platform identity is part of this model.

## Candidate relational shape

- `projects`: id, studio_id, client_id (nullable only if internal projects are confirmed), name, status, timestamps.
- `galleries.project_id`: nullable initially for backward compatibility. A composite relationship must ensure the gallery and project share the same studio and client.
- `project_participants`: defer until participant types and required permissions are confirmed. Do not use a polymorphic subject column without database-enforced identity constraints.

A project may use a composite unique key such as `(id, studio_id, client_id)`; the gallery-to-project foreign key should include the matching studio and client columns. This prevents a gallery being attached to a project belonging to another studio or client even if application validation is bypassed.

## Authorization boundaries

- Project read/write: explicit project permission evaluated server-side on every request.
- Gallery read/write: existing gallery policies remain authoritative.
- Client gallery access: existing `gallery_access` and `client_sessions` remain authoritative.
- Project participation does not imply gallery download, selection, feedback, or invitation rights.
- A project participant cannot cross studio boundaries.
- Revoking a project participant must not mutate historical client gallery access or erase project history.

## Migration safety

- Additive migration only; do not rewrite or renumber deployed migrations.
- Existing galleries remain unassigned to a project.
- Do not infer or merge clients by matching names, email addresses, or phone numbers.
- Preserve all current gallery/client access rows and selection/delivery history.
- Enforce same-studio and same-client relationships in PostgreSQL, not only in services.
- Add indexes for project lookup and participant authorization.
- Rollback must not delete project records or change existing gallery/client ownership.

## Required tests before implementation is complete

1. One client can own multiple projects in the same studio without duplicate client rows.
2. A project cannot reference a client from another studio.
3. A gallery cannot link to a project from another studio.
4. A gallery cannot link to a project for a different client.
5. Existing galleries with no project remain usable.
6. Project participation does not grant gallery access or downloads by itself.
7. Existing client gallery access, selection, proofing and delivery tests remain green.
8. Concurrent project creation/linking does not bypass uniqueness or scope constraints.

## Workflow questions to settle before the migration

- Can one real assignment contain multiple galleries, or is a project simply another name for a gallery?
- Can a project exist before a client is known, or without a client?
- Which people need project-level access: studio staff, the client, named external collaborators, or some combination?
- Which actions are genuinely project-scoped rather than already gallery-scoped?

Do not implement `project_participants` until these questions have concrete workflow answers. The database relationship between projects, clients and galleries can be built independently of participant invitations.
