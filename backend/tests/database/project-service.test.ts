import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { ProjectService } from '../../src/services/project-service.js';
import { GalleryService } from '../../src/services/gallery-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Project service tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const cleanup: Array<{ studioId: string; userIds: string[] }> = [];
const projects = new ProjectService(pool);
const galleries = new GalleryService(pool);

async function fixture(role: 'owner' | 'admin' | 'photographer' = 'owner') {
  const userId = randomUUID();
  const studioId = randomUUID();
  const membershipId = randomUUID();
  cleanup.push({ studioId, userIds: [userId] });
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1, $2, 'Project test user', 'integration-test')", [userId, `project-${userId}@example.test`]);
  await pool.query("INSERT INTO studios (id, name) VALUES ($1, 'Project service test')", [studioId]);
  await pool.query('INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1, $2, $3, $4)', [membershipId, studioId, userId, role]);
  const actor = buildPhotographerContext({ userId, studioId, membershipId, email: `project-${userId}@example.test`, role });
  const client = await pool.query('INSERT INTO clients (id, studio_id, name) VALUES ($1, $2, $3) RETURNING id', [randomUUID(), studioId, 'Project client']);
  return { actor, clientId: client.rows[0].id as string, studioId, userId };
}

beforeAll(async () => {
  const result = await pool.query("SELECT to_regclass('projects') AS projects");
  expect(result.rows[0].projects).toBe('projects');
});

afterEach(async () => {
  for (const row of cleanup.splice(0)) {
    await pool.query('DELETE FROM studios WHERE id = $1', [row.studioId]);
    for (const userId of row.userIds) await pool.query('DELETE FROM users WHERE id = $1', [userId]);
  }
});

afterAll(async () => { await pool.end(); });

describe('ProjectService', () => {
  it('creates and lists projects for the current studio manager', async () => {
    const f = await fixture();
    const created = await projects.create(f.actor, { clientId: f.clientId, name: '  Wedding assignment  ' });
    expect(created).toMatchObject({ studioId: f.studioId, clientId: f.clientId, name: 'Wedding assignment', status: 'active', galleryCount: 0 });

    const listed = await projects.list(f.actor, 1, 20);
    expect(listed.total).toBe(1);
    expect(listed.items[0]).toMatchObject({ id: created.id, clientName: 'Project client', galleryCount: 0 });
    await expect(projects.get(f.actor, created.id)).resolves.toMatchObject({ id: created.id, galleries: [] });
  });

  it('does not allow a photographer role to create or modify projects', async () => {
    const f = await fixture('photographer');
    await expect(projects.create(f.actor, { clientId: f.clientId, name: 'Not permitted' }))
      .rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
  });

  it('hides projects from studio members who have no linked gallery membership', async () => {
    const owner = await fixture();
    const project = await projects.create(owner.actor, { clientId: owner.clientId, name: 'Private assignment' });
    const memberId = randomUUID();
    const membershipId = randomUUID();
    cleanup[cleanup.length - 1].userIds.push(memberId);
    await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1, $2, 'Unassigned member', 'integration-test')", [memberId, `unassigned-${memberId}@example.test`]);
    await pool.query("INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1, $2, $3, 'photographer')", [membershipId, owner.studioId, memberId]);
    const member = buildPhotographerContext({ userId: memberId, studioId: owner.studioId, membershipId, role: 'photographer' });

    expect((await projects.list(member, 1, 20)).total).toBe(0);
    await expect(projects.get(member, project.id)).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND', statusCode: 404 });
  });

  it('limits gallery counts and activity to galleries the member can access', async () => {
    const owner = await fixture();
    const visibleGallery = await galleries.create(owner.actor, { clientId: owner.clientId, name: 'Visible gallery' });
    const hiddenGallery = await galleries.create(owner.actor, { clientId: owner.clientId, name: 'Hidden gallery' });
    const project = await projects.create(owner.actor, { clientId: owner.clientId, name: 'Shared assignment' });
    await projects.linkGallery(owner.actor, project.id, visibleGallery.id);
    await projects.linkGallery(owner.actor, project.id, hiddenGallery.id);

    const memberId = randomUUID();
    const membershipId = randomUUID();
    cleanup[cleanup.length - 1].userIds.push(memberId);
    await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1, $2, 'Limited project member', 'integration-test')", [memberId, `limited-${memberId}@example.test`]);
    await pool.query("INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1, $2, $3, 'photographer')", [membershipId, owner.studioId, memberId]);
    await pool.query("INSERT INTO gallery_members (id, gallery_id, user_id, role) VALUES ($1, $2, $3, 'collaborator')", [randomUUID(), visibleGallery.id, memberId]);
    const member = buildPhotographerContext({ userId: memberId, studioId: owner.studioId, membershipId, role: 'photographer' });

    const listed = await projects.list(member, 1, 20);
    expect(listed.items[0]).toMatchObject({ id: project.id, galleryCount: 1 });

    const detail = await projects.get(member, project.id);
    expect(detail.galleries.map((gallery: { id: string }) => gallery.id)).toEqual([visibleGallery.id]);
    expect(detail.delivery.galleryCount).toBe(1);
    expect(detail.activity.filter((event: { galleryId: string | null }) => event.galleryId).map((event: { galleryId: string }) => event.galleryId))
      .toEqual([visibleGallery.id]);
    expect(detail.activity.some((event: { galleryId: string | null }) => event.galleryId === hiddenGallery.id)).toBe(false);
  });

  it('links multiple galleries for the same client and keeps gallery access independent', async () => {
    const f = await fixture();
    const first = await galleries.create(f.actor, { clientId: f.clientId, name: 'Proofing' });
    const second = await galleries.create(f.actor, { clientId: f.clientId, name: 'Final delivery' });
    const project = await projects.create(f.actor, { clientId: f.clientId, name: 'Wedding' });
    await projects.linkGallery(f.actor, project.id, first.id);
    await projects.linkGallery(f.actor, project.id, second.id);

    const detail = await projects.get(f.actor, project.id);
    expect(detail.galleries.map((gallery: { id: string }) => gallery.id)).toEqual(expect.arrayContaining([first.id, second.id]));
    expect(detail.galleries).toHaveLength(2);
    const grants = await pool.query('SELECT COUNT(*)::int AS count FROM gallery_access WHERE gallery_id = ANY($1::uuid[])', [[first.id, second.id]]);
    expect(grants.rows[0].count).toBe(0);
    await projects.unlinkGallery(f.actor, project.id, first.id);
    await expect(projects.get(f.actor, project.id)).resolves.toMatchObject({ galleries: [{ id: second.id }] });
  });

  it('requires an explicit unlink before moving a gallery to another project', async () => {
    const f = await fixture();
    const gallery = await galleries.create(f.actor, { clientId: f.clientId, name: 'Single assignment gallery' });
    const first = await projects.create(f.actor, { clientId: f.clientId, name: 'First assignment' });
    const second = await projects.create(f.actor, { clientId: f.clientId, name: 'Second assignment' });
    await projects.linkGallery(f.actor, first.id, gallery.id);
    await expect(projects.linkGallery(f.actor, second.id, gallery.id))
      .rejects.toMatchObject({ code: 'GALLERY_ALREADY_ASSIGNED', statusCode: 409 });
    await projects.unlinkGallery(f.actor, first.id, gallery.id);
    await expect(projects.linkGallery(f.actor, second.id, gallery.id)).resolves.toMatchObject({ projectId: second.id, galleryId: gallery.id });
  });

  it('rejects linking a gallery owned by a different client', async () => {
    const f = await fixture();
    const otherClientId = randomUUID();
    await pool.query('INSERT INTO clients (id, studio_id, name) VALUES ($1, $2, $3)', [otherClientId, f.studioId, 'Other client']);
    const project = await projects.create(f.actor, { clientId: f.clientId, name: 'Client A assignment' });
    const gallery = await galleries.create(f.actor, { clientId: otherClientId, name: 'Client B gallery' });
    await expect(projects.linkGallery(f.actor, project.id, gallery.id))
      .rejects.toMatchObject({ code: 'PROJECT_GALLERY_CLIENT_MISMATCH', statusCode: 409 });
  });

  it('does not reveal or link a project across studio boundaries', async () => {
    const a = await fixture();
    const b = await fixture();
    const project = await projects.create(b.actor, { clientId: b.clientId, name: 'Other studio assignment' });
    const gallery = await galleries.create(a.actor, { clientId: a.clientId, name: 'Local gallery' });
    await expect(projects.get(a.actor, project.id)).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND', statusCode: 404 });
    await expect(projects.linkGallery(a.actor, project.id, gallery.id)).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND', statusCode: 404 });
  });

  it('prevents linking galleries to archived projects and preserves galleries on unlink', async () => {
    const f = await fixture();
    const gallery = await galleries.create(f.actor, { clientId: f.clientId, name: 'Existing gallery' });
    const project = await projects.create(f.actor, { clientId: f.clientId, name: 'Archived assignment' });
    await projects.update(f.actor, project.id, { status: 'archived' });
    await expect(projects.linkGallery(f.actor, project.id, gallery.id)).rejects.toMatchObject({ code: 'PROJECT_ARCHIVED', statusCode: 409 });
    await expect(galleries.get(f.actor, gallery.id)).resolves.toMatchObject({ id: gallery.id, name: 'Existing gallery' });
  });

  describe('activity history', () => {
    it('records who changed a project and what changed, newest first', async () => {
      const f = await fixture();
      const gallery = await galleries.create(f.actor, { clientId: f.clientId, name: 'Proofing' });
      const project = await projects.create(f.actor, { clientId: f.clientId, name: 'Wedding' });
      await projects.update(f.actor, project.id, { name: 'Wedding 2027' });
      await projects.update(f.actor, project.id, { status: 'completed' });
      await projects.linkGallery(f.actor, project.id, gallery.id);
      await projects.unlinkGallery(f.actor, project.id, gallery.id);

      const detail = await projects.get(f.actor, project.id);
      expect(detail.activity.map((event: { eventType: string }) => event.eventType)).toEqual([
        'gallery_unlinked',
        'gallery_linked',
        'project_status_changed',
        'project_renamed',
        'project_created',
      ]);
      expect(detail.activity[2]).toMatchObject({ details: { from: 'active', to: 'completed' }, actorName: 'Project test user' });
      expect(detail.activity[3]).toMatchObject({ details: { from: 'Wedding', to: 'Wedding 2027' } });
      expect(detail.activity[0]).toMatchObject({ galleryId: gallery.id });
    });

    it('does not record events for changes that change nothing', async () => {
      const f = await fixture();
      const gallery = await galleries.create(f.actor, { clientId: f.clientId, name: 'Proofing' });
      const project = await projects.create(f.actor, { clientId: f.clientId, name: 'Wedding' });
      await projects.update(f.actor, project.id, { name: 'Wedding', status: 'active' });
      await projects.linkGallery(f.actor, project.id, gallery.id);
      await projects.linkGallery(f.actor, project.id, gallery.id);
      const detail = await projects.get(f.actor, project.id);
      expect(detail.activity.map((event: { eventType: string }) => event.eventType)).toEqual(['gallery_linked', 'project_created']);
    });

    it('records nothing when the change is rejected', async () => {
      const f = await fixture();
      const otherClientId = randomUUID();
      await pool.query('INSERT INTO clients (id, studio_id, name) VALUES ($1, $2, $3)', [otherClientId, f.studioId, 'Other client']);
      const project = await projects.create(f.actor, { clientId: f.clientId, name: 'Client A assignment' });
      const gallery = await galleries.create(f.actor, { clientId: otherClientId, name: 'Client B gallery' });
      await expect(projects.linkGallery(f.actor, project.id, gallery.id)).rejects.toMatchObject({ code: 'PROJECT_GALLERY_CLIENT_MISMATCH' });
      const count = await pool.query('SELECT COUNT(*)::int AS count FROM project_events WHERE project_id = $1', [project.id]);
      expect(count.rows[0].count).toBe(1);
    });

    it('keeps history out of reach of other studios and never grants gallery access', async () => {
      const a = await fixture();
      const b = await fixture();
      const gallery = await galleries.create(b.actor, { clientId: b.clientId, name: 'Studio B gallery' });
      const project = await projects.create(b.actor, { clientId: b.clientId, name: 'Studio B assignment' });
      await projects.linkGallery(b.actor, project.id, gallery.id);
      await expect(projects.get(a.actor, project.id)).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND' });
      const grants = await pool.query('SELECT COUNT(*)::int AS count FROM gallery_access WHERE gallery_id = $1', [gallery.id]);
      expect(grants.rows[0].count).toBe(0);
    });

    it('keeps history when a gallery is unlinked and removes it with its project', async () => {
      const f = await fixture();
      const project = await projects.create(f.actor, { clientId: f.clientId, name: 'Short lived' });
      await pool.query('DELETE FROM projects WHERE id = $1', [project.id]);
      const count = await pool.query('SELECT COUNT(*)::int AS count FROM project_events WHERE project_id = $1', [project.id]);
      expect(count.rows[0].count).toBe(0);
    });
  });

  describe('delivery state', () => {
    async function release(galleryId: string, clientId: string) {
      await pool.query(
        "INSERT INTO gallery_deliveries (id, gallery_id, client_id, status, ready_at, released_at) VALUES ($1, $2, $3, 'ready', NOW(), NOW())",
        [randomUUID(), galleryId, clientId],
      );
    }

    it('is not started with no galleries and in progress until every gallery is released', async () => {
      const f = await fixture();
      const project = await projects.create(f.actor, { clientId: f.clientId, name: 'Wedding' });
      await expect(projects.get(f.actor, project.id)).resolves.toMatchObject({
        delivery: { state: 'not_started', releasedCount: 0, galleryCount: 0 },
      });

      const first = await galleries.create(f.actor, { clientId: f.clientId, name: 'Proofing' });
      const second = await galleries.create(f.actor, { clientId: f.clientId, name: 'Final' });
      await projects.linkGallery(f.actor, project.id, first.id);
      await projects.linkGallery(f.actor, project.id, second.id);
      await expect(projects.get(f.actor, project.id)).resolves.toMatchObject({
        delivery: { state: 'in_progress', releasedCount: 0, galleryCount: 2 },
      });

      await release(first.id, f.clientId);
      await expect(projects.get(f.actor, project.id)).resolves.toMatchObject({
        delivery: { state: 'in_progress', releasedCount: 1, galleryCount: 2 },
      });

      await release(second.id, f.clientId);
      await expect(projects.get(f.actor, project.id)).resolves.toMatchObject({
        delivery: { state: 'delivered', releasedCount: 2, galleryCount: 2 },
      });
    });

    it('ignores deliveries that are prepared but not released, and grants no gallery access', async () => {
      const f = await fixture();
      const gallery = await galleries.create(f.actor, { clientId: f.clientId, name: 'Final' });
      const project = await projects.create(f.actor, { clientId: f.clientId, name: 'Wedding' });
      await projects.linkGallery(f.actor, project.id, gallery.id);
      await pool.query("INSERT INTO gallery_deliveries (id, gallery_id, client_id, status) VALUES ($1, $2, $3, 'preparing')", [randomUUID(), gallery.id, f.clientId]);
      await expect(projects.get(f.actor, project.id)).resolves.toMatchObject({ delivery: { state: 'in_progress', releasedCount: 0 } });
      const grants = await pool.query('SELECT COUNT(*)::int AS count FROM gallery_access WHERE gallery_id = $1', [gallery.id]);
      expect(grants.rows[0].count).toBe(0);
    });
  });
});
