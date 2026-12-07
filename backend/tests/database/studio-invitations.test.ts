import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import type { AccountEmailDelivery, AccountEmailMessage } from '../../src/services/account-service.js';
import { StudioInvitationService } from '../../src/services/studio-invitation-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Studio invitation tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const password = 'synthetic-password-1';
let sent: AccountEmailMessage[] = [];
let failDelivery = false;
const mail: AccountEmailDelivery = {
  assertConfigured() {},
  async send(message) { if (failDelivery) throw new Error('delivery down'); sent.push(message); },
};
const invitations = new StudioInvitationService(pool, mail);
const studios: string[] = [];
const emails: string[] = [];

async function member(studioId: string, role: 'owner' | 'admin' | 'photographer' | 'assistant') {
  const userId = randomUUID();
  const email = `invite-${userId}@example.test`;
  emails.push(email);
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,'Invite test member','integration-test')", [userId, email]);
  const membershipId = randomUUID();
  await pool.query('INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,$4)', [membershipId, studioId, userId, role]);
  return { userId, email, actor: buildPhotographerContext({ userId, studioId, membershipId, email, role }) };
}
async function studio(name = 'Invitation test studio') {
  const studioId = randomUUID();
  studios.push(studioId);
  await pool.query('INSERT INTO studios (id, name) VALUES ($1,$2)', [studioId, name]);
  return studioId;
}
const freshEmail = () => { const email = `guest-${randomUUID()}@example.test`; emails.push(email); return email; };
const lastToken = () => {
  const message = sent.at(-1);
  if (!message || message.purpose !== 'studio_invitation') throw new Error('No invitation email was sent.');
  return message.token;
};
const events = async (studioId: string) =>
  (await pool.query<{ event_type: string; role: string }>('SELECT event_type, role FROM studio_access_events WHERE studio_id=$1 ORDER BY created_at, id', [studioId])).rows;

afterEach(async () => {
  sent = []; failDelivery = false;
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id = $1', [id]);
  for (const email of emails.splice(0)) await pool.query('DELETE FROM users WHERE lower(email) = $1', [email.toLowerCase()]);
});
afterAll(async () => { await pool.end(); });

describe('studio invitations', () => {
  it('lets a new person join as an assistant without gaining any gallery access', async () => {
    const studioId = await studio();
    const owner = await member(studioId, 'owner');
    const clientId = (await pool.query('INSERT INTO clients (id, studio_id, name) VALUES ($1,$2,$3) RETURNING id', [randomUUID(), studioId, 'Client'])).rows[0].id;
    const galleryId = randomUUID();
    await pool.query("INSERT INTO galleries (id, studio_id, client_id, name) VALUES ($1,$2,$3,'Private gallery')", [galleryId, studioId, clientId]);
    await pool.query("INSERT INTO gallery_members (id, gallery_id, user_id, role) VALUES ($1,$2,$3,'owner')", [randomUUID(), galleryId, owner.userId]);
    const email = freshEmail();

    const created = await invitations.create(owner.actor, { email: email.toUpperCase(), role: 'assistant' });
    expect(created).toMatchObject({ email, role: 'assistant' });
    expect(JSON.stringify(created)).not.toContain(lastToken());
    const token = lastToken();
    expect(await invitations.inspect(token)).toMatchObject({ email, role: 'assistant', studioName: 'Invitation test studio', state: 'new_account' });
    await expect(invitations.accept({ token })).rejects.toThrow(/choose a password/);

    expect(await invitations.accept({ token, displayName: 'New assistant', password })).toMatchObject({ accepted: true, role: 'assistant' });
    const user = (await pool.query('SELECT id, password_hash, email_verified_at FROM users WHERE lower(email)=$1', [email])).rows[0];
    expect(user.password_hash).toMatch(/^scrypt\$/);
    expect(user.email_verified_at).not.toBeNull();
    expect((await pool.query('SELECT role FROM studio_members WHERE studio_id=$1 AND user_id=$2', [studioId, user.id])).rows).toEqual([{ role: 'assistant' }]);
    expect((await pool.query('SELECT 1 FROM gallery_members WHERE user_id=$1', [user.id])).rowCount).toBe(0);
    expect((await pool.query('SELECT 1 FROM gallery_access WHERE gallery_id=$1', [galleryId])).rowCount).toBe(0);
    expect(await events(studioId)).toEqual([{ event_type: 'invitation_created', role: 'assistant' }, { event_type: 'invitation_accepted', role: 'assistant' }]);
    expect(JSON.stringify((await pool.query('SELECT * FROM studio_access_events WHERE studio_id=$1', [studioId])).rows)).not.toContain(token);
  });

  it('is single use and cannot be replayed', async () => {
    const studioId = await studio();
    const owner = await member(studioId, 'owner');
    await invitations.create(owner.actor, { email: freshEmail(), role: 'photographer' });
    const token = lastToken();
    const results = await Promise.allSettled([1, 2].map(() => invitations.accept({ token, displayName: 'Racer', password })));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    await expect(invitations.inspect(token)).rejects.toThrow(/expired, been withdrawn or already been used/);
    expect((await pool.query("SELECT 1 FROM studio_members WHERE studio_id=$1 AND role='photographer'", [studioId])).rowCount).toBe(1);
  });

  it('enforces expiry and revocation on the server', async () => {
    const studioId = await studio();
    const owner = await member(studioId, 'owner');
    const email = freshEmail();
    await invitations.create(owner.actor, { email, role: 'assistant' });
    const expiredToken = lastToken();
    await pool.query("UPDATE studio_invitations SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE studio_id=$1", [studioId]);
    await expect(invitations.accept({ token: expiredToken, displayName: 'Late', password })).rejects.toThrow(/expired/);
    expect((await invitations.list(owner.actor))[0]).toMatchObject({ email, status: 'expired' });

    // A new invitation replaces the lapsed one and records the lapse.
    const second = await invitations.create(owner.actor, { email, role: 'assistant' });
    expect(await events(studioId).then(rows => rows.map(r => r.event_type))).toEqual(['invitation_created', 'invitation_expired', 'invitation_created']);
    const secondToken = lastToken();
    await invitations.revoke(owner.actor, second.id);
    await expect(invitations.accept({ token: secondToken, displayName: 'Revoked', password })).rejects.toThrow(/withdrawn/);
    await expect(invitations.revoke(owner.actor, second.id)).rejects.toMatchObject({ code: 'INVITATION_NOT_PENDING' });
    expect((await pool.query('SELECT 1 FROM studio_members WHERE studio_id=$1', [studioId])).rowCount).toBe(1);
  });

  it('limits who can invite and which roles they can grant', async () => {
    const studioId = await studio();
    const owner = await member(studioId, 'owner');
    const admin = await member(studioId, 'admin');
    const photographer = await member(studioId, 'photographer');
    const assistant = await member(studioId, 'assistant');
    for (const person of [photographer, assistant]) {
      await expect(invitations.create(person.actor, { email: freshEmail(), role: 'assistant' })).rejects.toMatchObject({ statusCode: 403 });
      await expect(invitations.list(person.actor)).rejects.toMatchObject({ statusCode: 403 });
    }
    await expect(invitations.create(admin.actor, { email: freshEmail(), role: 'admin' })).rejects.toMatchObject({ statusCode: 403 });
    await expect(invitations.create(owner.actor, { email: freshEmail(), role: 'owner' })).rejects.toMatchObject({ code: 'INVALID_INVITATION' });
    const adminInvite = await invitations.create(owner.actor, { email: freshEmail(), role: 'admin' });
    await expect(invitations.revoke(admin.actor, adminInvite.id)).rejects.toMatchObject({ statusCode: 403 });
    await invitations.create(admin.actor, { email: freshEmail(), role: 'assistant' });
    expect(await invitations.list(admin.actor)).toHaveLength(2);
  });

  it('rejects duplicates and existing members, and withdraws the invitation when email fails', async () => {
    const studioId = await studio();
    const owner = await member(studioId, 'owner');
    const email = freshEmail();
    await invitations.create(owner.actor, { email, role: 'assistant' });
    await expect(invitations.create(owner.actor, { email, role: 'photographer' })).rejects.toMatchObject({ code: 'INVITATION_PENDING' });
    await expect(invitations.create(owner.actor, { email: owner.email, role: 'assistant' })).rejects.toMatchObject({ code: 'ALREADY_MEMBER' });

    failDelivery = true;
    const other = freshEmail();
    await expect(invitations.create(owner.actor, { email: other, role: 'assistant' })).rejects.toThrow('delivery down');
    failDelivery = false;
    expect((await invitations.list(owner.actor)).find(i => i.email === other)).toMatchObject({ status: 'revoked' });
    await expect(invitations.create(owner.actor, { email: other, role: 'assistant' })).resolves.toMatchObject({ email: other });
  });

  it('keeps studios separate and adds an existing account without touching its other studio', async () => {
    const studioA = await studio('Studio A');
    const studioB = await studio('Studio B');
    const ownerA = await member(studioA, 'owner');
    const ownerB = await member(studioB, 'owner');
    const invited = await invitations.create(ownerA.actor, { email: ownerB.email, role: 'photographer' });
    await expect(invitations.revoke(ownerB.actor, invited.id)).rejects.toMatchObject({ statusCode: 404 });
    expect(await invitations.list(ownerB.actor)).toEqual([]);

    const token = lastToken();
    expect(await invitations.inspect(token)).toMatchObject({ state: 'existing_account' });
    const before = (await pool.query('SELECT password_hash FROM users WHERE id=$1', [ownerB.userId])).rows[0].password_hash;
    await invitations.accept({ token });
    expect((await pool.query('SELECT password_hash FROM users WHERE id=$1', [ownerB.userId])).rows[0].password_hash).toBe(before);
    const roles = (await pool.query('SELECT studio_id, role FROM studio_members WHERE user_id=$1 ORDER BY role', [ownerB.userId])).rows;
    expect(roles).toEqual(expect.arrayContaining([{ studio_id: studioA, role: 'photographer' }, { studio_id: studioB, role: 'owner' }]));
    expect(roles).toHaveLength(2);
  });
});
