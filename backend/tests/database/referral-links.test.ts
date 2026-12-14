import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { ReferralService } from '../../src/services/referral-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Referral link tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const referrals = new ReferralService(pool);
const studios: string[] = [];
const users: string[] = [];

async function person(studioId: string, role: 'owner' | 'admin' | 'photographer') {
  const userId = randomUUID();
  users.push(userId);
  const email = `referral-${userId}@example.test`;
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,'Person','integration-test')", [userId, email]);
  const membershipId = randomUUID();
  await pool.query('INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,$4)', [membershipId, studioId, userId, role]);
  return buildPhotographerContext({ userId, studioId, membershipId, email, role });
}
async function setup() {
  const studioId = randomUUID();
  studios.push(studioId);
  await pool.query("INSERT INTO studios (id, name) VALUES ($1,'Referral studio')", [studioId]);
  return { studioId, owner: await person(studioId, 'owner') };
}

afterEach(async () => {
  for (const id of studios.splice(0)) await pool.query('DELETE FROM studios WHERE id=$1', [id]);
  for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]);
});
afterAll(async () => { await pool.end(); });

describe('referral links', () => {
  it('an inquiry through a link creates a client tagged with the source, consent unknown, and lists for the studio', async () => {
    const { owner } = await setup();
    const link = (await referrals.createLink(owner, { name: 'Instagram bio', source: 'instagram' })) as { code: string };
    expect(link.code).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(await referrals.inspect(link.code)).toEqual({ studioName: 'Referral studio' });
    await referrals.submit(link.code, { name: 'Ama Koroma', phone: '+23276123456', message: 'Wedding in March' });
    const [inquiry] = (await referrals.listInquiries(owner)) as Array<Record<string, string>>;
    expect(inquiry).toMatchObject({ clientName: 'Ama Koroma', clientPhone: '+23276123456', linkName: 'Instagram bio', source: 'instagram', message: 'Wedding in March' });
    const client = (await pool.query("SELECT inquiry_source, contact_consent_status, preferred_contact_channel FROM clients WHERE id = $1", [inquiry.clientId])).rows[0];
    expect(client).toEqual({ inquiry_source: 'instagram', contact_consent_status: 'unknown', preferred_contact_channel: 'none' });
    expect(((await referrals.listLinks(owner)) as Array<{ inquiryCount: number }>)[0].inquiryCount).toBe(1);
  });

  it('rejects bad submissions without creating anything', async () => {
    const { owner } = await setup();
    const { code } = (await referrals.createLink(owner, { name: 'Link', source: 'website' })) as { code: string };
    await expect(referrals.submit(code, { name: ' ' , email: 'a@example.test' })).rejects.toMatchObject({ code: 'INVALID_INQUIRY' });
    await expect(referrals.submit(code, { name: 'Ama' })).rejects.toMatchObject({ code: 'INVALID_INQUIRY' });
    await expect(referrals.submit(code, { name: 'Ama', phone: '0771234' })).rejects.toMatchObject({ code: 'INVALID_PHONE_NUMBER' });
    await expect(referrals.submit(code, { name: 'Ama', email: 'a@example.test', message: 'x'.repeat(2001) })).rejects.toMatchObject({ code: 'INVALID_INQUIRY' });
    expect((await pool.query('SELECT COUNT(*)::int AS n FROM clients WHERE studio_id = (SELECT studio_id FROM referral_links WHERE code = $1)', [code])).rows[0].n).toBe(0);
  });

  it('a revoked or unknown link looks the same and accepts nothing', async () => {
    const { owner } = await setup();
    const link = (await referrals.createLink(owner, { name: 'Old', source: 'facebook' })) as { id: string; code: string };
    await referrals.revokeLink(owner, link.id);
    await expect(referrals.inspect(link.code)).rejects.toMatchObject({ statusCode: 404 });
    await expect(referrals.submit(link.code, { name: 'Ama', email: 'a@example.test' })).rejects.toMatchObject({ statusCode: 404 });
    await expect(referrals.inspect('doesnotexist1')).rejects.toMatchObject({ statusCode: 404 });
    // Revoking twice is harmless, and past inquiries stay.
    await expect(referrals.revokeLink(owner, link.id)).resolves.toEqual({ revoked: true });
  });

  it('is limited to owners and admins of this studio and never shows another studio\'s inquiries', async () => {
    const { studioId, owner } = await setup();
    const photographer = await person(studioId, 'photographer');
    const admin = await person(studioId, 'admin');
    await expect(referrals.createLink(photographer, { name: 'X', source: 'other' })).rejects.toMatchObject({ statusCode: 403 });
    await expect(referrals.listLinks(photographer)).rejects.toMatchObject({ statusCode: 403 });
    await expect(referrals.listInquiries(photographer)).rejects.toMatchObject({ statusCode: 403 });
    const link = (await referrals.createLink(admin, { name: 'Admin link', source: 'walk_in' })) as { id: string; code: string };
    await referrals.submit(link.code, { name: 'Kofi', email: 'k@example.test' });
    const other = await setup();
    expect(await referrals.listLinks(other.owner)).toEqual([]);
    expect(await referrals.listInquiries(other.owner)).toEqual([]);
    await expect(referrals.revokeLink(other.owner, link.id)).rejects.toMatchObject({ statusCode: 404 });
    expect((await referrals.listInquiries(owner)).length).toBe(1);
    await expect(referrals.createLink(owner, { name: '', source: 'other' })).rejects.toMatchObject({ code: 'INVALID_REFERRAL_LINK' });
  });
});
