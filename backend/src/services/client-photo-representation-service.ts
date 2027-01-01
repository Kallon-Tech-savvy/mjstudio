import type { ClientContext } from '../auth/context.js';
import { NotFoundError, ServiceUnavailableError } from '../errors.js';
import type { Database } from './service-common.js';
import type { PhotoStorage } from './photo-service.js';

export type ClientPhotoDerivative = 'thumbnail' | 'preview';

/**
 * Reads only a ready client-facing derivative after revalidating the complete
 * client access chain. The browser never supplies a storage key.
 */
export class ClientPhotoRepresentationService {
  constructor(
    private readonly database: Database,
    private readonly storage: PhotoStorage,
  ) {}

  async read(
    client: ClientContext,
    galleryId: string,
    photoId: string,
    derivative: ClientPhotoDerivative,
  ): Promise<{ body: Buffer; mimeType: string }> {
    if (client.galleryId !== galleryId) {
      throw new NotFoundError('PHOTO_NOT_FOUND', 'Photo not found.');
    }

    const result = await this.database.query<{
      storageKey: string;
      mimeType: string;
    }>(
      `SELECT pa.storage_key AS "storageKey", pa.mime_type AS "mimeType"
         FROM photos p
         JOIN galleries g ON g.id = p.gallery_id
         JOIN client_sessions cs ON cs.id = $3
           AND cs.gallery_access_id = $4
         JOIN gallery_access ga ON ga.id = cs.gallery_access_id
           AND ga.id = $4 AND ga.gallery_id = g.id AND ga.client_id = g.client_id
         JOIN photo_assets pa ON pa.photo_id = p.id
           AND pa.type = $5 AND pa.state = 'current'
           AND pa.upload_status = 'uploaded'
           AND pa.processing_status = 'ready'
        WHERE p.id = $1 AND p.gallery_id = $2
          AND p.deleted_at IS NULL AND p.status = 'active'
          AND cs.revoked_at IS NULL AND ga.revoked_at IS NULL
          AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
          AND (ga.expires_at IS NULL OR ga.expires_at > NOW())
          AND g.publication_status = 'published' AND g.archived_at IS NULL
          AND (g.expires_at IS NULL OR g.expires_at > NOW())
          AND (
            NOT EXISTS (
              SELECT 1 FROM gallery_deliveries released
               WHERE released.gallery_id = p.gallery_id
                 AND released.released_at IS NOT NULL
            )
            OR EXISTS (
              SELECT 1 FROM gallery_deliveries released
              JOIN gallery_delivery_items delivered ON delivered.delivery_id = released.id
               WHERE released.gallery_id = p.gallery_id
                 AND released.released_at IS NOT NULL
                 AND delivered.photo_id = p.id AND delivered.status = 'ready'
            )
          )
          AND (
            NOT EXISTS (
              SELECT 1 FROM gallery_current_selections cs
              WHERE cs.gallery_id = p.gallery_id AND cs.approved_at IS NOT NULL
            )
            OR EXISTS (
              SELECT 1 FROM gallery_current_selections cs
              JOIN gallery_selection_items si ON si.gallery_selection_id = cs.selection_id
              WHERE cs.gallery_id = p.gallery_id AND cs.approved_at IS NOT NULL
                AND si.photo_id = p.id AND si.selected = TRUE
            )
          )`,
      [photoId, galleryId, client.clientSessionId, client.galleryAccessId, derivative],
    );
    const asset = result.rows[0];
    // Client routes deliberately expose only generated WebP derivatives.
    if (!asset || asset.mimeType !== 'image/webp') {
      throw new NotFoundError('PHOTO_NOT_FOUND', 'Photo not found.');
    }
    if (!this.storage.readObject) {
      throw new ServiceUnavailableError('Private photo delivery is unavailable.');
    }
    const body = await this.storage.readObject(asset.storageKey);
    if (!body || body.length === 0) {
      throw new NotFoundError('PHOTO_NOT_FOUND', 'Photo not found.');
    }
    return { body, mimeType: asset.mimeType };
  }
}
