-- Record which channel the gallery owner used to hand the client link over
-- (copy, QR, WhatsApp, text or email draft). This is the owner's own action,
-- not client tracking: nothing is learned about whether the client opened it.
ALTER TABLE studio_access_events DROP CONSTRAINT studio_access_events_event_type_check;
ALTER TABLE studio_access_events ADD CONSTRAINT studio_access_events_event_type_check CHECK (event_type IN (
  'invitation_created', 'invitation_revoked', 'invitation_expired', 'invitation_accepted',
  'gallery_shared', 'gallery_role_changed', 'gallery_unshared',
  'client_invitation_sent',
  'client_access_issued', 'client_access_replaced', 'client_access_revoked', 'client_access_expired',
  'client_link_shared'
));
