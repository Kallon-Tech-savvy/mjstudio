import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Project relationship tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 3 });
const studioIds: string[] = [];

async function fixture() {
  const studioId = randomUUID();
  studioIds.push(studioId);
  const clientId = randomUUID();
  await pool.query('INSERT INTO studios (id, name) VALUES ($1, $2)', [studioId, 'Project test studio']);
  await pool.query('INSERT INTO clients (id, studio_id, name) VALUES ($1, $2, $3)', [clientId, studioId, 'Project test client']);
  return { studioId, clientId };
}

async function gallery(studioId: string, clientId: string, name: string) {
  const id = randomUUID();
  await pool.query(
    'INSERT INTO galleries (id, studio_id, client_id, name) VALUES ($1, $2, $3, $4)',
    [id, studioId, clientId, name],
  );
  return id;
}

beforeAll(async () => {
  const result = await pool.query("SELECT to_regclass('projects') AS projects");
  expect(result.rows[0].projects).toBe('projects');
});

afterEach(async () => {
  for (const id of studioIds.splice(0)) await pool.query('DELETE FROM studios WHERE id = $1', [id]);
});

afterAll(async () => { await pool.end(); });

describe('PostgreSQL project relationships', () => {
  it('allows one client to have multiple projects and each project to contain multiple galleries', async () => {
    const f = await fixture();
    const projectA = randomUUID();
    const projectB = randomUUID();
    await pool.query('INSERT INTO projects (id, studio_id, client_id, name) VALUES ($1, $2, $3, $4), ($5, $2, $3, $6)', [
      projectA, f.studioId, f.clientId, 'Wedding assignment', projectB, 'Anniversary assignment',
    ]);

    const first = await gallery(f.studioId, f.clientId, 'Proofing gallery');
    const second = await gallery(f.studioId, f.clientId, 'Final delivery gallery');
    await pool.query('UPDATE galleries SET project_id = $1 WHERE id = $2', [projectA, first]);
    await pool.query('UPDATE galleries SET project_id = $1 WHERE id = $2', [projectA, second]);

    const linked = await pool.query('SELECT project_id, count(*)::int AS gallery_count FROM galleries WHERE project_id = $1 GROUP BY project_id', [projectA]);
    expect(linked.rows).toEqual([{ project_id: projectA, gallery_count: 2 }]);
    const projects = await pool.query('SELECT id FROM projects WHERE client_id = $1 ORDER BY id', [f.clientId]);
    expect(projects.rowCount).toBe(2);
  });

  it('rejects a project whose client belongs to another studio', async () => {
    const a = await fixture();
    const b = await fixture();
    await expect(pool.query(
      'INSERT INTO projects (id, studio_id, client_id, name) VALUES ($1, $2, $3, $4)',
      [randomUUID(), a.studioId, b.clientId, 'Cross-studio project'],
    )).rejects.toMatchObject({ code: '23503' });
  });

  it('rejects linking a gallery to a project for a different client', async () => {
    const f = await fixture();
    const otherClientId = randomUUID();
    await pool.query('INSERT INTO clients (id, studio_id, name) VALUES ($1, $2, $3)', [otherClientId, f.studioId, 'Different client']);
    const projectId = randomUUID();
    await pool.query('INSERT INTO projects (id, studio_id, client_id, name) VALUES ($1, $2, $3, $4)', [projectId, f.studioId, f.clientId, 'Assignment']);
    const galleryId = await gallery(f.studioId, otherClientId, 'Other client gallery');
    await expect(pool.query('UPDATE galleries SET project_id = $1 WHERE id = $2', [projectId, galleryId]))
      .rejects.toMatchObject({ code: '23503' });
  });

  it('rejects linking a gallery to a project from another studio', async () => {
    const a = await fixture();
    const b = await fixture();
    const projectId = randomUUID();
    await pool.query('INSERT INTO projects (id, studio_id, client_id, name) VALUES ($1, $2, $3, $4)', [projectId, b.studioId, b.clientId, 'Foreign assignment']);
    const galleryId = await gallery(a.studioId, a.clientId, 'Local gallery');
    await expect(pool.query('UPDATE galleries SET project_id = $1 WHERE id = $2', [projectId, galleryId]))
      .rejects.toMatchObject({ code: '23503' });
  });

  it('keeps existing unassigned galleries and their client access unchanged', async () => {
    const f = await fixture();
    const galleryId = await gallery(f.studioId, f.clientId, 'Legacy gallery');
    const accessId = randomUUID();
    await pool.query(
      "INSERT INTO gallery_access (id, gallery_id, client_id, secret_token_hash, pin_hash, permission) VALUES ($1, $2, $3, $4, $5, 'view')",
      [accessId, galleryId, f.clientId, randomUUID(), 'test-pin-hash'],
    );
    const projectId = randomUUID();
    await pool.query('INSERT INTO projects (id, studio_id, client_id, name) VALUES ($1, $2, $3, $4)', [projectId, f.studioId, f.clientId, 'New assignment']);

    const before = await pool.query('SELECT project_id FROM galleries WHERE id = $1', [galleryId]);
    expect(before.rows[0].project_id).toBeNull();
    const grantBefore = await pool.query('SELECT id, gallery_id, client_id FROM gallery_access WHERE id = $1', [accessId]);
    expect(grantBefore.rows[0]).toEqual({ id: accessId, gallery_id: galleryId, client_id: f.clientId });

    await pool.query('UPDATE galleries SET project_id = $1 WHERE id = $2', [projectId, galleryId]);
    const grantAfter = await pool.query('SELECT id, gallery_id, client_id FROM gallery_access WHERE id = $1', [accessId]);
    expect(grantAfter.rows[0]).toEqual(grantBefore.rows[0]);
  });

  it('clears only the project link when a project is deleted', async () => {
    const f = await fixture();
    const projectId = randomUUID();
    await pool.query('INSERT INTO projects (id, studio_id, client_id, name) VALUES ($1, $2, $3, $4)', [projectId, f.studioId, f.clientId, 'Temporary assignment']);
    const galleryId = await gallery(f.studioId, f.clientId, 'Keep this gallery');
    await pool.query('UPDATE galleries SET project_id = $1 WHERE id = $2', [projectId, galleryId]);
    await pool.query('DELETE FROM projects WHERE id = $1', [projectId]);

    const result = await pool.query('SELECT project_id, name FROM galleries WHERE id = $1', [galleryId]);
    expect(result.rows[0]).toEqual({ project_id: null, name: 'Keep this gallery' });
  });
});
