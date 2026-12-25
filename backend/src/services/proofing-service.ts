import type { PhotographerContext } from '../auth/context.js';
import { ensureGalleryPermission } from '../application/policies/gallery.policy.js';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';
import { inTransaction, resolveGalleryMembership, type Database } from './service-common.js';

export type ProofingReviewStatus = 'pending' | 'approved' | 'needs_revision';

export class ProofingService {
  constructor(private readonly database: Database) {}

  async setReview(
    actor: PhotographerContext,
    galleryId: string,
    photoId: string,
    status: Exclude<ProofingReviewStatus, 'pending'>,
    note?: string | null,
  ) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'proofing.review');

    const normalizedNote = note?.trim() || null;
    if (status === 'needs_revision' && !normalizedNote) {
      throw new ValidationError('REVISION_NOTE_REQUIRED', 'A revision note is required when a photograph needs revision.');
    }
    if (normalizedNote && normalizedNote.length > 2000) {
      throw new ValidationError('INVALID_REVISION_NOTE', 'Revision note must be 2000 characters or fewer.');
    }

    return inTransaction(this.database, async (transaction) => {
      // Prepare, release and review use the gallery row as their common lock.
      await transaction.query('SELECT id FROM galleries WHERE id = $1 FOR UPDATE', [galleryId]);
      const released = await transaction.query(`SELECT di.id FROM gallery_delivery_items di
        JOIN gallery_deliveries d ON d.id = di.delivery_id
        WHERE d.gallery_id = $1 AND di.photo_id = $2 AND d.released_at IS NOT NULL`, [galleryId, photoId]);
      if (released.rows[0]) throw new ConflictError('DELIVERY_ALREADY_RELEASED', 'This photograph is in a released delivery. Its approval cannot be changed.');
      const result = await transaction.query(`
        INSERT INTO gallery_proofing_reviews (id, gallery_id, photo_id, status, note, reviewed_by, reviewed_at)
        SELECT gen_random_uuid(), $1, p.id, $3, $4, $5, NOW()
          FROM photos p
          JOIN gallery_current_selections cs ON cs.gallery_id = p.gallery_id AND cs.status = 'submitted'
          JOIN gallery_selection_items si ON si.gallery_selection_id = cs.selection_id
            AND si.photo_id = p.id AND si.selected = TRUE
         WHERE p.id = $2 AND p.gallery_id = $1 AND p.deleted_at IS NULL AND p.status = 'active'
        ON CONFLICT (gallery_id, photo_id)
        DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note,
                      reviewed_by = EXCLUDED.reviewed_by, reviewed_at = EXCLUDED.reviewed_at,
                      updated_at = NOW()
        RETURNING id, gallery_id AS "galleryId", photo_id AS "photoId",
                  status, note, reviewed_by AS "reviewedBy", reviewed_at AS "reviewedAt",
                  updated_at AS "updatedAt"`,
        [galleryId, photoId, status, normalizedNote, actor.userId],
      );

      if (!result.rows[0]) {
        throw new NotFoundError('SELECTED_PHOTO_NOT_FOUND', 'Photo is not part of the submitted client selection.');
      }
      return result.rows[0];
    });
  }

  /**
   * Approve the client's sent selection. From then on the photographs the client
   * did not choose are hidden from the client (kept, not deleted).
   */
  async approveSelection(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'proofing.review');
    return inTransaction(this.database, async (transaction) => {
      await transaction.query('SELECT id FROM galleries WHERE id = $1 FOR UPDATE', [galleryId]);
      const current = await transaction.query<{ selection_id: string; status: string }>(
        'SELECT selection_id, status FROM gallery_current_selections WHERE gallery_id = $1', [galleryId]);
      if (current.rows[0]?.status !== 'submitted') {
        throw new ConflictError('SELECTION_NOT_SUBMITTED', 'The client has not sent a selection yet.');
      }
      const selectionId = current.rows[0].selection_id;
      const count = await transaction.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM gallery_selection_items WHERE gallery_selection_id = $1 AND selected = TRUE', [selectionId]);
      if (!count.rows[0].count) throw new ConflictError('SELECTION_EMPTY', 'The client selected no photographs.');
      const result = await transaction.query(
        `UPDATE gallery_selections
            SET approved_at = COALESCE(approved_at, NOW()), approved_by = COALESCE(approved_by, $2), updated_at = NOW()
          WHERE id = $1
          RETURNING id, approved_at AS "approvedAt"`, [selectionId, actor.userId]);
      return { ...result.rows[0], selectedCount: count.rows[0].count };
    });
  }

  /** Undo approval: the client sees every photograph again and may revise the selection. */
  async withdrawApproval(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'proofing.review');
    return inTransaction(this.database, async (transaction) => {
      await transaction.query('SELECT id FROM galleries WHERE id = $1 FOR UPDATE', [galleryId]);
      const released = await transaction.query('SELECT 1 FROM gallery_deliveries WHERE gallery_id = $1 AND released_at IS NOT NULL', [galleryId]);
      if (released.rows[0]) throw new ConflictError('DELIVERY_ALREADY_RELEASED', 'The final photographs were already sent, so approval cannot be withdrawn.');
      const result = await transaction.query(
        `UPDATE gallery_selections gs
            SET approved_at = NULL, approved_by = NULL, updated_at = NOW()
           FROM gallery_access ga
          WHERE ga.id = gs.gallery_access_id AND ga.gallery_id = $1 AND gs.approved_at IS NOT NULL
          RETURNING gs.id`, [galleryId]);
      return { withdrawn: result.rowCount ?? 0 };
    });
  }

  async list(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.view');

    const result = await this.database.query(`
      SELECT p.id AS "photoId", p.position, p.filename,
             COALESCE(r.status, 'pending') AS status,
             r.note, r.reviewed_by AS "reviewedBy", r.reviewed_at AS "reviewedAt"
        FROM gallery_current_selections cs
        JOIN gallery_selection_items si ON si.gallery_selection_id = cs.selection_id AND si.selected = TRUE
        JOIN photos p ON p.id = si.photo_id
        LEFT JOIN gallery_proofing_reviews r ON r.gallery_id = p.gallery_id AND r.photo_id = p.id
       WHERE cs.gallery_id = $1 AND cs.status = 'submitted'
         AND p.gallery_id = $1 AND p.deleted_at IS NULL AND p.status = 'active'
       ORDER BY p.position, p.id`, [galleryId]);
    return result.rows;
  }
}
