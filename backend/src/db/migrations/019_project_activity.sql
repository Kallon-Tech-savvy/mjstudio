-- Append-only history of important project changes: who changed what, and when.
-- Events never grant access to anything; they only record relationship changes.

ALTER TABLE projects
  ADD CONSTRAINT uq_projects_id_studio UNIQUE (id, studio_id);

CREATE TABLE project_events (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL,
  studio_id UUID NOT NULL,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL
    CHECK (event_type IN (
      'project_created',
      'project_renamed',
      'project_status_changed',
      'gallery_linked',
      'gallery_unlinked'
    )),
  -- Kept without a foreign key so the history survives gallery deletion.
  gallery_id UUID,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- The composite key makes studio matching a database invariant.
  CONSTRAINT fk_project_events_project_studio
    FOREIGN KEY (project_id, studio_id)
    REFERENCES projects (id, studio_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_project_events_project_created
  ON project_events (project_id, created_at DESC, id);
