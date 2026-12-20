import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { GalleryAccessService } from '../../src/services/client-access-service.js';
import { GalleryService } from '../../src/services/gallery-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Studio revoke tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const access = new GalleryAccessService(pool, { deliver: async () => undefined, resend: async () => undefined });
const galleries = new GalleryService(pool);
const studios: string[] = [];
const users: string[] = [];

async function studio(name: string) {
  const studioId = randomUUID();
  studios.push(studioId);
  await pool.query('INSERT INTO studios (id, name) VALUES ($1,$2)', [studioId, name]);
  const make = async (role: 'owner' | 'admin') => {
    const userId = randomUUID();
    users.push(userId);
    const email = `revoke-${userId}@example.test`;
    await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,$3,'integration-test')", [userId, email, role]);
    const membershipId = randomUUID();
    await pool.query('INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,$4)', [membershipId, studioId, userId, role]);
    return buildPhotographerContext({ userId, studioId, membershipId, email, role });
  };
  return { studioId, owner: await make('owner'), admin: await make('admin') };
}
const gallery = async (actor: ReturnType<typeof buildPhotographerContext>, name: string) =>
  ((await galleries.create(actor, { name, newClient: { name: `${name} client` } })) as { id: string }).id;
const active = async (studioId: string) =>
  Number((await pool.query('SELECT count(*)::int AS n FROM gallery_access ga JOIN galleries g ON g.id=ga.gallery_id WHERE g.studio_id=$1 AND ga.revoked_at IS NULL', [studioId])).rows[0].n);

afterEach(async () => {
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id=$1', [id]);
  for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]);
});
afterAll(async () => { await pool.end(); });

describe('studio-wide revoke', () => {
  it('turns off every link and live session in this studio only, and records it per gallery', async () => {
    const mine = await studio('Mine');
    const other = await studio('Other');
    const a = await gallery(mine.owner, 'A');
    const b = await gallery(mine.owner, 'B');
    await gallery(mine.owner, 'No link');
    const c = await gallery(other.owner, 'Other gallery');
    await access.create(mine.owner, a, { permission: 'view' });
    await access.create(mine.owner, b, { permission: 'view_download' });
    await access.create(other.owner, c, { permission: 'view' });
    const grant = (await pool.query('SELECT id FROM gallery_access WHERE gallery_id=$1', [a])).rows[0].id;
    await pool.query(
      `INSERT INTO client_sessions (id, gallery_access_id, expires_at)
       VALUES ($1,$2, now() + interval '1 hour')`, [randomUUID(), grant]);

    expect(await access.revokeAllForStudio(mine.owner)).toEqual({ revokedLinks: 2 });

    expect(await active(mine.studioId)).toBe(0);
    expect(await active(other.studioId)).toBe(1);
    const live = await pool.query('SELECT count(*)::int AS n FROM client_sessions WHERE gallery_access_id=$1 AND revoked_at IS NULL', [grant]);
    expect(live.rows[0].n).toBe(0);
    const events = await pool.query("SELECT gallery_id FROM studio_access_events WHERE studio_id=$1 AND event_type='client_access_revoked'", [mine.studioId]);
    expect(events.rows.map(r => r.gallery_id).sort()).toEqual([a, b].sort());
    // Galleries themselves are untouched.
    expect(Number((await pool.query('SELECT count(*)::int AS n FROM galleries WHERE studio_id=$1', [mine.studioId])).rows[0].n)).toBe(3);
  });

  it('is owner-only and does nothing when refused', async () => {
    const s = await studio('Owner only');
    const g = await gallery(s.owner, 'G');
    await access.create(s.owner, g, { permission: 'view' });
    await expect(access.revokeAllForStudio(s.admin)).rejects.toThrow(/owner/i);
    expect(await active(s.studioId)).toBe(1);
  });

  it('succeeds with nothing to revoke', async () => {
    const s = await studio('Empty');
    expect(await access.revokeAllForStudio(s.owner)).toEqual({ revokedLinks: 0 });
  });
});
