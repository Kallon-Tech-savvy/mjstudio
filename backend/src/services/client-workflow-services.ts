import { randomUUID } from 'node:crypto';
import type { ClientContext, PhotographerContext } from '../auth/context.js';
import { ensureGalleryPermission } from '../application/policies/gallery.policy.js';
import { canDownloadFromGallery, canReadClientGallery } from '../application/policies/client-gallery.policy.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.js';
import type { PhotoStorage } from './photo-service.js';
import type { JobService } from './job-service.js';
import { inTransaction, resolveGalleryMembership, type Database } from './service-common.js';

function packageLimitError(limit: number) {
  return new ConflictError('SELECTION_LIMIT_REACHED', `Your package includes ${limit} ${limit === 1 ? 'photo' : 'photos'}. To choose more, talk to your photographer.`);
}

export class SelectionService {
  constructor(private readonly database: Database, private readonly createId: () => string = randomUUID) {}

  async getSelection(client: ClientContext) {
    return inTransaction(this.database, async (transaction) => {
      const grant = await this.assertCurrentGrant(transaction, client);
      const selection = await this.ensureSelection(transaction, client);
      // One round trip for the items and the voter count.
      const read = await transaction.query<{ voterCount: number; items: Array<{ photoId: string; selected: boolean; updatedAt: string }> }>(
        `SELECT (SELECT COUNT(DISTINCT gs.id)::int
                   FROM gallery_selections gs JOIN gallery_access ga ON ga.id = gs.gallery_access_id
                  WHERE ga.gallery_id = $2 AND gs.status = 'submitted') AS "voterCount",
                COALESCE((SELECT json_agg(json_build_object('photoId', x.photo_id, 'selected', x.selected, 'updatedAt', x.updated_at) ORDER BY x.position)
                            FROM (SELECT gsi.photo_id, gsi.selected, gsi.updated_at, p.position
                                    FROM gallery_selection_items gsi JOIN photos p ON p.id = gsi.photo_id
                                   WHERE gsi.gallery_selection_id = $1 AND p.gallery_id = $2 AND p.deleted_at IS NULL) x), '[]'::json) AS items`,
        [selection.id, client.galleryId],
      );
      return {
        id: selection.id,
        status: selection.status,
        submittedAt: selection.submitted_at,
        approvedAt: selection.approved_at,
        selectionLimit: grant.selectionLimit,
        createdAt: selection.created_at,
        updatedAt: selection.updated_at,
        voterCount: read.rows[0].voterCount,
        items: read.rows[0].items.map((item) => ({ ...item, updatedAt: new Date(item.updatedAt) })),
      };
    });
  }

  async setSelection(client: ClientContext, photoId: string, selected: boolean) {
    canReadClientGallery(client, client.galleryId);
    if (typeof selected !== 'boolean') throw new ValidationError('INVALID_SELECTION', 'Selection value is invalid.');

    return inTransaction(this.database, async (transaction) => {
      const grant = await this.assertCurrentGrant(transaction, client, true);
      const selection = await this.ensureSelection(transaction, client);
      if (selection.status === 'submitted') {
        throw new ConflictError('SELECTION_ALREADY_SUBMITTED', 'Selection has already been submitted.');
      }
      if (grant.released) {
        throw new ConflictError('SELECTION_ALREADY_SUBMITTED', 'Selection is locked after final delivery.');
      }

      // One round trip: does the photo exist, how many are chosen, is this one already chosen.
      const check = await transaction.query<{ photo_ok: boolean; chosen: number; already: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM photos WHERE id = $1 AND gallery_id = $2 AND deleted_at IS NULL AND status = 'active') AS photo_ok,
                COUNT(*) FILTER (WHERE selected)::int AS chosen,
                COALESCE(BOOL_OR(photo_id = $1 AND selected), FALSE) AS already
           FROM gallery_selection_items WHERE gallery_selection_id = $3`,
        [photoId, client.galleryId, selection.id],
      );
      const { photo_ok, chosen, already } = check.rows[0];
      if (!photo_ok) throw new NotFoundError('PHOTO_NOT_FOUND', 'Photo not found.');
      if (selected && grant.selectionLimit != null && (already ? chosen : chosen + 1) > grant.selectionLimit) {
        throw packageLimitError(grant.selectionLimit);
      }

      // One round trip: both tables change together.
      const result = await transaction.query(
        `WITH legacy AS (
           INSERT INTO photo_selections (id, gallery_access_id, photo_id, selection)
           VALUES ($5, $6, $3, $7)
           ON CONFLICT (gallery_access_id, photo_id)
           DO UPDATE SET selection = EXCLUDED.selection, updated_at = NOW()
         )
         INSERT INTO gallery_selection_items (id, gallery_selection_id, photo_id, selected)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (gallery_selection_id, photo_id)
         DO UPDATE SET selected = EXCLUDED.selected, updated_at = NOW()
         RETURNING id, photo_id AS "photoId", selected, updated_at AS "updatedAt"`,
        [this.createId(), selection.id, photoId, selected, this.createId(), client.galleryAccessId, selected ? 'favourite' : 'neutral'],
      );

      return { ...result.rows[0], status: selection.status };
    });
  }

  async submitSelection(client: ClientContext) {
    canReadClientGallery(client, client.galleryId);
    return inTransaction(this.database, async (transaction) => {
      const grant = await this.assertCurrentGrant(transaction, client, true);
      const selection = await this.ensureSelection(transaction, client);

      if (grant.released) {
        return {
          id: selection.id,
          status: selection.status,
          submittedAt: selection.submitted_at,
          selectedCount: await this.countSelected(transaction, selection.id),
          voterCount: await this.countVoters(transaction, client.galleryId),
        };
      }

      if (grant.selectionLimit != null && (await this.countSelected(transaction, selection.id)) > grant.selectionLimit) {
        throw packageLimitError(grant.selectionLimit);
      }

      const result = await transaction.query(
        `UPDATE gallery_selections
            SET status = 'submitted', submitted_at = NOW(), updated_at = NOW()
          WHERE id = $1
          RETURNING id, status, submitted_at AS "submittedAt"`,
        [selection.id],
      );
      const submitted = result.rows[0];
      if (!submitted) throw new ConflictError('SELECTION_ALREADY_SUBMITTED', 'Selection has already been submitted.');

      return {
        ...submitted,
        selectedCount: await this.countSelected(transaction, selection.id),
        voterCount: await this.countVoters(transaction, client.galleryId),
      };
    });
  }

  /** Take back a sent selection so it can be revised, until the photographer approves it. */
  async reopenSelection(client: ClientContext) {
    canReadClientGallery(client, client.galleryId);
    return inTransaction(this.database, async (transaction) => {
      const grant = await this.assertCurrentGrant(transaction, client, true);
      const selection = await this.ensureSelection(transaction, client);
      if (grant.released || selection.approved_at) {
        throw new ConflictError('SELECTION_APPROVED', 'Your photographer has approved this selection. Talk to your photographer to change it.');
      }
      if (selection.status !== 'submitted') {
        return { id: selection.id, status: selection.status, submittedAt: selection.submitted_at };
      }
      const result = await transaction.query(
        `UPDATE gallery_selections
            SET status = 'draft', submitted_at = NULL, updated_at = NOW()
          WHERE id = $1
          RETURNING id, status, submitted_at AS "submittedAt"`,
        [selection.id],
      );
      return result.rows[0];
    });
  }

  async getSelections(client: ClientContext) {
    const selection = await this.getSelection(client);
    return selection.items;
  }

  private async ensureSelection(queryable: { query: Database['query'] }, client: ClientContext) {
    // All readers/writers hold this row until commit. An edit must re-read a
    // concurrent submission's status before it can change either item table.
    const existing = await queryable.query(
      `SELECT id, status, submitted_at, approved_at, created_at, updated_at
         FROM gallery_selections
        WHERE gallery_access_id = $1 FOR UPDATE`,
      [client.galleryAccessId],
    );
    if (existing.rows[0]) return existing.rows[0];

    const result = await queryable.query(
      `INSERT INTO gallery_selections (id, gallery_access_id)
       VALUES ($1, $2)
       ON CONFLICT (gallery_access_id) DO UPDATE SET updated_at = gallery_selections.updated_at
       RETURNING id, status, submitted_at, approved_at, created_at, updated_at`,
      [this.createId(), client.galleryAccessId],
    );
    return result.rows[0];
  }

  private async countSelected(queryable: { query: Database['query'] }, selectionId: string) {
    const result = await queryable.query(
      'SELECT COUNT(*)::int AS count FROM gallery_selection_items WHERE gallery_selection_id = $1 AND selected = TRUE',
      [selectionId],
    );
    return result.rows[0].count;
  }

  private async countVoters(queryable: { query: Database['query'] }, galleryId: string) {
    const result = await queryable.query(
      `SELECT COUNT(DISTINCT gs.id)::int AS count
         FROM gallery_selections gs
         JOIN gallery_access ga ON ga.id = gs.gallery_access_id
        WHERE ga.gallery_id = $1 AND gs.status = 'submitted'`,
      [galleryId],
    );
    return result.rows[0]?.count ?? 0;
  }

  private async assertCurrentGrant(queryable: { query: Database['query'] }, client: ClientContext, editing = false): Promise<{ selectionLimit: number | null; released: boolean }> {
    // Gallery, then access, then selection: match invitation reset lock order.
    const gallery = await queryable.query<{ selection_enabled: boolean; selection_limit: number | null; released: boolean }>(`SELECT selection_enabled, selection_limit,
              EXISTS (SELECT 1 FROM gallery_deliveries gd WHERE gd.gallery_id = galleries.id AND gd.released_at IS NOT NULL) AS released
         FROM galleries WHERE id = $1 FOR SHARE`, [client.galleryId]);
    const result = await queryable.query(
      `SELECT 1 FROM client_sessions cs JOIN gallery_access ga ON ga.id = cs.gallery_access_id
         JOIN galleries g ON g.id = ga.gallery_id
        WHERE cs.id = $1 AND ga.id = $2 AND ga.gallery_id = $3 AND cs.revoked_at IS NULL AND ga.revoked_at IS NULL
          AND g.archived_at IS NULL AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
          AND g.publication_status = 'published' AND (g.expires_at IS NULL OR g.expires_at > NOW())
          AND (ga.expires_at IS NULL OR ga.expires_at > NOW())
        FOR SHARE OF ga`,
      [client.clientSessionId, client.galleryAccessId, client.galleryId],
    );
    if (!result.rows[0]) throw new ForbiddenError('INVALID_GALLERY_ACCESS');
    if (editing && gallery.rows[0]?.selection_enabled === false) throw new ForbiddenError('Your photographer has closed selection. Saved choices are preserved; you can still send a photo note.', 'SELECTION_DISABLED');
    return { selectionLimit: gallery.rows[0]?.selection_limit ?? null, released: Boolean(gallery.rows[0]?.released) };
  }
}

export class RecommendationService {
  constructor(private readonly database: Database, private readonly createId: () => string = randomUUID) {}

  async recommend(actor: PhotographerContext, galleryId: string, photoId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'photo.recommend');
    return inTransaction(this.database, async (transaction) => {
      const photo = await transaction.query("SELECT id FROM photos WHERE id = $1 AND gallery_id = $2 AND deleted_at IS NULL AND status = 'active'", [photoId, galleryId]);
      if (!photo.rows[0]) throw new NotFoundError('PHOTO_NOT_IN_GALLERY', 'Photo not found in this gallery.');
      const result = await transaction.query(
        `INSERT INTO recommendations (id, gallery_id, photo_id) VALUES ($1, $2, $3)
         ON CONFLICT (gallery_id, photo_id) DO NOTHING RETURNING id, gallery_id AS "galleryId", photo_id AS "photoId"`,
        [this.createId(), galleryId, photoId]);
      if (result.rows[0]) return result.rows[0];
      const existing = await transaction.query('SELECT id, gallery_id AS "galleryId", photo_id AS "photoId" FROM recommendations WHERE gallery_id = $1 AND photo_id = $2', [galleryId, photoId]);
      return existing.rows[0];
    });
  }

  async unrecommend(actor: PhotographerContext, galleryId: string, photoId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'photo.recommend');
    const photo = await this.database.query('SELECT id FROM photos WHERE id = $1 AND gallery_id = $2', [photoId, galleryId]);
    if (!photo.rows[0]) throw new NotFoundError('PHOTO_NOT_IN_GALLERY', 'Photo not found in this gallery.');
    await this.database.query('DELETE FROM recommendations WHERE gallery_id = $1 AND photo_id = $2', [galleryId, photoId]);
    return { galleryId, photoId, recommended: false };
  }

  async list(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.view');
    const result = await this.database.query(
      `SELECT r.photo_id AS "photoId", r.created_at AS "createdAt" FROM recommendations r
        JOIN photos p ON p.id = r.photo_id
       WHERE r.gallery_id = $1 AND p.gallery_id = r.gallery_id AND p.deleted_at IS NULL ORDER BY r.created_at`, [galleryId]);
    return result.rows;
  }
}

export class DownloadService {
  constructor(private readonly database: Database, private readonly storage: PhotoStorage, private readonly createId: () => string = randomUUID, private readonly jobs?: Pick<JobService, 'enqueue'>) {}

  async create(client: ClientContext, photoId: string) {
    canReadClientGallery(client, client.galleryId);
    canDownloadFromGallery(client, client.galleryId);

    const outcome = await inTransaction(this.database, async (transaction) => {
      // Match invitation reset's gallery-first lock order. Keep these locks
      // until the signed capability is created and its audit row is committed.
      const gallery = await transaction.query(
        'SELECT id, downloads_enabled FROM galleries WHERE id = $1 FOR SHARE',
        [client.galleryId],
      );
      if (!gallery.rows[0]) throw new NotFoundError('DOWNLOAD_NOT_READY', 'Photo is not available for download.');

      const grant = await transaction.query(
        `SELECT 1 FROM client_sessions cs
           JOIN gallery_access ga ON ga.id = cs.gallery_access_id
           JOIN galleries g ON g.id = ga.gallery_id AND g.client_id = ga.client_id
          WHERE cs.id = $1 AND ga.id = $2 AND ga.gallery_id = $3
            AND ga.permission = 'view_download'
            AND cs.revoked_at IS NULL AND ga.revoked_at IS NULL
            AND g.publication_status = 'published' AND g.archived_at IS NULL
            AND (g.expires_at IS NULL OR g.expires_at > NOW())
            AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
            AND (ga.expires_at IS NULL OR ga.expires_at > NOW())
          FOR SHARE OF ga, cs`,
        [client.clientSessionId, client.galleryAccessId, client.galleryId],
      );
      if (!grant.rows[0]) throw new NotFoundError('DOWNLOAD_NOT_READY', 'Photo is not available for download.');

      if (gallery.rows[0].downloads_enabled === false) {
        throw new ForbiddenError('Your photographer has paused downloads. Your saved choices are unchanged.', 'DOWNLOADS_DISABLED');
      }

      // Downloads open only after the photographer releases the final photographs.
      const released = await transaction.query(
        'SELECT 1 FROM gallery_deliveries WHERE gallery_id = $1 AND released_at IS NOT NULL FOR SHARE',
        [client.galleryId],
      );
      if (!released.rows[0]) {
        throw new ForbiddenError('Downloads open when your photographer sends the final photos.', 'DOWNLOAD_NOT_RELEASED');
      }

      const result = await transaction.query<{ source_asset_id: string; download_key: string | null; photo_id: string; filename: string }>(
        `SELECT pa.id AS source_asset_id, dl.storage_key AS download_key, p.id AS photo_id, p.filename
           FROM photos p
           JOIN photo_assets pa ON pa.photo_id = p.id
           LEFT JOIN photo_assets dl ON dl.photo_id = p.id AND dl.type = 'download' AND dl.state = 'current'
             AND dl.upload_status = 'uploaded' AND dl.processing_status = 'ready'
          WHERE p.id = $1 AND p.gallery_id = $2 AND p.deleted_at IS NULL AND p.status = 'active'
            AND pa.type = 'original' AND pa.state = 'current'
            AND pa.upload_status = 'uploaded' AND pa.processing_status = 'not_required'
            AND EXISTS (
              SELECT 1 FROM photo_assets pv
               WHERE pv.photo_id = p.id AND pv.type = 'preview' AND pv.state = 'current'
                 AND pv.upload_status = 'uploaded' AND pv.processing_status = 'ready'
            )
            AND EXISTS (
              SELECT 1 FROM photo_assets pt
               WHERE pt.photo_id = p.id AND pt.type = 'thumbnail' AND pt.state = 'current'
                 AND pt.upload_status = 'uploaded' AND pt.processing_status = 'ready'
            )
            AND EXISTS (
              SELECT 1 FROM gallery_delivery_items di JOIN gallery_deliveries gd ON gd.id = di.delivery_id
               WHERE di.photo_id = p.id AND gd.gallery_id = p.gallery_id
                 AND gd.released_at IS NOT NULL AND di.status = 'ready'
            )`,
        [photoId, client.galleryId],
      );
      const photo = result.rows[0];
      if (!photo) throw new NotFoundError('DOWNLOAD_NOT_READY', 'Photo is not available for download.');

      // Clients get the copy without location data, never the untouched original.
      if (!photo.download_key) return { capability: undefined, pending: { photoId: photo.photo_id, sourceAssetId: photo.source_asset_id } };
      const capability = await this.storage.createDownloadCapability(photo.download_key, 120, photo.filename);
      await transaction.query(
        'INSERT INTO photo_downloads (id, gallery_access_id, client_session_id, photo_id) VALUES ($1, $2, $3, $4)',
        [this.createId(), client.galleryAccessId, client.clientSessionId, photoId],
      );
      return { capability, pending: undefined };
    });
    if (outcome.capability) return outcome.capability;
    // Photos uploaded before download copies existed are prepared on first request.
    await this.jobs?.enqueue({ type: 'PROCESS_PHOTO_ASSETS', payload: { ...outcome.pending!, only: 'download' as const } });
    throw new NotFoundError('DOWNLOAD_NOT_READY', 'This photo is being prepared for download. Try again in a moment.');
  }
}
export class FeedbackService {
  constructor(private readonly database: Database, private readonly createId: () => string = randomUUID) {}

  async createGalleryFeedback(client: ClientContext, message: string) {
    const normalized = this.validateMessage(message);
    return inTransaction(this.database, async (transaction) => {
      await this.assertCurrentClientScope(transaction, client);
      const result = await transaction.query(
        'INSERT INTO gallery_feedback (id, gallery_access_id, message) VALUES ($1, $2, $3) RETURNING id, message, created_at AS "createdAt"',
        [this.createId(), client.galleryAccessId, normalized]);
      return result.rows[0];
    });
  }

  async listForStudio(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.view');

    const result = await this.database.query(
      `SELECT gf.id, 'gallery' AS "feedbackType", NULL::uuid AS "photoId", NULL::text AS "filename",
              NULL::int AS "position", gf.message, gf.created_at AS "createdAt", 'note' AS "requestType"
         FROM gallery_feedback gf
         JOIN gallery_access ga ON ga.id = gf.gallery_access_id
        WHERE ga.gallery_id = $1
       UNION ALL
       SELECT pf.id, 'photo' AS "feedbackType", pf.photo_id AS "photoId", p.filename,
              p.position, pf.message, pf.created_at AS "createdAt", pf.request_type AS "requestType"
         FROM photo_feedback pf
         JOIN gallery_access ga ON ga.id = pf.gallery_access_id
         JOIN photos p ON p.id = pf.photo_id
        WHERE ga.gallery_id = $1 AND p.gallery_id = $1 AND p.deleted_at IS NULL
       ORDER BY "createdAt" DESC`,
      [galleryId],
    );

    return result.rows;
  }

  async createPhotoFeedback(client: ClientContext, photoId: string, message: string, requestType: 'note' | 'review' | 'retouch' = 'note') {
    if (!['note', 'review', 'retouch'].includes(requestType)) throw new ValidationError('INVALID_FEEDBACK', 'Choose a supported request type.');
    const normalized = this.validateMessage(message);
    return inTransaction(this.database, async (transaction) => {
      await this.assertCurrentClientScope(transaction, client);
      const photo = await transaction.query(
        "SELECT id FROM photos WHERE id = $1 AND gallery_id = $2 AND deleted_at IS NULL AND status = 'active'", [photoId, client.galleryId]);
      if (!photo.rows[0]) throw new NotFoundError('PHOTO_NOT_IN_GALLERY', 'Photo not found in this gallery.');
      const result = await transaction.query(
        'INSERT INTO photo_feedback (id, gallery_access_id, photo_id, message, request_type) VALUES ($1, $2, $3, $4, $5) RETURNING id, photo_id AS "photoId", message, request_type AS "requestType", created_at AS "createdAt"',
        [this.createId(), client.galleryAccessId, photoId, normalized, requestType]);
      return result.rows[0];
    });
  }

  private validateMessage(message: string) {
    const normalized = message.trim();
    if (!normalized || normalized.length > 5000) throw new ValidationError('INVALID_FEEDBACK', 'Feedback must be between 1 and 5000 characters.');
    return normalized;
  }

  private async assertCurrentClientScope(queryable: { query: Database['query'] }, client: ClientContext) {
    canReadClientGallery(client, client.galleryId);
    // Lock order must match invitation reset: gallery first, then grant.
    // The shared locks are held through the feedback insert and commit.
    const gallery = await queryable.query(
      'SELECT id FROM galleries WHERE id = $1 FOR SHARE',
      [client.galleryId],
    );
    if (!gallery.rows[0]) throw new ForbiddenError('INVALID_GALLERY_ACCESS');
    const grant = await queryable.query(
      `SELECT 1 FROM client_sessions cs JOIN gallery_access ga ON ga.id = cs.gallery_access_id JOIN galleries g ON g.id = ga.gallery_id
        WHERE cs.id = $1 AND ga.id = $2 AND ga.gallery_id = $3 AND cs.revoked_at IS NULL AND ga.revoked_at IS NULL
          AND g.archived_at IS NULL AND g.publication_status = 'published'
          AND (g.expires_at IS NULL OR g.expires_at > NOW()) AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
          AND (ga.expires_at IS NULL OR ga.expires_at > NOW())
        FOR SHARE OF ga, cs`,
      [client.clientSessionId, client.galleryAccessId, client.galleryId]);
    if (!grant.rows[0]) throw new ForbiddenError('INVALID_GALLERY_ACCESS');
  }
}
