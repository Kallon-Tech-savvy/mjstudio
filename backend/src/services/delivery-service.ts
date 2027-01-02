import type { ClientContext } from '../auth/context.js';
import { canReadClientGallery } from '../application/policies/client-gallery.policy.js';
import type { PhotographerContext } from '../auth/context.js';
import { ensureGalleryPermission } from '../application/policies/gallery.policy.js';
import { NotFoundError, ValidationError } from '../errors.js';
import { inTransaction, resolveGalleryMembership, type Database } from './service-common.js';

export interface DeliveryRecord {
  id: string;
  galleryId: string;
  clientId: string;
  status: 'pending' | 'preparing' | 'ready' | 'completed';
  createdAt: string;
  updatedAt: string;
  readyAt?: string | null;
  releasedAt?: string | null;
  completedAt?: string | null;
}

export interface DeliveryItemRecord {
  id: string;
  deliveryId: string;
  photoId: string;
  assetId?: string | null;
  filename: string;
  position: number;
  status: 'preparing' | 'ready' | 'failed';
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryDetails extends DeliveryRecord {
  items: DeliveryItemRecord[];
  approvedCount: number;
  totalSelectedCount: number;
  canPrepare: boolean;
}

export class DeliveryService {
  constructor(private readonly database: Database) {}

  async getDelivery(actor: PhotographerContext, galleryId: string): Promise<DeliveryDetails> {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.view');

    // Get count of selected & approved photos
    const countsResult = await this.database.query(
      `SELECT
         COUNT(DISTINCT si.photo_id)::int AS total_selected,
         COUNT(DISTINCT CASE WHEN pr.status = 'approved' THEN si.photo_id END)::int AS approved_count
       FROM gallery_current_selections cs
       JOIN gallery_selection_items si ON si.gallery_selection_id = cs.selection_id AND si.selected = TRUE
       JOIN photos p ON p.id = si.photo_id AND p.deleted_at IS NULL AND p.status = 'active'
       LEFT JOIN gallery_proofing_reviews pr ON pr.gallery_id = p.gallery_id AND pr.photo_id = p.id
      WHERE cs.gallery_id = $1 AND cs.status = 'submitted'`,
      [galleryId],
    );

    const totalSelectedCount = countsResult.rows[0]?.total_selected ?? 0;
    const approvedCount = countsResult.rows[0]?.approved_count ?? 0;
    const canPrepare = totalSelectedCount > 0 && totalSelectedCount === approvedCount;

    const deliveryRes = await this.database.query(
      `SELECT id, gallery_id AS "galleryId", client_id AS "clientId", status,
              created_at AS "createdAt", updated_at AS "updatedAt",
              ready_at AS "readyAt", released_at AS "releasedAt", completed_at AS "completedAt"
         FROM gallery_deliveries
        WHERE gallery_id = $1`,
      [galleryId],
    );

    let delivery = deliveryRes.rows[0] as DeliveryRecord | undefined;
    let items: DeliveryItemRecord[] = [];

    if (delivery) {
      const itemsRes = await this.database.query(
        `SELECT di.id, di.delivery_id AS "deliveryId", di.photo_id AS "photoId",
                di.asset_id AS "assetId", di.status, di.created_at AS "createdAt",
                di.updated_at AS "updatedAt", p.filename, p.position
           FROM gallery_delivery_items di
           JOIN photos p ON p.id = di.photo_id
          WHERE di.delivery_id = $1
          ORDER BY p.position, p.id`,
        [delivery.id],
      );
      items = itemsRes.rows;
    }

    return {
      id: delivery?.id ?? '',
      galleryId,
      clientId: delivery?.clientId ?? '',
      status: delivery?.status ?? 'pending',
      createdAt: delivery?.createdAt ?? new Date().toISOString(),
      updatedAt: delivery?.updatedAt ?? new Date().toISOString(),
      readyAt: delivery?.readyAt,
      releasedAt: delivery?.releasedAt,
      completedAt: delivery?.completedAt,
      items,
      approvedCount,
      totalSelectedCount,
      canPrepare: canPrepare && !delivery?.releasedAt,
    };
  }

  async prepareDelivery(actor: PhotographerContext, galleryId: string): Promise<DeliveryDetails> {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.update');

    await inTransaction(this.database, async (client) => {
      await client.query('SELECT id FROM galleries WHERE id = $1 FOR UPDATE', [galleryId]);
      const existing = await client.query('SELECT released_at FROM gallery_deliveries WHERE gallery_id = $1', [galleryId]);
      if (existing.rows[0]?.released_at) return;
      // Keep selected photos stable while constructing the prepared set.
      await client.query('SELECT id FROM photos WHERE gallery_id = $1 ORDER BY id FOR SHARE', [galleryId]);
      // Verify all selected photos are approved
      const unapprovedRes = await client.query(
        `SELECT p.id, p.filename, COALESCE(pr.status, 'pending') AS status
           FROM gallery_current_selections cs
           JOIN gallery_selection_items si ON si.gallery_selection_id = cs.selection_id AND si.selected = TRUE
           JOIN photos p ON p.id = si.photo_id AND p.deleted_at IS NULL AND p.status = 'active'
           LEFT JOIN gallery_proofing_reviews pr ON pr.gallery_id = p.gallery_id AND pr.photo_id = p.id
          WHERE cs.gallery_id = $1 AND cs.status = 'submitted'
            AND (pr.status IS NULL OR pr.status != 'approved')`,
        [galleryId],
      );

      if (unapprovedRes.rows.length > 0) {
        throw new ValidationError(
          'UNAPPROVED_PHOTOS_EXIST',
          'All selected photographs must be approved in proofing before delivery can be prepared.',
        );
      }

      await this.assertEditsUploaded(client, galleryId);

      // Fetch approved photos
      const approvedPhotosRes = await client.query(
        `SELECT p.id AS photo_id, g.client_id, COALESCE(fa.id, pa.id) AS asset_id
           FROM gallery_current_selections cs
           JOIN gallery_selection_items si ON si.gallery_selection_id = cs.selection_id AND si.selected = TRUE
           JOIN photos p ON p.id = si.photo_id AND p.deleted_at IS NULL AND p.status = 'active'
           JOIN galleries g ON g.id = p.gallery_id
           JOIN photo_assets pa ON pa.photo_id = p.id AND pa.type = 'original' AND pa.state = 'current'
             AND pa.upload_status = 'uploaded' AND pa.processing_status = 'not_required'
           JOIN gallery_proofing_reviews pr ON pr.gallery_id = p.gallery_id AND pr.photo_id = p.id AND pr.status = 'approved'
           LEFT JOIN photo_assets fa ON fa.photo_id = p.id AND fa.type = 'final' AND fa.state = 'current' AND fa.upload_status = 'uploaded'
          WHERE cs.gallery_id = $1 AND cs.status = 'submitted'`,
        [galleryId],
      );

      if (approvedPhotosRes.rows.length === 0) {
        throw new ValidationError('NO_APPROVED_PHOTOS', 'No approved selected photographs found for delivery.');
      }

      const clientId = approvedPhotosRes.rows[0].client_id;

      // Create or update delivery record
      const deliveryUpsert = await client.query(
        `INSERT INTO gallery_deliveries (id, gallery_id, client_id, status, updated_at)
         VALUES (gen_random_uuid(), $1, $2, 'preparing', NOW())
         ON CONFLICT (gallery_id)
         DO UPDATE SET status = 'preparing', updated_at = NOW()
         RETURNING id`,
        [galleryId, clientId],
      );

      const deliveryId = deliveryUpsert.rows[0].id;

      // Rebuilding an unreleased delivery must remove stale items as well.
      await client.query('DELETE FROM gallery_delivery_items WHERE delivery_id = $1 AND NOT (photo_id = ANY($2::uuid[]))',
        [deliveryId, approvedPhotosRes.rows.map((row) => row.photo_id)]);

      // Upsert delivery items for all approved photos
      for (const row of approvedPhotosRes.rows) {
        await client.query(
          `INSERT INTO gallery_delivery_items (id, delivery_id, photo_id, asset_id, status, updated_at)
           VALUES (gen_random_uuid(), $1, $2, $3, 'ready', NOW())
           ON CONFLICT (delivery_id, photo_id)
           DO UPDATE SET asset_id = EXCLUDED.asset_id, status = 'ready', updated_at = NOW()`,
          [deliveryId, row.photo_id, row.asset_id],
        );
      }

      // Prepared items remain private until explicit release
      await client.query(
        `UPDATE gallery_deliveries
            SET status = 'preparing',
                ready_at = NOW(),
                updated_at = NOW()
          WHERE id = $1`,
        [deliveryId],
      );
    });

    return this.getDelivery(actor, galleryId);
  }

  async releaseDelivery(actor: PhotographerContext, galleryId: string): Promise<DeliveryDetails> {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.update');

    await inTransaction(this.database, async (transaction) => {
      await this.assertEditsUploaded(transaction, galleryId);
      await transaction.query('SELECT id FROM galleries WHERE id = $1 FOR UPDATE', [galleryId]);
      const deliveryRes = await transaction.query(
        `SELECT id, status, released_at FROM gallery_deliveries WHERE gallery_id = $1`,
        [galleryId],
      );

      if (!deliveryRes.rows[0]) {
        throw new NotFoundError('DELIVERY_NOT_PREPARED', 'Delivery must be prepared before it can be released.');
      }

      if (deliveryRes.rows[0].released_at) return;
      const deliveryId = deliveryRes.rows[0].id;
      await transaction.query(`SELECT p.id FROM gallery_delivery_items di
        JOIN photos p ON p.id = di.photo_id
        JOIN photo_assets pa ON pa.id = di.asset_id
        WHERE di.delivery_id = $1 ORDER BY p.id FOR SHARE OF p, pa`, [deliveryId]);

      const releaseCheck = await transaction.query(
        `SELECT
           COUNT(*)::int AS item_count,
           COUNT(*) FILTER (WHERE di.status = 'ready' AND p.deleted_at IS NULL AND p.status = 'active'
             AND pa.photo_id = p.id AND pa.type IN ('original', 'final') AND pa.state = 'current'
             AND pa.upload_status = 'uploaded' AND pa.processing_status = 'not_required')::int AS ready_item_count,
           COUNT(*) FILTER (WHERE pr.status = 'approved')::int AS approved_item_count
         FROM gallery_delivery_items di
         JOIN photos p ON p.id = di.photo_id
         LEFT JOIN photo_assets pa ON pa.id = di.asset_id
         LEFT JOIN gallery_proofing_reviews pr
           ON pr.gallery_id = p.gallery_id
          AND pr.photo_id = p.id
        WHERE di.delivery_id = $1`,
        [deliveryId],
      );

      const releaseState = releaseCheck.rows[0];
      const itemCount = Number(releaseState?.item_count ?? 0);
      const readyItemCount = Number(releaseState?.ready_item_count ?? 0);
      const approvedItemCount = Number(releaseState?.approved_item_count ?? 0);

      if (itemCount === 0 || readyItemCount !== itemCount || approvedItemCount !== itemCount) {
        throw new ValidationError(
          'DELIVERY_NOT_READY',
          'Every delivery photograph must be ready and approved before delivery can be released.',
        );
      }

      await transaction.query(
        `UPDATE gallery_deliveries
            SET status = 'ready',
                released_at = COALESCE(released_at, NOW()),
                ready_at = COALESCE(ready_at, NOW()),
                updated_at = NOW()
          WHERE id = $1`,
        [deliveryId],
      );
      // Rebuild previews and thumbnails from the delivered edits.
      await transaction.query(
        `INSERT INTO application_jobs (id, job_type, dedupe_key, payload, available_at)
         SELECT gen_random_uuid(), 'PROCESS_PHOTO_ASSETS', 'final-preview:' || fa.id,
                jsonb_build_object('photoId', di.photo_id, 'sourceAssetId', o.id, 'regenerate', true), NOW()
           FROM gallery_delivery_items di
           JOIN photo_assets fa ON fa.id = di.asset_id AND fa.type = 'final'
           JOIN photo_assets o ON o.photo_id = di.photo_id AND o.type = 'original' AND o.state = 'current'
          WHERE di.delivery_id = $1
         ON CONFLICT (job_type, dedupe_key) DO NOTHING`,
        [deliveryId],
      );
    });

    return this.getDelivery(actor, galleryId);
  }

  private async assertEditsUploaded(client: { query: Database['query'] }, galleryId: string) {
    const unfinished = await client.query(
      `SELECT 1 FROM photo_assets fa JOIN photos p ON p.id = fa.photo_id
        WHERE p.gallery_id = $1 AND p.deleted_at IS NULL AND fa.type = 'final' AND fa.state = 'current' AND fa.upload_status <> 'uploaded'`,
      [galleryId],
    );
    if (unfinished.rows.length > 0) {
      throw new ValidationError('FINAL_UPLOAD_INCOMPLETE', 'A finished edit has not finished uploading. Upload it again, then prepare delivery.');
    }
  }

  async getClientDelivery(client: ClientContext, galleryId: string) {
    canReadClientGallery(client, galleryId);

    const deliveryRes = await this.database.query(
      `SELECT id, gallery_id AS "galleryId", status, released_at AS "releasedAt"
         FROM gallery_deliveries
        WHERE gallery_id = $1 AND released_at IS NOT NULL`,
      [galleryId],
    );

    const delivery = deliveryRes.rows[0];
    if (!delivery) {
      // Published, processed uploads are available independently of final proofing.
      // Download authorization is still checked for each individual file request.
      const available = await this.database.query(
        `SELECT p.id, p.id AS "photoId", p.position, p.filename
           FROM photos p
           JOIN galleries g ON g.id = p.gallery_id
          WHERE p.gallery_id = $1 AND p.deleted_at IS NULL AND p.status = 'active'
            AND g.publication_status = 'published' AND g.archived_at IS NULL
            AND (g.expires_at IS NULL OR g.expires_at > NOW())
            AND EXISTS (SELECT 1 FROM photo_assets pa WHERE pa.photo_id = p.id
              AND pa.type = 'original' AND pa.state = 'current' AND pa.upload_status = 'uploaded'
              AND pa.processing_status = 'not_required')
            AND EXISTS (SELECT 1 FROM photo_assets pa WHERE pa.photo_id = p.id
              AND pa.type = 'preview' AND pa.state = 'current' AND pa.upload_status = 'uploaded'
              AND pa.processing_status = 'ready')
            AND EXISTS (SELECT 1 FROM photo_assets pa WHERE pa.photo_id = p.id
              AND pa.type = 'thumbnail' AND pa.state = 'current' AND pa.upload_status = 'uploaded'
              AND pa.processing_status = 'ready')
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
          )
          ORDER BY p.position, p.id`,
        [galleryId],
      );
      return {
        isReleased: false,
        items: available.rows,
      };
    }

    const itemsRes = await this.database.query(
      `SELECT di.id, di.photo_id AS "photoId", p.position, p.filename
         FROM gallery_delivery_items di
         JOIN photos p ON p.id = di.photo_id
        WHERE di.delivery_id = $1 AND di.status = 'ready' AND p.deleted_at IS NULL AND p.status = 'active'
        ORDER BY p.position, p.id`,
      [delivery.id],
    );

    return {
      isReleased: true,
      releasedAt: delivery.releasedAt,
      items: itemsRes.rows,
    };
  }

}
