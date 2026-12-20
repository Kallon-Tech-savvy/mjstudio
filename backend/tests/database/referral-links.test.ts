import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildPhotographerContext } from '../../src/auth/context.js';
import { DAILY_INQUIRY_CAP, DAILY_LINK_INQUIRY_CAP, ReferralService } from '../../src/services/referral-service.js';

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

  it('analytics counts channels, repeat clients and delivered work without personal data, and only for visible galleries', async () => {
    const { studioId, owner } = await setup();
    const other = await setup();
    const client = async (sid: string, source: string | null) => {
      const id = randomUUID();
      await pool.query('INSERT INTO clients (id, studio_id, name, inquiry_source) VALUES ($1,$2,$3,$4)', [id, sid, 'Private Name', source]);
      return id;
    };
    const gallery = async (sid: string, clientId: string, member: string | null, delivered: boolean) => {
      const id = randomUUID();
      await pool.query("INSERT INTO galleries (id, studio_id, client_id, name) VALUES ($1,$2,$3,'G')", [id, sid, clientId]);
      if (member) await pool.query("INSERT INTO gallery_members (id, gallery_id, user_id, role) VALUES ($1,$2,$3,'owner')", [randomUUID(), id, member]);
      if (delivered) await pool.query("INSERT INTO gallery_deliveries (id, gallery_id, client_id, status, ready_at, released_at) VALUES ($1,$2,$3,'ready',NOW(),NOW())", [randomUUID(), id, clientId]);
    };
    const insta = await client(studioId, 'instagram');
    await gallery(studioId, insta, owner.userId, true);
    await gallery(studioId, insta, owner.userId, false);
    const walkIn = await client(studioId, 'walk_in');
    await gallery(studioId, walkIn, owner.userId, false);
    const unknown = await client(studioId, null);
    await gallery(studioId, unknown, null, true); // owner is not a member of this gallery: not counted
    await gallery(other.studioId, await client(other.studioId, 'instagram'), other.owner.userId, true); // other studio
    const link = (await referrals.createLink(owner, { name: 'Bio', source: 'instagram' })) as { code: string };
    await referrals.submit(link.code, { name: 'Ama', phone: '+23276123456' });
    await referrals.submit(link.code, { name: 'Kofi', phone: '+23276123457' });

    const result = await referrals.analytics(owner);
    expect(result.sources.find((r) => r.source === 'instagram')).toEqual({ source: 'instagram', inquiries: 2, clients: 3, repeatClients: 1, deliveredClients: 1 });
    expect(result.sources.find((r) => r.source === 'walk_in')).toMatchObject({ clients: 1, repeatClients: 0, deliveredClients: 0 });
    expect(result.sources.find((r) => r.source === 'unrecorded')).toMatchObject({ clients: 1, deliveredClients: 0 });
    expect(result.totals).toEqual({ inquiries: 2, clients: 5, repeatClients: 1, deliveredClients: 1 });
    expect(JSON.stringify(result)).not.toMatch(/Private Name|Ama|Kofi|\+2327/);
  });

  it('analytics is for owners and admins only', async () => {
    const { studioId } = await setup();
    const photographer = await person(studioId, 'photographer');
    await expect(referrals.analytics(photographer)).rejects.toMatchObject({ statusCode: 403 });
    const admin = await person(studioId, 'admin');
    await expect(referrals.analytics(admin)).resolves.toMatchObject({ totals: { clients: 0 } });
  });

  it('analytics can be limited to recent clients and inquiries', async () => {
    const { studioId, owner } = await setup();
    const fresh = randomUUID();
    const old = randomUUID();
    await pool.query("INSERT INTO clients (id, studio_id, name, inquiry_source) VALUES ($1,$2,'A','instagram')", [fresh, studioId]);
    await pool.query("INSERT INTO clients (id, studio_id, name, inquiry_source, created_at) VALUES ($1,$2,'B','instagram', NOW() - INTERVAL '200 days')", [old, studioId]);
    expect((await referrals.analytics(owner)).totals.clients).toBe(2);
    expect((await referrals.analytics(owner, 90)).totals.clients).toBe(1);
    expect((await referrals.analytics(owner, 365)).totals.clients).toBe(2);
  });

  it('the same email or phone is the same person: no second client, existing details untouched, double submits ignored', async () => {
    const { studioId, owner } = await setup();
    const { code } = (await referrals.createLink(owner, { name: 'Bio', source: 'instagram' })) as { code: string };
    const existing = randomUUID();
    await pool.query("INSERT INTO clients (id, studio_id, name, email, phone, contact_consent_status, preferred_contact_channel) VALUES ($1,$2,'Ama Koroma','ama@example.test','+23276123456','opted_out','email')", [existing, studioId]);
    await referrals.submit(code, { name: 'Different Name', email: 'AMA@example.test', message: 'Second shoot' });
    await referrals.submit(code, { name: 'Other', phone: '+23276123456', message: 'By phone' });
    await referrals.submit(code, { name: 'Other', phone: '+23276123456', message: 'By phone' }); // double submit
    const clients = (await pool.query('SELECT name, contact_consent_status, inquiry_source FROM clients WHERE studio_id = $1', [studioId])).rows;
    expect(clients).toEqual([{ name: 'Ama Koroma', contact_consent_status: 'opted_out', inquiry_source: null }]);
    expect((await pool.query('SELECT message FROM inquiries WHERE client_id = $1 ORDER BY message', [existing])).rows.map((r) => r.message)).toEqual(['By phone', 'Second shoot']);
  });

  it('a studio takes a bounded number of inquiries a day, and says so generically', async () => {
    const { studioId, owner } = await setup();
    const { id, code } = (await referrals.createLink(owner, { name: 'Bio', source: 'website' })) as { id: string; code: string };
    const client = randomUUID();
    await pool.query("INSERT INTO clients (id, studio_id, name, email) VALUES ($1,$2,'Bulk','bulk@example.test')", [client, studioId]);
    await pool.query('INSERT INTO inquiries (id, studio_id, referral_link_id, client_id) SELECT gen_random_uuid(), $1, $2, $3 FROM generate_series(1, $4)', [studioId, id, client, DAILY_INQUIRY_CAP]);
    await expect(referrals.submit(code, { name: 'Late', email: 'late@example.test' })).rejects.toMatchObject({ statusCode: 429 });
    expect((await pool.query("SELECT 1 FROM clients WHERE email = 'late@example.test'")).rows).toHaveLength(0);
  });

  it('a flood through one link pauses only that link, and the studio can see which', async () => {
    const { studioId, owner } = await setup();
    const flooded = (await referrals.createLink(owner, { name: 'Leaked', source: 'other' })) as { id: string; code: string };
    const healthy = (await referrals.createLink(owner, { name: 'Bio', source: 'website' })) as { id: string; code: string };
    const client = randomUUID();
    await pool.query("INSERT INTO clients (id, studio_id, name, email) VALUES ($1,$2,'Bulk','bulk2@example.test')", [client, studioId]);
    await pool.query('INSERT INTO inquiries (id, studio_id, referral_link_id, client_id) SELECT gen_random_uuid(), $1, $2, $3 FROM generate_series(1, $4)', [studioId, flooded.id, client, DAILY_LINK_INQUIRY_CAP]);

    await expect(referrals.submit(flooded.code, { name: 'Late', email: 'late2@example.test' })).rejects.toMatchObject({ statusCode: 429 });
    await expect(referrals.submit(healthy.code, { name: 'Real', email: 'real2@example.test' })).resolves.toEqual({ received: true });

    const links = (await referrals.listLinks(owner)) as Array<{ id: string; paused: boolean }>;
    expect(links.find((l) => l.id === flooded.id)?.paused).toBe(true);
    expect(links.find((l) => l.id === healthy.id)?.paused).toBe(false);
  });

  it('emails the owner once an hour, says when a link is paused, and never breaks the public form', async () => {
    const sent: Array<Record<string, unknown>> = [];
    let failing = false;
    const mailed = new ReferralService(pool, {
      assertConfigured() {},
      async send(message) { if (failing) throw new Error('mail down'); sent.push(message as Record<string, unknown>); },
    });
    const { studioId, owner } = await setup();
    const admin = randomUUID();
    await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,'Admin','integration-test')", [admin, `admin-${admin}@example.test`]);
    await pool.query("INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,'admin')", [randomUUID(), studioId, admin]);
    const link = (await mailed.createLink(owner, { name: 'Bio', source: 'instagram' })) as { id: string; code: string };

    await mailed.submit(link.code, { name: 'Secret Person', email: 'secret.person@example.test', message: 'private words' });
    await mailed.submit(link.code, { name: 'Second', email: 'second@example.test' });
    expect(sent).toHaveLength(1); // one an hour
    expect(sent[0]).toMatchObject({ purpose: 'inquiry_alert', kind: 'new', linkName: 'Bio' });
    expect(JSON.stringify(sent)).not.toMatch(/Secret Person|secret\.person|private words/);
    expect(sent.every((m) => m.email === owner.email)).toBe(true);

    // A mail outage never changes what the visitor sees.
    failing = true;
    await expect(mailed.submit(link.code, { name: 'Third', email: 'third@example.test' })).resolves.toEqual({ received: true });

    // Reaching the link's limit sends one "paused" alert.
    failing = false;
    const client = randomUUID();
    await pool.query("INSERT INTO clients (id, studio_id, name, email) VALUES ($1,$2,'Bulk','bulk3@example.test')", [client, studioId]);
    await pool.query('INSERT INTO inquiries (id, studio_id, referral_link_id, client_id) SELECT gen_random_uuid(), $1, $2, $3 FROM generate_series(1, $4)', [studioId, link.id, client, DAILY_LINK_INQUIRY_CAP - 4]);
    await mailed.submit(link.code, { name: 'Last', email: 'last@example.test' });
    expect(sent.filter((m) => m.kind === 'paused')).toHaveLength(1);
  });

  it('removing a junk inquiry also removes its client, but never a client with galleries, and only in your own studio', async () => {
    const { studioId, owner } = await setup();
    const other = await setup();
    const { code } = (await referrals.createLink(owner, { name: 'Bio', source: 'other' })) as { code: string };
    await referrals.submit(code, { name: 'Junk', email: 'junk@example.test', message: 'buy now' });
    await referrals.submit(code, { name: 'Real', email: 'real@example.test', message: 'Wedding' });
    const list = (await referrals.listInquiries(owner)) as Array<{ id: string; clientId: string; clientName: string }>;
    const junk = list.find((i) => i.clientName === 'Junk')!;
    const real = list.find((i) => i.clientName === 'Real')!;
    const galleryId = randomUUID();
    await pool.query("INSERT INTO galleries (id, studio_id, client_id, name) VALUES ($1,$2,$3,'Wedding')", [galleryId, studioId, real.clientId]);

    await expect(referrals.removeInquiry(other.owner, junk.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(referrals.removeInquiry(owner, junk.id)).resolves.toEqual({ removed: true, clientRemoved: true });
    await expect(referrals.removeInquiry(owner, real.id)).resolves.toEqual({ removed: true, clientRemoved: false });
    expect((await pool.query('SELECT 1 FROM clients WHERE id = $1', [junk.clientId])).rows).toHaveLength(0);
    expect((await pool.query('SELECT 1 FROM clients WHERE id = $1', [real.clientId])).rows).toHaveLength(1);
    expect((await pool.query('SELECT 1 FROM galleries WHERE id = $1', [galleryId])).rows).toHaveLength(1);
    const photographer = await person(studioId, 'photographer');
    await expect(referrals.removeInquiry(photographer, randomUUID())).rejects.toMatchObject({ statusCode: 403 });
  });
});
