import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { CatalogService } from '../../src/services/catalog-service.js';
import { ClientSessionService, GalleryAccessService } from '../../src/services/client-access-service.js';
import { SelectionService } from '../../src/services/client-workflow-services.js';
import { GalleryService } from '../../src/services/gallery-service.js';
import { ProofingService } from '../../src/services/proofing-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Selection approval tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const access = new GalleryAccessService(pool, { deliver: async () => undefined, resend: async () => undefined });
const sessions = new ClientSessionService(pool, { assertAllowed: async () => undefined });
const galleries = new GalleryService(pool);
const selections = new SelectionService(pool);
const proofing = new ProofingService(pool);
const views = { createView: async () => ({ url: 'https://example.test/p.jpg' }) } as never;
const catalog = new CatalogService(pool, views);
const studios: string[] = [];
const users: string[] = [];

async function setup() {
  const studioId = randomUUID();
  const userId = randomUUID();
  studios.push(studioId); users.push(userId);
  const email = `approve-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,'Owner','integration-test')", [userId, email]);
  await pool.query("INSERT INTO studios (id, name) VALUES ($1,'Approval studio')", [studioId]);
  const membershipId = randomUUID();
  await pool.query("INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,'owner')", [membershipId, studioId, userId]);
  const actor = buildPhotographerContext({ userId, studioId, membershipId, email, role: 'owner' });
  const gallery = await galleries.create(actor, { name: 'Approval', newClient: { name: 'Client' } });
  const galleryId = (gallery as { id: string }).id;
  const photoIds: string[] = [];
  for (let position = 0; position < 3; position++) {
    const photoId = randomUUID();
    photoIds.push(photoId);
    await pool.query("INSERT INTO photos (id, gallery_id, filename, position, status) VALUES ($1,$2,$3,$4,'active')", [photoId, galleryId, `p${position}.jpg`, position]);
    for (const type of ['original', 'preview', 'thumbnail'])
      await pool.query(`INSERT INTO photo_assets (id, photo_id, type, state, storage_key, mime_type, upload_status, processing_status, width, height)
        VALUES ($1,$2,$3,'current',$4,'image/jpeg','uploaded',$5,100,100)`, [randomUUID(), photoId, type, `apr/${photoId}/${type}`, type === 'original' ? 'not_required' : 'ready']);
  }
  const grant = await access.create(actor, galleryId, { permission: 'view' });
  await galleries.publish(actor, galleryId);
  const client = await sessions.resolve((await sessions.create(grant.secretToken, grant.pin, randomUUID())).sessionToken);
  return { actor, galleryId, photoIds, client };
}
const clientIds = async (client: Parameters<CatalogService['listClientPhotos']>[0], galleryId: string) =>
  (await catalog.listClientPhotos(client, galleryId, 1, 50)).items.map((i: { photoId: string }) => i.photoId);

afterEach(async () => {
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id=$1', [id]);
  for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]);
});
afterAll(async () => { await pool.end(); });

describe('approving a client selection', () => {
  it('cannot approve before the client has sent a selection', async () => {
    const { actor, galleryId, photoIds, client } = await setup();
    await expect(proofing.approveSelection(actor, galleryId)).rejects.toMatchObject({ code: 'SELECTION_NOT_SUBMITTED' });
    await selections.setSelection(client, photoIds[0], true);
    await expect(proofing.approveSelection(actor, galleryId)).rejects.toMatchObject({ code: 'SELECTION_NOT_SUBMITTED' });
  });

  it('hides unselected photographs from the client everywhere, but keeps them for the studio', async () => {
    const { actor, galleryId, photoIds, client } = await setup();
    await selections.setSelection(client, photoIds[0], true);
    await selections.setSelection(client, photoIds[2], true);
    await selections.submitSelection(client);
    expect(await clientIds(client, galleryId)).toHaveLength(3);

    await expect(proofing.approveSelection(actor, galleryId)).resolves.toMatchObject({ selectedCount: 2 });

    expect((await clientIds(client, galleryId)).sort()).toEqual([photoIds[0], photoIds[2]].sort());
    await expect(catalog.getClientPhoto(client, galleryId, photoIds[1])).rejects.toMatchObject({ code: 'PHOTO_NOT_FOUND' });
    await expect(catalog.getClientPhoto(client, galleryId, photoIds[0])).resolves.toMatchObject({ photoId: photoIds[0] });

    const studio = await catalog.listPhotos(actor, galleryId, 1, 50);
    const states = Object.fromEntries((studio.items as Array<{ id: string; selectionState: string | null }>).map((p) => [p.id, p.selectionState]));
    expect(states).toEqual({ [photoIds[0]]: 'selected', [photoIds[1]]: 'not_selected', [photoIds[2]]: 'selected' });
    const kept = await pool.query('SELECT count(*)::int AS n FROM photos WHERE gallery_id = $1 AND deleted_at IS NULL', [galleryId]);
    expect(kept.rows[0].n).toBe(3);
  });

  it('shows the client the review status of the photographs they chose', async () => {
    const { actor, galleryId, photoIds, client } = await setup();
    await selections.setSelection(client, photoIds[0], true);
    await selections.setSelection(client, photoIds[1], true);
    await selections.submitSelection(client);
    await proofing.setReview(actor, galleryId, photoIds[0], 'approved');
    await proofing.setReview(actor, galleryId, photoIds[1], 'needs_revision', 'Too dark');
    await proofing.approveSelection(actor, galleryId);
    const items = (await catalog.listClientPhotos(client, galleryId, 1, 50)).items as Array<{ photoId: string; reviewStatus?: string }>;
    expect(Object.fromEntries(items.map((i) => [i.photoId, i.reviewStatus]))).toEqual({ [photoIds[0]]: 'approved', [photoIds[1]]: 'needs_revision' });
  });

  it('shows no review status and hides nothing before approval', async () => {
    const { galleryId, photoIds, client } = await setup();
    await selections.setSelection(client, photoIds[0], true);
    const items = (await catalog.listClientPhotos(client, galleryId, 1, 50)).items as Array<{ reviewStatus?: string }>;
    expect(items).toHaveLength(3);
    expect(items.every((i) => i.reviewStatus === undefined)).toBe(true);
  });

  it('withdrawing approval restores every photograph and lets the client revise', async () => {
    const { actor, galleryId, photoIds, client } = await setup();
    await selections.setSelection(client, photoIds[0], true);
    await selections.submitSelection(client);
    await proofing.approveSelection(actor, galleryId);
    await expect(selections.reopenSelection(client)).rejects.toMatchObject({ code: 'SELECTION_APPROVED' });
    expect(await clientIds(client, galleryId)).toEqual([photoIds[0]]);
    await expect(proofing.withdrawApproval(actor, galleryId)).resolves.toMatchObject({ withdrawn: 1 });
    expect(await clientIds(client, galleryId)).toHaveLength(3);
    await expect(selections.reopenSelection(client)).resolves.toMatchObject({ status: 'draft' });
  });

  it('refuses to withdraw approval after the final photographs are released', async () => {
    const { actor, galleryId, photoIds, client } = await setup();
    await selections.setSelection(client, photoIds[0], true);
    await selections.submitSelection(client);
    await proofing.approveSelection(actor, galleryId);
    await pool.query("INSERT INTO gallery_deliveries (id, gallery_id, client_id, status, released_at) SELECT $1, id, client_id, 'completed', NOW() FROM galleries WHERE id = $2", [randomUUID(), galleryId]);
    await expect(proofing.withdrawApproval(actor, galleryId)).rejects.toMatchObject({ code: 'DELIVERY_ALREADY_RELEASED' });
  });
});
