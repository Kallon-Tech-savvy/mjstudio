import { randomUUID } from 'node:crypto';
import type { ClientContext, PhotographerContext } from '../auth/context.js';
import { ensureGalleryPermission } from '../application/policies/gallery.policy.js';
import { canReadClientGallery } from '../application/policies/client-gallery.policy.js';
import { ForbiddenError, NotFoundError } from '../errors.js';
import { inTransaction, resolveGalleryMembership, type Database } from './service-common.js';

type Queryable = { query: Database['query'] };

/**
 * Per-photograph permission for the studio to show a client's photo in its
 * portfolio. This only records consent: no public URL or page exists, and
 * approval can come only from the client's own session.
 */
export class PortfolioConsentService {
  constructor(private readonly database: Database) {}

  /** The photographs this client has approved (everything else is not approved). */
  async listForClient(client: ClientContext) {
    canReadClientGallery(client, client.galleryId);
    const result = await this.database.query(
      `SELECT photo_id AS "photoId", decided_at AS "decidedAt"
         FROM photo_portfolio_consents WHERE gallery_id = $1 AND status = 'approved'
        ORDER BY decided_at DESC`, [client.galleryId]);
    return result.rows;
  }

  async setForClient(client: ClientContext, photoId: string, approved: boolean) {
    canReadClientGallery(client, client.galleryId);
    return inTransaction(this.database, async (transaction) => {
      await this.assertCurrentGrant(transaction, client);
      const photo = await transaction.query(
        `SELECT id FROM photos WHERE id = $1 AND gallery_id = $2 AND deleted_at IS NULL AND status = 'active'`,
        [photoId, client.galleryId]);
      if (!photo.rows[0]) throw new NotFoundError('PHOTO_NOT_FOUND', 'Photograph not found.');
      const status = approved ? 'approved' : 'withdrawn';
      await this.write(transaction, client.galleryId, photoId, status, 'client', null);
      return { photoId, approved };
    });
  }

  /** Owner view: photographs currently approved for portfolio use. */
  async listForStudio(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'portfolio.consent.manage');
    const result = await this.database.query(
      `SELECT c.photo_id AS "photoId", p.filename AS "filename", c.decided_at AS "decidedAt"
         FROM photo_portfolio_consents c JOIN photos p ON p.id = c.photo_id
         JOIN galleries g ON g.id = c.gallery_id
        WHERE c.gallery_id = $1 AND g.studio_id = $2 AND c.status = 'approved' AND p.deleted_at IS NULL
        ORDER BY c.decided_at DESC`, [galleryId, actor.studioId]);
    return result.rows;
  }

  /** The studio may only withdraw (e.g. the client asked), never approve for the client. */
  async withdrawForStudio(actor: PhotographerContext, galleryId: string, photoId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'portfolio.consent.manage');
    return inTransaction(this.database, async (transaction) => {
      const current = await transaction.query(
        `SELECT 1 FROM photo_portfolio_consents c JOIN galleries g ON g.id = c.gallery_id
          WHERE c.gallery_id = $1 AND c.photo_id = $2 AND g.studio_id = $3 AND c.status = 'approved' FOR UPDATE OF c`,
        [galleryId, photoId, actor.studioId]);
      if (!current.rows[0]) throw new NotFoundError('PORTFOLIO_CONSENT_NOT_FOUND', 'This photograph is not approved for the portfolio.');
      await this.write(transaction, galleryId, photoId, 'withdrawn', 'studio', actor.userId);
      return { photoId, approved: false };
    });
  }

  private async write(transaction: Queryable, galleryId: string, photoId: string, status: 'approved' | 'withdrawn', decidedBy: 'client' | 'studio', userId: string | null) {
    const existing = await transaction.query(
      'SELECT status FROM photo_portfolio_consents WHERE gallery_id = $1 AND photo_id = $2 FOR UPDATE', [galleryId, photoId]);
    const before = existing.rows[0]?.status as string | undefined;
    if ((before ?? 'withdrawn') === status) return; // already so; keep the history free of repeats
    await transaction.query(
      `INSERT INTO photo_portfolio_consents (id, gallery_id, photo_id, status, decided_by)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (gallery_id, photo_id) DO UPDATE
         SET status = EXCLUDED.status, decided_by = EXCLUDED.decided_by, decided_at = NOW(), updated_at = NOW()`,
      [randomUUID(), galleryId, photoId, status, decidedBy]);
    await transaction.query(
      `INSERT INTO portfolio_consent_events (id, gallery_id, photo_id, action, decided_by, actor_user_id)
       VALUES ($1,$2,$3,$4,$5,$6)`, [randomUUID(), galleryId, photoId, status, decidedBy, userId]);
  }

  private async assertCurrentGrant(queryable: Queryable, client: ClientContext) {
    // Gallery, then access: the same lock order as link replacement.
    await queryable.query('SELECT id FROM galleries WHERE id = $1 FOR SHARE', [client.galleryId]);
    const result = await queryable.query(
      `SELECT 1 FROM client_sessions cs JOIN gallery_access ga ON ga.id = cs.gallery_access_id
         JOIN galleries g ON g.id = ga.gallery_id
        WHERE cs.id = $1 AND ga.id = $2 AND ga.gallery_id = $3 AND cs.revoked_at IS NULL AND ga.revoked_at IS NULL
          AND g.archived_at IS NULL AND g.publication_status = 'published'
          AND (g.expires_at IS NULL OR g.expires_at > NOW()) AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
          AND (ga.expires_at IS NULL OR ga.expires_at > NOW())
        FOR SHARE OF ga`,
      [client.clientSessionId, client.galleryAccessId, client.galleryId]);
    if (!result.rows[0]) throw new ForbiddenError('INVALID_GALLERY_ACCESS');
  }
}
