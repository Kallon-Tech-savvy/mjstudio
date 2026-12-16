import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { CatalogService } from '../../src/services/catalog-service.js';
import { GalleryMemberService } from '../../src/services/gallery-member-service.js';
import { GalleryService } from '../../src/services/gallery-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Client history tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const catalog = new CatalogService(pool, {} as never);
const galleries = new GalleryService(pool);
const members = new GalleryMemberService(pool);
const studios: string[] = [];
const users: string[] = [];

async function person(studioId: string, role: 'owner' | 'photographer') {
  const userId = randomUUID();
  users.push(userId);
  const email = `history-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,'Person','integration-test')", [userId, email]);
  const membershipId = randomUUID();
  await pool.query('INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,$4)', [membershipId, studioId, userId, role]);
  return { userId, actor: buildPhotographerContext({ userId, studioId, membershipId, email, role }) };
}
async function setup() {
  const studioId = randomUUID();
  studios.push(studioId);
  await pool.query("INSERT INTO studios (id, name) VALUES ($1,'History studio')", [studioId]);
  const owner = await person(studioId, 'owner');
  const first = (await galleries.create(owner.actor, { name: 'Wedding', newClient: { name: 'Ama' } })) as { id: string; clientId: string };
  return { studioId, owner, clientId: first.clientId, firstId: first.id };
}
type History = Awaited<ReturnType<CatalogService['getClientHistory']>>;

afterEach(async () => {
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id=$1', [id]);
  for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]);
});
afterAll(async () => { await pool.end(); });

describe('client relationship history', () => {
  it('summarises galleries, delivery and repeat business, newest first', async () => {
    const { owner, clientId, firstId } = await setup();
    let history: History = await catalog.getClientHistory(owner.actor, clientId);
    expect(history.summary).toMatchObject({ galleryCount: 1, deliveredCount: 0, isRepeatClient: false, lastDeliveredAt: null });
    await pool.query("INSERT INTO gallery_deliveries (id, gallery_id, client_id, status, released_at) VALUES ($1,$2,$3,'ready', now())", [randomUUID(), firstId, clientId]);
    const second = (await galleries.create(owner.actor, { name: 'Baby shoot', clientId })) as { id: string };
    history = await catalog.getClientHistory(owner.actor, clientId);
    expect(history.summary).toMatchObject({ galleryCount: 2, deliveredCount: 1, isRepeatClient: true });
    expect(history.summary.lastDeliveredAt).not.toBeNull();
    expect((history.engagements as Array<{ id: string }>).map(e => e.id)).toEqual([second.id, firstId]);
  });

  it('includes archived galleries but only those this person can already see', async () => {
    const { studioId, owner, clientId, firstId } = await setup();
    await pool.query('UPDATE galleries SET archived_at = now() WHERE id = $1', [firstId]);
    const hidden = (await galleries.create(owner.actor, { name: 'Private', clientId })) as { id: string };
    const editor = await person(studioId, 'photographer');
    // Studio membership alone grants nothing: the editor sees no galleries yet.
    expect((await catalog.getClientHistory(editor.actor, clientId)).summary.galleryCount).toBe(0);
    await members.grant(owner.actor, firstId, { userId: editor.userId, role: 'collaborator' });
    const seen = await catalog.getClientHistory(editor.actor, clientId);
    expect((seen.engagements as Array<{ id: string; archivedAt: Date | null }>).map(e => e.id)).toEqual([firstId]);
    expect((seen.engagements as Array<{ archivedAt: Date | null }>)[0].archivedAt).not.toBeNull();
    expect(JSON.stringify(seen)).not.toContain(hidden.id);
    expect((await catalog.getClientHistory(owner.actor, clientId)).summary.galleryCount).toBe(2);
  });

  it('is scoped to the studio and does not expose access credentials', async () => {
    const { owner, clientId } = await setup();
    const other = await setup();
    await expect(catalog.getClientHistory(other.owner.actor, clientId)).rejects.toMatchObject({ statusCode: 404 });
    const text = JSON.stringify(await catalog.getClientHistory(owner.actor, clientId));
    expect(text).not.toMatch(/secret|pin|token|hash/i);
  });

  it('records how a client found the studio when they are created with a gallery', async () => {
    const { owner } = await setup();
    const gallery = (await galleries.create(owner.actor, { name: 'Baby shoot', newClient: { name: 'Kofi', inquirySource: 'instagram' } })) as { clientId: string };
    const row = (await pool.query('SELECT inquiry_source FROM clients WHERE id = $1', [gallery.clientId])).rows[0];
    expect(row.inquiry_source).toBe('instagram');
    const plain = (await galleries.create(owner.actor, { name: 'Other', newClient: { name: 'Esi' } })) as { clientId: string };
    expect((await pool.query('SELECT inquiry_source FROM clients WHERE id = $1', [plain.clientId])).rows[0].inquiry_source).toBeNull();
  });
});
