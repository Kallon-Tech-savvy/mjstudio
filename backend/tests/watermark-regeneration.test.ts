import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { ProcessPhotoAssetsHandler } from '../src/services/job-handlers.js';
import { JobService } from '../src/services/job-service.js';

const migrationPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../src/db/migrations/099_gallery_watermark.sql',
);

describe('Watermark migration and derivative regeneration reliability', () => {
  it('migration 099 is idempotent, clears stale lock columns, and does not reset active processing jobs', async () => {
    const sql = await fs.readFile(migrationPath, 'utf8');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS watermark_enabled');
    expect(sql).not.toContain("UPDATE photo_assets");
    expect(sql).toContain('locked_until = NULL');
    expect(sql).toContain('lock_token = NULL');
    expect(sql).toContain("WHERE application_jobs.status IN ('completed', 'failed')");
  });

  it('JobService.enqueueInTransaction clears stale locks on completed/failed conflicts without resetting active jobs', async () => {
    const executed: string[] = [];
    const queryable = {
      query: vi.fn(async (sql: string) => {
        executed.push(sql);
        return { rows: [{ id: 'job-1', payload: {} }] };
      }),
    };
    const jobs = new JobService({ query: vi.fn(), connect: vi.fn() } as never);
    await jobs.enqueueInTransaction(queryable, {
      type: 'PROCESS_PHOTO_ASSETS',
      payload: {
        photoId: '11111111-1111-4111-8111-111111111111',
        sourceAssetId: '22222222-2222-4222-8222-222222222222',
        regenerate: true,
      },
    });
    const sql = executed[0] ?? '';
    expect(sql).toContain("WHEN application_jobs.status IN ('completed', 'failed') THEN NULL");
    expect(sql).toContain('locked_until = CASE');
    expect(sql).toContain('lock_token = CASE');
  });

  it('preserves prior current preview/thumbnail assets and cleans up partial files when regeneration fails', async () => {
    const supersededIds: string[] = [];
    const deletedKeys: string[] = [];

    const transaction = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql.includes('FROM photos p JOIN photo_assets pa ON pa.photo_id = p.id')) {
          return {
            rows: [{
              gallery_id: 'gallery-1',
              storage_key: 'studios/1/galleries/1/photos/1/original',
              upload_status: 'uploaded',
              state: 'current',
              deleted_at: null,
            }],
          };
        }
        if (sql.includes('SELECT watermark_enabled FROM galleries')) {
          return { rows: [{ watermark_enabled: true }] };
        }
        if (sql.includes('SELECT id, upload_status, processing_status, state FROM photo_assets')) {
          return {
            rows: [{
              id: params?.[1] === 'preview' ? 'existing-preview' : 'existing-thumb',
              upload_status: 'uploaded',
              processing_status: 'ready',
              state: 'current',
            }],
          };
        }
        if (sql.includes("UPDATE photo_assets SET state = 'superseded'")) {
          supersededIds.push(String(params?.[0]));
          return { rowCount: 1, rows: [] };
        }
        return { rows: [] };
      }),
    } as never;

    const handler = new ProcessPhotoAssetsHandler(
      {
        createPreview: vi.fn().mockResolvedValue({ mimeType: 'image/webp', fileSize: 1200, width: 2048, height: 1365 }),
        createThumbnail: vi.fn().mockRejectedValue(new Error('Sharp processing failed')),
      },
      {
        verifyObject: vi.fn().mockResolvedValue({ mimeType: 'image/webp', fileSize: 1200, width: 2048, height: 1365 }),
        deleteObject: vi.fn(async (key: string) => {
          deletedKeys.push(key);
        }),
      },
    );

    await expect(
      handler.execute(
        {
          id: 'job-regen',
          type: 'PROCESS_PHOTO_ASSETS',
          attempts: 1,
          lockToken: 'lock-1',
          payload: {
            photoId: '11111111-1111-4111-8111-111111111111',
            sourceAssetId: '22222222-2222-4222-8222-222222222222',
            regenerate: true,
          },
        },
        transaction,
      ),
    ).rejects.toThrow('Sharp processing failed');

    // Prior thumbnail was never superseded because thumbnail generation failed before supersede.
    expect(supersededIds).not.toContain('existing-thumb');
    // Partial files generated during the failed attempt were cleaned up.
    expect(deletedKeys.length).toBeGreaterThanOrEqual(1);
  });
});
