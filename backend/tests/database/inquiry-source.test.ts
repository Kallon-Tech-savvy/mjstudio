import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { CatalogService } from '../../src/services/catalog-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Inquiry source tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const catalog = new CatalogService(pool, {} as never);
const studios: string[] = [];
const users: string[] = [];

async function person(studioId: string, role: 'owner' | 'photographer') {
  const userId = randomUUID();
  users.push(userId);
  const email = `source-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,'Person','integration-test')", [userId, email]);
  const membershipId = randomUUID();
  await pool.query('INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,$4)', [membershipId, studioId, userId, role]);
  return buildPhotographerContext({ userId, studioId, membershipId, email, role });
}
async function setup() {
  const studioId = randomUUID();
  studios.push(studioId);
  await pool.query("INSERT INTO studios (id, name) VALUES ($1,'Source studio')", [studioId]);
  return { studioId, owner: await person(studioId, 'owner') };
}

afterEach(async () => {
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id=$1', [id]);
  for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]);
});
afterAll(async () => { await pool.end(); });

describe('client inquiry source', () => {
  it('is empty by default, can be set, changed and cleared, and shows in the history summary', async () => {
    const { owner } = await setup();
    const created = (await catalog.createClient(owner, { name: 'Ama' })) as { id: string; inquirySource: string | null };
    expect(created.inquirySource).toBeNull();
    const withSource = (await catalog.createClient(owner, { name: 'Kofi', inquirySource: 'client_referral' })) as { id: string; inquirySource: string };
    expect(withSource.inquirySource).toBe('client_referral');
    expect(((await catalog.updateClient(owner, created.id, { inquirySource: 'instagram' })) as { inquirySource: string }).inquirySource).toBe('instagram');
    expect((await catalog.getClientHistory(owner, created.id)).summary.inquirySource).toBe('instagram');
    // Updating other fields leaves the source alone; null clears it.
    expect(((await catalog.updateClient(owner, created.id, { name: 'Ama B' })) as { inquirySource: string }).inquirySource).toBe('instagram');
    expect(((await catalog.updateClient(owner, created.id, { inquirySource: null })) as { inquirySource: string | null }).inquirySource).toBeNull();
    const listed = (await catalog.listClients(owner, 1, 20)).items as Array<{ id: string; inquirySource: string | null }>;
    expect(listed.find(c => c.id === withSource.id)?.inquirySource).toBe('client_referral');
  });

  it('only owners and admins can set it, only within the studio, and only listed values are stored', async () => {
    const { studioId, owner } = await setup();
    const client = (await catalog.createClient(owner, { name: 'Ama' })) as { id: string };
    const photographer = await person(studioId, 'photographer');
    await expect(catalog.updateClient(photographer, client.id, { inquirySource: 'website' })).rejects.toMatchObject({ statusCode: 403 });
    const other = await setup();
    await expect(catalog.updateClient(other.owner, client.id, { inquirySource: 'website' })).rejects.toMatchObject({ statusCode: 404 });
    await expect(pool.query("UPDATE clients SET inquiry_source = 'made_up' WHERE id = $1", [client.id])).rejects.toThrow();
    expect(((await catalog.getClient(owner, client.id)) as { inquirySource: string | null }).inquirySource).toBeNull();
  });
});
