import { randomUUID } from 'node:crypto';
import type { Transaction } from './service-common.js';
import type { JobHandler, ClaimedJob, ProcessPhotoAssetsPayload, CleanupPhotoAssetsPayload, ReconcilePhotoAssetPayload, JobService } from './job-service.js';
import { PermanentJobError, TransientJobError } from './job-service.js';

export type DerivativeObject = { mimeType: string; fileSize: number; width: number; height: number; averageColor?: string; sha256?: string };
export interface ImageProcessor {
  createPreview(sourceKey: string, destinationKey: string, options?: { watermark?: boolean }): Promise<DerivativeObject>;
  createThumbnail(sourceKey: string, destinationKey: string, options?: { watermark?: boolean }): Promise<DerivativeObject>;
  /** Same pixels as the original, without location data. */
  createDownloadCopy(sourceKey: string, destinationKey: string): Promise<DerivativeObject>;
}
export interface AssetStorage {
  verifyObject(storageKey: string): Promise<DerivativeObject | null>;
  deleteObject(storageKey: string): Promise<void>;
}

export class ProcessPhotoAssetsHandler implements JobHandler<'PROCESS_PHOTO_ASSETS'> {
  type = 'PROCESS_PHOTO_ASSETS' as const;
  constructor(private readonly processor: ImageProcessor, private readonly storage: AssetStorage) {}

  async execute(job: ClaimedJob<'PROCESS_PHOTO_ASSETS'>, transaction: Transaction) {
    const { photoId, sourceAssetId, regenerate, only } = job.payload;
    const source = await transaction.query<{ gallery_id: string; storage_key: string; upload_status: string; state: string; deleted_at: Date | null }>(
      `SELECT p.gallery_id, pa.storage_key, pa.upload_status, pa.state, p.deleted_at
         FROM photos p JOIN photo_assets pa ON pa.photo_id = p.id
        WHERE p.id = $1 AND pa.id = $2 FOR UPDATE OF p, pa`, [photoId, sourceAssetId]);
    const sourceRow = source.rows[0];
    if (!sourceRow || sourceRow.deleted_at || sourceRow.upload_status !== 'uploaded' ||
      (sourceRow.state !== 'current' && !(only === 'revision' && sourceRow.state === 'superseded'))) {
      throw new PermanentJobError('Source asset is not a verified original or staged revision.');
    }
    if (only === 'revision') {
      await this.prepareRevision(
        transaction,
        photoId,
        sourceRow.storage_key,
        job.payload.revisionVersionId!,
        job.payload.editingRequestId!,
      );
      return;
    }
    if (only === 'download') {
      // Prepared on request for photos that have no download copy yet.
      await this.prepareDownloadCopy(transaction, photoId, sourceRow.storage_key);
      return;
    }
    const gallerySettings = await transaction.query<{ watermark_enabled?: boolean }>(
      'SELECT watermark_enabled FROM galleries WHERE id = $1',
      [sourceRow.gallery_id],
    );
    const watermarkEnabled = gallerySettings.rows[0]?.watermark_enabled !== false;
    const derivatives = [
      { type: 'preview', key: `studios/assets/${photoId}/preview` },
      { type: 'thumbnail', key: `studios/assets/${photoId}/thumbnail` },
    ] as const;
    // After release, clients see the edit they receive; proofing shows the original.
    const released = await transaction.query<{ storage_key: string }>(
      `SELECT fa.storage_key FROM gallery_delivery_items di
         JOIN gallery_deliveries d ON d.id = di.delivery_id AND d.released_at IS NOT NULL
         JOIN photo_assets fa ON fa.id = di.asset_id AND fa.type = 'final'
        WHERE di.photo_id = $1`, [photoId]);
    const derivativeKey = released.rows[0]?.storage_key ?? sourceRow.storage_key;
    const generatedKeys: string[] = [];
    try {
      for (const derivative of derivatives) {
        const existing = await transaction.query<{ id: string; upload_status: string; processing_status: string; state: string }>(
          `SELECT id, upload_status, processing_status, state FROM photo_assets
            WHERE photo_id = $1 AND type = $2 AND state = 'current' FOR UPDATE`, [photoId, derivative.type]);
        const existingReady = existing.rows[0]?.upload_status === 'uploaded' && existing.rows[0]?.processing_status === 'ready';
        if (existingReady && !regenerate) continue;

        if (regenerate && existingReady && existing.rows[0]) {
          // Keep the prior current derivative intact until the replacement is generated and verified.
          const newAssetId = randomUUID();
          const destinationKey = `${derivative.key}-${newAssetId}`;
          generatedKeys.push(destinationKey);
          const generated = derivative.type === 'preview'
            ? await this.processor.createPreview(derivativeKey, destinationKey, { watermark: watermarkEnabled })
            : await this.processor.createThumbnail(derivativeKey, destinationKey, { watermark: watermarkEnabled });
          const verified = await this.storage.verifyObject(destinationKey);
          if (!verified || verified.fileSize <= 0 || verified.width <= 0 || verified.height <= 0 || verified.mimeType !== generated.mimeType) {
            throw new PermanentJobError(`Generated ${derivative.type} did not pass object verification.`);
          }
          await transaction.query(
            "UPDATE photo_assets SET state = 'superseded', updated_at = NOW() WHERE id = $1 AND state = 'current'",
            [existing.rows[0].id],
          );
          await transaction.query(
            `INSERT INTO photo_assets (id, photo_id, type, state, storage_key, upload_status, processing_status, mime_type, file_size, width, height)
             VALUES ($1, $2, $3, 'current', $4, 'uploaded', 'ready', $5, $6, $7, $8)`,
            [newAssetId, photoId, derivative.type, destinationKey, verified.mimeType, verified.fileSize, verified.width, verified.height],
          );
          continue;
        }

        // A replacement must not reuse a superseded row's unique storage key.
        // Reuse this candidate key across rolled-back attempts, avoiding orphan growth.
        // Keep the version beside the legacy file, not beneath it: local adapters
        // cannot use an existing object as a directory.
        const destinationKey = `${derivative.key}-${existing.rows[0]?.id ?? sourceAssetId}`;
        let assetId: string | undefined = existing.rows[0]?.id;
        if (existing.rows[0]) {
          await transaction.query(
            "UPDATE photo_assets SET state = 'superseded', updated_at = NOW() WHERE id = $1 AND state = 'current'",
            [existing.rows[0].id],
          );
          assetId = undefined;
        }
        if (!assetId) {
          assetId = randomUUID();
          await transaction.query(
            `INSERT INTO photo_assets (id, photo_id, type, state, storage_key, upload_status, processing_status)
             VALUES ($1, $2, $3, 'current', $4, 'pending', 'pending')`,
            [assetId, photoId, derivative.type, destinationKey]);
        }
        await transaction.query("UPDATE photo_assets SET processing_status = 'processing', updated_at = NOW() WHERE id = $1 AND processing_status IN ('pending', 'failed')", [assetId]);
        generatedKeys.push(destinationKey);
        const generated = derivative.type === 'preview'
          ? await this.processor.createPreview(derivativeKey, destinationKey, { watermark: watermarkEnabled })
          : await this.processor.createThumbnail(derivativeKey, destinationKey, { watermark: watermarkEnabled });
        const verified = await this.storage.verifyObject(destinationKey);
        if (!verified || verified.fileSize <= 0 || verified.width <= 0 || verified.height <= 0 || verified.mimeType !== generated.mimeType) {
          throw new PermanentJobError(`Generated ${derivative.type} did not pass object verification.`);
        }
        await transaction.query(
          `UPDATE photo_assets SET upload_status = 'uploaded', processing_status = 'ready',
                  mime_type = $2, file_size = $3, width = $4, height = $5, updated_at = NOW() WHERE id = $1`,
          [assetId, verified.mimeType, verified.fileSize, verified.width, verified.height]);
        if (derivative.type === 'thumbnail' && generated.averageColor) {
          await transaction.query('UPDATE photos SET average_color = $2 WHERE id = $1', [photoId, generated.averageColor]);
        }
      }
      const readiness = await transaction.query(
        `SELECT COUNT(*) FILTER (WHERE type = 'preview' AND upload_status = 'uploaded' AND processing_status = 'ready' AND state = 'current') = 1
            AND COUNT(*) FILTER (WHERE type = 'thumbnail' AND upload_status = 'uploaded' AND processing_status = 'ready' AND state = 'current') = 1 AS ready
           FROM photo_assets WHERE photo_id = $1`, [photoId]);
      if (!readiness.rows[0]?.ready) throw new Error('Required derivatives are not ready.');
      await transaction.query("UPDATE photos SET status = 'active', updated_at = NOW() WHERE id = $1 AND deleted_at IS NULL", [photoId]);
      // The location-free download copy must never stop a photo going live. If it
      // fails, the photo is still shown and the copy is retried when first requested.
      await transaction.query('SAVEPOINT download_copy');
      try {
        await this.prepareDownloadCopy(transaction, photoId, sourceRow.storage_key);
        await transaction.query('RELEASE SAVEPOINT download_copy');
      } catch {
        await transaction.query('ROLLBACK TO SAVEPOINT download_copy');
      }
    } catch (error) {
      // Database rollback cannot remove files written by a failed processing attempt.
      const cleanup = await Promise.allSettled(generatedKeys.map((key) => this.storage.deleteObject(key)));
      if (cleanup.some((result) => result.status === 'rejected')) {
        throw new TransientJobError('Partial image cleanup was interrupted and needs retry.');
      }
      throw error;
    }
  }

  /** Builds the copy clients download: same pixels, no location data. */
  private async prepareDownloadCopy(transaction: Transaction, photoId: string, sourceKey: string) {
    const existing = await transaction.query(
      `SELECT 1 FROM photo_assets WHERE photo_id = $1 AND type = 'download' AND state = 'current'
          AND upload_status = 'uploaded' AND processing_status = 'ready'`, [photoId]);
    if (existing.rows[0]) return;
    // A finished edit, when there is one, is what the client should receive.
    const final = await transaction.query<{ storage_key: string }>(
      `SELECT storage_key FROM photo_assets WHERE photo_id = $1 AND type = 'final' AND state = 'current' AND upload_status = 'uploaded'`, [photoId]);
    const fromKey = final.rows[0]?.storage_key ?? sourceKey;
    const assetId = randomUUID();
    const destinationKey = `studios/assets/${photoId}/download-${assetId}`;
    try {
      const generated = await this.processor.createDownloadCopy(fromKey, destinationKey);
      const verified = await this.storage.verifyObject(destinationKey);
      if (!verified || verified.fileSize <= 0 || verified.mimeType !== generated.mimeType) {
        throw new PermanentJobError('Generated download copy did not pass object verification.');
      }
      // Any older, unfinished download row is replaced rather than reused.
      await transaction.query("UPDATE photo_assets SET state = 'superseded', updated_at = NOW() WHERE photo_id = $1 AND type = 'download' AND state = 'current'", [photoId]);
      await transaction.query(
        `INSERT INTO photo_assets (id, photo_id, type, state, storage_key, mime_type, file_size, width, height, upload_status, processing_status)
         VALUES ($1, $2, 'download', 'current', $3, $4, $5, $6, $7, 'uploaded', 'ready')`,
        [assetId, photoId, destinationKey, verified.mimeType, verified.fileSize, verified.width, verified.height]);
    } catch (error) {
      await this.storage.deleteObject(destinationKey).catch(() => undefined);
      throw error;
    }
  }

    private async prepareRevision(
      transaction: Transaction,
      photoId: string,
      sourceKey: string,
      versionId: string,
      editingRequestId: string,
    ) {
      const gallerySettings = await transaction.query<{ watermark_enabled?: boolean }>(
        'SELECT watermark_enabled FROM galleries WHERE id = (SELECT gallery_id FROM photos WHERE id = $1)',
        [photoId],
      );
      const watermarkEnabled = gallerySettings.rows[0]?.watermark_enabled !== false;
      const generatedKeys: string[] = [];
      try {
        const previewId = randomUUID();
        const previewKey = `studios/assets/${photoId}/revision-preview-${previewId}`;
        generatedKeys.push(previewKey);
        const preview = await this.processor.createPreview(sourceKey, previewKey, { watermark: watermarkEnabled });
        const previewVerified = await this.storage.verifyObject(previewKey);
        if (!previewVerified || previewVerified.fileSize <= 0 || previewVerified.width <= 0 ||
          previewVerified.height <= 0 || previewVerified.mimeType !== preview.mimeType) {
          throw new PermanentJobError('Generated revision preview did not pass verification.');
        }
        await transaction.query(
          `INSERT INTO photo_assets (
             id, photo_id, version_id, type, state, storage_key, mime_type,
             file_size, width, height, upload_status, processing_status
           ) VALUES ($1,$2,$3,'preview','superseded',$4,$5,$6,$7,$8,'uploaded','ready')`,
          [previewId, photoId, versionId, previewKey, previewVerified.mimeType,
            previewVerified.fileSize, previewVerified.width, previewVerified.height],
        );

        const thumbnailId = randomUUID();
        const thumbnailKey = `studios/assets/${photoId}/revision-thumbnail-${thumbnailId}`;
        generatedKeys.push(thumbnailKey);
        const thumbnail = await this.processor.createThumbnail(sourceKey, thumbnailKey, { watermark: watermarkEnabled });
        const thumbnailVerified = await this.storage.verifyObject(thumbnailKey);
        if (!thumbnailVerified || thumbnailVerified.fileSize <= 0 || thumbnailVerified.width <= 0 ||
          thumbnailVerified.height <= 0 || thumbnailVerified.mimeType !== thumbnail.mimeType) {
          throw new PermanentJobError('Generated revision thumbnail did not pass verification.');
        }
        await transaction.query(
          `INSERT INTO photo_assets (
             id, photo_id, version_id, type, state, storage_key, mime_type,
             file_size, width, height, upload_status, processing_status
           ) VALUES ($1,$2,$3,'thumbnail','superseded',$4,$5,$6,$7,$8,'uploaded','ready')`,
          [thumbnailId, photoId, versionId, thumbnailKey, thumbnailVerified.mimeType,
            thumbnailVerified.fileSize, thumbnailVerified.width, thumbnailVerified.height],
        );

        const downloadId = randomUUID();
        const downloadKey = `studios/assets/${photoId}/revision-download-${downloadId}`;
        generatedKeys.push(downloadKey);
        const download = await this.processor.createDownloadCopy(sourceKey, downloadKey);
        const downloadVerified = await this.storage.verifyObject(downloadKey);
        if (!downloadVerified || downloadVerified.fileSize <= 0 || downloadVerified.mimeType !== download.mimeType) {
          throw new PermanentJobError('Generated revision download did not pass verification.');
        }
        await transaction.query(
          `INSERT INTO photo_assets (
             id, photo_id, version_id, type, state, storage_key, mime_type,
             file_size, width, height, upload_status, processing_status
           ) VALUES ($1,$2,$3,'download','superseded',$4,$5,$6,$7,$8,'uploaded','ready')`,
          [downloadId, photoId, versionId, downloadKey, downloadVerified.mimeType,
            downloadVerified.fileSize, downloadVerified.width, downloadVerified.height],
        );

        const currentVersion = await transaction.query<{ id: string }>(
          `SELECT id FROM photograph_versions WHERE photo_id = $1 AND is_current FOR UPDATE`,
          [photoId],
        );
        const original = await transaction.query<{ id: string }>(
          `SELECT id FROM photo_assets
            WHERE photo_id = $1 AND type = 'original' AND state = 'current'
            FOR UPDATE`,
          [photoId],
        );
        if (!currentVersion.rows[0] || !original.rows[0]) {
          throw new PermanentJobError('Current version or original asset is missing.');
        }
        const oldVersionId = currentVersion.rows[0].id;
        await transaction.query(
          `UPDATE photo_assets SET state = 'superseded', updated_at = NOW()
            WHERE photo_id = $1 AND type IN ('final','preview','thumbnail','download')
              AND state = 'current'`,
          [photoId],
        );
        await transaction.query(
          `UPDATE photo_assets SET state = 'current', updated_at = NOW()
            WHERE photo_id = $1 AND version_id = $2
              AND type IN ('final','preview','thumbnail','download')
              AND state = 'superseded'`,
          [photoId, versionId],
        );
        await transaction.query(
          `UPDATE photograph_versions
              SET is_current = CASE WHEN id = $1 THEN TRUE ELSE FALSE END,
                  status = CASE WHEN id = $1 THEN 'ready' ELSE status END,
                  original_asset_id = CASE WHEN id = $1 THEN $2 ELSE original_asset_id END,
                  preview_asset_id = CASE WHEN id = $1 THEN $3 ELSE preview_asset_id END,
                  thumbnail_asset_id = CASE WHEN id = $1 THEN $4 ELSE thumbnail_asset_id END,
                  download_asset_id = CASE WHEN id = $1 THEN $5 ELSE download_asset_id END,
                  updated_at = NOW()
            WHERE id IN ($1,$6)`,
          [versionId, original.rows[0].id, previewId, thumbnailId, downloadId, oldVersionId],
        );
        await transaction.query(
          `UPDATE editing_requests
              SET status = 'completed', result_version_id = $2,
                  completed_by_user_id = decided_by_user_id,
                  completed_at = NOW(), updated_at = NOW()
            WHERE id = $1 AND status = 'approved'`,
          [editingRequestId, versionId],
        );
      } catch (error) {
        for (const key of generatedKeys) await this.storage.deleteObject(key).catch(() => undefined);
        throw error;
      }
    }
  }

export class CleanupPhotoAssetsHandler implements JobHandler<'CLEANUP_PHOTO_ASSETS'> {
  type = 'CLEANUP_PHOTO_ASSETS' as const;
  constructor(private readonly storage: AssetStorage) {}

  async execute(job: ClaimedJob<'CLEANUP_PHOTO_ASSETS'>, transaction: Transaction) {
    const { photoId } = job.payload;
    const assets = await transaction.query<{ storage_key: string; state: string }>(
      `SELECT pa.storage_key, pa.state FROM photo_assets pa JOIN photos p ON p.id = pa.photo_id
        WHERE p.id = $1 AND p.deleted_at IS NOT NULL`, [photoId]);
    for (const asset of assets.rows) {
      await this.storage.deleteObject(asset.storage_key);
    }
  }
}

export class ReconcilePhotoAssetHandler implements JobHandler<'RECONCILE_PHOTO_ASSET'> {
  type = 'RECONCILE_PHOTO_ASSET' as const;
  constructor(private readonly storage: AssetStorage, private readonly jobs: Pick<JobService, 'enqueueInTransaction'>) {}

  async execute(job: ClaimedJob<'RECONCILE_PHOTO_ASSET'>, transaction: Transaction) {
    const { assetId } = job.payload;
    const result = await transaction.query<{ id: string; photo_id: string; storage_key: string; upload_status: string }>(
      `SELECT pa.id, pa.photo_id, pa.storage_key, pa.upload_status
         FROM photos p JOIN photo_assets pa ON pa.photo_id = p.id
        WHERE pa.id = $1 AND pa.type = 'original' AND pa.state = 'current'
          AND p.deleted_at IS NULL FOR UPDATE OF p, pa`, [assetId]);
    const asset = result.rows[0];
    // This job recovers uncertain uploads, not storage health or failed image
    // processing. A newer confirmation or deletion makes it obsolete.
    if (!asset || asset.upload_status === 'uploaded') return;
    const object = await this.storage.verifyObject(asset.storage_key);
    if (!object) throw new TransientJobError('Uploaded original is not yet available.');
    if (!(object.fileSize > 0 && object.width > 0 && object.height > 0)) {
      throw new PermanentJobError('Recovered original metadata is invalid.');
    }
    if (asset.upload_status === 'failed') {
      await transaction.query("UPDATE photo_assets SET upload_status = 'pending', updated_at = NOW() WHERE id = $1", [assetId]);
    }
    await transaction.query(
      "UPDATE photo_assets SET upload_status = 'uploaded', mime_type = $2, file_size = $3, width = $4, height = $5, updated_at = NOW() WHERE id = $1",
      [assetId, object.mimeType, object.fileSize, object.width, object.height],
    );
    await transaction.query("UPDATE photos SET status = 'processing', content_hash = $2, updated_at = NOW() WHERE id = $1", [asset.photo_id, object.sha256 ?? null]);
    await this.jobs.enqueueInTransaction(transaction, {
      type: 'PROCESS_PHOTO_ASSETS', payload: { photoId: asset.photo_id, sourceAssetId: asset.id },
    });

  }
}
