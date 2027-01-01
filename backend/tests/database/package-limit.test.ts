import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { ClientSessionService, GalleryAccessService } from '../../src/services/client-access-service.js';
import { CatalogService } from '../../src/services/catalog-service.js';
import { SelectionService } from '../../src/services/client-workflow-services.js';
import { GalleryService } from '../../src/services/gallery-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Package limit tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const access = new GalleryAccessService(pool, { deliver: async () => undefined, resend: async () => undefined });
const sessions = new ClientSessionService(pool, { assertAllowed: async () => undefined });
const galleries = new GalleryService(pool);
const selections = new SelectionService(pool);
const catalog = new CatalogService(pool, {
  createView: async () => ({ url: 'https://example.test/p.jpg' }),
  createClientView: () => ({ url: 'https://example.test/p.jpg' }),
} as never);
const studios: string[] = [];
const users: string[] = [];

async function setup(limit: number | null) {
  const studioId = randomUUID();
  const userId = randomUUID();
  studios.push(studioId); users.push(userId);
  const email = `limit-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,'Owner','integration-test')", [userId, email]);
  await pool.query("INSERT INTO studios (id, name) VALUES ($1,'Limit studio')", [studioId]);
  const membershipId = randomUUID();
  await pool.query("INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,'owner')", [membershipId, studioId, userId]);
  const actor = buildPhotographerContext({ userId, studioId, membershipId, email, role: 'owner' });
  const gallery = await galleries.create(actor, { name: 'Limit', newClient: { name: 'Client' } });
  const galleryId = (gallery as { id: string }).id;
  const photoIds: string[] = [];
  for (let position = 0; position < 4; position++) {
    const photoId = randomUUID();
    photoIds.push(photoId);
    await pool.query("INSERT INTO photos (id, gallery_id, filename, position, status) VALUES ($1,$2,$3,$4,'active')", [photoId, galleryId, `p${position}.jpg`, position]);
    for (const type of ['original', 'preview', 'thumbnail'])
      await pool.query(`INSERT INTO photo_assets (id, photo_id, type, state, storage_key, mime_type, upload_status, processing_status)
        VALUES ($1,$2,$3,'current',$4,'image/jpeg','uploaded',$5)`, [randomUUID(), photoId, type, `lim/${photoId}/${type}`, type === 'original' ? 'not_required' : 'ready']);
  }
  if (limit !== null) await galleries.update(actor, galleryId, { selectionLimit: limit });
  const grant = await access.create(actor, galleryId, { permission: 'view' });
  await galleries.publish(actor, galleryId);
  const client = await sessions.resolve((await sessions.create(grant.secretToken, grant.pin, randomUUID())).sessionToken);
  return { actor, galleryId, photoIds, client };
}

afterEach(async () => {
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id=$1', [id]);
  for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]);
});
afterAll(async () => { await pool.end(); });

describe('package maximum', () => {
  it('stops a client choosing more than the package includes, but allows swapping', async () => {
    const { photoIds, client } = await setup(2);
    await selections.setSelection(client, photoIds[0], true);
    await selections.setSelection(client, photoIds[1], true);
    await expect(selections.setSelection(client, photoIds[2], true)).rejects.toMatchObject({ code: 'SELECTION_LIMIT_REACHED', statusCode: 409 });
    // Re-selecting a photo already chosen is not an extra choice.
    await selections.setSelection(client, photoIds[1], true);
    // Removing one frees a slot.
    await selections.setSelection(client, photoIds[0], false);
    await selections.setSelection(client, photoIds[2], true);
    const current = await selections.getSelection(client);
    expect(current.items.filter((item: { selected: boolean }) => item.selected)).toHaveLength(2);
    expect(current.selectionLimit).toBe(2);
  });

  it('has no limit unless the photographer sets one, and can be cleared', async () => {
    const { actor, galleryId, photoIds, client } = await setup(null);
    for (const id of photoIds) await selections.setSelection(client, id, true);
    await galleries.update(actor, galleryId, { selectionLimit: 3 });
    await expect(selections.submitSelection(client)).rejects.toMatchObject({ code: 'SELECTION_LIMIT_REACHED' });
    await galleries.update(actor, galleryId, { selectionLimit: null });
    await expect(selections.submitSelection(client)).resolves.toMatchObject({ status: 'submitted', selectedCount: 4 });
  });

  it('shows the package size to the client', async () => {
    const { galleryId, client } = await setup(5);
    expect(await catalog.getClientGallery(client, galleryId)).toMatchObject({ selectionLimit: 5 });
  });
});

describe('revising a sent selection', () => {
  it('lets the client take a sent selection back until the photographer approves it', async () => {
    const { photoIds, client } = await setup(3);
    await selections.setSelection(client, photoIds[0], true);
    await selections.submitSelection(client);
    await expect(selections.setSelection(client, photoIds[1], true)).rejects.toMatchObject({ code: 'SELECTION_ALREADY_SUBMITTED' });
    await expect(selections.reopenSelection(client)).resolves.toMatchObject({ status: 'draft', submittedAt: null });
    await selections.setSelection(client, photoIds[1], true);
    await expect(selections.submitSelection(client)).resolves.toMatchObject({ selectedCount: 2 });
  });

  it('refuses to reopen once the selection is approved', async () => {
    const { photoIds, client } = await setup(3);
    await selections.setSelection(client, photoIds[0], true);
    await selections.submitSelection(client);
    await pool.query("UPDATE gallery_selections SET approved_at = NOW() WHERE id = (SELECT id FROM gallery_selections WHERE gallery_access_id = $1)", [client.galleryAccessId]);
    await expect(selections.reopenSelection(client)).rejects.toMatchObject({ code: 'SELECTION_APPROVED', statusCode: 409 });
    expect((await selections.getSelection(client)).status).toBe('submitted');
  });

  it('lets the photographer approve a submitted selection', async () => {
    const { actor, galleryId, photoIds, client } = await setup(3);
    await selections.setSelection(client, photoIds[0], true);
    await selections.submitSelection(client);
    await expect(selections.approveSelection(actor, galleryId)).resolves.toMatchObject({
      status: 'approved',
    });
    expect((await selections.getSelection(client)).approvedAt).toBeTruthy();
    await expect(selections.reopenSelection(client)).rejects.toMatchObject({
      code: 'SELECTION_APPROVED',
      statusCode: 409,
    });
  });

  it('lets the photographer send a selection back and the client revise it', async () => {
    const { actor, galleryId, photoIds, client } = await setup(3);
    await selections.setSelection(client, photoIds[0], true);
    await selections.submitSelection(client);
    await expect(selections.sendBackSelection(actor, galleryId, 'Please add the group photo.')).resolves.toMatchObject({
      status: 'sent_back',
      reason: 'Please add the group photo.',
    });
    await expect(selections.getSelection(client)).resolves.toMatchObject({
      status: 'sent_back',
      sentBackReason: 'Please add the group photo.',
    });
    await expect(selections.reopenSelection(client)).resolves.toMatchObject({
      status: 'draft',
    });
    await selections.setSelection(client, photoIds[1], true);
    await expect(selections.submitSelection(client)).resolves.toMatchObject({
      status: 'submitted',
      selectedCount: 2,
    });
    expect((await selections.getSelection(client)).sentBackReason).toBeNull();
  });

  it('does not allow approval after a selection has been sent back', async () => {
    const { actor, galleryId, photoIds, client } = await setup(3);
    await selections.setSelection(client, photoIds[0], true);
    await selections.submitSelection(client);
    await selections.sendBackSelection(actor, galleryId, 'Please revise.');
    await expect(selections.approveSelection(actor, galleryId)).rejects.toMatchObject({
      code: 'SELECTION_NOT_SUBMITTED',
      statusCode: 409,
    });
  });

  it('hides unpicked photos from the client after selection approval', async () => {
    const { actor, galleryId, photoIds, client } = await setup(3);
    await selections.setSelection(client, photoIds[0], true);
    await selections.submitSelection(client);
    await selections.approveSelection(actor, galleryId);

    const visible = await catalog.listClientPhotos(client, galleryId, 1, 20);
    expect(visible.items.map((item: { photoId: string }) => item.photoId)).toEqual([photoIds[0]]);
    await expect(catalog.getClientPhoto(client, galleryId, photoIds[1])).rejects.toMatchObject({
      code: 'PHOTO_NOT_FOUND',
      statusCode: 404,
    });
  });
});
