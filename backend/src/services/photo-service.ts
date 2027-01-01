import type { PhotoFilters } from './catalog-filters.js';
import { randomUUID } from 'node:crypto';
import type { PhotographerContext } from '../auth/context.js';
import { ensureGalleryPermission, type GalleryPermission } from '../application/policies/gallery.policy.js';
import { ensurePhotoInGallery } from '../application/policies/photo.policy.js';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';
import { inTransaction, resolveGalleryMembership, type Database } from './service-common.js';
import { JobService } from './job-service.js';

export type VerifiedStoredObject = { storageKey: string; mimeType: string; fileSize: number; width?: number; height?: number; sha256?: string };
export interface PhotoStorage {
  createUploadCapability(storageKey: string, expiresInSeconds: number, contentType: string): Promise<{ url: string; expiresAt: Date; method?: 'PUT' | 'POST'; headers?: Record<string, string> }>;
  verifyObject(storageKey: string): Promise<VerifiedStoredObject | null>;
  /** Server-only byte read. Client callers must resolve keys from authorized database records. */
  readObject?(storageKey: string): Promise<Buffer | null>;
  createViewCapability(storageKey: string, expiresInSeconds: number): Promise<{ url: string; expiresAt: Date }>;
  createDownloadCapability(storageKey: string, expiresInSeconds: number, filename?: string): Promise<{ url: string; expiresAt: Date }>;
}
export class PhotoService {
  constructor(
    private readonly database: Database,
    private readonly storage: PhotoStorage,
    private readonly jobs: JobService,
    private readonly createId: () => string = randomUUID,
  ) {}

  async create(actor: PhotographerContext, galleryId: string, input: { filename: string; mimeType: string; fileSize?: number; contentHash?: string }) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'photo.create');
    if (membership.archivedAt) throw new ConflictError('INVALID_GALLERY_STATE', 'Cannot add photos to an archived gallery.');
    const filename = input.filename.trim();
    if (!filename || filename.length > 255 || !input.mimeType.trim() || (input.fileSize !== undefined && (!Number.isSafeInteger(input.fileSize) || input.fileSize < 1))) throw new ValidationError('INVALID_PHOTO_DATA', 'A valid filename, MIME type, and file size are required.');
    if (input.contentHash) {
      // Only photos whose bytes the server itself verified count as the same photo.
      const same = await this.database.query<{ id: string; position: number }>(
        `SELECT p.id, p.position FROM photos p JOIN photo_assets pa ON pa.photo_id = p.id
          WHERE p.gallery_id = $1 AND p.content_hash = $2 AND p.deleted_at IS NULL
            AND pa.type = 'original' AND pa.state = 'current' AND pa.upload_status = 'uploaded'
          ORDER BY p.position LIMIT 1`, [galleryId, input.contentHash.toLowerCase()]);
      if (same.rows[0]) return { duplicate: true as const, photo: { id: same.rows[0].id, position: same.rows[0].position } };
    }
    const photoId = this.createId();
    const assetId = this.createId();
    const storageKey = `studios/${actor.studioId}/galleries/${galleryId}/photos/${photoId}/original`;
    const capability = await this.storage.createUploadCapability(storageKey, 600, input.mimeType.trim());
    const result = await inTransaction(this.database, async (transaction) => {
      const state = await transaction.query('SELECT archived_at FROM galleries WHERE id = $1 AND studio_id = $2 FOR UPDATE', [galleryId, actor.studioId]);
      if (!state.rows[0]) throw new NotFoundError('GALLERY_NOT_FOUND', 'Gallery not found.');
      if (state.rows[0].archived_at) throw new ConflictError('INVALID_GALLERY_STATE', 'Cannot add photos to an archived gallery.');
      const photo = await transaction.query(
        `INSERT INTO photos (id, gallery_id, filename, position, status)
         SELECT $1, $2, $3, COALESCE(MAX(position) + 1, 0), 'processing' FROM photos WHERE gallery_id = $2 AND deleted_at IS NULL
         RETURNING id, gallery_id AS "galleryId", filename, status, position`,
        [photoId, galleryId, filename],
      );
      await transaction.query(
        `INSERT INTO photo_assets (id, photo_id, type, state, storage_key, mime_type, file_size, upload_status, processing_status, upload_capability_expires_at)
         VALUES ($1, $2, 'original', 'current', $3, $4, $5, 'pending', 'not_required', $6)`,
        [assetId, photoId, storageKey, input.mimeType.trim(), input.fileSize ?? null, capability.expiresAt]);
      return photo.rows[0];
    });
    return {
      photo: { id: result.id, position: result.position, status: result.status },
      asset: { id: assetId, type: 'original', uploadStatus: 'pending', processingStatus: 'not_required', state: 'current' },
      upload: { method: capability.method ?? 'PUT', url: capability.url, headers: capability.headers, expiresAt: capability.expiresAt },
    };
  }

  async get(actor: PhotographerContext, galleryId: string, photoId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'photo.view');
    const result = await this.database.query(
      `SELECT p.id, p.gallery_id AS "galleryId", p.filename, p.status, p.position
         FROM photos p WHERE p.id = $1 AND p.gallery_id = $2 AND p.deleted_at IS NULL`, [photoId, galleryId]);
    if (!result.rows[0]) throw new NotFoundError('PHOTO_NOT_FOUND', 'Photo not found.');
    return result.rows[0];
  }

  async resolveGalleryId(actor: PhotographerContext, photoId: string): Promise<string> {
    const result = await this.database.query<{ gallery_id: string }>(
      `SELECT p.gallery_id FROM photos p JOIN galleries g ON g.id = p.gallery_id
        JOIN studio_members sm ON sm.studio_id = g.studio_id AND sm.user_id = $2
        JOIN gallery_members gm ON gm.gallery_id = g.id AND gm.user_id = $2
      WHERE p.id = $1 AND g.studio_id = $3 AND p.deleted_at IS NULL`, [photoId, actor.userId, actor.studioId]);
    const row = result.rows[0];
    if (!row || actor.studioId === '') throw new NotFoundError('PHOTO_NOT_FOUND', 'Photo not found.');
    return row.gallery_id;
  }

  async list(actor: PhotographerContext, galleryId: string, page: number, limit: number, filters: PhotoFilters = {}) {
    return this.catalogList(actor, galleryId, page, limit, filters);
  }

  private async catalogList(actor: PhotographerContext, galleryId: string, page: number, limit: number, filters: PhotoFilters) {
    const [{ CatalogService }, { PhotoRepresentationService }] = await Promise.all([
      import('./catalog-service.js'),
      import('./photo-representation-service.js'),
    ]);
    return new CatalogService(this.database, new PhotoRepresentationService(this.storage)).listPhotos(actor, galleryId, page, limit, filters);
  }

  async update(actor: PhotographerContext, galleryId: string, photoId: string, input: { filename: string }) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'photo.update');
    const filename = input.filename.trim();
    if (!filename || filename.length > 255) throw new ValidationError('INVALID_PHOTO_DATA', 'Filename must be between 1 and 255 characters.');
    const result = await this.database.query(
      `UPDATE photos SET filename = $3, updated_at = NOW()
        WHERE id = $1 AND gallery_id = $2 AND deleted_at IS NULL RETURNING id, gallery_id AS "galleryId", filename, status, position`,
      [photoId, galleryId, filename]);
    if (!result.rows[0]) throw new NotFoundError('PHOTO_NOT_FOUND', 'Photo not found.');
    return result.rows[0];
  }

  async delete(actor: PhotographerContext, galleryId: string, photoId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'photo.delete');
    const result = await inTransaction(this.database, async (transaction) => {
      const photo = await transaction.query('SELECT id FROM photos WHERE id = $1 AND gallery_id = $2 AND deleted_at IS NULL FOR UPDATE', [photoId, galleryId]);
      if (!photo.rows[0]) throw new NotFoundError('PHOTO_NOT_FOUND', 'Photo not found.');
      const assets = await transaction.query<{ storage_key: string; upload_capability_expires_at: Date | null }>('SELECT storage_key, upload_capability_expires_at FROM photo_assets WHERE photo_id = $1', [photoId]);
      await transaction.query('UPDATE photos SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1', [photoId]);
      await this.jobs.enqueueInTransaction(transaction, {
        type: 'CLEANUP_PHOTO_ASSETS',
        payload: { photoId },
      });
      const expiry = Math.max(0, ...assets.rows.map(asset => asset.upload_capability_expires_at ? new Date(asset.upload_capability_expires_at).getTime() : 0));
      if (expiry > Date.now()) {
        await this.jobs.enqueueInTransaction(transaction, {
          type: 'CLEANUP_PHOTO_ASSETS', payload: { photoId }, dedupeKey: `${photoId}:upload-expired`,
          // Allow in-flight uploads to finish before the final orphan sweep.
          availableAt: new Date(expiry + 5 * 60_000),
        });
      }
      return assets.rows.map((asset) => asset.storage_key);
    });
    return { id: photoId, deleted: true, cleanupScheduled: result.length };
  }

  async reorder(actor: PhotographerContext, galleryId: string, orderedPhotoIds: string[]) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'photo.reorder');
    if (new Set(orderedPhotoIds).size !== orderedPhotoIds.length) throw new ValidationError('INVALID_PHOTO_ORDER', 'Photo order contains duplicate IDs.');
    return inTransaction(this.database, async (transaction) => {
      await transaction.query('SELECT id FROM galleries WHERE id = $1 AND studio_id = $2 FOR UPDATE', [galleryId, actor.studioId]);
      const active = await transaction.query<{ id: string; position: number }>('SELECT id, position FROM photos WHERE gallery_id = $1 AND deleted_at IS NULL ORDER BY position FOR UPDATE', [galleryId]);
      const activeIds = active.rows.map((photo) => photo.id);
      if (orderedPhotoIds.length !== activeIds.length || orderedPhotoIds.some((id) => !activeIds.includes(id))) {
        throw new ValidationError('INVALID_PHOTO_ORDER', 'Ordering must contain every active gallery photo exactly once.');
      }
      const offset = Math.max(0, ...active.rows.map((photo) => photo.position)) + activeIds.length + 1;
      for (const [index, photoId] of orderedPhotoIds.entries()) {
        await transaction.query('UPDATE photos SET position = $3 WHERE id = $1 AND gallery_id = $2 AND deleted_at IS NULL', [photoId, galleryId, offset + index]);
      }
      for (const [position, photoId] of orderedPhotoIds.entries()) {
        await transaction.query('UPDATE photos SET position = $3, updated_at = NOW() WHERE id = $1 AND gallery_id = $2 AND deleted_at IS NULL', [photoId, galleryId, position]);
      }
      return orderedPhotoIds;
    });
  }

  async uploadComplete(actor: PhotographerContext, galleryId: string, photoId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'photo.upload');
    const pending = await this.database.query<{ id: string; storage_key: string; upload_status: string; processing_status: string; status: string }>(
      `SELECT pa.id, pa.storage_key, pa.upload_status, pa.processing_status, p.status
         FROM photo_assets pa JOIN photos p ON p.id = pa.photo_id
        WHERE p.id = $1 AND p.gallery_id = $2 AND p.deleted_at IS NULL
          AND pa.type = 'original' AND pa.state = 'current'`, [photoId, galleryId]);
    const asset = pending.rows[0];
    if (!asset) throw new NotFoundError('PHOTO_NOT_FOUND', 'Photo not found.');
    if (asset.upload_status === 'uploaded') {
      return { photoId, assetId: asset.id, status: asset.status, asset: { id: asset.id, uploadStatus: 'uploaded', processingStatus: asset.processing_status } };
    }
    let verified: VerifiedStoredObject | null;
    try {
      verified = await this.storage.verifyObject(asset.storage_key);
    } catch (error) {
      await this.jobs.enqueue({ type: 'RECONCILE_PHOTO_ASSET', payload: { assetId: asset.id } });
      throw error;
    }
    const result = await inTransaction(this.database, async (transaction) => {
      // Storage checks can overlap processing or deletion. Recheck both records
      // under the same locks used by processing before applying any result.
      const row = await transaction.query<{ upload_status: string; processing_status: string; status: string }>(
        `SELECT pa.upload_status, pa.processing_status, p.status
           FROM photos p JOIN photo_assets pa ON pa.photo_id = p.id
          WHERE p.id = $1 AND p.gallery_id = $2 AND p.deleted_at IS NULL
            AND pa.id = $3 AND pa.type = 'original' AND pa.state = 'current'
          FOR UPDATE OF p, pa`, [photoId, galleryId, asset.id]);
      const current = row.rows[0];
      if (!current) throw new NotFoundError('PHOTO_NOT_FOUND', 'Photo asset not found.');
      if (current.upload_status === 'uploaded') {
        return { verified: true, status: current.status, processingStatus: current.processing_status };
      }
      if (!verified || verified.storageKey !== asset.storage_key || !(verified.fileSize > 0)) {
        await transaction.query("UPDATE photo_assets SET upload_status = 'failed', updated_at = NOW() WHERE id = $1 AND upload_status = 'pending'", [asset.id]);
        await transaction.query("UPDATE photos SET status = 'failed', updated_at = NOW() WHERE id = $1", [photoId]);
        return { verified: false, status: 'failed', processingStatus: current.processing_status };
      }
      // Retry through the existing state machine; failed -> uploaded is illegal.
      if (current.upload_status === 'failed') {
        await transaction.query("UPDATE photo_assets SET upload_status = 'pending', updated_at = NOW() WHERE id = $1", [asset.id]);
      }
      await transaction.query("UPDATE photo_assets SET upload_status = 'uploaded', mime_type = $2, file_size = $3, updated_at = NOW() WHERE id = $1", [asset.id, verified.mimeType, verified.fileSize]);
      await transaction.query("UPDATE photos SET status = 'processing', content_hash = $2, updated_at = NOW() WHERE id = $1", [photoId, verified.sha256 ?? null]);
      const job = await this.jobs.enqueueInTransaction(transaction, {
        type: 'PROCESS_PHOTO_ASSETS', payload: { photoId, sourceAssetId: asset.id },
      });
      return { verified: true, status: 'processing', processingStatus: 'not_required', jobId: job.id };
    });
    if (!result.verified) throw new ConflictError('UPLOAD_NOT_VERIFIED', 'Uploaded object could not be verified.');
    return { photoId, assetId: asset.id, status: result.status, asset: { id: asset.id, uploadStatus: 'uploaded', processingStatus: result.processingStatus }, jobId: result.jobId };
  }

  /** Starts (or replaces) the finished edit of an approved, selected photo. */
  async createFinal(actor: PhotographerContext, galleryId: string, photoId: string, input: { mimeType: string; fileSize?: number }) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'photo.upload');
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/tiff'].includes(input.mimeType)) throw new ValidationError('INVALID_PHOTO_DATA', 'Upload the finished edit as JPEG, PNG, WebP or TIFF.');
    const assetId = this.createId();
    const storageKey = `studios/${actor.studioId}/galleries/${galleryId}/photos/${photoId}/final-${assetId}`;
    const capability = await this.storage.createUploadCapability(storageKey, 600, input.mimeType);
    await inTransaction(this.database, async (transaction) => {
      await transaction.query('SELECT id FROM galleries WHERE id = $1 FOR UPDATE', [galleryId]);
      const allowed = await transaction.query(
        `SELECT 1 FROM photos p
           JOIN gallery_proofing_reviews pr ON pr.gallery_id = p.gallery_id AND pr.photo_id = p.id AND pr.status = 'approved'
           JOIN gallery_current_selections cs ON cs.gallery_id = p.gallery_id AND cs.status = 'submitted'
           JOIN gallery_selection_items si ON si.gallery_selection_id = cs.selection_id AND si.photo_id = p.id AND si.selected = TRUE
          WHERE p.id = $1 AND p.gallery_id = $2 AND p.deleted_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM gallery_deliveries d WHERE d.gallery_id = p.gallery_id AND d.released_at IS NOT NULL)`,
        [photoId, galleryId]);
      if (!allowed.rows[0]) throw new ConflictError('FINAL_NOT_ALLOWED', 'Approve this selected photo first. Delivered galleries cannot be changed.');
      await transaction.query("UPDATE photo_assets SET state = 'superseded', updated_at = NOW() WHERE photo_id = $1 AND type = 'final' AND state = 'current'", [photoId]);
      await transaction.query(
        `INSERT INTO photo_assets (id, photo_id, type, state, storage_key, mime_type, file_size, upload_status, processing_status, upload_capability_expires_at)
         VALUES ($1, $2, 'final', 'current', $3, $4, $5, 'pending', 'not_required', $6)`,
        [assetId, photoId, storageKey, input.mimeType, input.fileSize ?? null, capability.expiresAt]);
    });
    return { assetId, upload: { method: capability.method ?? 'PUT', url: capability.url, headers: capability.headers, expiresAt: capability.expiresAt } };
  }

  async completeFinal(actor: PhotographerContext, galleryId: string, photoId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'photo.upload');
    const found = await this.database.query<{ id: string; storage_key: string; source_id: string }>(
      `SELECT pa.id, pa.storage_key, o.id AS source_id FROM photos p
         JOIN photo_assets pa ON pa.photo_id = p.id AND pa.type = 'final' AND pa.state = 'current'
         JOIN photo_assets o ON o.photo_id = p.id AND o.type = 'original' AND o.state = 'current'
        WHERE p.id = $1 AND p.gallery_id = $2 AND p.deleted_at IS NULL`, [photoId, galleryId]);
    const asset = found.rows[0];
    if (!asset) throw new NotFoundError('PHOTO_NOT_FOUND', 'No finished edit is waiting for this photo.');
    const verified = await this.storage.verifyObject(asset.storage_key);
    if (!verified || !(verified.fileSize > 0)) throw new ConflictError('UPLOAD_NOT_VERIFIED', 'Uploaded object could not be verified.');
    await inTransaction(this.database, async (transaction) => {
      await transaction.query('SELECT id FROM galleries WHERE id = $1 FOR UPDATE', [galleryId]);
      const updated = await transaction.query(
        "UPDATE photo_assets SET upload_status = 'uploaded', mime_type = $2, file_size = $3, updated_at = NOW() WHERE id = $1 AND state = 'current' RETURNING id",
        [asset.id, verified.mimeType, verified.fileSize]);
      if (!updated.rows[0]) throw new ConflictError('UPLOAD_NOT_VERIFIED', 'A newer edit replaced this upload.');
      // An already prepared delivery must pick up the edit, and clients need a fresh download copy.
      await transaction.query(
        `UPDATE gallery_delivery_items SET asset_id = $2, updated_at = NOW()
          WHERE photo_id = $1 AND delivery_id IN (SELECT id FROM gallery_deliveries WHERE released_at IS NULL)`, [photoId, asset.id]);
      await transaction.query("UPDATE photo_assets SET state = 'superseded', updated_at = NOW() WHERE photo_id = $1 AND type = 'download' AND state = 'current'", [photoId]);
      await this.jobs.enqueueInTransaction(transaction, {
        type: 'PROCESS_PHOTO_ASSETS', payload: { photoId, sourceAssetId: asset.source_id, only: 'download' }, dedupeKey: `final-download:${asset.id}`,
      });
    });
    return { photoId, assetId: asset.id, uploadStatus: 'uploaded' };
  }
}
