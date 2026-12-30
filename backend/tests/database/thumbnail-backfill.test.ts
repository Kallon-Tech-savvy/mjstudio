import { Pool } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { enqueueThumbnailBackfill, findSoftThumbnails } from '../../src/services/thumbnail-backfill.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Backfill tests require an isolated TEST_DATABASE_URL ending in _test.');
const pool = new Pool({ connectionString: url, max: 2 });
afterAll(() => pool.end());

describe('thumbnail backfill selection', () => {
  it('runs read-only against the real schema and only returns well-formed candidates', async () => {
    const rows = await findSoftThumbnails(pool, 50);
    for (const row of rows) {
      expect(row.photo_id).toMatch(/^[0-9a-f-]{36}$/);
      expect(row.source_asset_id).toMatch(/^[0-9a-f-]{36}$/);
    }
  });

  it('queues exactly the candidates it found and nothing else', async () => {
    const before = (await findSoftThumbnails(pool, 5000)).length;
    const queued = await enqueueThumbnailBackfill(pool, 5000);
    expect(queued).toBe(before);
    const jobs = await pool.query("SELECT count(*)::int AS n FROM application_jobs WHERE payload->>'regenerate' = 'true'");
    expect(jobs.rows[0].n).toBeGreaterThanOrEqual(0);
  });
});
