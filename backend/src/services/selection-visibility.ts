/**
 * Pass the gallery as a bind parameter (e.g. '$1::uuid'), never a per-row column:
 * the approved selection is then found once per statement instead of once per photo.
 *
 * Once the photographer approves a client's sent selection, photographs that
 * were not selected are hidden from every client view (they are kept, never
 * deleted, and stay visible to the studio, flagged as "not selected").
 */
const approvedSelectionSql = (galleryId: string) =>
  `(SELECT gs.id FROM gallery_current_selections cs
      JOIN gallery_selections gs ON gs.id = cs.selection_id
     WHERE cs.gallery_id = ${galleryId} AND gs.status = 'submitted' AND gs.approved_at IS NOT NULL)`;

/** SQL boolean: the photo may be shown to clients of its gallery. */
export const clientVisiblePhotoSql = (photoId: string, galleryId: string) =>
  `(${approvedSelectionSql(galleryId)} IS NULL OR EXISTS (
      SELECT 1 FROM gallery_selection_items vsi
       WHERE vsi.gallery_selection_id = ${approvedSelectionSql(galleryId)}
         AND vsi.photo_id = ${photoId} AND vsi.selected = TRUE))`;

/** SQL expression for the studio: null (no approval yet), 'selected' or 'not_selected'. */
export const studioSelectionStateSql = (photoId: string, galleryId: string) =>
  `(CASE WHEN ${approvedSelectionSql(galleryId)} IS NULL THEN NULL
         WHEN EXISTS (SELECT 1 FROM gallery_selection_items ssi
                       WHERE ssi.gallery_selection_id = ${approvedSelectionSql(galleryId)}
                         AND ssi.photo_id = ${photoId} AND ssi.selected = TRUE) THEN 'selected'
         ELSE 'not_selected' END)`;

/** SQL expression for the client: review status once approved, otherwise null. */
export const clientReviewStatusSql = (photoId: string, galleryId: string) =>
  `(CASE WHEN ${approvedSelectionSql(galleryId)} IS NULL THEN NULL
         ELSE COALESCE((SELECT rv.status FROM gallery_proofing_reviews rv
                         WHERE rv.gallery_id = ${galleryId} AND rv.photo_id = ${photoId}), 'pending') END)`;
