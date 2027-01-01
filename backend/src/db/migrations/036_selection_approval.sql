-- Photographer-owned selection approval and send-back transitions.
ALTER TABLE gallery_selections
  ADD COLUMN IF NOT EXISTS sent_back_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sent_back_reason TEXT,
  ADD COLUMN IF NOT EXISTS sent_back_by UUID REFERENCES users(id);

ALTER TABLE gallery_selections
  DROP CONSTRAINT IF EXISTS gallery_selections_sent_back_complete;

ALTER TABLE gallery_selections
  ADD CONSTRAINT gallery_selections_sent_back_complete
  CHECK (
    (sent_back_at IS NULL AND sent_back_reason IS NULL AND sent_back_by IS NULL)
    OR
    (sent_back_at IS NOT NULL AND sent_back_reason IS NOT NULL AND sent_back_by IS NOT NULL)
  );

CREATE OR REPLACE VIEW gallery_current_selections AS
SELECT DISTINCT ON (a.gallery_id)
       a.gallery_id,
       s.id AS selection_id,
       s.gallery_access_id,
       s.status,
       s.submitted_at,
       s.approved_at,
       s.sent_back_at,
       s.sent_back_reason,
       s.sent_back_by
  FROM gallery_selections s
  JOIN gallery_access a ON a.id = s.gallery_access_id
 ORDER BY a.gallery_id,
          (s.status = 'submitted') DESC,
          s.submitted_at DESC NULLS LAST,
          (a.revoked_at IS NULL AND (a.expires_at IS NULL OR a.expires_at > NOW())) DESC,
          a.created_at DESC,
          s.id;
