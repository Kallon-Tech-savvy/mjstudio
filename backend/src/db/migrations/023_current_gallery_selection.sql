-- The selection the studio works from, per gallery.
-- Replacing a client's link starts the client afresh (a new grant, a new empty
-- selection) but must not hide what they already submitted. The studio reads
-- the most recently submitted selection across every grant of the gallery;
-- when nothing was ever submitted it reads the newest active grant's draft.
CREATE VIEW gallery_current_selections AS
SELECT DISTINCT ON (a.gallery_id)
       a.gallery_id,
       s.id AS selection_id,
       s.gallery_access_id,
       s.status,
       s.submitted_at
  FROM gallery_selections s
  JOIN gallery_access a ON a.id = s.gallery_access_id
 ORDER BY a.gallery_id,
          (s.status = 'submitted') DESC,
          s.submitted_at DESC NULLS LAST,
          (a.revoked_at IS NULL AND (a.expires_at IS NULL OR a.expires_at > NOW())) DESC,
          a.created_at DESC,
          s.id;
