-- Record each time a client invitation email is sent for a gallery.
ALTER TABLE studio_access_events DROP CONSTRAINT studio_access_events_event_type_check;
ALTER TABLE studio_access_events ADD CONSTRAINT studio_access_events_event_type_check CHECK (event_type IN (
  'invitation_created', 'invitation_revoked', 'invitation_expired', 'invitation_accepted',
  'gallery_shared', 'gallery_role_changed', 'gallery_unshared',
  'client_invitation_sent'
));
