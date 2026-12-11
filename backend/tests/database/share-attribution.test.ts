import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { GalleryAccessService } from '../../src/services/client-access-service.js';
import { GalleryMemberService } from '../../src/services/gallery-member-service.js';
import { GalleryService } from '../../src/services/gallery-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Share attribution tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const access = new GalleryAccessService(pool, { deliver: async () => undefined, resend: async () => undefined });
const galleries = new GalleryService(pool);
const members = new GalleryMemberService(pool);
const studios: string[] = [];
const users: string[] = [];

async function person(studioId: string, role: 'owner' | 'photographer', name: string) {
  const userId = randomUUID();
  users.push(userId);
  const email = `share-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,$3,'integration-test')", [userId, email, name]);
  const membershipId = randomUUID();
  await pool.query('INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,$4)', [membershipId, studioId, userId, role]);
  return { userId, actor: buildPhotographerContext({ userId, studioId, membershipId, email, role }) };
}
async function setup() {
  const studioId = randomUUID();
  studios.push(studioId);
  await pool.query("INSERT INTO studios (id, name) VALUES ($1,'Share studio')", [studioId]);
  const owner = await person(studioId, 'owner', 'Olivia Owner');
  const gallery = await galleries.create(owner.actor, { name: 'Share', newClient: { name: 'Client' } });
  return { studioId, owner, galleryId: (gallery as { id: string }).id };
}
type Row = { eventType: string; actorName: string | null; details: { channel?: string; accessId?: string } };

afterEach(async () => {
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id=$1', [id]);
  for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]);
});
afterAll(async () => { await pool.end(); });

describe('client link share attribution', () => {
  it('records the channel against the current link without storing secrets', async () => {
    const { owner, galleryId } = await setup();
    const issued = await access.create(owner.actor, galleryId, { permission: 'view' });
    await access.recordShare(owner.actor, galleryId, 'whatsapp');
    await access.recordShare(owner.actor, galleryId, 'native_share');
    const rows = (await access.history(owner.actor, galleryId)) as Row[];
    expect(rows.filter(r => r.eventType === 'client_link_shared').map(r => r.details.channel).sort()).toEqual(['native_share', 'whatsapp']);
    const shared = rows.find(r => r.eventType === 'client_link_shared' && r.details.channel === 'whatsapp');
    expect(shared).toMatchObject({ actorName: 'Olivia Owner', details: { channel: 'whatsapp', accessId: issued.id } });
    const text = JSON.stringify(rows);
    expect(text).not.toContain(issued.secretToken);
    expect(text).not.toContain(issued.pin);
  });

  it('refuses when there is no active link, after revocation or expiry', async () => {
    const { owner, galleryId } = await setup();
    await expect(access.recordShare(owner.actor, galleryId, 'copy_link')).rejects.toMatchObject({ code: 'INVALID_GALLERY_ACCESS' });
    await access.create(owner.actor, galleryId, { permission: 'view' });
    await access.revoke(owner.actor, galleryId);
    await expect(access.recordShare(owner.actor, galleryId, 'copy_link')).rejects.toMatchObject({ code: 'INVALID_GALLERY_ACCESS' });
  });

  it('is limited to the gallery owner of this studio', async () => {
    const { studioId, owner, galleryId } = await setup();
    const editor = await person(studioId, 'photographer', 'Eddie Editor');
    await members.grant(owner.actor, galleryId, { userId: editor.userId, role: 'collaborator' });
    await access.create(owner.actor, galleryId, { permission: 'view' });
    await expect(access.recordShare(editor.actor, galleryId, 'qr_code')).rejects.toMatchObject({ statusCode: 403 });

    const other = await setup();
    await expect(access.recordShare(other.owner.actor, galleryId, 'qr_code')).rejects.toMatchObject({ statusCode: 404 });
    const rows = (await access.history(owner.actor, galleryId)) as Row[];
    expect(rows.some(r => r.eventType === 'client_link_shared')).toBe(false);
  });
});
