import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { buildPhotographerContext, type PhotographerContext } from '../../src/auth/context.js';
import { clientCookieName, PHOTOGRAPHER_COOKIE } from '../../src/middleware/authentication.js';
import { CatalogService } from '../../src/services/catalog-service.js';
import { ClientSessionService, GalleryAccessService } from '../../src/services/client-access-service.js';
import { DeliveryService } from '../../src/services/delivery-service.js';
import { GalleryService } from '../../src/services/gallery-service.js';
import { ProjectService } from '../../src/services/project-service.js';
import { ProofingService } from '../../src/services/proofing-service.js';
import { SelectionService } from '../../src/services/client-workflow-services.js';
import { unavailableServices } from '../../src/services/container.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Project workflow tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const origin = 'http://localhost:3000';
const cleanup: Array<{ studioId: string; userIds: string[] }> = [];
const galleries = new GalleryService(pool);
const access = new GalleryAccessService(pool, { deliver: async () => undefined, resend: async () => undefined });
const sessions = new ClientSessionService(pool, { assertAllowed: async () => undefined });
const selections = new SelectionService(pool);
const proofing = new ProofingService(pool);
const deliveries = new DeliveryService(pool);

async function member(studioId: string, role: 'owner' | 'admin' | 'photographer') {
  const userId = randomUUID();
  const membershipId = randomUUID();
  const email = `workflow-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1, $2, $3, 'integration-test')", [userId, email, `Workflow ${role}`]);
  await pool.query('INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1, $2, $3, $4)', [membershipId, studioId, userId, role]);
  return buildPhotographerContext({ userId, studioId, membershipId, email, displayName: `Workflow ${role}`, role });
}

async function studio() {
  const studioId = randomUUID();
  await pool.query("INSERT INTO studios (id, name) VALUES ($1, 'Workflow studio')", [studioId]);
  const owner = await member(studioId, 'owner');
  cleanup.push({ studioId, userIds: [owner.userId] });
  return { studioId, owner };
}

/** Test sign-in: each token resolves to one prepared photographer context. */
function appFor(actors: Record<string, PhotographerContext>) {
  const projects = new ProjectService(pool);
  const services = {
    ...unavailableServices(),
    auth: { resolve: async (token: string) => {
      const actor = actors[token];
      if (!actor) throw new Error('unknown test session');
      return actor;
    } },
    projects,
    clientSessions: sessions,
    catalog: new CatalogService(pool),
  } as unknown as Parameters<typeof createApp>[0];
  return createApp(services, { allowedOrigins: [origin] });
}

const as = (token: string) => `${PHOTOGRAPHER_COOKIE}=${token}`;

async function photo(galleryId: string) {
  const photoId = randomUUID();
  await pool.query("INSERT INTO photos (id, gallery_id, filename, position, status) VALUES ($1, $2, 'frame.jpg', 0, 'active')", [photoId, galleryId]);
  for (const type of ['original', 'preview', 'thumbnail']) {
    await pool.query(`INSERT INTO photo_assets (id, photo_id, type, state, storage_key, mime_type, upload_status, processing_status)
      VALUES ($1, $2, $3, 'current', $4, 'image/jpeg', 'uploaded', $5)`,
    [randomUUID(), photoId, type, `workflow/${photoId}/${type}`, type === 'original' ? 'not_required' : 'ready']);
  }
  return photoId;
}

/** Invite, publish, let the client choose, approve, prepare and release. */
async function deliverGallery(actor: PhotographerContext, galleryId: string) {
  const photoId = await photo(galleryId);
  const grant = await access.create(actor, galleryId, { permission: 'view_download' });
  await galleries.publish(actor, galleryId);
  const session = await sessions.create(grant.secretToken, grant.pin, randomUUID());
  const client = await sessions.resolve(session.sessionToken);
  await selections.setSelection(client, photoId, true);
  await selections.submitSelection(client);
  await proofing.setReview(actor, galleryId, photoId, 'approved');
  await deliveries.prepareDelivery(actor, galleryId);
  await deliveries.releaseDelivery(actor, galleryId);
  return { photoId, sessionToken: session.sessionToken as string, client };
}

afterEach(async () => {
  for (const row of cleanup.splice(0)) {
    await pool.query('DELETE FROM studios WHERE id = $1', [row.studioId]);
    for (const userId of row.userIds) await pool.query('DELETE FROM users WHERE id = $1', [userId]);
  }
});
afterAll(async () => { await pool.end(); });

describe('client, project and gallery workflow over HTTP', () => {
  it('runs the whole studio and client journey without project links ever granting access', async () => {
    const { studioId, owner } = await studio();
    const photographer = await member(studioId, 'photographer');
    cleanup[0].userIds.push(photographer.userId);
    const app = appFor({ owner, photographer });

    // 1. The studio has one client with two galleries; nothing is connected yet.
    const proofingGallery = await galleries.create(owner, { name: 'Proofing', newClient: { name: 'Amara' } });
    const clientId = (await galleries.get(owner, proofingGallery.id)).clientId as string;
    const finalGallery = await galleries.create(owner, { name: 'Final delivery', clientId });

    // 2. The owner creates a project for that client and links both galleries.
    const created = await request(app).post('/api/projects').set('Origin', origin).set('Cookie', as('owner'))
      .send({ clientId, name: 'Amara wedding' }).expect(201);
    const projectId = created.body.data.id as string;
    for (const gallery of [proofingGallery, finalGallery]) {
      await request(app).put(`/api/projects/${projectId}/galleries/${gallery.id}`).set('Origin', origin).set('Cookie', as('owner')).expect(200);
    }
    let detail = (await request(app).get(`/api/projects/${projectId}`).set('Cookie', as('owner')).expect(200)).body.data;
    expect(detail.galleries).toHaveLength(2);
    expect(detail.delivery).toEqual({ state: 'in_progress', releasedCount: 0, galleryCount: 2 });

    // 3. Linking granted nothing: no invitations exist and a photographer-role member cannot manage it.
    const grants = await pool.query('SELECT COUNT(*)::int AS count FROM gallery_access WHERE gallery_id = ANY($1::uuid[])', [[proofingGallery.id, finalGallery.id]]);
    expect(grants.rows[0].count).toBe(0);
    await request(app).patch(`/api/projects/${projectId}`).set('Origin', origin).set('Cookie', as('photographer')).send({ status: 'archived' }).expect(403);
    await request(app).put(`/api/projects/${projectId}/galleries/${finalGallery.id}`).set('Origin', origin).set('Cookie', as('photographer')).expect(403);

    // 4. The client is invited to the proofing gallery only: their session cannot open the final gallery.
    const first = await deliverGallery(owner, proofingGallery.id);
    const cookie = `${clientCookieName(proofingGallery.id)}=${first.sessionToken}`;
    await request(app).get(`/api/client/galleries/${proofingGallery.id}`).set('Cookie', cookie).expect(200);
    await request(app).get(`/api/client/galleries/${finalGallery.id}`)
      .set('Cookie', `${clientCookieName(finalGallery.id)}=${first.sessionToken}`).expect(404);
    detail = (await request(app).get(`/api/projects/${projectId}`).set('Cookie', as('owner'))).body.data;
    expect(detail.delivery).toEqual({ state: 'in_progress', releasedCount: 1, galleryCount: 2 });

    // 5. Releasing the second gallery completes the project's delivery.
    await deliverGallery(owner, finalGallery.id);
    detail = (await request(app).get(`/api/projects/${projectId}`).set('Cookie', as('owner'))).body.data;
    expect(detail.delivery).toEqual({ state: 'delivered', releasedCount: 2, galleryCount: 2 });

    // 6. Unlinking changes the grouping only: the gallery, its photos and the client's access stay.
    await request(app).delete(`/api/projects/${projectId}/galleries/${proofingGallery.id}`).set('Origin', origin).set('Cookie', as('owner')).expect(200);
    await request(app).get(`/api/client/galleries/${proofingGallery.id}`).set('Cookie', cookie).expect(200);
    expect((await galleries.get(owner, proofingGallery.id)).id).toBe(proofingGallery.id);
    detail = (await request(app).get(`/api/projects/${projectId}`).set('Cookie', as('owner'))).body.data;
    expect(detail.galleries.map((gallery: { id: string }) => gallery.id)).toEqual([finalGallery.id]);

    // 7. The activity history tells the story, oldest event last.
    expect(detail.activity.map((event: { eventType: string }) => event.eventType)).toEqual([
      'gallery_unlinked', 'gallery_linked', 'gallery_linked', 'project_created',
    ]);

    // 8. Deleting the project removes only the grouping and its history.
    await pool.query('DELETE FROM projects WHERE id = $1', [projectId]);
    expect((await galleries.get(owner, finalGallery.id)).id).toBe(finalGallery.id);
    await request(app).get(`/api/client/galleries/${proofingGallery.id}`).set('Cookie', cookie).expect(200);
  });

  it('keeps another studio completely out of the project and its galleries', async () => {
    const a = await studio();
    const b = await studio();
    const app = appFor({ a: a.owner, b: b.owner });
    const gallery = await galleries.create(a.owner, { name: 'Private', newClient: { name: 'Client A' } });
    const clientId = (await galleries.get(a.owner, gallery.id)).clientId as string;
    const project = (await request(app).post('/api/projects').set('Origin', origin).set('Cookie', as('a')).send({ clientId, name: 'A project' }).expect(201)).body.data;
    await request(app).put(`/api/projects/${project.id}/galleries/${gallery.id}`).set('Origin', origin).set('Cookie', as('a')).expect(200);

    await request(app).get(`/api/projects/${project.id}`).set('Cookie', as('b')).expect(404);
    await request(app).patch(`/api/projects/${project.id}`).set('Origin', origin).set('Cookie', as('b')).send({ name: 'Hijacked' }).expect(404);
    await request(app).delete(`/api/projects/${project.id}/galleries/${gallery.id}`).set('Origin', origin).set('Cookie', as('b')).expect(404);
    await request(app).post('/api/projects').set('Origin', origin).set('Cookie', as('b')).send({ clientId, name: 'Cross-studio' }).expect(404);
    const listed = await request(app).get('/api/projects').set('Cookie', as('b')).expect(200);
    expect(listed.body.data).toEqual([]);
  });
});
