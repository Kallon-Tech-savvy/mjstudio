import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { CatalogService } from '../../src/services/catalog-service.js';
import { ClientSessionService, GalleryAccessService } from '../../src/services/client-access-service.js';
import { SelectionService } from '../../src/services/client-workflow-services.js';
import { GalleryService } from '../../src/services/gallery-service.js';
import { ProofingService } from '../../src/services/proofing-service.js';
import { PostgresRateLimitService } from '../../src/services/rate-limit-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Attack tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const limiter = new PostgresRateLimitService(pool);
const access = new GalleryAccessService(pool, { deliver: async () => undefined, resend: async () => undefined });
const sessions = new ClientSessionService(pool, { assertAllowed: (key: string) => limiter.assertAllowed(key, 'client-access') });
const galleries = new GalleryService(pool);
const selections = new SelectionService(pool);
const proofing = new ProofingService(pool);
const catalog = new CatalogService(pool, { createView: async () => ({ url: 'https://example.test/p.jpg' }) } as never);
const studios: string[] = [];
const users: string[] = [];

async function tenant(label: string) {
  const studioId = randomUUID();
  const userId = randomUUID();
  studios.push(studioId); users.push(userId);
  const email = `${label}-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,$3,'integration-test')", [userId, email, label]);
  await pool.query('INSERT INTO studios (id, name) VALUES ($1,$2)', [studioId, `${label} studio`]);
  const membershipId = randomUUID();
  await pool.query("INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,'owner')", [membershipId, studioId, userId]);
  const actor = buildPhotographerContext({ userId, studioId, membershipId, email, role: 'owner' });
  const gallery = await galleries.create(actor, { name: `${label} gallery`, newClient: { name: `${label} client` } });
  const galleryId = (gallery as { id: string }).id;
  const photoIds: string[] = [];
  for (let position = 0; position < 3; position++) {
    const photoId = randomUUID();
    photoIds.push(photoId);
    await pool.query("INSERT INTO photos (id, gallery_id, filename, position, status) VALUES ($1,$2,$3,$4,'active')", [photoId, galleryId, `${label}-${position}.jpg`, position]);
    for (const type of ['original', 'preview', 'thumbnail'])
      await pool.query(`INSERT INTO photo_assets (id, photo_id, type, state, storage_key, mime_type, upload_status, processing_status, width, height)
        VALUES ($1,$2,$3,'current',$4,'image/jpeg','uploaded',$5,100,100)`, [randomUUID(), photoId, type, `atk/${photoId}/${type}`, type === 'original' ? 'not_required' : 'ready']);
  }
  const grant = await access.create(actor, galleryId, { permission: 'view' });
  await galleries.publish(actor, galleryId);
  const client = await sessions.resolve((await sessions.create(grant.secretToken, grant.pin, randomUUID())).sessionToken);
  return { actor, galleryId, photoIds, client, grant };
}

afterEach(async () => {
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id=$1', [id]);
  for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]);
});
afterAll(async () => { await pool.end(); });

describe('one studio cannot touch another studio', () => {
  it('cannot read, list, approve or reconfigure a gallery it does not belong to', async () => {
    const a = await tenant('alpha');
    const b = await tenant('bravo');
    await selections.setSelection(b.client, b.photoIds[0], true);
    await selections.submitSelection(b.client);
    await expect(galleries.get(a.actor, b.galleryId)).rejects.toMatchObject({ statusCode: expect.any(Number) });
    await expect(catalog.listPhotos(a.actor, b.galleryId, 1, 20)).rejects.toBeTruthy();
    await expect(proofing.approveSelection(a.actor, b.galleryId)).rejects.toBeTruthy();
    await expect(proofing.withdrawApproval(a.actor, b.galleryId)).rejects.toBeTruthy();
    await expect(proofing.setReview(a.actor, b.galleryId, b.photoIds[0], 'approved')).rejects.toBeTruthy();
    await expect(galleries.update(a.actor, b.galleryId, { selectionLimit: 1 })).rejects.toBeTruthy();
    const untouched = await pool.query('SELECT approved_at FROM gallery_selections gs JOIN gallery_access ga ON ga.id = gs.gallery_access_id WHERE ga.gallery_id = $1', [b.galleryId]);
    expect(untouched.rows.every((row) => row.approved_at === null)).toBe(true);
    expect((await pool.query('SELECT selection_limit FROM galleries WHERE id = $1', [b.galleryId])).rows[0].selection_limit).toBeNull();
  });
});

describe('a client cannot leave their own gallery', () => {
  it('cannot choose, read or open a photograph from another gallery', async () => {
    const a = await tenant('alpha');
    const b = await tenant('bravo');
    await expect(selections.setSelection(a.client, b.photoIds[0], true)).rejects.toMatchObject({ code: 'PHOTO_NOT_FOUND' });
    await expect(catalog.getClientPhoto(a.client, a.galleryId, b.photoIds[0])).rejects.toMatchObject({ code: 'PHOTO_NOT_FOUND' });
    await expect(catalog.getClientPhoto(a.client, b.galleryId, b.photoIds[0])).rejects.toMatchObject({ code: 'PHOTO_NOT_FOUND' });
    await expect(catalog.listClientPhotos(a.client, b.galleryId, 1, 20)).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });
    const rows = await pool.query('SELECT 1 FROM gallery_selection_items WHERE photo_id = $1', [b.photoIds[0]]);
    expect(rows.rowCount).toBe(0);
  });

  it('cannot see photographs the photographer hid after approving the selection', async () => {
    const a = await tenant('alpha');
    await selections.setSelection(a.client, a.photoIds[0], true);
    await selections.submitSelection(a.client);
    await proofing.approveSelection(a.actor, a.galleryId);
    const listed = (await catalog.listClientPhotos(a.client, a.galleryId, 1, 100)).items.map((i: { photoId: string }) => i.photoId);
    expect(listed).toEqual([a.photoIds[0]]);
    for (const hidden of a.photoIds.slice(1)) {
      await expect(catalog.getClientPhoto(a.client, a.galleryId, hidden)).rejects.toMatchObject({ code: 'PHOTO_NOT_FOUND' });
      await expect(selections.setSelection(a.client, hidden, true)).rejects.toBeTruthy();
    }
  });

  it('cannot get a download before the final photographs are released', async () => {
    const a = await tenant('alpha');
    const { DownloadService } = await import('../../src/services/client-workflow-services.js');
    const downloads = new DownloadService(pool, { createDownloadCapability: async () => ({ url: 'https://example.test/d', expiresAt: new Date() }) } as never, randomUUID);
    await expect(downloads.create({ ...a.client, permission: 'view_download' } as never, a.photoIds[0])).rejects.toBeTruthy();
  });
});

describe('injection and abuse', () => {
  it.each([
    ['a SQL drop statement', "'; DROP TABLE photos; --"], ['an always-true clause', "' OR '1'='1"], ['a percent sign', '%'], ['an underscore', '_'],
    ['a backslash', '\\'], ['a null byte', '\u0000'], ['10,000 characters', 'x'.repeat(10_000)],
  ])('treats search text made of %s as plain text', async (_label, q) => {
    const a = await tenant('alpha');
    const result = await catalog.listClientPhotos(a.client, a.galleryId, 1, 20, { q } as never).catch((error: { statusCode?: number }) => error);
    if (result instanceof Error || 'statusCode' in (result as object)) expect((result as { statusCode: number }).statusCode).toBeLessThan(500);
    else expect((result as { items: unknown[] }).items.length).toBeLessThanOrEqual(3);
    expect((await pool.query('SELECT count(*)::int AS n FROM photos WHERE gallery_id = $1', [a.galleryId])).rows[0].n).toBe(3);
  });

  it('locks out PIN guessing against one invitation', async () => {
    const a = await tenant('alpha');
    const fresh = await access.create(a.actor, a.galleryId, { permission: 'view' }).catch(async () => {
      await pool.query('UPDATE gallery_access SET revoked_at = NOW() WHERE gallery_id = $1 AND revoked_at IS NULL', [a.galleryId]);
      return access.create(a.actor, a.galleryId, { permission: 'view' });
    });
    const wrong = fresh.pin === '000000' ? '000001' : '000000';
    let blockedAt = 0;
    for (let attempt = 1; attempt <= 30; attempt++) {
      const outcome = await sessions.create(fresh.secretToken, wrong, `10.0.0.${attempt}`).then(() => 'ok', (error: { code?: string; statusCode?: number }) => error.statusCode === 429 ? 'limited' : 'denied');
      expect(outcome).not.toBe('ok');
      if (outcome === 'limited') { blockedAt = attempt; break; }
    }
    expect(blockedAt).toBeGreaterThan(0);
    // 8 attempts per 15 minutes; the fixed window can let up to twice that through across a boundary.
    expect(blockedAt).toBeLessThanOrEqual(17);
    // Even the correct PIN is refused while the lock holds: guessing cannot be paused and resumed.
    await expect(sessions.create(fresh.secretToken, fresh.pin, '10.9.9.9')).rejects.toMatchObject({ statusCode: 429 });
  });

  it('rate limits are swept so the bucket table cannot grow forever', async () => {
    await pool.query("INSERT INTO api_rate_limit_buckets (scope, subject_hash, bucket_start, request_count) VALUES ('login', 'old-test-subject', NOW() - INTERVAL '10 days', 1)");
    for (let i = 0; i < 600; i++) await limiter.assertAllowed(`sweep-${i}`, 'download').catch(() => undefined);
    const left = await pool.query("SELECT 1 FROM api_rate_limit_buckets WHERE subject_hash = 'old-test-subject'");
    expect(left.rowCount).toBe(0);
  });
});
