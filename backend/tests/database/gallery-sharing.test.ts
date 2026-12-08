import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { GalleryMemberService } from '../../src/services/gallery-member-service.js';
import { GalleryService } from '../../src/services/gallery-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Gallery sharing tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const members = new GalleryMemberService(pool);
const galleries = new GalleryService(pool);
const studios: string[] = [];
const users: string[] = [];

async function person(studioId: string, role: 'owner' | 'admin' | 'photographer' | 'assistant') {
  const userId = randomUUID();
  users.push(userId);
  const email = `share-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,'Share test','integration-test')", [userId, email]);
  const membershipId = randomUUID();
  await pool.query('INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,$4)', [membershipId, studioId, userId, role]);
  return { userId, actor: buildPhotographerContext({ userId, studioId, membershipId, email, role }) };
}
async function setup() {
  const studioId = randomUUID();
  studios.push(studioId);
  await pool.query("INSERT INTO studios (id, name) VALUES ($1,'Sharing test studio')", [studioId]);
  const owner = await person(studioId, 'owner');
  const clientId = (await pool.query('INSERT INTO clients (id, studio_id, name) VALUES ($1,$2,$3) RETURNING id', [randomUUID(), studioId, 'Client'])).rows[0].id as string;
  const gallery = await galleries.create(owner.actor, { clientId, name: 'Shared gallery' });
  return { studioId, owner, galleryId: (gallery as { id: string }).id };
}
const eventTypes = async (galleryId: string) =>
  (await pool.query<{ event_type: string; role: string }>('SELECT event_type, role FROM studio_access_events WHERE gallery_id=$1 ORDER BY created_at, id', [galleryId])).rows;

afterEach(async () => {
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id=$1', [id]);
  for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]);
});
afterAll(async () => { await pool.end(); });

describe('gallery sharing', () => {
  it('shares a gallery with several studio members, each limited by their gallery role', async () => {
    const { studioId, owner, galleryId } = await setup();
    const editor = await person(studioId, 'photographer');
    const assistantA = await person(studioId, 'assistant');
    const assistantB = await person(studioId, 'assistant');
    const outsider = await person(studioId, 'assistant');

    // Studio membership alone shows nothing.
    await expect(galleries.get(editor.actor, galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });

    await members.grant(owner.actor, galleryId, { userId: editor.userId, role: 'collaborator' });
    await members.grant(owner.actor, galleryId, { userId: assistantA.userId, role: 'uploader' });
    await members.grant(owner.actor, galleryId, { userId: assistantB.userId, role: 'uploader' }); // second uploader is allowed

    await expect(galleries.get(assistantA.actor, galleryId)).resolves.toBeTruthy();
    await expect(galleries.update(editor.actor, galleryId, { name: 'Edited by collaborator' })).resolves.toBeTruthy();
    await expect(galleries.update(assistantA.actor, galleryId, { name: 'Nope' })).rejects.toMatchObject({ statusCode: 403 });
    await expect(galleries.publish(editor.actor, galleryId)).rejects.toMatchObject({ statusCode: 403 });
    await expect(galleries.get(outsider.actor, galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });

    const listed = await members.list(owner.actor, galleryId);
    expect(listed.map((m: { role: string }) => m.role)).toEqual(['owner', 'collaborator', 'uploader', 'uploader']);
    expect(await eventTypes(galleryId)).toEqual([
      { event_type: 'gallery_shared', role: 'collaborator' },
      { event_type: 'gallery_shared', role: 'uploader' },
      { event_type: 'gallery_shared', role: 'uploader' },
    ]);
  });

  it('is managed only by the gallery owner; studio roles and gallery collaborators cannot', async () => {
    const { studioId, owner, galleryId } = await setup();
    const studioAdmin = await person(studioId, 'admin');
    const editor = await person(studioId, 'photographer');
    const other = await person(studioId, 'assistant');
    await members.grant(owner.actor, galleryId, { userId: editor.userId, role: 'collaborator' });

    // An admin who is not on the gallery cannot even see it.
    await expect(members.list(studioAdmin.actor, galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });
    await expect(members.grant(studioAdmin.actor, galleryId, { userId: other.userId, role: 'uploader' })).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });
    // A collaborator can work on the gallery but not share it.
    await expect(members.grant(editor.actor, galleryId, { userId: other.userId, role: 'uploader' })).rejects.toMatchObject({ statusCode: 403 });
    await expect(members.list(editor.actor, galleryId)).rejects.toMatchObject({ statusCode: 403 });
    await expect(members.remove(editor.actor, galleryId, editor.userId)).rejects.toMatchObject({ statusCode: 403 });
    expect((await pool.query('SELECT 1 FROM gallery_members WHERE gallery_id=$1', [galleryId])).rowCount).toBe(2);
  });

  it('never shares across studios, never grants owner and protects the owner', async () => {
    const a = await setup();
    const b = await setup();
    await expect(members.grant(a.owner.actor, a.galleryId, { userId: b.owner.userId, role: 'collaborator' })).rejects.toMatchObject({ code: 'STUDIO_MEMBER_NOT_FOUND' });
    await expect(members.list(b.owner.actor, a.galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });
    const mate = await person(a.studioId, 'photographer');
    await expect(members.grant(a.owner.actor, a.galleryId, { userId: mate.userId, role: 'owner' })).rejects.toMatchObject({ code: 'INVALID_GALLERY_MEMBER' });
    await expect(members.changeRole(a.owner.actor, a.galleryId, a.owner.userId, { role: 'uploader' })).rejects.toMatchObject({ code: 'GALLERY_OWNER_FIXED' });
    await expect(members.remove(a.owner.actor, a.galleryId, a.owner.userId)).rejects.toMatchObject({ code: 'GALLERY_OWNER_FIXED' });
    // The database itself allows only one owner per gallery.
    await expect(pool.query("INSERT INTO gallery_members (id, gallery_id, user_id, role) VALUES ($1,$2,$3,'owner')", [randomUUID(), a.galleryId, mate.userId])).rejects.toThrow();
  });

  it('changes roles and removes access immediately, recording each change', async () => {
    const { studioId, owner, galleryId } = await setup();
    const helper = await person(studioId, 'photographer');
    await members.grant(owner.actor, galleryId, { userId: helper.userId, role: 'uploader' });
    await expect(members.grant(owner.actor, galleryId, { userId: helper.userId, role: 'collaborator' })).rejects.toMatchObject({ code: 'GALLERY_MEMBER_EXISTS' });
    await expect(galleries.update(helper.actor, galleryId, { name: 'x' })).rejects.toMatchObject({ statusCode: 403 });
    await members.changeRole(owner.actor, galleryId, helper.userId, { role: 'collaborator' });
    await expect(galleries.update(helper.actor, galleryId, { name: 'Now allowed' })).resolves.toBeTruthy();
    await members.remove(owner.actor, galleryId, helper.userId);
    await expect(galleries.get(helper.actor, galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });
    await expect(members.remove(owner.actor, galleryId, helper.userId)).rejects.toMatchObject({ code: 'GALLERY_MEMBER_NOT_FOUND' });
    expect(await eventTypes(galleryId)).toEqual([
      { event_type: 'gallery_shared', role: 'uploader' },
      { event_type: 'gallery_role_changed', role: 'collaborator' },
      { event_type: 'gallery_unshared', role: 'collaborator' },
    ]);
  });
});
