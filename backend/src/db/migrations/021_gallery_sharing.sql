-- Phase 2: let a gallery owner share a gallery with studio members.
-- The old UNIQUE (gallery_id, role) allowed only one collaborator and one
-- uploader per gallery. Keep exactly one owner, allow several of the others.
ALTER TABLE gallery_members DROP CONSTRAINT IF EXISTS gallery_members_gallery_id_role_key;
CREATE UNIQUE INDEX gallery_members_one_owner ON gallery_members (gallery_id) WHERE role = 'owner';

-- History of gallery sharing, kept in the same append-only log as invitations.
ALTER TABLE studio_access_events ADD COLUMN gallery_id UUID;
ALTER TABLE studio_access_events DROP CONSTRAINT studio_access_events_event_type_check;
ALTER TABLE studio_access_events ADD CONSTRAINT studio_access_events_event_type_check CHECK (event_type IN (
  'invitation_created', 'invitation_revoked', 'invitation_expired', 'invitation_accepted',
  'gallery_shared', 'gallery_role_changed', 'gallery_unshared'
));
CREATE INDEX studio_access_events_gallery ON studio_access_events (gallery_id, created_at DESC) WHERE gallery_id IS NOT NULL;
