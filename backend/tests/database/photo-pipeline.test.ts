import { StorageClient } from '@supabase/storage-js';
import { SupabasePhotoStorage } from '../../src/infrastructure/supabase-photo-storage.js';
import { photoJobRuntime } from '../../src/infrastructure/photo-job-runtime.js';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { sha256Hex } from '../../src/infrastructure/image-copies.js';
import { LocalDevelopmentPhotoStorage } from '../../src/infrastructure/local-photo-storage.js';
import { GalleryService } from '../../src/services/gallery-service.js';
import { PhotoService, type PhotoStorage } from '../../src/services/photo-service.js';
import { JobService, JobWorker, PermanentJobError } from '../../src/services/job-service.js';
import { CleanupPhotoAssetsHandler, ProcessPhotoAssetsHandler, ReconcilePhotoAssetHandler } from '../../src/services/job-handlers.js';
import { ClientSessionService, GalleryAccessService } from '../../src/services/client-access-service.js';
import { CatalogService } from '../../src/services/catalog-service.js';
import { PhotoRepresentationService } from '../../src/services/photo-representation-service.js';
import { ClientPhotoRepresentationService } from '../../src/services/client-photo-representation-service.js';
import { unavailableServices } from '../../src/services/container.js';
import { clientCookieName } from '../../src/middleware/authentication.js';
import { SelectionService, DownloadService } from '../../src/services/client-workflow-services.js';
import { ProofingService } from '../../src/services/proofing-service.js';
import { DeliveryService } from '../../src/services/delivery-service.js';
import { EditingRequestService } from '../../src/services/editing-request-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Photo pipeline tests require an isolated TEST_DATABASE_URL ending in _test.');
const pool = new Pool({ connectionString: url, max: 4 });
const cleanup: Array<{ studioId: string; userId: string; galleryId: string; directory: string }> = [];

async function removeDirectoryWithRetry(directory: string) {
  try {
    await rm(directory, { recursive: true, force: true });
  } catch (error) {
    if (!['EBUSY', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
    console.warn(`Leaving locked test directory after cleanup retries: ${directory}`);
  }
}

async function fixture() {
  const userId = randomUUID();
  const studioId = randomUUID();
  const membershipId = randomUUID();
  const directory = await mkdtemp(join(tmpdir(), 'mj-pipeline-'));
  const row = { studioId, userId, directory, galleryId: '' };
  cleanup.push(row);
  const email = `pipeline-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1, $2, 'Pipeline owner', 'integration-test')", [userId, email]);
  await pool.query("INSERT INTO studios (id, name) VALUES ($1, 'Pipeline test studio')", [studioId]);
  await pool.query("INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1, $2, $3, 'owner')", [membershipId, studioId, userId]);
  const actor = buildPhotographerContext({ userId, studioId, membershipId, email, role: 'owner' });
  const galleries = new GalleryService(pool);
  const gallery = await galleries.create(actor, { name: 'Pipeline portraits', newClient: { name: 'Pipeline test client' } });
  row.galleryId = gallery.id;
  const storage = new LocalDevelopmentPhotoStorage(directory, 'http://localhost:3001');
  const jobs = new JobService(pool);
  const photos = new PhotoService(pool, storage, jobs);
  const app = createApp(undefined, { allowedOrigins: ['http://localhost:3000'], localPhotoStorage: storage });
  const image = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#345846' } }).png().toBuffer();
  const created = await photos.create(actor, gallery.id, { filename: 'portrait.png', mimeType: 'image/png', fileSize: image.length });
  const uploaded = await request(app).put(new URL(created.upload.url).pathname)
    .set('Origin', 'http://localhost:3000').set('Content-Type', 'image/png')
    .set('X-Upload-Capability', created.upload.headers?.['X-Upload-Capability'] ?? '').send(image);
  expect(uploaded.status).toBe(201);
  const source = await pool.query('SELECT id, storage_key FROM photo_assets WHERE photo_id = $1 AND type = $2', [created.photo.id, 'original']);
  return { actor, galleryId: gallery.id as string, storage, jobs, photos, galleries, app, image, photoId: created.photo.id as string, assetId: source.rows[0].id as string, sourceKey: source.rows[0].storage_key as string };
}

afterEach(async () => {
  for (const row of cleanup.splice(0)) {
    try {
      const photos = row.galleryId ? await pool.query('SELECT id FROM photos WHERE gallery_id = $1', [row.galleryId]) : { rows: [] };
      const ids = photos.rows.map((photo) => photo.id);
      await pool.query(`DELETE FROM application_jobs WHERE payload->>'photoId' = ANY($1::text[])
        OR payload->>'assetId' IN (SELECT id::text FROM photo_assets WHERE photo_id = ANY($1::uuid[]))`, [ids]);
      await pool.query('DELETE FROM studios WHERE id = $1', [row.studioId]);
      await pool.query('DELETE FROM users WHERE id = $1', [row.userId]);
    } finally { await removeDirectoryWithRetry(row.directory); }
  }
}, 60_000);
afterAll(async () => { await pool.end(); });

async function binaryResponse(app: ReturnType<typeof createApp>, capabilityUrl: string, cookie?: string) {
  const url = new URL(capabilityUrl, 'http://localhost:3001');
  const call = request(app).get(`${url.pathname}${url.search}`);
  if (cookie) call.set('Cookie', cookie);
  return call.buffer(true).parse((response, callback) => {
    const chunks: Buffer[] = [];
    response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    response.on('end', () => callback(null, Buffer.concat(chunks)));
    response.on('error', callback);
  });
}

async function photoState(photoId: string) {
  return (await pool.query('SELECT status FROM photos WHERE id = $1', [photoId])).rows[0].status;
}

async function processingState(photoId: string) {
  return (await pool.query("SELECT status, attempts FROM application_jobs WHERE job_type = 'PROCESS_PHOTO_ASSETS' AND payload->>'photoId' = $1", [photoId])).rows;
}

function verificationStorage(storage: PhotoStorage, verifyObject: PhotoStorage['verifyObject']): PhotoStorage {
  return {
    createUploadCapability: storage.createUploadCapability.bind(storage),
    createViewCapability: storage.createViewCapability.bind(storage),
    createDownloadCapability: storage.createDownloadCapability.bind(storage),
    verifyObject,
  };
}

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}


async function releaseFinalPhotos(galleryId: string, photoId: string) {
  const delivery = randomUUID();
  await pool.query(
    `INSERT INTO gallery_deliveries (id, gallery_id, client_id, status, ready_at, released_at)
     SELECT $1, g.id, g.client_id, 'ready', NOW(), NOW() FROM galleries g WHERE g.id = $2`, [delivery, galleryId]);
  await pool.query(
    `INSERT INTO gallery_delivery_items (id, delivery_id, photo_id, asset_id, status)
     SELECT $1, $2, $3, pa.id, 'ready' FROM photo_assets pa WHERE pa.photo_id = $3 AND pa.type = 'original'`,
    [randomUUID(), delivery, photoId]);
}

describe('real image, storage and PostgreSQL pipeline', () => {
  it('fails an abandoned final attempt once and rejects every stale lease operation', async () => {
    const f = await fixture();
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    await pool.query("UPDATE application_jobs SET max_attempts = 1 WHERE payload->>'photoId' = $1", [f.photoId]);
    const job = await f.jobs.claim('PROCESS_PHOTO_ASSETS');
    if (!job) throw new Error('Expected a processing job');
    expect(await f.jobs.claim('PROCESS_PHOTO_ASSETS')).toBeNull();
    expect(await photoState(f.photoId)).toBe('processing');
    await pool.query("UPDATE application_jobs SET locked_until = NOW() - INTERVAL '1 second' WHERE id = $1", [job.id]);
    await expect(f.jobs.heartbeat(job)).rejects.toMatchObject({ code: 'JOB_LEASE_LOST' });
    expect(await Promise.all([f.jobs.claim('PROCESS_PHOTO_ASSETS'), f.jobs.claim('PROCESS_PHOTO_ASSETS')])).toEqual([null, null]);
    expect(await processingState(f.photoId)).toEqual([{ status: 'failed', attempts: 1 }]);
    expect(await photoState(f.photoId)).toBe('failed');
    expect(await f.storage.verifyObject(f.sourceKey)).not.toBeNull();
    let touched = false;
    await expect(f.jobs.complete(job, async () => { touched = true; })).rejects.toMatchObject({ code: 'JOB_LEASE_LOST' });
    await expect(f.jobs.heartbeat(job)).rejects.toMatchObject({ code: 'JOB_LEASE_LOST' });
    await expect(f.jobs.fail(job, new Error('Stale attempt'))).rejects.toMatchObject({ code: 'JOB_LEASE_LOST' });
    expect(touched).toBe(false);
    const failed = await pool.query('SELECT failed_at, locked_until, lock_token, last_error FROM application_jobs WHERE id = $1', [job.id]);
    expect(failed.rows[0]).toMatchObject({ locked_until: null, lock_token: null, last_error: 'Worker lease expired on the final attempt.' });
    expect(failed.rows[0].failed_at).not.toBeNull();
  });

  it('honours the stored attempt limit when a worker reports a transient failure', async () => {
    const f = await fixture();
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    await pool.query("UPDATE application_jobs SET max_attempts = 2 WHERE payload->>'photoId' = $1", [f.photoId]);
    for (let attempt = 1; attempt <= 2; attempt++) {
      const job = await f.jobs.claim('PROCESS_PHOTO_ASSETS');
      if (!job) throw new Error('Expected a processing job');
      await f.jobs.fail(job, new Error('Temporary processor outage'));
      expect(await processingState(f.photoId)).toEqual([{ status: attempt === 2 ? 'failed' : 'pending', attempts: attempt }]);
      await pool.query('UPDATE application_jobs SET available_at = NOW() WHERE id = $1', [job.id]);
    }
    expect(await photoState(f.photoId)).toBe('failed');
  });

  it('does not reap an executing transaction even when its final lease expires', async () => {
    const f = await fixture();
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    await pool.query("UPDATE application_jobs SET max_attempts = 1 WHERE payload->>'photoId' = $1", [f.photoId]);
    const job = await f.jobs.claim('PROCESS_PHOTO_ASSETS', 2);
    if (!job) throw new Error('Expected a processing job');
    const started = gate();
    const resume = gate();
    const handler = new ProcessPhotoAssetsHandler(f.storage, f.storage);
    const completing = f.jobs.complete(job, async (transaction) => {
      started.release();
      await resume.promise;
      await handler.execute(job, transaction);
    });
    try {
      await started.promise;
      // Let the committed lease expire while complete() still holds its row lock.
      await pool.query('SELECT pg_sleep(2.1)');
      expect(await f.jobs.claim('PROCESS_PHOTO_ASSETS')).toBeNull();
    } finally { resume.release(); await completing; }
    expect(await photoState(f.photoId)).toBe('active');
    expect(await processingState(f.photoId)).toEqual([{ status: 'completed', attempts: 1 }]);
  });

  it.each(['active', 'deleted', 'superseded'] as const)('preserves newer %s photo state when expiring an abandoned job', async (state) => {
    const f = await fixture();
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    await pool.query("UPDATE application_jobs SET max_attempts = 1 WHERE payload->>'photoId' = $1", [f.photoId]);
    const job = await f.jobs.claim('PROCESS_PHOTO_ASSETS');
    if (!job) throw new Error('Expected a processing job');
    if (state === 'active') await pool.query("UPDATE photos SET status = 'active' WHERE id = $1", [f.photoId]);
    if (state === 'deleted') await pool.query('UPDATE photos SET deleted_at = NOW() WHERE id = $1', [f.photoId]);
    if (state === 'superseded') await pool.query("UPDATE photo_assets SET state = 'superseded' WHERE id = $1", [f.assetId]);
    await pool.query("UPDATE application_jobs SET locked_until = NOW() - INTERVAL '1 second' WHERE id = $1", [job.id]);
    await f.jobs.claim('PROCESS_PHOTO_ASSETS');
    expect(await processingState(f.photoId)).toEqual([{ status: 'failed', attempts: 1 }]);
    expect(await photoState(f.photoId)).toBe(state === 'active' ? 'active' : 'processing');
  });

  it.each([false, true])('returns the current state after a newer confirmation finishes (delayed verification succeeds: %s)', async (valid) => {
    const f = await fixture();
    const started = gate();
    const resume = gate();
    const storage = verificationStorage(f.storage, async (key) => {
      started.release();
      await resume.promise;
      return valid ? f.storage.verifyObject(key) : null;
    });
    const delayed = new PhotoService(pool, storage, f.jobs).uploadComplete(f.actor, f.galleryId, f.photoId)
      .catch((error: unknown) => error);
    try {
      await started.promise;
      await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
      await new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(f.storage, f.storage)).runOne();
      resume.release();
      expect(await delayed).toMatchObject({ status: 'active' });
      expect(await photoState(f.photoId)).toBe('active');
      expect(await processingState(f.photoId)).toEqual([{ status: 'completed', attempts: 1 }]);
    } finally { resume.release(); await delayed; }
  });

  it.each(['confirmation', 'reconciliation'] as const)('recovers a failed verification through %s using valid database transitions', async (recovery) => {
    const f = await fixture();
    const missing = verificationStorage(f.storage, async () => null);
    await expect(new PhotoService(pool, missing, f.jobs).uploadComplete(f.actor, f.galleryId, f.photoId))
      .rejects.toMatchObject({ code: 'UPLOAD_NOT_VERIFIED' });
    expect(await photoState(f.photoId)).toBe('failed');
    if (recovery === 'confirmation') {
      expect(await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId)).toMatchObject({ status: 'processing' });
    } else {
      await f.jobs.enqueue({ type: 'RECONCILE_PHOTO_ASSET', payload: { assetId: f.assetId } });
      await new JobWorker(f.jobs, new ReconcilePhotoAssetHandler(f.storage, f.jobs)).runOne();
    }
    expect(await photoState(f.photoId)).toBe('processing');
    expect(await processingState(f.photoId)).toEqual([{ status: 'pending', attempts: 0 }]);
    await new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(f.storage, f.storage)).runOne();
    expect(await photoState(f.photoId)).toBe('active');
  });

  it('rejects delayed confirmation after deletion without scheduling image processing', async () => {
    const f = await fixture();
    const started = gate();
    const resume = gate();
    const storage = verificationStorage(f.storage, async (key) => {
      const object = await f.storage.verifyObject(key);
      started.release();
      await resume.promise;
      return object;
    });
    const delayed = new PhotoService(pool, storage, f.jobs).uploadComplete(f.actor, f.galleryId, f.photoId)
      .catch((error: unknown) => error);
    try {
      await started.promise;
      await f.photos.delete(f.actor, f.galleryId, f.photoId);
      resume.release();
      expect(await delayed).toMatchObject({ code: 'PHOTO_NOT_FOUND' });
      expect(await processingState(f.photoId)).toEqual([]);
    } finally { resume.release(); await delayed; }
  });

  it.each(['active', 'deleted'] as const)('makes obsolete reconciliation a no-op for an %s photo', async (state) => {
    const f = await fixture();
    if (state === 'active') {
      await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
      await new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(f.storage, f.storage)).runOne();
    } else {
      await f.photos.delete(f.actor, f.galleryId, f.photoId);
    }
    let verified = false;
    const storage = {
      verifyObject: async () => { verified = true; return null; },
      deleteObject: f.storage.deleteObject.bind(f.storage),
    };
    await f.jobs.enqueue({ type: 'RECONCILE_PHOTO_ASSET', payload: { assetId: f.assetId } });
    await new JobWorker(f.jobs, new ReconcilePhotoAssetHandler(storage, f.jobs)).runOne();
    expect(verified).toBe(false);
    const job = await pool.query("SELECT status FROM application_jobs WHERE job_type = 'RECONCILE_PHOTO_ASSET' AND payload->>'assetId' = $1", [f.assetId]);
    expect(job.rows[0].status).toBe('completed');
    if (state === 'active') expect(await photoState(f.photoId)).toBe('active');
    else expect(await processingState(f.photoId)).toEqual([]);
  });

  it('retries reconciliation when the original is temporarily unavailable', async () => {
    const f = await fixture();
    let available = false;
    const storage = {
      verifyObject: (key: string) => available ? f.storage.verifyObject(key) : Promise.resolve(null),
      deleteObject: f.storage.deleteObject.bind(f.storage),
    };
    await f.jobs.enqueue({ type: 'RECONCILE_PHOTO_ASSET', payload: { assetId: f.assetId } });
    const worker = new JobWorker(f.jobs, new ReconcilePhotoAssetHandler(storage, f.jobs));
    await worker.runOne();
    const queued = await pool.query("SELECT status, attempts FROM application_jobs WHERE job_type = 'RECONCILE_PHOTO_ASSET' AND payload->>'assetId' = $1", [f.assetId]);
    expect(queued.rows).toEqual([{ status: 'pending', attempts: 1 }]);
    expect(await processingState(f.photoId)).toEqual([]);
    available = true;
    await pool.query("UPDATE application_jobs SET available_at = NOW() WHERE payload->>'assetId' = $1", [f.assetId]);
    await worker.runOne();
    expect(await processingState(f.photoId)).toEqual([{ status: 'pending', attempts: 0 }]);
  });

  async function approvedPick() {
    const f = await fixture();
    const grant = await new GalleryAccessService(pool, { deliver: async () => undefined, resend: async () => undefined }).create(f.actor, f.galleryId, { permission: 'view_download' });
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    await new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(f.storage, f.storage)).runOne();
    await f.galleries.publish(f.actor, f.galleryId);
    const sessions = new ClientSessionService(pool, { assertAllowed: async () => undefined });
    const client = await sessions.resolve((await sessions.create(grant.secretToken, grant.pin, randomUUID())).sessionToken);
    const selections = new SelectionService(pool);
    await selections.setSelection(client, f.photoId, true);
    await selections.submitSelection(client);
    await new ProofingService(pool).setReview(f.actor, f.galleryId, f.photoId, 'approved');
    return f;
  }

  it('cancels a half-uploaded edit and brings back the one it replaced', async () => {
    const f = await approvedPick();
    const first = await f.photos.createFinal(f.actor, f.galleryId, f.photoId, { mimeType: 'image/png' });
    const edit = await sharp({ create: { width: 600, height: 900, channels: 3, background: '#aa3322' } }).png().toBuffer();
    await request(f.app).put(new URL(first.upload.url).pathname).set('Origin', 'http://localhost:3000').set('Content-Type', 'image/png')
      .set('X-Upload-Capability', first.upload.headers?.['X-Upload-Capability'] ?? '').send(edit).expect(201);
    await f.photos.completeFinal(f.actor, f.galleryId, f.photoId);
    const deliveries = new DeliveryService(pool);
    await deliveries.prepareDelivery(f.actor, f.galleryId);
    await f.photos.createFinal(f.actor, f.galleryId, f.photoId, { mimeType: 'image/png' });
    await expect(deliveries.releaseDelivery(f.actor, f.galleryId)).rejects.toThrow();
    await expect(f.photos.cancelFinalUpload(f.actor, f.galleryId, f.photoId)).resolves.toEqual({ photoId: f.photoId, restoredAssetId: first.assetId });
    await expect(f.photos.cancelFinalUpload(f.actor, f.galleryId, f.photoId)).rejects.toMatchObject({ code: 'PHOTO_NOT_FOUND' });
    await deliveries.releaseDelivery(f.actor, f.galleryId);
  });

  it('refuses edits on an archived gallery', async () => {
    const f = await approvedPick();
    await f.photos.createFinal(f.actor, f.galleryId, f.photoId, { mimeType: 'image/png' });
    await pool.query('UPDATE galleries SET archived_at = NOW() WHERE id = $1', [f.galleryId]);
    await expect(f.photos.createFinal(f.actor, f.galleryId, f.photoId, { mimeType: 'image/png' })).rejects.toMatchObject({ code: 'INVALID_GALLERY_STATE' });
    await expect(f.photos.completeFinal(f.actor, f.galleryId, f.photoId)).rejects.toMatchObject({ code: 'INVALID_GALLERY_STATE' });
  });

  it('delivers the finished edit, not the original, once one is uploaded', async () => {
    const f = await fixture();
    const grant = await new GalleryAccessService(pool, { deliver: async () => undefined, resend: async () => undefined }).create(f.actor, f.galleryId, { permission: 'view_download' });
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    const worker = new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(f.storage, f.storage));
    await worker.runOne();
    await f.galleries.publish(f.actor, f.galleryId);
    const sessions = new ClientSessionService(pool, { assertAllowed: async () => undefined });
    const client = await sessions.resolve((await sessions.create(grant.secretToken, grant.pin, randomUUID())).sessionToken);
    const selections = new SelectionService(pool);
    await selections.setSelection(client, f.photoId, true);
    await selections.submitSelection(client);
    await expect(f.photos.createFinal(f.actor, f.galleryId, f.photoId, { mimeType: 'image/png' })).rejects.toMatchObject({ code: 'FINAL_NOT_ALLOWED' });
    await new ProofingService(pool).setReview(f.actor, f.galleryId, f.photoId, 'approved');
    const edit = await sharp({ create: { width: 600, height: 900, channels: 3, background: '#aa3322' } }).png().toBuffer();
    const started = await f.photos.createFinal(f.actor, f.galleryId, f.photoId, { mimeType: 'image/png', fileSize: edit.length });
    const deliveries = new DeliveryService(pool);
    await expect(deliveries.prepareDelivery(f.actor, f.galleryId)).rejects.toMatchObject({ code: 'FINAL_UPLOAD_INCOMPLETE' });
    await request(f.app).put(new URL(started.upload.url).pathname).set('Origin', 'http://localhost:3000').set('Content-Type', 'image/png')
      .set('X-Upload-Capability', started.upload.headers?.['X-Upload-Capability'] ?? '').send(edit).expect(201);
    await f.photos.completeFinal(f.actor, f.galleryId, f.photoId);
    await worker.runOne();
    await deliveries.prepareDelivery(f.actor, f.galleryId);
    const shown = async () => (await pool.query("SELECT type, width < height AS portrait FROM photo_assets WHERE photo_id = $1 AND type IN ('preview', 'thumbnail') AND state = 'current' ORDER BY type", [f.photoId])).rows;
    // Proofing still shows the landscape original until release.
    expect(await shown()).toEqual([{ type: 'preview', portrait: false }, { type: 'thumbnail', portrait: false }]);
    await deliveries.releaseDelivery(f.actor, f.galleryId);
    expect(await worker.runOne()).toBe(true);
    expect(await shown()).toEqual([{ type: 'preview', portrait: true }, { type: 'thumbnail', portrait: true }]);
    const capability = await new DownloadService(pool, f.storage).create(client, f.photoId);
    const downloaded = await binaryResponse(f.app, capability.url);
    expect(await sharp(downloaded.body).metadata()).toMatchObject({ width: 600, height: 900 });
  });

  it('creates a staged revision version only for an approved editing request', async () => {
    const f = await fixture();
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    const worker = new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(f.storage, f.storage));
    await worker.runOne();
    const grant = await new GalleryAccessService(pool, { deliver: async () => undefined, resend: async () => undefined })
      .create(f.actor, f.galleryId, { permission: 'view_download' });
    await f.galleries.publish(f.actor, f.galleryId);
    const sessions = new ClientSessionService(pool, { assertAllowed: async () => undefined });
    const client = await sessions.resolve((await sessions.create(grant.secretToken, grant.pin, randomUUID())).sessionToken);
    const editing = new EditingRequestService(pool);
    const submitted = await editing.submit(client, f.photoId, 'Please soften the background.', 'retouch');
    await expect(f.photos.createRevision(f.actor, f.galleryId, f.photoId, {
      editingRequestId: submitted.id,
      mimeType: 'image/png',
    })).rejects.toMatchObject({ code: 'EDITING_REQUEST_NOT_APPROVED' });
    await editing.approve(f.actor, f.galleryId, submitted.id);
    const edit = await sharp({ create: { width: 600, height: 900, channels: 3, background: '#aa3322' } }).png().toBuffer();
    const started = await f.photos.createRevision(f.actor, f.galleryId, f.photoId, {
      editingRequestId: submitted.id,
      mimeType: 'image/png',
      fileSize: edit.length,
    });
    expect(started.versionNumber).toBe(2);
    await request(f.app).put(new URL(started.upload.url).pathname)
      .set('Origin', 'http://localhost:3000').set('Content-Type', 'image/png')
      .set('X-Upload-Capability', started.upload.headers?.['X-Upload-Capability'] ?? '').send(edit).expect(201);
    await f.photos.completeRevision(f.actor, f.galleryId, f.photoId, {
      editingRequestId: submitted.id,
      versionId: started.versionId,
    });
    await worker.runOne();
    const version = await pool.query(
      `SELECT version_number, status, is_current, editing_request_id,
              preview_asset_id, thumbnail_asset_id, download_asset_id
         FROM photograph_versions WHERE id = $1`,
      [started.versionId],
    );
    expect(version.rows[0]).toMatchObject({
      version_number: 2,
      status: 'ready',
      is_current: true,
      editing_request_id: submitted.id,
    });
    expect(version.rows[0].preview_asset_id).toBeTruthy();
    expect(version.rows[0].thumbnail_asset_id).toBeTruthy();
    expect(version.rows[0].download_asset_id).toBeTruthy();
    const requestState = await pool.query(
      'SELECT status, result_version_id FROM editing_requests WHERE id = $1',
      [submitted.id],
    );
    expect(requestState.rows[0]).toMatchObject({
      status: 'completed',
      result_version_id: started.versionId,
    });
  }, 30_000);

  it('processes real files, serves client derivatives, releases the original and cleans up deleted assets', async () => {
    const f = await fixture();
    const access = new GalleryAccessService(pool, { deliver: async () => undefined, resend: async () => undefined });
    const grant = await access.create(f.actor, f.galleryId, { permission: 'view_download' });
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    expect(await photoState(f.photoId)).toBe('processing');
    await expect(f.galleries.publish(f.actor, f.galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_PUBLISHABLE' });
    const worker = new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(f.storage, f.storage));
    expect(await worker.runOne()).toBe(true);
    expect(await photoState(f.photoId)).toBe('active');
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    expect(await processingState(f.photoId)).toEqual([{ status: 'completed', attempts: 1 }]);
    await f.galleries.publish(f.actor, f.galleryId);
    const sessions = new ClientSessionService(pool, { assertAllowed: async () => undefined });
    const session = await sessions.create(grant.secretToken, grant.pin, randomUUID());
    const client = await sessions.resolve(session.sessionToken);
    const catalog = new CatalogService(pool, new PhotoRepresentationService(f.storage));
    const clientServices = {
      ...unavailableServices(),
      clientSessions: sessions,
      catalog,
      clientPhotoRepresentations: new ClientPhotoRepresentationService(pool, f.storage),
    };
    const clientApp = createApp(clientServices, { allowedOrigins: ['http://localhost:3000'], localPhotoStorage: f.storage });
    const cookie = `${clientCookieName(f.galleryId)}=${session.sessionToken}`;
    const listed = await catalog.listClientPhotos(client, f.galleryId, 1, 20);
    expect(listed.items[0].thumbnail).toMatchObject({ mimeType: 'image/webp', width: 480, height: 320 });
    expect(listed.items[0].thumbnail.url).not.toContain('storage');
    const thumbnail = await binaryResponse(clientApp, listed.items[0].thumbnail.url, cookie);
    expect(thumbnail.status).toBe(200);
    expect(thumbnail.headers['cache-control']).toContain('no-store');
    expect(await sharp(thumbnail.body).metadata()).toMatchObject({ format: 'webp', width: 480, height: 320 });
    const detail = await catalog.getClientPhoto(client, f.galleryId, f.photoId);
    expect(detail.thumbnail).toMatchObject({ mimeType: 'image/webp', width: 480, height: 320 });
    const refreshedThumbnail = await binaryResponse(clientApp, detail.thumbnail!.url, cookie);
    expect(refreshedThumbnail.status).toBe(200);
    expect(await sharp(refreshedThumbnail.body).metadata()).toMatchObject({ format: 'webp', width: 480, height: 320 });
    const preview = await binaryResponse(clientApp, detail.preview.url, cookie);
    expect(preview.status).toBe(200);
    expect(await sharp(preview.body).metadata()).toMatchObject({ format: 'webp', width: 1200, height: 800 });
    const downloads = new DownloadService(pool, f.storage);
    await expect(downloads.create(client, f.photoId)).rejects.toMatchObject({ code: 'DOWNLOAD_NOT_RELEASED' });
    const selections = new SelectionService(pool);
    await selections.setSelection(client, f.photoId, true);
    await selections.submitSelection(client);
    await new ProofingService(pool).setReview(f.actor, f.galleryId, f.photoId, 'approved');
    const deliveries = new DeliveryService(pool);
    await deliveries.prepareDelivery(f.actor, f.galleryId);
    await deliveries.releaseDelivery(f.actor, f.galleryId);
    const capability = await downloads.create(client, f.photoId);
    const original = await binaryResponse(f.app, capability.url);
    expect(original.status).toBe(200);
    expect(original.headers['content-disposition']).toContain('attachment');
    // Clients receive the location-free copy; the stored original is never touched.
    expect(await sharp(original.body).metadata()).toMatchObject({ format: 'png', width: 1200, height: 800 });
    expect((await f.storage.verifyObject(f.sourceKey))?.sha256).toBe(sha256Hex(f.image));

    await sessions.revoke(client.clientSessionId, session.sessionToken);
    expect((await binaryResponse(clientApp, detail.preview.url, cookie)).status).toBe(401);

    const secondSession = await sessions.create(grant.secretToken, grant.pin, randomUUID());
    const secondCookie = `${clientCookieName(f.galleryId)}=${secondSession.sessionToken}`;
    expect((await binaryResponse(clientApp, detail.preview.url, secondCookie)).status).toBe(200);
    await access.revoke(f.actor, f.galleryId);
    expect((await binaryResponse(clientApp, detail.preview.url, secondCookie)).status).toBe(401);

    const replacementGrant = await access.create(f.actor, f.galleryId, { permission: 'view_download' });
    const replacementSession = await sessions.create(replacementGrant.secretToken, replacementGrant.pin, randomUUID());
    const replacementCookie = `${clientCookieName(f.galleryId)}=${replacementSession.sessionToken}`;
    expect((await binaryResponse(clientApp, detail.preview.url, replacementCookie)).status).toBe(200);
    await f.photos.delete(f.actor, f.galleryId, f.photoId);
    await new JobWorker(f.jobs, new CleanupPhotoAssetsHandler(f.storage)).runOne();
    expect(await f.storage.verifyObject(f.sourceKey)).toBeNull();
    expect((await binaryResponse(clientApp, detail.preview.url, replacementCookie)).status).toBe(404);
  });

  it('recovers an interrupted verification by queuing processing exactly once', async () => {
    const f = await fixture();
    const unavailable: PhotoStorage = {
      createUploadCapability: f.storage.createUploadCapability.bind(f.storage),
      createViewCapability: f.storage.createViewCapability.bind(f.storage),
      createDownloadCapability: f.storage.createDownloadCapability.bind(f.storage),
      verifyObject: async () => { throw new Error('Temporary storage verification outage'); },
    };
    await expect(new PhotoService(pool, unavailable, f.jobs).uploadComplete(f.actor, f.galleryId, f.photoId)).rejects.toThrow('Temporary storage verification outage');
    await new JobWorker(f.jobs, new ReconcilePhotoAssetHandler(f.storage, f.jobs)).runOne();
    expect(await processingState(f.photoId)).toEqual([{ status: 'pending', attempts: 0 }]);
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    await new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(f.storage, f.storage)).runOne();
    expect(await photoState(f.photoId)).toBe('active');
    expect(await processingState(f.photoId)).toEqual([{ status: 'completed', attempts: 1 }]);
  });

  it('retries a failed image-processing transaction without duplicating current derivatives', async () => {
    const f = await fixture();
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    let fail = true;
    const previewKeys: string[] = [];
    const processor = {
      createPreview: async (source: string, destination: string) => { previewKeys.push(destination); return f.storage.createPreview(source, destination); },
      createThumbnail: async (source: string, destination: string) => {
        if (fail) throw new Error('Temporary image processor outage');
        return f.storage.createThumbnail(source, destination);
      },
    };
    const worker = new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(processor, f.storage));
    await worker.runOne();
    expect(await photoState(f.photoId)).toBe('processing');
    expect(await processingState(f.photoId)).toEqual([{ status: 'pending', attempts: 1 }]);
    const partial = await pool.query("SELECT COUNT(*)::int AS count FROM photo_assets WHERE photo_id = $1 AND type <> 'original'", [f.photoId]);
    expect(partial.rows[0].count).toBe(0);
    expect(await f.storage.verifyObject(previewKeys[0])).toBeNull();
    expect(await f.storage.verifyObject(f.sourceKey)).not.toBeNull();
    fail = false;
    await pool.query("UPDATE application_jobs SET available_at = NOW() WHERE payload->>'photoId' = $1", [f.photoId]);
    await worker.runOne();
    expect(await photoState(f.photoId)).toBe('active');
    expect(await processingState(f.photoId)).toEqual([{ status: 'completed', attempts: 2 }]);
    expect(previewKeys[1]).toBe(previewKeys[0]);
    const assets = await pool.query("SELECT COUNT(*)::int AS count FROM photo_assets WHERE photo_id = $1 AND type <> 'original' AND state = 'current' AND processing_status = 'ready'", [f.photoId]);
    expect(assets.rows[0].count).toBe(2);
  });

  it('replaces a stale failed derivative without colliding with its historical storage key', async () => {
    const f = await fixture();
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    const oldKey = `studios/assets/${f.photoId}/preview`;
    await f.storage.createPreview(f.sourceKey, oldKey);
    await pool.query("INSERT INTO photo_assets (id, photo_id, type, state, storage_key, upload_status, processing_status) VALUES ($1, $2, 'preview', 'current', $3, 'failed', 'failed')", [randomUUID(), f.photoId, oldKey]);
    await new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(f.storage, f.storage)).runOne();
    expect(await photoState(f.photoId)).toBe('active');
    expect(await processingState(f.photoId)).toEqual([{ status: 'completed', attempts: 1 }]);
    const assets = await pool.query("SELECT state, storage_key FROM photo_assets WHERE photo_id = $1 AND type = 'preview' ORDER BY created_at", [f.photoId]);
    expect(assets.rows).toHaveLength(2);
    expect(assets.rows[0]).toMatchObject({ state: 'superseded', storage_key: oldKey });
    expect(assets.rows[1].state).toBe('current');
    expect(assets.rows[1].storage_key).not.toBe(oldKey);
  });
  it('prevents an expired worker from running storage changes after another worker reclaims the job', async () => {
    const f = await fixture();
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    const abandoned = await f.jobs.claim('PROCESS_PHOTO_ASSETS');
    expect(abandoned).not.toBeNull();
    if (!abandoned) throw new Error('Processing job was not claimed.');
    await pool.query("UPDATE application_jobs SET locked_until = NOW() - INTERVAL '1 second' WHERE id = $1", [abandoned.id]);
    const current = await f.jobs.claim('PROCESS_PHOTO_ASSETS');
    expect(current?.id).toBe(abandoned.id);
    if (!current) throw new Error('Processing job was not reclaimed.');
    let changedStorage = false;
    await expect(f.jobs.complete(abandoned, async () => { changedStorage = true; })).rejects.toMatchObject({ code: 'JOB_LEASE_LOST' });
    expect(changedStorage).toBe(false);
    const handler = new ProcessPhotoAssetsHandler(f.storage, f.storage);
    await f.jobs.complete(current, (transaction) => handler.execute(current, transaction));
    expect(await photoState(f.photoId)).toBe('active');
    expect(await processingState(f.photoId)).toEqual([{ status: 'completed', attempts: 2 }]);
  });

  it('makes a permanent processing failure visible without deleting the verified original', async () => {
    const f = await fixture();
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    const processor = {
      createPreview: f.storage.createPreview.bind(f.storage),
      createThumbnail: async () => { throw new PermanentJobError('Image derivative could not be verified'); },
    };
    await new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(processor, f.storage)).runOne();
    expect(await photoState(f.photoId)).toBe('failed');
    expect(await processingState(f.photoId)).toEqual([{ status: 'failed', attempts: 1 }]);
    expect(await f.storage.verifyObject(f.sourceKey)).not.toBeNull();
    expect((await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId)).status).toBe('failed');
  });

});

describe('Private upload expiry cleanup', () => {
  it('persists the real upload expiry and sweeps objects recreated after deletion', async () => {
    const f = await fixture();
    const asset = await pool.query('SELECT upload_capability_expires_at FROM photo_assets WHERE id = $1', [f.assetId]);
    expect(new Date(asset.rows[0].upload_capability_expires_at).getTime()).toBeGreaterThan(Date.now());
    await f.photos.delete(f.actor, f.galleryId, f.photoId);
    const scheduled = await pool.query("SELECT available_at FROM application_jobs WHERE job_type = 'CLEANUP_PHOTO_ASSETS' AND dedupe_key = $1", [`${f.photoId}:upload-expired`]);
    expect(scheduled.rows).toHaveLength(1);
    expect(new Date(scheduled.rows[0].available_at).getTime()).toBeGreaterThan(new Date(asset.rows[0].upload_capability_expires_at).getTime());
    const cleanupWorker = new JobWorker(f.jobs, new CleanupPhotoAssetsHandler(f.storage));
    expect(await cleanupWorker.runOne()).toBe(true);
    expect(await f.storage.verifyObject(f.sourceKey)).toBeNull();
    // Reproduce a still-valid upload finishing after the first cleanup.
    const capability = await f.storage.createUploadCapability(f.sourceKey, 600, 'image/png');
    const late = await request(f.app).put(new URL(capability.url).pathname)
      .set('Origin', 'http://localhost:3000').set('Content-Type', 'image/png')
      .set('X-Upload-Capability', capability.headers['X-Upload-Capability']).send(f.image);
    expect(late.status).toBe(201);
    expect(await cleanupWorker.runOne()).toBe(false);
    await pool.query("UPDATE application_jobs SET available_at = NOW() WHERE dedupe_key = $1", [`${f.photoId}:upload-expired`]);
    expect(await cleanupWorker.runOne()).toBe(true);
    expect(await f.storage.verifyObject(f.sourceKey)).toBeNull();
    expect((await pool.query('SELECT deleted_at FROM photos WHERE id = $1', [f.photoId])).rows[0].deleted_at).not.toBeNull();
  });
});


describe('Supabase processing with the real PostgreSQL queue', () => {
  it('processes private uploaded bytes and reports a stale worker honestly', async () => {
    const f = await fixture();
    const objects = new Map<string, Buffer>([[f.sourceKey, f.image]]);
    let policyAvailable = true;
    const fetcher: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
      if (url.pathname.endsWith('/bucket/photos')) return json({ public: !policyAvailable, file_size_limit: 26214400, allowed_mime_types: ['image/png', 'image/webp'] });
      const infoPrefix = '/storage/v1/object/info/photos/';
      if (url.pathname.startsWith(infoPrefix)) return json({ size: objects.get(url.pathname.slice(infoPrefix.length))?.length });
      const prefix = '/storage/v1/object/photos/';
      if (url.pathname.startsWith(prefix)) {
        const key = url.pathname.slice(prefix.length);
        if (init?.method === 'GET') return new Response(objects.get(key)!);
        if (init?.method === 'POST') { objects.set(key, Buffer.from(init.body as Uint8Array)); return json({ Key: key, Id: randomUUID() }); }
      }
      throw new Error('Unexpected fixture storage operation');
    };
    const storage = new SupabasePhotoStorage(new StorageClient('https://storage.example.test/storage/v1', {}, fetcher), 'photos', 'https://storage.example.test');
    const photos = new PhotoService(pool, storage, f.jobs);
    await photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    const runtime = photoJobRuntime(pool, f.jobs, storage);
    await pool.query("DELETE FROM photo_worker_heartbeats WHERE runtime = 'supabase'");
    expect(await runtime.ready()).toBe(false);
    expect((await runtime.run()).attempted).toBe(1);
    expect(await runtime.ready()).toBe(true);
    const browserRole = `mj_browser_${randomUUID().replaceAll('-', '')}`;
    const connection = await pool.connect();
    try {
      await connection.query('BEGIN');
      await connection.query(`CREATE ROLE ${browserRole} NOLOGIN`);
      await connection.query(`GRANT SELECT, INSERT, UPDATE ON photo_worker_heartbeats TO ${browserRole}`);
      await connection.query(`SET LOCAL ROLE ${browserRole}`);
      expect((await connection.query('SELECT * FROM photo_worker_heartbeats')).rows).toEqual([]);
      await expect(connection.query("INSERT INTO photo_worker_heartbeats (runtime) VALUES ('supabase') ON CONFLICT (runtime) DO UPDATE SET last_seen_at = NOW()")).rejects.toMatchObject({ code: '42501' });
    } finally {
      await connection.query('ROLLBACK');
      connection.release();
    }
    expect(await photoState(f.photoId)).toBe('active');
    const derivatives = await pool.query("SELECT storage_key, mime_type, processing_status FROM photo_assets WHERE photo_id = $1 AND type IN ('preview', 'thumbnail')", [f.photoId]);
    expect((await pool.query("SELECT 1 FROM photo_assets WHERE photo_id = $1 AND type = 'download' AND processing_status = 'ready'", [f.photoId])).rowCount).toBe(1);
    expect(derivatives.rows).toHaveLength(2);
    for (const asset of derivatives.rows) {
      expect(asset).toMatchObject({ mime_type: 'image/webp', processing_status: 'ready' });
      expect((await sharp(objects.get(asset.storage_key)!).metadata()).format).toBe('webp');
    }
    await pool.query("UPDATE photo_worker_heartbeats SET last_seen_at = NOW() - INTERVAL '4 minutes'");
    expect(await runtime.ready()).toBe(false);
    policyAvailable = false;
    await expect(runtime.run()).rejects.toThrow('Private photo storage is unavailable');
    expect(await runtime.ready()).toBe(false);
    await pool.query("DELETE FROM photo_worker_heartbeats WHERE runtime = 'supabase'");
  });
});

describe('duplicate detection, location-free download copy and placeholder colour', () => {
  async function processed() {
    const f = await fixture();
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    expect(await new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(f.storage, f.storage)).runOne()).toBe(true);
    return f;
  }
  async function clientFor(f: Awaited<ReturnType<typeof fixture>>) {
    const access = new GalleryAccessService(pool, { deliver: async () => undefined, resend: async () => undefined });
    const grant = await access.create(f.actor, f.galleryId, { permission: 'view_download' });
    await f.galleries.publish(f.actor, f.galleryId);
    await releaseFinalPhotos(f.galleryId, f.photoId);
    const sessions = new ClientSessionService(pool, { assertAllowed: async () => undefined });
    const session = await sessions.create(grant.secretToken, grant.pin, randomUUID());
    return sessions.resolve(session.sessionToken);
  }

  it('stores the server-computed fingerprint and the average colour', async () => {
    const f = await processed();
    const row = await pool.query('SELECT content_hash, average_color FROM photos WHERE id = $1', [f.photoId]);
    expect(row.rows[0].content_hash).toBe(sha256Hex(f.image));
    // Measured on the compressed thumbnail, so a channel may differ by a level or two.
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(row.rows[0].average_color.slice(i, i + 2), 16));
    expect([Math.abs(r! - 0x34), Math.abs(g! - 0x58), Math.abs(b! - 0x46)].every((d) => d <= 3)).toBe(true);
  });

  it('skips a photo the server has already verified, and only that', async () => {
    const f = await processed();
    const hash = sha256Hex(f.image);
    const duplicate = await f.photos.create(f.actor, f.galleryId, { filename: 'again.png', mimeType: 'image/png', contentHash: hash.toUpperCase() });
    expect(duplicate).toMatchObject({ duplicate: true, photo: { id: f.photoId } });
    const before = await pool.query('SELECT COUNT(*)::int AS n FROM photos WHERE gallery_id = $1', [f.galleryId]);
    expect(before.rows[0].n).toBe(1);
    const other = await f.photos.create(f.actor, f.galleryId, { filename: 'new.png', mimeType: 'image/png', contentHash: sha256Hex(Buffer.from('different')) });
    expect('duplicate' in other).toBe(false);
  });

  it('does not treat an unfinished upload or a deleted photo as a duplicate, even with a claimed hash', async () => {
    const f = await fixture();
    const hash = sha256Hex(f.image);
    // Unfinished: the bytes were never verified by the server.
    expect('duplicate' in await f.photos.create(f.actor, f.galleryId, { filename: 'x.png', mimeType: 'image/png', contentHash: hash })).toBe(false);
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    expect('duplicate' in await f.photos.create(f.actor, f.galleryId, { filename: 'y.png', mimeType: 'image/png', contentHash: hash })).toBe(true);
    await f.photos.delete(f.actor, f.galleryId, f.photoId);
    expect('duplicate' in await f.photos.create(f.actor, f.galleryId, { filename: 'z.png', mimeType: 'image/png', contentHash: hash })).toBe(false);
  });

  it('never matches a photograph in another gallery', async () => {
    const a = await processed();
    const b = await fixture();
    const result = await b.photos.create(b.actor, b.galleryId, { filename: 'same.png', mimeType: 'image/png', contentHash: sha256Hex(a.image) });
    expect('duplicate' in result).toBe(false);
  });

  it('serves clients the download copy, never the original, and prepares a missing copy on request', async () => {
    const f = await processed();
    const client = await clientFor(f);
    await pool.query("UPDATE photo_assets SET state = 'superseded' WHERE photo_id = $1 AND type = 'download'", [f.photoId]);
    const downloads = new DownloadService(pool, f.storage, undefined, f.jobs);
    await expect(downloads.create(client, f.photoId)).rejects.toMatchObject({ code: 'DOWNLOAD_NOT_READY' });
    expect((await pool.query('SELECT COUNT(*)::int AS n FROM photo_downloads WHERE photo_id = $1', [f.photoId])).rows[0].n).toBe(0);
    const worker = new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(f.storage, f.storage));
    expect(await worker.runOne()).toBe(true);
    const capability = await downloads.create(client, f.photoId);
    const served = await binaryResponse(f.app, capability.url);
    expect(served.status).toBe(200);
    const original = await pool.query("SELECT storage_key FROM photo_assets WHERE photo_id = $1 AND type = 'original'", [f.photoId]);
    const copy = await pool.query("SELECT storage_key FROM photo_assets WHERE photo_id = $1 AND type = 'download' AND state = 'current'", [f.photoId]);
    expect(copy.rows[0].storage_key).not.toBe(original.rows[0].storage_key);
    expect(capability.url).not.toContain(encodeURIComponent(original.rows[0].storage_key));
  });

  it('a failed download copy never stops the photo going live and is retried on request', async () => {
    const f = await fixture();
    await f.photos.uploadComplete(f.actor, f.galleryId, f.photoId);
    const failing = {
      createPreview: (s: string, d: string) => f.storage.createPreview(s, d),
      createThumbnail: (s: string, d: string) => f.storage.createThumbnail(s, d),
      createDownloadCopy: async () => { throw new Error('copy failed'); },
    };
    expect(await new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(failing, f.storage)).runOne()).toBe(true);
    expect(await photoState(f.photoId)).toBe('active');
    expect((await pool.query("SELECT COUNT(*)::int AS n FROM photo_assets WHERE photo_id = $1 AND type = 'download'", [f.photoId])).rows[0].n).toBe(0);
    const client = await clientFor(f);
    const downloads = new DownloadService(pool, f.storage, undefined, f.jobs);
    await expect(downloads.create(client, f.photoId)).rejects.toMatchObject({ code: 'DOWNLOAD_NOT_READY' });
    expect(await new JobWorker(f.jobs, new ProcessPhotoAssetsHandler(f.storage, f.storage)).runOne()).toBe(true);
    await expect(downloads.create(client, f.photoId)).resolves.toMatchObject({ url: expect.any(String) });
  });
});
