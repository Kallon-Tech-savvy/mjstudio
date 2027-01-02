import { CatalogService } from '../../src/services/catalog-service.js';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { unavailableServices } from '../../src/services/container.js';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildPhotographerContext, type PhotographerContext } from '../../src/auth/context.js';
import { GalleryService } from '../../src/services/gallery-service.js';
import { ClientSessionService, GalleryAccessService } from '../../src/services/client-access-service.js';
import { DownloadService, SelectionService, FeedbackService } from '../../src/services/client-workflow-services.js';
import { ProofingService } from '../../src/services/proofing-service.js';
import { DeliveryService } from '../../src/services/delivery-service.js';
import type { PhotoStorage } from '../../src/services/photo-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Database journey tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const cleanup: Array<{ studioId: string; userId: string }> = [];
const delivery = { deliver: async () => undefined, resend: async () => undefined };
const limiter = { assertAllowed: async () => undefined };
const galleries = new GalleryService(pool);
const access = new GalleryAccessService(pool, delivery);
const sessions = new ClientSessionService(pool, limiter);
const selections = new SelectionService(pool);
const proofing = new ProofingService(pool);
const deliveries = new DeliveryService(pool);

async function fixture() {
  const userId = randomUUID();
  const studioId = randomUUID();
  const membershipId = randomUUID();
  cleanup.push({ studioId, userId });
  const email = `journey-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1, $2, 'Test owner', 'integration-test')", [userId, email]);
  await pool.query("INSERT INTO studios (id, name) VALUES ($1, 'Test studio')", [studioId]);
  await pool.query("INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1, $2, $3, 'owner')", [membershipId, studioId, userId]);
  const actor = buildPhotographerContext({ userId, studioId, membershipId, email, displayName: 'Test owner', role: 'owner' });
  const gallery = await galleries.create(actor, { name: 'Integration portraits', newClient: { name: 'Test client' } });
  return { actor, galleryId: gallery.id as string };
}

async function readyPhoto(galleryId: string, missingThumbnail = false, position = 0) {
  const photoId = randomUUID();
  await pool.query("INSERT INTO photos (id, gallery_id, filename, position, status) VALUES ($1, $2, 'portrait.jpg', $3, 'active')", [photoId, galleryId, position]);
  for (const type of missingThumbnail ? ['original', 'preview'] : ['original', 'preview', 'thumbnail', 'download']) {
    await pool.query(`INSERT INTO photo_assets (id, photo_id, type, state, storage_key, mime_type, upload_status, processing_status)
      VALUES ($1, $2, $3, 'current', $4, $5, 'uploaded', $6)`,
    [
      randomUUID(),
      photoId,
      type,
      `integration/${photoId}/${type}`,
      type === 'preview' || type === 'thumbnail' ? 'image/webp' : 'image/jpeg',
      type === 'original' ? 'not_required' : 'ready',
    ]);
  }
  return photoId;
}

async function publishedFixture(permission: 'view' | 'view_download' = 'view_download') {
  const context = await fixture();
  const photoId = await readyPhoto(context.galleryId);
  const grant = await access.create(context.actor, context.galleryId, { permission });
  await galleries.publish(context.actor, context.galleryId);
  const session = await sessions.create(grant.secretToken, grant.pin, randomUUID());
  const client = await sessions.resolve(session.sessionToken);
  return { ...context, photoId, client, session };
}

/** The photographer has released the final photographs, which opens downloads. */
async function releaseFinalPhotos(f: { galleryId: string; photoId: string }) {
  const delivery = randomUUID();
  await pool.query(
    `INSERT INTO gallery_deliveries (id, gallery_id, client_id, status, ready_at, released_at)
     SELECT $1, g.id, g.client_id, 'ready', NOW(), NOW() FROM galleries g WHERE g.id = $2`, [delivery, f.galleryId]);
  await pool.query(
    `INSERT INTO gallery_delivery_items (id, delivery_id, photo_id, asset_id, status)
     SELECT $1, $2, $3, pa.id, 'ready' FROM photo_assets pa WHERE pa.photo_id = $3 AND pa.type = 'original'`,
    [randomUUID(), delivery, f.photoId]);
}

async function waitForBlockedRequest(blockerPid: number, settled: () => boolean) {
  const deadline = Date.now() + 5_000;
  while (!settled() && Date.now() < deadline) {
    const result = await pool.query('SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS blocked', [blockerPid]);
    if (result.rows[0].blocked) return true;
    await delay(10);
  }
  return false;
}

async function waitForBlockedQuery(queryPattern: string) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const result = await pool.query(
      'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0 AND query ILIKE $1) AS blocked',
      [queryPattern],
    );
    if (result.rows[0].blocked) return true;
    await delay(10);
  }
  return false;
}

beforeAll(async () => {
  const result = await pool.query('SELECT COUNT(*)::int AS count FROM schema_migrations');
  expect(result.rows[0].count).toBeGreaterThanOrEqual(7);
});
afterEach(async () => {
  for (const row of cleanup.splice(0)) {
    await pool.query('DELETE FROM studios WHERE id = $1', [row.studioId]);
    await pool.query('DELETE FROM users WHERE id = $1', [row.userId]);
  }
});
afterAll(async () => { await pool.end(); });

describe('PostgreSQL gallery journey', () => {
  it('sets a seven-day expiry by default and respects a photographer-selected expiry', async () => {
    const f = await fixture();
    const created = await galleries.get(f.actor, f.galleryId);
    const remaining = new Date(created.expiresAt as string | Date).getTime() - Date.now();
    expect(remaining).toBeGreaterThan(6 * 24 * 60 * 60 * 1000);
    expect(remaining).toBeLessThanOrEqual(7 * 24 * 60 * 60 * 1000);

    const chosenExpiry = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    const custom = await galleries.create(f.actor, {
      name: 'Custom expiry',
      newClient: { name: 'Custom expiry client' },
      expiresAt: chosenExpiry,
    });
    const customGallery = await galleries.get(f.actor, custom.id as string);
    expect(new Date(customGallery.expiresAt as string | Date).getTime()).toBe(chosenExpiry.getTime());
  });
  it('lets the photographer close selection without deleting choices or blocking retouch notes', async () => {
    const f = await publishedFixture();
    await selections.setSelection(f.client, f.photoId, true);
    await galleries.update(f.actor, f.galleryId, { selectionEnabled: false });
    await expect(selections.setSelection(f.client, f.photoId, false)).rejects.toMatchObject({ code: 'SELECTION_DISABLED', statusCode: 403 });
    await expect(selections.submitSelection(f.client)).rejects.toMatchObject({ code: 'SELECTION_DISABLED' });
    expect((await selections.getSelection(f.client)).items[0].selected).toBe(true);
    const feedback = new FeedbackService(pool);
    await feedback.createPhotoFeedback(f.client, f.photoId, 'Please soften the background.', 'retouch');
    expect((await feedback.listForStudio(f.actor, f.galleryId))[0]).toMatchObject({ photoId: f.photoId, requestType: 'retouch', message: 'Please soften the background.' });
    await galleries.update(f.actor, f.galleryId, { selectionEnabled: true });
    await expect(selections.submitSelection(f.client)).resolves.toMatchObject({ status: 'submitted' });
  });

  it('blocks download capabilities globally without changing invitation permission or selection', async () => {
    const f = await publishedFixture();
    let calls = 0;
    const storage = { createDownloadCapability: async () => { calls++; return { url: 'https://example.test/original', expiresAt: new Date() }; } };
    const download = new DownloadService(pool, storage as PhotoStorage);
    await galleries.update(f.actor, f.galleryId, { downloadsEnabled: false });
    await expect(download.create(f.client, f.photoId)).rejects.toMatchObject({ code: 'DOWNLOADS_DISABLED', statusCode: 403 });
    expect(calls).toBe(0);
    await expect(selections.setSelection(f.client, f.photoId, true)).resolves.toMatchObject({ selected: true });
    expect((await galleries.get(f.actor, f.galleryId)).downloadsEnabled).toBe(false);
    await releaseFinalPhotos(f);
    await galleries.update(f.actor, f.galleryId, { downloadsEnabled: true });
    await expect(download.create(f.client, f.photoId)).resolves.toMatchObject({ url: 'https://example.test/original' });
    expect(calls).toBe(1);
  });

  it('rejects a blank retouch request and another studio changing gallery controls', async () => {
    const f = await publishedFixture();
    await expect(new FeedbackService(pool).createPhotoFeedback(f.client, f.photoId, ' ', 'retouch')).rejects.toMatchObject({ code: 'INVALID_FEEDBACK' });
    await expect(galleries.update({ ...f.actor, studioId: randomUUID() }, f.galleryId, { downloadsEnabled: false })).rejects.toBeDefined();
    expect((await galleries.get(f.actor, f.galleryId)).downloadsEnabled).toBe(true);
  });

  it('keeps downloads closed until the final photographs are released, then opens them for the released photographs only', async () => {
    const f = await publishedFixture();
    const sign = { createDownloadCapability: async () => ({ url: 'https://example.test/original.jpg', expiresAt: new Date() }) };
    const downloads = new DownloadService(pool, sign as PhotoStorage);
    const before = await deliveries.getClientDelivery(f.client, f.galleryId);
    expect(before.isReleased).toBe(false);
    await expect(downloads.create(f.client, f.photoId)).rejects.toMatchObject({ code: 'DOWNLOAD_NOT_RELEASED', statusCode: 403 });
    expect((await pool.query('SELECT COUNT(*)::int AS n FROM photo_downloads WHERE photo_id = $1', [f.photoId])).rows[0].n).toBe(0);
    expect((await new CatalogService(pool).getClientGallery(f.client, f.galleryId)).deliveryReleased).toBe(false);

    await releaseFinalPhotos(f);
    expect((await new CatalogService(pool).getClientGallery(f.client, f.galleryId)).deliveryReleased).toBe(true);
    await expect(downloads.create(f.client, f.photoId)).resolves.toMatchObject({ url: 'https://example.test/original.jpg' });

    // A photograph that is not part of the released set stays closed.
    const other = await readyPhoto(f.galleryId, false, 1);
    await expect(downloads.create(f.client, other)).rejects.toMatchObject({ code: 'DOWNLOAD_NOT_READY' });
  });

  it.each(['view-only', 'expired', 'gallery-expired', 'session-expired', 'revoked', 'session-revoked', 'unpublished', 'archived', 'deleted', 'unfinished', 'foreign-photo'] as const)(
    'rejects first-upload downloads across the %s boundary', async boundary => {
      const f = await publishedFixture(boundary === 'view-only' ? 'view' : 'view_download');
      await releaseFinalPhotos(f);
      let photoId = f.photoId;
      if (boundary === 'expired') await pool.query("UPDATE gallery_access SET created_at = NOW() - INTERVAL '1 day', expires_at = NOW() - INTERVAL '1 second' WHERE id = $1", [f.client.galleryAccessId]);
      if (boundary === 'gallery-expired') await pool.query("UPDATE galleries SET created_at = NOW() - INTERVAL '1 day', expires_at = NOW() - INTERVAL '1 second' WHERE id = $1", [f.galleryId]);
      if (boundary === 'session-expired') await pool.query("UPDATE client_sessions SET created_at = NOW() - INTERVAL '1 day', expires_at = NOW() - INTERVAL '1 second' WHERE id = $1", [f.client.clientSessionId]);
      if (boundary === 'revoked') await pool.query('UPDATE gallery_access SET revoked_at = NOW() WHERE id = $1', [f.client.galleryAccessId]);
      if (boundary === 'session-revoked') await pool.query('UPDATE client_sessions SET revoked_at = NOW() WHERE id = $1', [f.client.clientSessionId]);
      if (boundary === 'unpublished') await pool.query("UPDATE galleries SET publication_status = 'unpublished' WHERE id = $1", [f.galleryId]);
      if (boundary === 'archived') await pool.query('UPDATE galleries SET archived_at = NOW() WHERE id = $1', [f.galleryId]);
      if (boundary === 'deleted') await pool.query('UPDATE photos SET deleted_at = NOW() WHERE id = $1', [photoId]);
      if (boundary === 'unfinished') await pool.query("DELETE FROM photo_assets WHERE photo_id = $1 AND type = 'preview'", [photoId]);
      if (boundary === 'foreign-photo') photoId = (await publishedFixture()).photoId;
      let signed = false;
      const sign = { createDownloadCapability: async () => { signed = true; return { url: 'https://example.test/forbidden', expiresAt: new Date() }; } };
      await expect(new DownloadService(pool, sign as PhotoStorage).create(f.client, photoId)).rejects.toBeDefined();
      expect(signed).toBe(false);
    },
  );

  it.each(['gallery', 'invitation'] as const)('rejects %s expiry at verification and for an existing session', async (boundary) => {
    const f = await publishedFixture();
    const grant = await access.reset(f.actor, f.galleryId, 'view_download');
    const session = await sessions.create(grant.secretToken, grant.pin, randomUUID());
    const client = await sessions.resolve(session.sessionToken);
    const app = createApp({ ...unavailableServices(), clientSessions: sessions }, { allowedOrigins: ['http://localhost:3000'] });
    const verified = await request(app).post('/api/client/access/verify')
      .set('Origin', 'http://localhost:3000').send({ secret: grant.secretToken, pin: grant.pin }).expect(201);
    const cookieHeader = verified.headers['set-cookie'];
    const sessionCookie = (Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader).split(';')[0];
    const table = boundary === 'gallery' ? 'galleries' : 'gallery_access';
    const id = boundary === 'gallery' ? f.galleryId : grant.id;
    await pool.query(`UPDATE ${table} SET created_at = NOW() - INTERVAL '1 day', expires_at = NOW() - INTERVAL '1 second' WHERE id = $1`, [id]);
    const before = await pool.query('SELECT COUNT(*)::int AS count FROM client_sessions WHERE gallery_access_id = $1', [grant.id]);
    await expect(sessions.create(grant.secretToken, grant.pin, randomUUID()).then(
      () => 'accepted', (error: { code: string }) => error.code,
    )).resolves.toBe('INVALID_GALLERY_ACCESS');
    await expect(sessions.resolve(session.sessionToken)).rejects.toMatchObject({ statusCode: 401 });
    await expect(sessions.assertGallery(client, f.galleryId)).rejects.toMatchObject({ statusCode: 401 });
    const after = await pool.query('SELECT COUNT(*)::int AS count FROM client_sessions WHERE gallery_access_id = $1', [grant.id]);
    expect(after.rows[0].count).toBe(before.rows[0].count);
    const denied = await request(app).post('/api/client/access/verify')
      .set('Origin', 'http://localhost:3000').send({ secret: grant.secretToken, pin: grant.pin }).expect(404);
    expect(denied.body.error.code).toBe('INVALID_GALLERY_ACCESS');
    expect(denied.headers['set-cookie']).toBeUndefined();
    await request(app).get(`/api/client/galleries/${f.galleryId}`).set('Cookie', sessionCookie).expect(401);
  });

  it('rechecks gallery expiry if it changes while PIN verification is in progress', async () => {
    const f = await publishedFixture();
    const grant = await access.reset(f.actor, f.galleryId, 'view_download');
    const expiring = await pool.connect();
    let verification: Promise<unknown> | undefined;
    try {
      await expiring.query('BEGIN');
      const { rows: [{ pid }] } = await expiring.query('SELECT pg_backend_pid() AS pid');
      await expiring.query("UPDATE galleries SET created_at = NOW() - INTERVAL '1 day', expires_at = NOW() - INTERVAL '1 second' WHERE id = $1", [f.galleryId]);
      let settled = false;
      verification = sessions.create(grant.secretToken, grant.pin, randomUUID()).then(
        (value) => { settled = true; return value; },
        (error: unknown) => { settled = true; return error; },
      );
      expect(await waitForBlockedRequest(pid, () => settled), 'verification must wait for gallery access changes').toBe(true);
      await expiring.query('COMMIT');
      expect(await verification).toMatchObject({ code: 'INVALID_GALLERY_ACCESS', statusCode: 404 });
      const count = await pool.query('SELECT COUNT(*)::int AS count FROM client_sessions WHERE gallery_access_id = $1', [grant.id]);
      expect(count.rows[0].count).toBe(0);
    } finally {
      await expiring.query('ROLLBACK');
      expiring.release();
      await verification;
    }
  });

  it.each(['gallery', 'photo'] as const)('serializes %s feedback with an overlapping invitation reset', async (kind) => {
    const f = await publishedFixture();
    const feedback = new FeedbackService(pool);
    const blocker = await pool.connect();
    let reset: Promise<unknown> | undefined;
    let submission: Promise<unknown> | undefined;
    try {
      await blocker.query('BEGIN');
      const { rows: [{ pid }] } = await blocker.query('SELECT pg_backend_pid() AS pid');
      await blocker.query('SELECT id FROM galleries WHERE id = $1 FOR UPDATE', [f.galleryId]);

      let resetSettled = false;
      reset = access.reset(f.actor, f.galleryId, 'view_download').then(
        (value) => { resetSettled = true; return value; },
        (error: unknown) => { resetSettled = true; return error; },
      );
      expect(await waitForBlockedRequest(pid, () => resetSettled), 'reset must queue behind the held gallery lock').toBe(true);

      let submissionSettled = false;
      submission = (kind === 'gallery'
        ? feedback.createGalleryFeedback(f.client, 'A gallery-level note')
        : feedback.createPhotoFeedback(f.client, f.photoId, 'Please adjust this portrait.', 'retouch')
      ).then(
        (value) => { submissionSettled = true; return value; },
        (error: unknown) => { submissionSettled = true; return error; },
      );
      expect(
        await waitForBlockedQuery('SELECT id FROM galleries WHERE id = $1 FOR SHARE'),
        'feedback must queue behind the already-waiting reset',
      ).toBe(true);

      await blocker.query('COMMIT');
      expect(await reset).toMatchObject({ id: expect.any(String) });
      expect(await submission).toMatchObject({ code: 'FORBIDDEN', statusCode: 403, message: 'INVALID_GALLERY_ACCESS' });

      const table = kind === 'gallery' ? 'gallery_feedback' : 'photo_feedback';
      const stored = await pool.query(`SELECT COUNT(*)::int AS count FROM ${table} WHERE gallery_access_id = $1`, [f.client.galleryAccessId]);
      expect(stored.rows[0].count).toBe(0);
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
      await reset;
      await submission;
    }
  });

  it.each(['gallery', 'photo'] as const)('commits %s feedback before a waiting invitation reset', async (kind) => {
    const f = await publishedFixture();
    const feedback = new FeedbackService(pool);
    const blocker = await pool.connect();
    let reset: Promise<unknown> | undefined;
    try {
      await blocker.query('BEGIN');
      const { rows: [{ pid }] } = await blocker.query('SELECT pg_backend_pid() AS pid');
      await blocker.query('SELECT id FROM galleries WHERE id = $1 FOR SHARE', [f.galleryId]);

      let resetSettled = false;
      reset = access.reset(f.actor, f.galleryId, 'view_download').then(
        (value) => { resetSettled = true; return value; },
        (error: unknown) => { resetSettled = true; return error; },
      );
      expect(await waitForBlockedRequest(pid, () => resetSettled), 'reset must wait for the feedback-side gallery lock').toBe(true);

      const submitted = kind === 'gallery'
        ? await feedback.createGalleryFeedback(f.client, 'A gallery-level note')
        : await feedback.createPhotoFeedback(f.client, f.photoId, 'Please adjust this portrait.', 'retouch');
      expect(submitted.id).toEqual(expect.any(String));

      await blocker.query('COMMIT');
      expect(await reset).toMatchObject({ id: expect.any(String) });

      const table = kind === 'gallery' ? 'gallery_feedback' : 'photo_feedback';
      const stored = await pool.query(`SELECT COUNT(*)::int AS count FROM ${table} WHERE gallery_access_id = $1`, [f.client.galleryAccessId]);
      expect(stored.rows[0].count).toBe(1);
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
      await reset;
    }
  });

  it('creates one gallery and client for concurrent attempts and a later lost-response retry', async () => {
    const { actor } = await fixture();
    const input = { requestId: randomUUID(), name: 'Retry portraits', newClient: { name: 'Retry client' } };
    const [first, second] = await Promise.all([galleries.create(actor, input), galleries.create(actor, input)]);
    expect(second).toEqual(first);
    expect(await galleries.create(actor, input)).toEqual(first);
    const count = await pool.query('SELECT COUNT(*)::int AS count FROM galleries WHERE studio_id = $1 AND name = $2', [actor.studioId, input.name]);
    expect(count.rows[0].count).toBe(1);
    const clients = await pool.query('SELECT COUNT(*)::int AS count FROM clients WHERE studio_id = $1 AND name = $2', [actor.studioId, input.newClient.name]);
    expect(clients.rows[0].count).toBe(1);
  });

  it('rejects changed payloads and rechecks membership before returning a creation receipt', async () => {
    const { actor } = await fixture();
    const input = { requestId: randomUUID(), name: 'Original request', newClient: { name: 'Receipt client' } };
    await galleries.create(actor, input);
    await expect(galleries.create(actor, { ...input, name: 'Changed request' })).rejects.toMatchObject({ code: 'CREATION_REQUEST_CONFLICT' });
    await pool.query('DELETE FROM studio_members WHERE studio_id = $1 AND user_id = $2', [actor.studioId, actor.userId]);
    await expect(galleries.create(actor, input)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('scopes creation receipts to the authenticated studio and photographer', async () => {
    const a = await fixture();
    const b = await fixture();
    const input = { requestId: randomUUID(), name: 'Shared key', newClient: { name: 'Isolated client' } };
    const first = await galleries.create(a.actor, input);
    const second = await galleries.create(b.actor, input);
    expect(first.id).not.toBe(second.id);
    expect(first.studioId).toBe(a.actor.studioId);
    expect(second.studioId).toBe(b.actor.studioId);
  });

  it('rolls back failed attempts without orphan clients or receipts and allows a corrected retry', async () => {
    const { actor } = await fixture();
    const input = { requestId: randomUUID(), name: 'Rollback request', newClient: { name: 'Rollback client' }, expiresAt: new Date('2000-01-01') };
    await expect(galleries.create(actor, input)).rejects.toMatchObject({ code: 'INVALID_GALLERY_DATA' });
    const clients = await pool.query('SELECT COUNT(*)::int AS count FROM clients WHERE studio_id = $1 AND name = $2', [actor.studioId, input.newClient.name]);
    expect(clients.rows[0].count).toBe(0);
    const receipts = await pool.query('SELECT COUNT(*)::int AS count FROM gallery_creation_requests WHERE studio_id = $1', [actor.studioId]);
    expect(receipts.rows[0].count).toBe(0);
    const result = await galleries.create(actor, { ...input, expiresAt: null });
    expect(result.name).toBe(input.name);
  });

  async function preparedFixture() {
    const f = await publishedFixture();
    const otherId = await readyPhoto(f.galleryId, false, 1);
    for (const id of [f.photoId, otherId]) await selections.setSelection(f.client, id, true);
    await selections.submitSelection(f.client);
    for (const id of [f.photoId, otherId]) await proofing.setReview(f.actor, f.galleryId, id, 'approved');
    await deliveries.prepareDelivery(f.actor, f.galleryId);
    return { ...f, otherId };
  }

  it('preserves a released delivery when preparation and release are retried together', async () => {
    const f = await preparedFixture();
    const released = await deliveries.releaseDelivery(f.actor, f.galleryId);
    const results = await Promise.all([
      deliveries.prepareDelivery(f.actor, f.galleryId),
      deliveries.releaseDelivery(f.actor, f.galleryId),
    ]);
    for (const result of results) {
      expect(result.releasedAt).toEqual(released.releasedAt);
      expect(result.items).toEqual(released.items);
      expect(result.status).toBe('ready');
    }
  });

  it.each(['deleted', 'missing-original'] as const)('rejects release if any prepared item is %s', async (state) => {
    const f = await preparedFixture();
    if (state === 'deleted') await pool.query('UPDATE photos SET deleted_at = NOW() WHERE id = $1', [f.otherId]);
    else await pool.query("UPDATE photo_assets SET state = 'superseded' WHERE photo_id = $1 AND type = 'original'", [f.otherId]);
    await expect(deliveries.releaseDelivery(f.actor, f.galleryId)).rejects.toMatchObject({ code: 'DELIVERY_NOT_READY' });
    expect((await deliveries.getClientDelivery(f.client, f.galleryId)).isReleased).toBe(false);
  });

  it('removes stale items only when the photographer prepares the unreleased delivery again', async () => {
    const f = await preparedFixture();
    await pool.query('UPDATE photos SET deleted_at = NOW() WHERE id = $1', [f.otherId]);
    const prepared = await deliveries.prepareDelivery(f.actor, f.galleryId);
    expect(prepared.items.map((item) => item.photoId)).toEqual([f.photoId]);
    expect(prepared.releasedAt).toBeNull();
    await deliveries.releaseDelivery(f.actor, f.galleryId);
    expect((await deliveries.getClientDelivery(f.client, f.galleryId)).items).toHaveLength(1);
  });

  it('keeps the approval of a released delivery item immutable', async () => {
    const f = await preparedFixture();
    await deliveries.releaseDelivery(f.actor, f.galleryId);
    await expect(proofing.setReview(f.actor, f.galleryId, f.photoId, 'needs_revision', 'Check the crop'))
      .rejects.toMatchObject({ code: 'DELIVERY_ALREADY_RELEASED' });
    const review = await pool.query('SELECT status FROM gallery_proofing_reviews WHERE photo_id = $1', [f.photoId]);
    expect(review.rows[0].status).toBe('approved');
  });

  it('waits for an overlapping proofing change before validating release', async () => {
    const f = await preparedFixture();
    const reviewing = await pool.connect();
    let release: Promise<unknown> | undefined;
    try {
      await reviewing.query('BEGIN');
      const { rows: [{ pid }] } = await reviewing.query('SELECT pg_backend_pid() AS pid');
      await reviewing.query('SELECT id FROM galleries WHERE id = $1 FOR UPDATE', [f.galleryId]);
      await reviewing.query("UPDATE gallery_proofing_reviews SET status = 'needs_revision', note = 'Check the crop' WHERE photo_id = $1", [f.photoId]);
      let settled = false;
      release = deliveries.releaseDelivery(f.actor, f.galleryId).then(
        (value) => { settled = true; return value; },
        (error: unknown) => { settled = true; return error; },
      );
      expect(await waitForBlockedRequest(pid, () => settled)).toBe(true);
      await reviewing.query('COMMIT');
      expect(await release).toMatchObject({ code: 'DELIVERY_NOT_READY' });
      expect((await deliveries.getClientDelivery(f.client, f.galleryId)).isReleased).toBe(false);
    } finally { await reviewing.query('ROLLBACK'); reviewing.release(); await release; }
  });

  it('rejects an edit that overlaps a submission and preserves both selection records', async () => {
    const { client, photoId } = await publishedFixture();
    await selections.setSelection(client, photoId, true);
    const selection = await selections.getSelection(client);
    const submitting = await pool.connect();
    let edit: Promise<unknown> | undefined;
    try {
      await submitting.query('BEGIN');
      const { rows: [{ pid }] } = await submitting.query('SELECT pg_backend_pid() AS pid');
      // Hold the same row update as submitSelection before its commit. The other
      // connection must wait BEFORE trusting the old draft status.
      await submitting.query("UPDATE gallery_selections SET status = 'submitted', submitted_at = NOW() WHERE id = $1", [selection.id]);
      let settled = false;
      edit = selections.setSelection(client, photoId, false).then(
        (value) => { settled = true; return value; },
        (error: unknown) => { settled = true; return error; },
      );
      const blocked = await waitForBlockedRequest(pid, () => settled);
      expect(blocked, 'edit must wait for the submission transaction').toBe(true);
      await submitting.query('COMMIT');
      expect(await edit).toMatchObject({ code: 'SELECTION_ALREADY_SUBMITTED' });
      const stored = await selections.getSelection(client);
      expect(stored.status).toBe('submitted');
      expect(stored.items).toEqual([expect.objectContaining({ photoId, selected: true })]);
      const legacy = await pool.query('SELECT selection FROM photo_selections WHERE gallery_access_id = $1 AND photo_id = $2', [client.galleryAccessId, photoId]);
      expect(legacy.rows[0].selection).toBe('favourite');
      expect((await selections.submitSelection(client)).selectedCount).toBe(1);
    } finally {
      await submitting.query('ROLLBACK');
      submitting.release();
      await edit;
    }
  });

  it('keeps the first submission time when the client sends again', async () => {
    const { client, photoId } = await publishedFixture();
    await selections.setSelection(client, photoId, true);
    const first = await selections.submitSelection(client);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await selections.submitSelection(client)).toEqual(first);
  });

  it.each([false, true])('returns one stable receipt for simultaneous submissions (existing shortlist: %s)', async (existing) => {
    const { client, photoId } = await publishedFixture();
    if (existing) await selections.setSelection(client, photoId, true);
    const receipts = await Promise.all([
      selections.submitSelection(client),
      selections.submitSelection(client),
    ]);
    expect(receipts[0]).toEqual(receipts[1]);
    expect(receipts[0]).toMatchObject({ status: 'submitted', selectedCount: existing ? 1 : 0 });
    await expect(selections.setSelection(client, photoId, false)).rejects.toMatchObject({ code: 'SELECTION_ALREADY_SUBMITTED' });
  });

  it.each(['read', 'edit', 'submit'] as const)('rejects a %s waiting on access revocation without changing the shortlist', async (operation) => {
    const { client, photoId } = await publishedFixture();
    await selections.setSelection(client, photoId, true);
    const revoking = await pool.connect();
    let request: Promise<unknown> | undefined;
    try {
      await revoking.query('BEGIN');
      const { rows: [{ pid }] } = await revoking.query('SELECT pg_backend_pid() AS pid');
      await revoking.query('UPDATE gallery_access SET revoked_at = NOW() WHERE id = $1', [client.galleryAccessId]);
      let settled = false;
      const pending = operation === 'read' ? selections.getSelection(client)
        : operation === 'edit' ? selections.setSelection(client, photoId, false)
        : selections.submitSelection(client);
      request = pending.then(
        (value) => { settled = true; return value; },
        (error: unknown) => { settled = true; return error; },
      );
      expect(await waitForBlockedRequest(pid, () => settled)).toBe(true);
      await revoking.query('COMMIT');
      expect(await request).toMatchObject({ statusCode: 403, code: 'FORBIDDEN', message: 'INVALID_GALLERY_ACCESS' });
      const stored = await pool.query(`SELECT gs.status, gsi.selected FROM gallery_selections gs
        JOIN gallery_selection_items gsi ON gsi.gallery_selection_id = gs.id
        WHERE gs.gallery_access_id = $1`, [client.galleryAccessId]);
      expect(stored.rows).toEqual([{ status: 'draft', selected: true }]);
    } finally {
      await revoking.query('ROLLBACK');
      revoking.release();
      await request;
    }
  });

  it('finishes download capability issuance before an overlapping invitation reset', async () => {
    const f = await publishedFixture();
    await releaseFinalPhotos(f);
    let markSignerStarted!: () => void;
    let releaseSigner!: (value: { url: string; expiresAt: Date }) => void;
    const signerStarted = new Promise<void>((resolve) => { markSignerStarted = resolve; });
    const signerResult = new Promise<{ url: string; expiresAt: Date }>((resolve) => { releaseSigner = resolve; });
    const signer: Pick<PhotoStorage, 'createDownloadCapability'> = {
      createDownloadCapability: async () => {
        markSignerStarted();
        return signerResult;
      },
    };
    let reset: Promise<unknown> | undefined;
    let download: Promise<unknown> | undefined;
    try {
      download = new DownloadService(pool, signer as PhotoStorage).create(f.client, f.photoId);
      await signerStarted;

      let resetSettled = false;
      reset = access.reset(f.actor, f.galleryId, 'view').then(
        (value) => { resetSettled = true; return value; },
        (error: unknown) => { resetSettled = true; return error; },
      );
      expect(
        await waitForBlockedQuery('SELECT id, client_id FROM galleries WHERE id = $1 AND studio_id = $2 FOR UPDATE'),
        'reset must wait while the download capability is being issued',
      ).toBe(true);

      releaseSigner({ url: 'https://example.test/fixture-download', expiresAt: new Date(Date.now() + 120_000) });
      expect(await download).toMatchObject({ url: 'https://example.test/fixture-download' });
      expect(await reset).toMatchObject({ id: expect.any(String) });
      const stored = await pool.query(
        'SELECT COUNT(*)::int AS count FROM photo_downloads WHERE gallery_access_id = $1 AND photo_id = $2',
        [f.client.galleryAccessId, f.photoId],
      );
      expect(stored.rows[0].count).toBe(1);
    } finally {
      releaseSigner?.({ url: 'https://example.test/fixture-download', expiresAt: new Date(Date.now() + 120_000) });
      await reset;
      await download;
    }
  });

  it('rejects download capability issuance when invitation reset wins the gallery lock', async () => {
    const f = await publishedFixture();
    const blocker = await pool.connect();
    let reset: Promise<unknown> | undefined;
    let download: Promise<unknown> | undefined;
    let signerCalled = false;
    const signer: Pick<PhotoStorage, 'createDownloadCapability'> = {
      createDownloadCapability: async () => {
        signerCalled = true;
        return { url: 'https://example.test/fixture-download', expiresAt: new Date(Date.now() + 120_000) };
      },
    };
    try {
      await blocker.query('BEGIN');
      const { rows: [{ pid }] } = await blocker.query('SELECT pg_backend_pid() AS pid');
      await blocker.query('SELECT id FROM galleries WHERE id = $1 FOR UPDATE', [f.galleryId]);

      let resetSettled = false;
      reset = access.reset(f.actor, f.galleryId, 'view').then(
        (value) => { resetSettled = true; return value; },
        (error: unknown) => { resetSettled = true; return error; },
      );
      expect(await waitForBlockedRequest(pid, () => resetSettled), 'reset must queue behind the held gallery lock').toBe(true);

      download = new DownloadService(pool, signer as PhotoStorage).create(f.client, f.photoId);
      expect(
        await waitForBlockedQuery('SELECT id, downloads_enabled FROM galleries WHERE id = $1 FOR SHARE'),
        'download must queue behind the already-waiting reset',
      ).toBe(true);

      await blocker.query('COMMIT');
      expect(await reset).toMatchObject({ id: expect.any(String) });
      await expect(download).rejects.toMatchObject({ code: 'DOWNLOAD_NOT_READY' });
      expect(signerCalled).toBe(false);
      const stored = await pool.query(
        'SELECT COUNT(*)::int AS count FROM photo_downloads WHERE gallery_access_id = $1 AND photo_id = $2',
        [f.client.galleryAccessId, f.photoId],
      );
      expect(stored.rows[0].count).toBe(0);
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
      await reset;
      // This race intentionally rejects the download after reset commits.
      await download?.catch(() => undefined);
    }
  });

  it('persists publication, verified client access, selection, proofing and explicit delivery release', async () => {
    const { actor, galleryId, photoId, client } = await publishedFixture();
    const stored = await galleries.get(actor, galleryId);
    expect(stored.publicationStatus).toBe('published');
    expect(stored.workflowStatus).toBe('reviewing');
    await selections.setSelection(client, photoId, true);
    const first = await selections.submitSelection(client);
    const retry = await selections.submitSelection(client);
    expect(first.selectedCount).toBe(1);
    expect(retry.id).toBe(first.id);
    await expect(selections.setSelection(client, photoId, false)).rejects.toMatchObject({ code: 'SELECTION_ALREADY_SUBMITTED' });
    await expect(deliveries.prepareDelivery(actor, galleryId)).rejects.toMatchObject({ code: 'UNAPPROVED_PHOTOS_EXIST' });
    await proofing.setReview(actor, galleryId, photoId, 'approved');
    const prepared = await deliveries.prepareDelivery(actor, galleryId);
    expect(prepared.items).toHaveLength(1);
    expect((await deliveries.getClientDelivery(client, galleryId)).isReleased).toBe(false);
    await deliveries.releaseDelivery(actor, galleryId);
    const released = await deliveries.getClientDelivery(client, galleryId);
    expect(released.isReleased).toBe(true);
    expect(released.items[0].photoId).toBe(photoId);
    const signer: Pick<PhotoStorage, 'createDownloadCapability'> = { createDownloadCapability: async () => ({ url: 'https://example.test/fixture-download', expiresAt: new Date(Date.now() + 60_000) }) };
    await new DownloadService(pool, signer as PhotoStorage).create(client, photoId);
    const downloads = await pool.query('SELECT COUNT(*)::int AS count FROM photo_downloads WHERE photo_id = $1', [photoId]);
    expect(downloads.rows[0].count).toBe(1);
  });

  it('keeps incomplete or access-less galleries private without a partial publication update', async () => {
    const { actor, galleryId } = await fixture();
    await readyPhoto(galleryId, true);
    await expect(galleries.publish(actor, galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_PUBLISHABLE' });
    await access.create(actor, galleryId, { permission: 'view' });
    await expect(galleries.publish(actor, galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_PUBLISHABLE' });
    const stored = await galleries.get(actor, galleryId);
    expect(stored.publicationStatus).toBe('unpublished');
    expect(stored.workflowStatus).toBe('draft');
    expect(stored.publishedAt).toBeNull();
  });

  it('revokes old sessions, preserves historical choices and starts replacement access fresh', async () => {
    const { actor, galleryId, photoId, client, session } = await publishedFixture();
    await selections.setSelection(client, photoId, true);
    await selections.submitSelection(client);
    const previousGrantId = client.galleryAccessId;
    const replacement = await access.reset(actor, galleryId, 'view');
    await expect(sessions.resolve(session.sessionToken)).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    const fresh = await sessions.create(replacement.secretToken, replacement.pin, randomUUID());
    const current = await sessions.resolve(fresh.sessionToken);
    const selection = await selections.getSelection(current);
    expect(selection.status).toBe('draft');
    expect(selection.items).toEqual([]);
    const historical = await pool.query(
      `SELECT gs.status, gsi.photo_id, gsi.selected
         FROM gallery_selections gs
         JOIN gallery_selection_items gsi ON gsi.gallery_selection_id = gs.id
        WHERE gs.gallery_access_id = $1`,
      [previousGrantId],
    );
    expect(historical.rows).toEqual([{ status: 'submitted', photo_id: photoId, selected: true }]);
    const legacy = await pool.query(
      'SELECT selection FROM photo_selections WHERE gallery_access_id = $1 AND photo_id = $2',
      [previousGrantId, photoId],
    );
    expect(legacy.rows[0].selection).toBe('favourite');
    await expect(new DownloadService(pool, {} as PhotoStorage).create(current, photoId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('rejects a different studio and a gallery uploader attempting to publish', async () => {
    const { actor, galleryId } = await fixture();
    await readyPhoto(galleryId);
    await access.create(actor, galleryId, { permission: 'view' });
    await expect(galleries.publish({ ...actor, studioId: randomUUID() }, galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });
    const uploaderId = randomUUID();
    cleanup.push({ studioId: actor.studioId, userId: uploaderId });
    await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1, $2, 'Test uploader', 'integration-test')", [uploaderId, `uploader-${uploaderId}@example.test`]);
    await pool.query("INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1, $2, $3, 'assistant')", [randomUUID(), actor.studioId, uploaderId]);
    await pool.query("INSERT INTO gallery_members (id, gallery_id, user_id, role) VALUES ($1, $2, $3, 'uploader')", [randomUUID(), galleryId, uploaderId]);
    const uploader: PhotographerContext = { ...actor, userId: uploaderId, role: 'assistant' };
    await expect(galleries.publish(uploader, galleryId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await galleries.get(actor, galleryId)).publicationStatus).toBe('unpublished');
  });
});


describe('Gallery/client invitation identity', () => {
  it('rejects mismatched clients, grant reassignment and duplicate link secrets in PostgreSQL', async () => {
    const a = await publishedFixture();
    const b = await publishedFixture();
    const rowA = (await pool.query('SELECT * FROM gallery_access WHERE id = $1', [a.client.galleryAccessId])).rows[0];
    const rowB = (await pool.query('SELECT * FROM gallery_access WHERE id = $1', [b.client.galleryAccessId])).rows[0];
    expect(rowA.client_id).toBe((await pool.query('SELECT client_id FROM galleries WHERE id = $1', [a.galleryId])).rows[0].client_id);
    await expect(pool.query(`INSERT INTO gallery_access (id, gallery_id, client_id, secret_token_hash, pin_hash, permission, revoked_at)
      VALUES ($1, $2, $3, $4, 'fixture-only', 'view', NOW())`, [randomUUID(), a.galleryId, rowB.client_id, randomUUID()])).rejects.toMatchObject({ code: '23503' });
    await expect(pool.query('UPDATE gallery_access SET gallery_id = $2, client_id = $3 WHERE id = $1', [rowA.id, b.galleryId, rowB.client_id])).rejects.toMatchObject({ code: '23514' });
    await expect(pool.query(`INSERT INTO gallery_access (id, gallery_id, client_id, secret_token_hash, pin_hash, permission, revoked_at)
      VALUES ($1, $2, $3, $4, 'fixture-only', 'view', NOW())`, [randomUUID(), b.galleryId, rowB.client_id, rowA.secret_token_hash])).rejects.toMatchObject({ code: '23505' });
    const sameStudioClient = await pool.query("INSERT INTO clients (id, studio_id, name) VALUES ($1, $2, 'Other client') RETURNING id", [randomUUID(), a.actor.studioId]);
    await expect(pool.query('UPDATE galleries SET client_id = $2 WHERE id = $1', [a.galleryId, sameStudioClient.rows[0].id])).rejects.toMatchObject({ code: '23503' });
  });

  it('allows one client multiple galleries without sharing access, resets or session scope', async () => {
    const a = await publishedFixture();
    const clientId = (await pool.query('SELECT client_id FROM galleries WHERE id = $1', [a.galleryId])).rows[0].client_id;
    const galleryB = await galleries.create(a.actor, { name: 'Second shoot', clientId });
    await readyPhoto(galleryB.id);
    const grantB = await access.create(a.actor, galleryB.id, { permission: 'view' });
    await galleries.publish(a.actor, galleryB.id);
    const sessionB = await sessions.create(grantB.secretToken, grantB.pin, randomUUID());
    const contextB = await sessions.resolve(sessionB.sessionToken);
    await expect(sessions.assertGallery(contextB, a.galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });
    await access.reset(a.actor, a.galleryId, 'view_download');
    await expect(sessions.resolve(a.session.sessionToken)).rejects.toMatchObject({ statusCode: 401 });
    await expect(sessions.resolve(sessionB.sessionToken)).resolves.toMatchObject({ galleryId: galleryB.id, permission: 'view' });
    await expect(sessions.assertGallery(contextB, galleryB.id)).resolves.toBeUndefined();
  });

  it('does not let a valid cookie from another gallery authorize the requested gallery', async () => {
    const a = await publishedFixture();
    const b = await publishedFixture();
    const app = createApp({ ...unavailableServices(), clientSessions: sessions, catalog: new CatalogService(pool) }, { allowedOrigins: ['http://localhost:3000'] });
    const name = (id: string) => `__Secure-mj_client_session_${id}`;
    const cookies = `${name(a.galleryId)}=${a.session.sessionToken}; ${name(b.galleryId)}=${b.session.sessionToken}`;
    await request(app).get(`/api/client/galleries/${a.galleryId}`).set('Cookie', cookies).expect(200);
    await request(app).get(`/api/client/galleries/${b.galleryId}`).set('Cookie', cookies).expect(200);
    await request(app).get(`/api/client/galleries/${a.galleryId}`).set('Cookie', `${name(a.galleryId)}=${b.session.sessionToken}`).expect(404);
    await request(app).post(`/api/client/galleries/${a.galleryId}/logout`).set('Origin', 'http://localhost:3000').set('Cookie', cookies).expect(204);
    await request(app).get(`/api/client/galleries/${a.galleryId}`).set('Cookie', cookies).expect(401);
    await request(app).get(`/api/client/galleries/${b.galleryId}`).set('Cookie', cookies).expect(200);
  });
});

describe('Scoped collection filters and stable sorting', () => {
  it('searches all accessible galleries before pagination and keeps counts scoped', async () => {
    const f = await fixture();
    const catalog = new CatalogService(pool);
    const clientId = (await pool.query('SELECT client_id FROM galleries WHERE id = $1', [f.galleryId])).rows[0].client_id;
    for (let index = 0; index < 22; index++) await galleries.create(f.actor, { clientId, name: `Filler ${index}` });
    const target = await galleries.create(f.actor, { newClient: { name: 'Unique target client' }, name: 'Zebra portraits' });
    await readyPhoto(target.id); await access.create(f.actor, target.id, { permission: 'view' }); await galleries.publish(f.actor, target.id);
    const other = await fixture();
    await galleries.create(other.actor, { newClient: { name: 'Unique target client' }, name: 'Zebra portraits' });
    const result = await catalog.listGalleries(f.actor, 1, 1, { q: 'TARGET CLIENT', visibility: 'published', sort: 'name_asc' });
    expect(result.total).toBe(1); expect(result.items.map(item => item.id)).toEqual([target.id]);
    expect((await catalog.listGalleries(f.actor, 1, 100, { visibility: 'unpublished' })).total).toBe(23);
    expect((await catalog.listGalleries(f.actor, 1, 20, { q: "' OR 1=1 --" })).total).toBe(0);
    expect((await catalog.listGalleries(f.actor, 1, 20, { q: '%' })).total).toBe(0);
    const first = await galleries.create(f.actor, { clientId, name: 'Same name' });
    const second = await galleries.create(f.actor, { clientId, name: 'Same name' });
    await pool.query('UPDATE galleries SET created_at = $1 WHERE id = ANY($2::uuid[])', [new Date('2026-01-01'), [first.id, second.id]]);
    const page1 = await catalog.listGalleries(f.actor, 1, 1, { q: 'Same name', sort: 'newest' });
    const page2 = await catalog.listGalleries(f.actor, 2, 1, { q: 'Same name', sort: 'newest' });
    expect(page1.total).toBe(2); expect(page2.total).toBe(2);
    expect(new Set([page1.items[0].id, page2.items[0].id]).size).toBe(2);
    expect((await catalog.listGalleries(f.actor, 1, 1, { q: 'Same name', sort: 'newest' })).items[0].id).toBe(page1.items[0].id);
  });

  it('filters and sorts studio/client photos across pages without changing choices or leaking unfinished images', async () => {
    const f = await publishedFixture();
    const names = ['Alpha.jpg', 'literal_%_portrait.jpg', ...Array.from({ length: 19 }, (_, index) => `filler-${index}.jpg`), 'later-target.jpg'];
    for (let index = 0; index < names.length; index++) {
      const photoId = await readyPhoto(f.galleryId, false, index + 1);
      await pool.query('UPDATE photos SET filename = $2 WHERE id = $1', [photoId, names[index]]);
    }
    await pool.query("INSERT INTO photos (id,gallery_id,filename,position,status) VALUES ($1,$2,'processing-target.jpg',24,'processing'),($3,$2,'missing-thumbnail.jpg',25,'active')", [randomUUID(), f.galleryId, randomUUID()]);
    await pool.query(`UPDATE photo_assets SET width = 10, height = 10, mime_type = 'image/webp' WHERE photo_id IN (SELECT id FROM photos WHERE gallery_id = $1)`, [f.galleryId]);
    const { PhotoRepresentationService } = await import('../../src/services/photo-representation-service.js');
    const representations = new PhotoRepresentationService({ createViewCapability: async (key: string, ttl: number) => {
      expect(ttl).toBeLessThanOrEqual(600);
      return { url: `https://example.test/${key}`, expiresAt: new Date(Date.now() + ttl * 1000) };
    } } as PhotoStorage);
    const catalog = new CatalogService(pool, representations);
    const studio = await catalog.listPhotos(f.actor, f.galleryId, 1, 1, { q: 'target', status: 'processing', sort: 'newest' });
    expect(studio.total).toBe(1); expect(studio.items[0].filename).toBe('processing-target.jpg');
    const target = await catalog.listClientPhotos(f.client, f.galleryId, 1, 1, { q: 'TARGET', sort: 'name_desc' });
    expect(target.total).toBe(1); expect(target.items[0].filename).toBe('later-target.jpg');
    const literal = await catalog.listClientPhotos(f.client, f.galleryId, 1, 20, { q: '_%_' });
    expect(literal.total).toBe(1); expect(literal.items[0].filename).toBe('literal_%_portrait.jpg');
    const all = await catalog.listClientPhotos(f.client, f.galleryId, 1, 2, { sort: 'name_asc' });
    expect(all.total).toBe(23); expect(all.items[0].filename).toBe('Alpha.jpg');
    await selections.setSelection(f.client, f.photoId, true);
    await catalog.listClientPhotos(f.client, f.galleryId, 1, 1, { q: 'Alpha' });
    expect((await selections.getSelection(f.client)).items).toContainEqual(expect.objectContaining({ photoId: f.photoId, selected: true }));
    await expect(catalog.listClientPhotos(f.client, (await fixture()).galleryId, 1, 20, { q: 'target' })).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });
  });
});
