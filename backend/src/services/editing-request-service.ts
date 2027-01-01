import { randomUUID } from 'node:crypto';
import type { ClientContext, PhotographerContext } from '../auth/context.js';
import { ensureGalleryPermission } from '../application/policies/gallery.policy.js';
import { canReadClientGallery } from '../application/policies/client-gallery.policy.js';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';
import { inTransaction, resolveGalleryMembership, type Database } from './service-common.js';

export type EditingRequestType = 'note' | 'review' | 'retouch';
export type EditingRequestStatus = 'submitted' | 'approved' | 'rejected' | 'completed';

export class EditingRequestService {
  constructor(private readonly database: Database, private readonly createId: () => string = randomUUID) {}

  async submit(client: ClientContext, photoId: string, message: string, requestType: EditingRequestType = 'retouch') {
    canReadClientGallery(client, client.galleryId);
    const normalized = message.trim();
    if (!normalized) throw new ValidationError('EDITING_REQUEST_MESSAGE_REQUIRED', 'Add a message for this editing request.');
    if (normalized.length > 5000) throw new ValidationError('INVALID_EDITING_REQUEST', 'Editing request must be 5000 characters or fewer.');
    if (!['note', 'review', 'retouch'].includes(requestType)) throw new ValidationError('INVALID_EDITING_REQUEST', 'Choose a supported request type.');

    return inTransaction(this.database, async (transaction) => {
      await this.assertCurrentGrant(transaction, client);
      const photo = await transaction.query(
        `SELECT id FROM photos WHERE id = $1 AND gallery_id = $2
          AND deleted_at IS NULL AND status = 'active'`,
        [photoId, client.galleryId],
      );
      if (!photo.rows[0]) throw new NotFoundError('PHOTO_NOT_FOUND', 'Photo not found.');
      const result = await transaction.query(
        `INSERT INTO editing_requests (
           id, gallery_id, photo_id, gallery_access_id, request_type, message
         ) VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING id, gallery_id AS "galleryId", photo_id AS "photoId",
                   request_type AS "requestType", message, status,
                   created_at AS "createdAt", updated_at AS "updatedAt"`,
        [this.createId(), client.galleryId, photoId, client.galleryAccessId, requestType, normalized],
      );
      return result.rows[0];
    });
  }

  async listForStudio(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.view');
    const result = await this.database.query(
      `SELECT er.id, er.gallery_id AS "galleryId", er.photo_id AS "photoId",
              p.position, p.filename, er.request_type AS "requestType",
              er.message, er.status, er.decision_note AS "decisionNote",
              er.decided_by_user_id AS "decidedByUserId",
              er.decided_at AS "decidedAt",
              er.completed_by_user_id AS "completedByUserId",
              er.completed_at AS "completedAt",
              er.result_version_id AS "resultVersionId",
              er.created_at AS "createdAt", er.updated_at AS "updatedAt"
         FROM editing_requests er JOIN photos p ON p.id = er.photo_id
        WHERE er.gallery_id = $1
        ORDER BY er.created_at, er.id`,
      [galleryId],
    );
    return result.rows;
  }

  async listForClient(client: ClientContext, galleryId: string) {
    canReadClientGallery(client, galleryId);
    return inTransaction(this.database, async (transaction) => {
      await this.assertCurrentGrant(transaction, client);
      const result = await transaction.query(
        `SELECT er.id, er.photo_id AS "photoId", er.request_type AS "requestType",
                er.message, er.status, er.decision_note AS "decisionNote",
                er.decided_at AS "decidedAt", er.completed_at AS "completedAt",
                er.result_version_id AS "resultVersionId",
                er.created_at AS "createdAt", er.updated_at AS "updatedAt"
           FROM editing_requests er
          WHERE er.gallery_id = $1 AND er.gallery_access_id = $2
          ORDER BY er.created_at DESC, er.id`,
        [galleryId, client.galleryAccessId],
      );
      return result.rows;
    });
  }

  async approve(actor: PhotographerContext, galleryId: string, requestId: string) {
    return this.decide(actor, galleryId, requestId, 'approved');
  }

  async reject(actor: PhotographerContext, galleryId: string, requestId: string, reason: string) {
    const normalized = reason.trim();
    if (!normalized) throw new ValidationError('EDITING_REQUEST_REJECTION_REQUIRED', 'Add a reason before rejecting this request.');
    if (normalized.length > 2000) throw new ValidationError('INVALID_EDITING_REQUEST_REJECTION', 'Rejection reason must be 2000 characters or fewer.');
    return this.decide(actor, galleryId, requestId, 'rejected', normalized);
  }

  async complete(actor: PhotographerContext, galleryId: string, requestId: string, versionId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'proofing.review');
    return inTransaction(this.database, async (transaction) => {
      await transaction.query('SELECT id FROM galleries WHERE id = $1 FOR UPDATE', [galleryId]);
      const request = await transaction.query(
        `SELECT id, photo_id, status FROM editing_requests
          WHERE id = $1 AND gallery_id = $2 FOR UPDATE`,
        [requestId, galleryId],
      );
      if (!request.rows[0]) throw new NotFoundError('EDITING_REQUEST_NOT_FOUND', 'Editing request not found.');
      if (request.rows[0].status !== 'approved') {
        throw new ConflictError('EDITING_REQUEST_NOT_APPROVED', 'Only an approved editing request can be completed.');
      }
      const version = await transaction.query(
        `SELECT id FROM photograph_versions
          WHERE id = $1 AND editing_request_id = $2 AND photo_id = $3 AND status = 'ready'`,
        [versionId, requestId, request.rows[0].photo_id],
      );
      if (!version.rows[0]) throw new ConflictError('EDITING_REQUEST_VERSION_INVALID', 'The result version is not ready for this approved request.');
      const result = await transaction.query(
        `UPDATE editing_requests
            SET status = 'completed', result_version_id = $2,
                completed_by_user_id = $3, completed_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND status = 'approved'
          RETURNING id, status, result_version_id AS "resultVersionId",
                    completed_at AS "completedAt", updated_at AS "updatedAt"`,
        [requestId, versionId, actor.userId],
      );
      if (!result.rows[0]) throw new ConflictError('EDITING_REQUEST_ALREADY_COMPLETED', 'This editing request has already been completed.');
      return result.rows[0];
    });
  }

  private async decide(actor: PhotographerContext, galleryId: string, requestId: string, status: 'approved' | 'rejected', reason?: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'proofing.review');
    return inTransaction(this.database, async (transaction) => {
      await transaction.query('SELECT id FROM galleries WHERE id = $1 FOR UPDATE', [galleryId]);
      const request = await transaction.query(
        `SELECT id, status FROM editing_requests
          WHERE id = $1 AND gallery_id = $2 FOR UPDATE`,
        [requestId, galleryId],
      );
      if (!request.rows[0]) throw new NotFoundError('EDITING_REQUEST_NOT_FOUND', 'Editing request not found.');
      if (request.rows[0].status !== 'submitted') {
        throw new ConflictError('EDITING_REQUEST_NOT_SUBMITTED', 'Only a submitted editing request can be approved or rejected.');
      }
      const result = await transaction.query(
        `UPDATE editing_requests
            SET status = $2, decision_note = $3,
                decided_by_user_id = $4, decided_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND status = 'submitted'
          RETURNING id, status, decision_note AS "decisionNote",
                    decided_at AS "decidedAt", updated_at AS "updatedAt"`,
        [requestId, status, status === 'rejected' ? reason : null, actor.userId],
      );
      if (!result.rows[0]) throw new ConflictError('EDITING_REQUEST_ALREADY_DECIDED', 'This editing request has already been decided.');
      return result.rows[0];
    });
  }

  private async assertCurrentGrant(queryable: { query: Database['query'] }, client: ClientContext) {
    const result = await queryable.query(
      `SELECT 1 FROM client_sessions cs JOIN gallery_access ga ON ga.id = cs.gallery_access_id
        WHERE cs.id = $1 AND ga.id = $2 AND ga.gallery_id = $3
          AND cs.revoked_at IS NULL AND ga.revoked_at IS NULL
          AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
          AND (ga.expires_at IS NULL OR ga.expires_at > NOW())`,
      [client.clientSessionId, client.galleryAccessId, client.galleryId],
    );
    if (!result.rows[0]) throw new NotFoundError('GALLERY_NOT_FOUND', 'Gallery not found.');
  }
}
