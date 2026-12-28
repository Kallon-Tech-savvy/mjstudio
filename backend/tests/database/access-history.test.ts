import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { ClientSessionService, GalleryAccessService } from '../../src/services/client-access-service.js';
import { GalleryMemberService } from '../../src/services/gallery-member-service.js';
import { GalleryService } from '../../src/services/gallery-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Access history tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const access = new GalleryAccessService(pool, { deliver: async () => undefined, resend: async () => undefined });
const sessions = new ClientSessionService(pool, { assertAllowed: async () => undefined });
const galleries = new GalleryService(pool);
const members = new GalleryMemberService(pool);
const studios: string[] = [];
const users: string[] = [];

async function person(studioId: string, role: 'owner' | 'photographer', name: string) {
  const userId = randomUUID();
  users.push(userId);
  const email = `history-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,$3,'integration-test')", [userId, email, name]);
  const membershipId = randomUUID();
  await pool.query('INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,$4)', [membershipId, studioId, userId, role]);
  return { userId, actor: buildPhotographerContext({ userId, studioId, membershipId, email, role }) };
}
async function setup() {
  const studioId = randomUUID();
  studios.push(studioId);
  await pool.query("INSERT INTO studios (id, name) VALUES ($1,'History studio')", [studioId]);
  const owner = await person(studioId, 'owner', 'Olivia Owner');
  const gallery = await galleries.create(owner.actor, { name: 'History', newClient: { name: 'Client' } });
  return { studioId, owner, galleryId: (gallery as { id: string }).id };
}
type Row = { eventType: string; actorName: string | null; details: Record<string, unknown> };
const kinds = async (actor: Parameters<GalleryAccessService['history']>[0], galleryId: string) =>
  ((await access.history(actor, galleryId)) as Row[]).map(r => r.eventType).reverse();

afterEach(async () => {
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id=$1', [id]);
  for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]);
});
afterAll(async () => { await pool.end(); });

describe('client access history', () => {
  it('records issue, replace, revoke and a lapse, attributing people but never secrets', async () => {
    const { owner, galleryId } = await setup();
    const first = await access.create(owner.actor, galleryId, { permission: 'view' });
    const second = await access.reset(owner.actor, galleryId, 'view_download', new Date(Date.now() + 3600_000));
    await access.revoke(owner.actor, galleryId);
    await access.create(owner.actor, galleryId, { permission: 'view', expiresAt: new Date(Date.now() + 1000) });
    await pool.query("UPDATE gallery_access SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE gallery_id=$1 AND revoked_at IS NULL", [galleryId]);
    await access.create(owner.actor, galleryId, { permission: 'view' }); // notices the lapse

    expect(await kinds(owner.actor, galleryId)).toEqual([
      'client_access_issued', 'client_access_replaced', 'client_access_revoked',
      'client_access_issued', 'client_access_expired', 'client_access_issued',
    ]);
    const rows = (await access.history(owner.actor, galleryId)) as Row[];
    expect(rows.find(r => r.eventType === 'client_access_replaced')).toMatchObject({
      actorName: 'Olivia Owner',
      details: {
        permission: 'view_download',
        newPermission: 'view_download',
        oldPermission: 'view',
        accessId: second.id,
        oldExpiresAt: null,
        newExpiresAt: expect.any(String),
      },
    });
    expect(rows.find(r => r.eventType === 'client_access_expired')?.actorName).toBeNull(); // system, not a person
    const text = JSON.stringify(rows);
    for (const secret of [first.secretToken, first.pin, second.secretToken, second.pin]) expect(text).not.toContain(secret);
    expect(text).not.toMatch(/hash/i);
  });

  it('is visible only to the gallery owner of this studio, and shows sharing and invitation emails too', async () => {
    const { studioId, owner, galleryId } = await setup();
    const editor = await person(studioId, 'photographer', 'Eddie Editor');
    await members.grant(owner.actor, galleryId, { userId: editor.userId, role: 'collaborator' });
    await access.create(owner.actor, galleryId, { permission: 'view' });
    await expect(access.history(editor.actor, galleryId)).rejects.toMatchObject({ statusCode: 403 });
    const stranger = await person(studioId, 'photographer', 'Sam Stranger');
    await expect(access.history(stranger.actor, galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });
    const other = await setup();
    await expect(access.history(other.owner.actor, galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });
    expect(await kinds(owner.actor, galleryId)).toEqual(['gallery_shared', 'client_access_issued']);
    const shared = ((await access.history(owner.actor, galleryId)) as Array<Row & { subjectName: string | null }>).find(r => r.eventType === 'gallery_shared');
    expect(shared).toMatchObject({ actorName: 'Olivia Owner', subjectName: 'Eddie Editor' });
  });

  it('keeps recorded history when access is revoked, and expiry/revocation still block clients', async () => {
    const { owner, galleryId } = await setup();
    const photoId = randomUUID();
    await pool.query("INSERT INTO photos (id, gallery_id, filename, position, status) VALUES ($1,$2,'a.jpg',0,'active')", [photoId, galleryId]);
    for (const type of ['original', 'preview', 'thumbnail'])
      await pool.query(`INSERT INTO photo_assets (id, photo_id, type, state, storage_key, mime_type, upload_status, processing_status)
        VALUES ($1,$2,$3,'current',$4,'image/jpeg','uploaded',$5)`, [randomUUID(), photoId, type, `hist/${photoId}/${type}`, type === 'original' ? 'not_required' : 'ready']);
    const grant = await access.create(owner.actor, galleryId, { permission: 'view' });
    await galleries.publish(owner.actor, galleryId);
    const session = await sessions.create(grant.secretToken, grant.pin, randomUUID());
    await access.revoke(owner.actor, galleryId);
    await expect(sessions.resolve(session.sessionToken)).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    await expect(sessions.create(grant.secretToken, grant.pin, randomUUID())).rejects.toMatchObject({ code: 'INVALID_GALLERY_ACCESS' });
    expect(await kinds(owner.actor, galleryId)).toEqual(['client_access_issued', 'client_access_revoked']);
  });

  it('summarises downloads as counts only, for the owning studio and nobody else', async () => {
    const { studioId, owner, galleryId } = await setup();
    const photoIds = [randomUUID(), randomUUID(), randomUUID()];
    for (const [index, id] of photoIds.entries()) {
      await pool.query("INSERT INTO photos (id, gallery_id, filename, position, status) VALUES ($1,$2,$3,$4,'active')", [id, galleryId, `p${index}.jpg`, index]);
      for (const type of ['original', 'preview', 'thumbnail'])
        await pool.query(`INSERT INTO photo_assets (id, photo_id, type, state, storage_key, mime_type, upload_status, processing_status)
          VALUES ($1,$2,$3,'current',$4,'image/jpeg','uploaded',$5)`, [randomUUID(), id, type, `sum/${id}/${type}`, type === 'original' ? 'not_required' : 'ready']);
    }
    const grant = await access.create(owner.actor, galleryId, { permission: 'view_download' });
    await galleries.publish(owner.actor, galleryId);
    const session = await sessions.create(grant.secretToken, grant.pin, randomUUID());
    expect(await access.downloadSummary(owner.actor, galleryId)).toEqual({ totalDownloads: 0, distinctPhotos: 0, downloadsLast24Hours: 0, lastDownloadedAt: null, photoCount: 3 });
    const grantId = (await pool.query('SELECT id FROM gallery_access WHERE gallery_id=$1', [galleryId])).rows[0].id;
    const sessionId = (await pool.query('SELECT id FROM client_sessions WHERE gallery_access_id=$1', [grantId])).rows[0].id;
    expect(session.sessionToken).toBeTruthy();
    for (const photoId of [photoIds[0], photoIds[0], photoIds[1]])
      await pool.query('INSERT INTO photo_downloads (id, gallery_access_id, client_session_id, photo_id) VALUES ($1,$2,$3,$4)', [randomUUID(), grantId, sessionId, photoId]);
    await pool.query("UPDATE photo_downloads SET created_at = now() - interval '3 days' WHERE photo_id=$1", [photoIds[1]]);
    const summary = await access.downloadSummary(owner.actor, galleryId);
    expect(summary).toMatchObject({ totalDownloads: 3, distinctPhotos: 2, downloadsLast24Hours: 2, photoCount: 3 });
    expect(summary.lastDownloadedAt).toBeInstanceOf(Date);
    expect(Object.keys(summary).sort()).toEqual(['distinctPhotos', 'downloadsLast24Hours', 'lastDownloadedAt', 'photoCount', 'totalDownloads']);
    const history = await access.downloadHistory(owner.actor, galleryId);
    expect(history).toHaveLength(3);
    expect(history.map((item) => item.filename)).toEqual(['p0.jpg', 'p0.jpg', 'p1.jpg']);
    expect(history[0].downloadedAt).toBeInstanceOf(Date);
    expect(Object.keys(history[0]).sort()).toEqual(['downloadedAt', 'filename', 'id']);

    const editor = await person(studioId, 'photographer', 'Eddie Editor');
    await members.grant(owner.actor, galleryId, { userId: editor.userId, role: 'collaborator' });
    await expect(access.downloadSummary(editor.actor, galleryId)).rejects.toMatchObject({ statusCode: 403 });
    await expect(access.downloadHistory(editor.actor, galleryId)).rejects.toMatchObject({ statusCode: 403 });
    const other = await setup();
    await expect(access.downloadSummary(other.owner.actor, galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });
    await expect(access.downloadHistory(other.owner.actor, galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });
  });
});
