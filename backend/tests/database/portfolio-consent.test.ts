import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { ClientSessionService, GalleryAccessService } from '../../src/services/client-access-service.js';
import { GalleryMemberService } from '../../src/services/gallery-member-service.js';
import { GalleryService } from '../../src/services/gallery-service.js';
import { PortfolioConsentService } from '../../src/services/portfolio-consent-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Portfolio consent tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const access = new GalleryAccessService(pool, { deliver: async () => undefined, resend: async () => undefined });
const sessions = new ClientSessionService(pool, { assertAllowed: async () => undefined });
const galleries = new GalleryService(pool);
const members = new GalleryMemberService(pool);
const consent = new PortfolioConsentService(pool);
const studios: string[] = [];
const users: string[] = [];

async function person(studioId: string, role: 'owner' | 'photographer') {
  const userId = randomUUID();
  users.push(userId);
  const email = `consent-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,'Person','integration-test')", [userId, email]);
  const membershipId = randomUUID();
  await pool.query('INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,$4)', [membershipId, studioId, userId, role]);
  return { userId, actor: buildPhotographerContext({ userId, studioId, membershipId, email, role }) };
}
async function setup() {
  const studioId = randomUUID();
  studios.push(studioId);
  await pool.query("INSERT INTO studios (id, name) VALUES ($1,'Consent studio')", [studioId]);
  const owner = await person(studioId, 'owner');
  const gallery = await galleries.create(owner.actor, { name: 'Consent', newClient: { name: 'Client' } });
  const galleryId = (gallery as { id: string }).id;
  const photoId = randomUUID();
  await pool.query("INSERT INTO photos (id, gallery_id, filename, position, status) VALUES ($1,$2,'a.jpg',0,'active')", [photoId, galleryId]);
  for (const type of ['original', 'preview', 'thumbnail'])
    await pool.query(`INSERT INTO photo_assets (id, photo_id, type, state, storage_key, mime_type, upload_status, processing_status)
      VALUES ($1,$2,$3,'current',$4,'image/jpeg','uploaded',$5)`, [randomUUID(), photoId, type, `consent/${photoId}/${type}`, type === 'original' ? 'not_required' : 'ready']);
  const grant = await access.create(owner.actor, galleryId, { permission: 'view' });
  await galleries.publish(owner.actor, galleryId);
  const client = await sessions.resolve((await sessions.create(grant.secretToken, grant.pin, randomUUID())).sessionToken);
  return { studioId, owner, galleryId, photoId, client };
}
const events = async (galleryId: string) =>
  (await pool.query('SELECT action, decided_by FROM portfolio_consent_events WHERE gallery_id=$1 ORDER BY created_at, id', [galleryId])).rows;

afterEach(async () => {
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id=$1', [id]);
  for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]);
});
afterAll(async () => { await pool.end(); });

describe('portfolio consent', () => {
  it('defaults to no consent, then records approval and withdrawal by the client without repeats', async () => {
    const { owner, galleryId, photoId, client } = await setup();
    expect(await consent.listForClient(client)).toEqual([]);
    expect(await consent.listForStudio(owner.actor, galleryId)).toEqual([]);
    await consent.setForClient(client, photoId, true);
    await consent.setForClient(client, photoId, true); // repeat: no new history
    expect((await consent.listForClient(client)).map(r => r.photoId)).toEqual([photoId]);
    expect((await consent.listForStudio(owner.actor, galleryId)).map(r => r.photoId)).toEqual([photoId]);
    await consent.setForClient(client, photoId, false);
    expect(await consent.listForClient(client)).toEqual([]);
    expect(await events(galleryId)).toEqual([
      { action: 'approved', decided_by: 'client' }, { action: 'withdrawn', decided_by: 'client' },
    ]);
  });

  it('refuses photographs outside the client gallery, deleted ones, and revoked or replaced links', async () => {
    const { owner, galleryId, photoId, client } = await setup();
    const other = await setup();
    await expect(consent.setForClient(client, other.photoId, true)).rejects.toMatchObject({ code: 'PHOTO_NOT_FOUND' });
    await pool.query('UPDATE photos SET deleted_at = now() WHERE id = $1', [photoId]);
    await expect(consent.setForClient(client, photoId, true)).rejects.toMatchObject({ code: 'PHOTO_NOT_FOUND' });
    await pool.query('UPDATE photos SET deleted_at = NULL WHERE id = $1', [photoId]);
    await access.reset(owner.actor, galleryId, 'view'); // replaced: the old session is no longer current
    await expect(consent.setForClient(client, photoId, true)).rejects.toMatchObject({ statusCode: 403 });
    await access.revoke(owner.actor, galleryId);
    await expect(consent.setForClient(client, photoId, true)).rejects.toMatchObject({ statusCode: 403 });
    expect(await events(galleryId)).toEqual([]);
  });

  it('keeps consent when the link is replaced, and lets the owner withdraw it but never approve', async () => {
    const { owner, galleryId, photoId, client } = await setup();
    await consent.setForClient(client, photoId, true);
    await access.reset(owner.actor, galleryId, 'view');
    expect((await consent.listForStudio(owner.actor, galleryId)).map(r => r.photoId)).toEqual([photoId]);
    await expect(consent.withdrawForStudio(owner.actor, galleryId, photoId)).resolves.toEqual({ photoId, approved: false });
    await expect(consent.withdrawForStudio(owner.actor, galleryId, photoId)).rejects.toMatchObject({ code: 'PORTFOLIO_CONSENT_NOT_FOUND' });
    expect(await consent.listForStudio(owner.actor, galleryId)).toEqual([]);
    expect(await events(galleryId)).toEqual([
      { action: 'approved', decided_by: 'client' }, { action: 'withdrawn', decided_by: 'studio' },
    ]);
  });

  it('is visible to the gallery owner of this studio only', async () => {
    const { studioId, owner, galleryId, photoId, client } = await setup();
    await consent.setForClient(client, photoId, true);
    const editor = await person(studioId, 'photographer');
    await members.grant(owner.actor, galleryId, { userId: editor.userId, role: 'collaborator' });
    await expect(consent.listForStudio(editor.actor, galleryId)).rejects.toMatchObject({ statusCode: 403 });
    await expect(consent.withdrawForStudio(editor.actor, galleryId, photoId)).rejects.toMatchObject({ statusCode: 403 });
    const outsider = await setup();
    await expect(consent.listForStudio(outsider.owner.actor, galleryId)).rejects.toMatchObject({ statusCode: 404 });
    await expect(consent.withdrawForStudio(outsider.owner.actor, galleryId, photoId)).rejects.toMatchObject({ statusCode: 404 });
    expect((await consent.listForStudio(owner.actor, galleryId)).length).toBe(1);
  });
});
