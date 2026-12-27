import type { Database } from './service-common.js';
import { JobService } from './job-service.js';

export const SHARP_THUMBNAIL_WIDTH = 960;

type Candidate = { photo_id: string; source_asset_id: string };

/**
 * Photos whose current thumbnail is narrower than the new derivative size and whose
 * original is large enough to benefit. Read-only; never returns anything about clients.
 */
export async function findSoftThumbnails(database: Pick<Database, 'query'>, limit: number): Promise<Candidate[]> {
  const result = await database.query<Candidate>(
    `SELECT p.id AS photo_id, o.id AS source_asset_id
       FROM photos p
       JOIN photo_assets o ON o.photo_id = p.id AND o.type = 'original' AND o.state = 'current' AND o.upload_status = 'uploaded'
       JOIN photo_assets t ON t.photo_id = p.id AND t.type = 'thumbnail' AND t.state = 'current'
        AND t.upload_status = 'uploaded' AND t.processing_status = 'ready'
      WHERE p.deleted_at IS NULL AND p.status = 'active'
        AND GREATEST(COALESCE(t.width, 0), COALESCE(t.height, 0)) < $1
        AND (o.width IS NULL OR GREATEST(o.width, o.height) > GREATEST(t.width, t.height))
      ORDER BY p.created_at
      LIMIT $2`,
    [SHARP_THUMBNAIL_WIDTH - 40, limit],
  );
  return result.rows;
}

/** Queue regeneration through the normal worker; the previous thumbnail stays current until the new one verifies. */
export async function enqueueThumbnailBackfill(database: Database, limit: number): Promise<number> {
  const jobs = new JobService(database);
  const candidates = await findSoftThumbnails(database, limit);
  for (const row of candidates) {
    await jobs.enqueue({ type: 'PROCESS_PHOTO_ASSETS', payload: { photoId: row.photo_id, sourceAssetId: row.source_asset_id, regenerate: true } });
  }
  return candidates.length;
}
