# Project Relationship Model

**Status:** Database model and authenticated project API implemented; frontend project workflows remain  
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
7. Project visibility is least-privilege: studio owners/admins can manage studio projects; other studio members can see a project only when they are explicitly assigned to at least one gallery in it. Client status does not grant access to unrelated projects.
8. No public discovery or social-platform identity is part of this model.

## Candidate relational shape

- `projects`: implemented in migration `018_project_relationship_model.sql` with id, studio_id, client_id, name, status and timestamps. A project always belongs to one existing client in one studio.
- `galleries.project_id`: nullable and backward-compatible. A composite foreign key enforces that linked gallery, project, studio and client all match.
- One client may have multiple projects; one project may contain multiple galleries.
- `project_participants`: deferred until participant types and permissions are confirmed. Do not use a polymorphic subject column without database-enforced identity constraints.

A project may use a composite unique key such as `(id, studio_id, client_id)`; the gallery-to-project foreign key should include the matching studio and client columns. This prevents a gallery being attached to a project belonging to another studio or client even if application validation is bypassed.

## Authorization boundaries

- Project create, update and gallery linking/unlinking: studio owner/admin only, verified against the current database membership on each request.
- Project read: studio owners/admins can read studio projects; other studio members can read only projects containing a gallery to which they have gallery membership.
- Gallery details returned by a project read are filtered to galleries for which the requesting member has gallery membership. Project access does not expand gallery access.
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

## Verification coverage

1. One client can own multiple projects in the same studio without duplicate client rows.
2. A project cannot reference a client from another studio.
3. A gallery cannot link to a project from another studio.
4. A gallery cannot link to a project for a different client.
5. Existing galleries with no project remain usable.
6. Project participation does not grant gallery access or downloads by itself.
7. Existing client gallery access, selection, proofing and delivery tests remain green.
8. Non-manager studio members cannot create or modify projects.
9. Members without linked gallery membership cannot discover a project.
10. Galleries cannot be silently reassigned between projects; explicit unlink is required.
11. Archived projects cannot receive galleries.

## Decisions and implementation boundary

- A real assignment may contain multiple galleries, such as proofing and final delivery collections.
- A project requires an existing client. Internal/unassigned projects are not included in this first model.
- Project-level participants are not implemented. Gallery access remains the only external client access authority; studio membership remains the internal staff authority.
- The first implementation establishes database relationships only. Project CRUD, listing, linking workflows and project-level authorization are separate application tasks.
- Migration `018` is additive. Existing galleries remain unassigned; deleting a project clears only its gallery links and does not delete galleries.

Do not implement `project_participants` until concrete participant types and permissions are established.
