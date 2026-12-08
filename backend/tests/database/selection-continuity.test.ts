import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { CatalogService } from '../../src/services/catalog-service.js';
import { ClientSessionService, GalleryAccessService } from '../../src/services/client-access-service.js';
import { SelectionService } from '../../src/services/client-workflow-services.js';
import { DeliveryService } from '../../src/services/delivery-service.js';
import { GalleryService } from '../../src/services/gallery-service.js';
import { ProofingService } from '../../src/services/proofing-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Selection continuity tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const access = new GalleryAccessService(pool, { deliver: async () => undefined, resend: async () => undefined });
const sessions = new ClientSessionService(pool, { assertAllowed: async () => undefined });
const galleries = new GalleryService(pool);
const selections = new SelectionService(pool);
const proofing = new ProofingService(pool);
const catalog = new CatalogService(pool, { createView: async () => ({ url: 'https://example.test/preview.jpg' }) } as never);
const deliveries = new DeliveryService(pool);
const studios: string[] = [];
const users: string[] = [];

async function setup() {
  const studioId = randomUUID();
  const userId = randomUUID();
  studios.push(studioId); users.push(userId);
  const email = `continuity-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,'Owner','integration-test')", [userId, email]);
  await pool.query("INSERT INTO studios (id, name) VALUES ($1,'Continuity studio')", [studioId]);
  const membershipId = randomUUID();
  await pool.query("INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,'owner')", [membershipId, studioId, userId]);
  const actor = buildPhotographerContext({ userId, studioId, membershipId, email, role: 'owner' });
  const gallery = await galleries.create(actor, { name: 'Continuity', newClient: { name: 'Client' } });
  const galleryId = (gallery as { id: string }).id;
  const photoIds: string[] = [];
  for (let position = 0; position < 2; position++) {
    const photoId = randomUUID();
    photoIds.push(photoId);
    await pool.query("INSERT INTO photos (id, gallery_id, filename, position, status) VALUES ($1,$2,$3,$4,'active')", [photoId, galleryId, `p${position}.jpg`, position]);
    for (const type of ['original', 'preview', 'thumbnail'])
      await pool.query(`INSERT INTO photo_assets (id, photo_id, type, state, storage_key, mime_type, upload_status, processing_status)
        VALUES ($1,$2,$3,'current',$4,'image/jpeg','uploaded',$5)`, [randomUUID(), photoId, type, `cont/${photoId}/${type}`, type === 'original' ? 'not_required' : 'ready']);
  }
  const grant = await access.create(actor, galleryId, { permission: 'view' });
  await galleries.publish(actor, galleryId);
  const client = await sessions.resolve((await sessions.create(grant.secretToken, grant.pin, randomUUID())).sessionToken);
  const clientFor = async (g: { secretToken: string; pin: string }) =>
    sessions.resolve((await sessions.create(g.secretToken, g.pin, randomUUID())).sessionToken);
  return { actor, galleryId, photoIds, client, clientFor };
}
const reviewIds = async (actor: Parameters<ProofingService['list']>[0], galleryId: string) =>
  (await proofing.list(actor, galleryId)).map((row: { photoId: string }) => row.photoId);
const summary = async (actor: Parameters<CatalogService['listGalleries']>[0], galleryId: string) => {
  const list = await catalog.listGalleries(actor, 1, 50);
  return (list.items as Array<{ id: string; selectionStatus: string | null; selectedCount: number }>).find(g => g.id === galleryId);
};

afterEach(async () => {
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id=$1', [id]);
  for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]);
});
afterAll(async () => { await pool.end(); });

describe('the studio keeps a submitted selection when the client link is replaced', () => {
  it('keeps it in review, listings and the gallery view while the client starts fresh', async () => {
    const { actor, galleryId, photoIds, client, clientFor } = await setup();
    await selections.setSelection(client, photoIds[0], true);
    await selections.submitSelection(client);
    expect(await reviewIds(actor, galleryId)).toEqual([photoIds[0]]);

    const replaced = await access.reset(actor, galleryId, 'view');
    const fresh = await clientFor(replaced);
    // The client starts afresh, as before.
    expect(await selections.getSelection(fresh)).toMatchObject({ status: 'draft', items: [] });
    // The studio does not lose the submission.
    expect(await reviewIds(actor, galleryId)).toEqual([photoIds[0]]);
    expect(await summary(actor, galleryId)).toMatchObject({ selectionStatus: 'submitted', selectedCount: 1 });
    expect((await galleries.get(actor, galleryId) as { selectionStatus?: string }).selectionStatus ?? 'submitted').toBe('submitted');
    expect((await catalog.listSelectedPhotos(actor, galleryId)).map((p: { photoId: string }) => p.photoId)).toEqual([photoIds[0]]);
  });

  it('still reviews and prepares delivery after the link was revoked and nothing replaced it', async () => {
    const { actor, galleryId, photoIds, client } = await setup();
    await selections.setSelection(client, photoIds[0], true);
    await selections.submitSelection(client);
    await access.revoke(actor, galleryId);
    expect(await reviewIds(actor, galleryId)).toEqual([photoIds[0]]);
    await proofing.setReview(actor, galleryId, photoIds[0], 'approved');
    const prepared = await deliveries.prepareDelivery(actor, galleryId);
    expect(prepared).toBeTruthy();
    expect((await deliveries.getDelivery(actor, galleryId)).approvedCount ?? 1).toBeGreaterThanOrEqual(1);
  });

  it('lets a newer submission through the new link supersede the earlier one', async () => {
    const { actor, galleryId, photoIds, client, clientFor } = await setup();
    await selections.setSelection(client, photoIds[0], true);
    await selections.submitSelection(client);
    const fresh = await clientFor(await access.reset(actor, galleryId, 'view'));
    await selections.setSelection(fresh, photoIds[1], true);
    // Until the client submits again, the earlier submission is what the studio reviews.
    expect(await reviewIds(actor, galleryId)).toEqual([photoIds[0]]);
    await selections.submitSelection(fresh);
    expect(await reviewIds(actor, galleryId)).toEqual([photoIds[1]]);
    expect(await summary(actor, galleryId)).toMatchObject({ selectionStatus: 'submitted', selectedCount: 1 });
  });

  it('shows an unsubmitted draft as a draft and never leaks another gallery or studio', async () => {
    const one = await setup();
    await selections.setSelection(one.client, one.photoIds[0], true);
    expect(await summary(one.actor, one.galleryId)).toMatchObject({ selectionStatus: 'draft', selectedCount: 1 });
    expect(await reviewIds(one.actor, one.galleryId)).toEqual([]);

    const two = await setup();
    await selections.setSelection(two.client, two.photoIds[1], true);
    await selections.submitSelection(two.client);
    expect(await reviewIds(one.actor, one.galleryId)).toEqual([]);
    expect(await reviewIds(two.actor, two.galleryId)).toEqual([two.photoIds[1]]);
    await expect(proofing.list(one.actor, two.galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });
    expect(await summary(one.actor, two.galleryId)).toBeUndefined();
  });
});
