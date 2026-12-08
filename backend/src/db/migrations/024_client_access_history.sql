-- Record the lifecycle of a gallery's client access link (issue, replace, revoke,
-- lapse) in the same append-only log as invitations and gallery sharing.
ALTER TABLE studio_access_events ADD COLUMN details JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE studio_access_events DROP CONSTRAINT studio_access_events_event_type_check;
ALTER TABLE studio_access_events ADD CONSTRAINT studio_access_events_event_type_check CHECK (event_type IN (
  'invitation_created', 'invitation_revoked', 'invitation_expired', 'invitation_accepted',
  'gallery_shared', 'gallery_role_changed', 'gallery_unshared',
  'client_invitation_sent',
  'client_access_issued', 'client_access_replaced', 'client_access_revoked', 'client_access_expired'
));
