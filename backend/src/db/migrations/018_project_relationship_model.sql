-- Introduce projects as assignment containers without changing gallery access.
-- A project is scoped to one studio and one client; multiple galleries may belong
-- to that assignment. Existing galleries remain unassigned until explicitly linked.

ALTER TABLE clients
  ADD CONSTRAINT uq_clients_id_studio UNIQUE (id, studio_id);

CREATE TABLE projects (
  id UUID PRIMARY KEY,
  studio_id UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  client_id UUID NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'completed', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT projects_name_nonempty CHECK (length(trim(name)) > 0),
  CONSTRAINT fk_projects_client_studio
    FOREIGN KEY (client_id, studio_id)
    REFERENCES clients (id, studio_id)
    ON DELETE CASCADE,
  CONSTRAINT uq_projects_id_studio_client
    UNIQUE (id, studio_id, client_id)
);

ALTER TABLE galleries
  ADD COLUMN project_id UUID;

-- The composite FK makes studio and client matching a database invariant.
-- Deleting a project only clears its grouping link; it never deletes galleries.
ALTER TABLE galleries
  ADD CONSTRAINT fk_galleries_project_scope
  FOREIGN KEY (project_id, studio_id, client_id)
  REFERENCES projects (id, studio_id, client_id)
  ON DELETE SET NULL (project_id);

CREATE INDEX idx_projects_studio_client_created
  ON projects (studio_id, client_id, created_at DESC);

CREATE INDEX idx_projects_studio_status_updated
  ON projects (studio_id, status, updated_at DESC);

CREATE INDEX idx_galleries_project_id
  ON galleries (project_id)
  WHERE project_id IS NOT NULL;
