import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { CatalogService } from '../../src/services/catalog-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Gallery list tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const catalog = new CatalogService(pool);
const studios: string[] = [];
const users: string[] = [];

afterEach(async () => {
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id=$1', [id]);
  for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]);
});
afterAll(async () => { await pool.end(); });

describe('gallery list delivery status', () => {
  it('marks only galleries whose delivery was released, without duplicating rows', async () => {
    const studioId = randomUUID(); const userId = randomUUID(); const membershipId = randomUUID(); const clientId = randomUUID();
    studios.push(studioId); users.push(userId);
    const email = `list-${userId}@example.test`;
    await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,'Owner','integration-test')", [userId, email]);
    await pool.query("INSERT INTO studios (id, name) VALUES ($1,'Studio')", [studioId]);
    await pool.query("INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,'owner')", [membershipId, studioId, userId]);
    await pool.query("INSERT INTO clients (id, studio_id, name) VALUES ($1,$2,'Client')", [clientId, studioId]);
    const gallery = async (name: string, delivery: 'none' | 'preparing' | 'released') => {
      const id = randomUUID();
      await pool.query('INSERT INTO galleries (id, studio_id, client_id, name) VALUES ($1,$2,$3,$4)', [id, studioId, clientId, name]);
      await pool.query("INSERT INTO gallery_members (id, gallery_id, user_id, role) VALUES ($1,$2,$3,'owner')", [randomUUID(), id, userId]);
      if (delivery === 'preparing') await pool.query("INSERT INTO gallery_deliveries (id, gallery_id, client_id, status) VALUES ($1,$2,$3,'preparing')", [randomUUID(), id, clientId]);
      if (delivery === 'released') await pool.query("INSERT INTO gallery_deliveries (id, gallery_id, client_id, status, ready_at, released_at) VALUES ($1,$2,$3,'ready',NOW(),NOW())", [randomUUID(), id, clientId]);
    };
    await gallery('A none', 'none'); await gallery('B preparing', 'preparing'); await gallery('C released', 'released');
    const actor = buildPhotographerContext({ userId, studioId, membershipId, email, role: 'owner' });
    const result = await catalog.listGalleries(actor, 1, 20, { sort: 'name_asc' });
    expect(result.total).toBe(3);
    expect(result.items.map((g: { name: string; deliveredAt: unknown }) => [g.name, Boolean(g.deliveredAt)])).toEqual([
      ['A none', false], ['B preparing', false], ['C released', true],
    ]);
  });
});
