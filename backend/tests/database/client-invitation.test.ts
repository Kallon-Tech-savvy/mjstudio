import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import type { AccountEmailDelivery, AccountEmailMessage } from '../../src/services/account-service.js';
import { ClientSessionService, GalleryAccessService } from '../../src/services/client-access-service.js';
import { GalleryService } from '../../src/services/gallery-service.js';
import { GalleryMemberService } from '../../src/services/gallery-member-service.js';
import { ResendAccountEmail } from '../../src/infrastructure/account-email.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Client invitation tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
let sent: AccountEmailMessage[] = [];
let failDelivery = false;
const mail: AccountEmailDelivery = {
  assertConfigured() {},
  async send(message) { if (failDelivery) throw new Error('provider down'); sent.push(message); },
};
const delivery = { deliver: async () => undefined, resend: async () => undefined };
const access = new GalleryAccessService(pool, delivery, undefined, mail);
const unconfigured = new GalleryAccessService(pool, delivery);
const sessions = new ClientSessionService(pool, { assertAllowed: async () => undefined });
const galleries = new GalleryService(pool);
const members = new GalleryMemberService(pool);
const studios: string[] = [];
const users: string[] = [];

async function person(studioId: string, role: 'owner' | 'photographer') {
  const userId = randomUUID();
  users.push(userId);
  const email = `invite-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,'Invite test','integration-test')", [userId, email]);
  const membershipId = randomUUID();
  await pool.query('INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,$4)', [membershipId, studioId, userId, role]);
  return { userId, actor: buildPhotographerContext({ userId, studioId, membershipId, email, role }) };
}
async function setup(clientEmail: string | null = 'Client.Person@Example.test') {
  const studioId = randomUUID();
  studios.push(studioId);
  await pool.query("INSERT INTO studios (id, name) VALUES ($1,'Invitation studio')", [studioId]);
  const owner = await person(studioId, 'owner');
  const clientId = (await pool.query('INSERT INTO clients (id, studio_id, name, email) VALUES ($1,$2,$3,$4) RETURNING id', [randomUUID(), studioId, 'Client', clientEmail])).rows[0].id as string;
  const gallery = await galleries.create(owner.actor, { clientId, name: 'Portraits' });
  const galleryId = (gallery as { id: string }).id;
  const photoId = randomUUID();
  await pool.query("INSERT INTO photos (id, gallery_id, filename, position, status) VALUES ($1,$2,'a.jpg',0,'active')", [photoId, galleryId]);
  for (const type of ['original', 'preview', 'thumbnail'])
    await pool.query(`INSERT INTO photo_assets (id, photo_id, type, state, storage_key, mime_type, upload_status, processing_status)
      VALUES ($1,$2,$3,'current',$4,'image/jpeg','uploaded',$5)`, [randomUUID(), photoId, type, `invite/${photoId}/${type}`, type === 'original' ? 'not_required' : 'ready']);
  const first = await access.create(owner.actor, galleryId, { permission: 'view_download' });
  await galleries.publish(owner.actor, galleryId);
  return { studioId, owner, galleryId, first };
}
const lastToken = () => {
  const message = sent.at(-1);
  if (!message || message.purpose !== 'gallery_invitation') throw new Error('No gallery invitation was sent.');
  return message.token;
};

afterEach(async () => {
  sent = []; failDelivery = false;
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id=$1', [id]);
  for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]);
});
afterAll(async () => { await pool.end(); });

describe('client gallery invitation email', () => {
  it('emails the link only, returns the PIN to the photographer and replaces the old credentials', async () => {
    const { owner, galleryId, first } = await setup();
    await sessions.create(first.secretToken, first.pin, randomUUID()); // old link works before
    const result = await access.resend(owner.actor, galleryId);
    expect(result).toMatchObject({ sent: true, permission: 'view_download', sentTo: 'c***@example.test' });
    expect(result.pin).toMatch(/^\d{6}$/);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ email: 'client.person@example.test', purpose: 'gallery_invitation', galleryId, studioName: 'Invitation studio' });
    expect(JSON.stringify(sent)).not.toContain(result.pin);

    await expect(sessions.create(first.secretToken, first.pin, randomUUID())).rejects.toMatchObject({ code: 'INVALID_GALLERY_ACCESS' });
    await expect(sessions.create(lastToken(), '000000' === result.pin ? '111111' : '000000', randomUUID())).rejects.toMatchObject({ code: 'INVALID_GALLERY_ACCESS' });
    await expect(sessions.create(lastToken(), result.pin, randomUUID())).resolves.toMatchObject({ galleryId });
    const audit = await pool.query("SELECT actor_user_id, subject_email FROM studio_access_events WHERE gallery_id=$1 AND event_type='client_invitation_sent'", [galleryId]);
    expect(audit.rows).toEqual([{ actor_user_id: owner.userId, subject_email: 'client.person@example.test' }]);
  });

  it('keeps the previous link working and records nothing when the email cannot be sent', async () => {
    const { owner, galleryId, first } = await setup();
    failDelivery = true;
    await expect(access.resend(owner.actor, galleryId)).rejects.toThrow('provider down');
    await expect(sessions.create(first.secretToken, first.pin, randomUUID())).resolves.toMatchObject({ galleryId });
    // Only the original issue is on record: no send and no replacement were committed.
    expect((await pool.query("SELECT event_type FROM studio_access_events WHERE gallery_id=$1", [galleryId])).rows).toEqual([{ event_type: 'client_access_issued' }]);
    expect((await pool.query('SELECT 1 FROM gallery_access WHERE gallery_id=$1', [galleryId])).rowCount).toBe(1);
  });

  it('needs a client email, configured mail and the gallery owner', async () => {
    const noEmail = await setup(null);
    await expect(access.resend(noEmail.owner.actor, noEmail.galleryId)).rejects.toMatchObject({ code: 'CLIENT_EMAIL_REQUIRED' });
    expect(sent).toHaveLength(0);

    const { owner, studioId, galleryId } = await setup();
    await expect(unconfigured.resend(owner.actor, galleryId)).rejects.toMatchObject({ statusCode: 503 });
    const editor = await person(studioId, 'photographer');
    await members.grant(owner.actor, galleryId, { userId: editor.userId, role: 'collaborator' });
    await expect(access.resend(editor.actor, galleryId)).rejects.toMatchObject({ statusCode: 403 });
    const stranger = await person(studioId, 'photographer');
    await expect(access.resend(stranger.actor, galleryId)).rejects.toMatchObject({ code: 'GALLERY_NOT_FOUND' });
    expect(sent).toHaveLength(0);
  });

  it('keeps the existing expiry and permission, and issues a first link when none is active', async () => {
    const { owner, galleryId } = await setup();
    await pool.query('DELETE FROM gallery_access WHERE gallery_id=$1', [galleryId]);
    const created = await access.create(owner.actor, galleryId, { permission: 'view', expiresAt: new Date(Date.now() + 7 * 864e5) });
    const result = await access.resend(owner.actor, galleryId);
    expect(result.permission).toBe('view');
    expect(new Date(result.expiresAt as Date).getTime()).toBe(new Date(created.expiresAt as Date).getTime());
    await pool.query('UPDATE gallery_access SET revoked_at = NOW() WHERE gallery_id=$1', [galleryId]);
    await expect(access.resend(owner.actor, galleryId)).resolves.toMatchObject({ sent: true });
  });
});

describe('gallery invitation message', () => {
  it('links to the client page with the secret in the fragment and withholds the PIN', async () => {
    const send = async (_url: string, init?: RequestInit) => { captured = JSON.parse(String(init?.body)); return new Response('{"id":"x"}', { status: 200 }); };
    let captured: { subject: string; text: string } = { subject: '', text: '' };
    const email = new ResendAccountEmail('key', 'Studio <a@example.test>', 'https://studio.example.test', send as never);
    await email.send({ email: 'c@example.test', purpose: 'gallery_invitation', token: 's'.repeat(43), galleryId: 'g1', studioName: 'Studio\r\nBcc: x', galleryName: 'Wedding' });
    expect(captured.subject).not.toMatch(/[\r\n]/);
    expect(captured.text).toContain('https://studio.example.test/client/access?galleryId=g1#secret=');
    expect(captured.text).not.toContain('?secret=');
    expect(captured.text).toContain('PIN');
    expect(captured.text).toContain('not in this email');
  });
});
