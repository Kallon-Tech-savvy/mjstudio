import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createApplicationServices, unavailableProviders } from '../../src/services/container.js';
import type { AccountEmailMessage } from '../../src/services/account-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Use an isolated TEST_DATABASE_URL ending in _test.');
const pool = new Pool({ connectionString: url });
afterAll(() => pool.end());

const ORIGIN = 'https://studio.example.test';
const operator = `operator-${randomUUID()}@example.test`;
const password = 'synthetic-long-password';
const sent: AccountEmailMessage[] = [];
let failMail = false;
const mail = { assertConfigured() {}, async send(message: AccountEmailMessage) { if (failMail) throw new Error('synthetic'); sent.push(message); } };
const providers = unavailableProviders(pool);
providers.accountEmail = mail;
providers.rateLimits = { assertAllowed: async () => undefined };
providers.signup = { mode: 'approval', adminEmails: [operator.toUpperCase()] };
const services = createApplicationServices(providers);
const app = createApp(services, { allowedOrigins: [ORIGIN] });
const cookie = (token: string) => `__Host-mj_session=${token}`;
const linkFor = (email: string) => {
  const message = [...sent].reverse().find(item => item.email === email && item.purpose === 'signup');
  return message && 'token' in message ? message.token : undefined;
};
const created: string[] = [operator];
const fresh = () => { const email = `applicant-${randomUUID()}@example.test`; created.push(email); return email; };
async function member(email: string) {
  await services.signups.invite({ email }, 'setup');
  await services.accounts.create({ token: linkFor(email)!, displayName: 'Synthetic', studioName: `Studio ${email}`, password });
  return services.auth.login(email, password);
}

afterAll(async () => {
  await pool.query('DELETE FROM studios WHERE id IN (SELECT studio_id FROM studio_members WHERE user_id IN (SELECT id FROM users WHERE email=ANY($1)))', [created]);
  await pool.query('DELETE FROM users WHERE email=ANY($1)', [created]);
  await pool.query('DELETE FROM signup_applications WHERE lower(email)=ANY($1)', [created]);
  await pool.query('DELETE FROM account_action_tokens WHERE email=ANY($1)', [created]);
});

describe('studio approval', () => {
  it('gives no signup link until the operator approves, and says the same thing either way', async () => {
    const email = fresh();
    const before = sent.length;
    const unknown = await request(app).post('/api/auth/account/request').set('Origin', ORIGIN).send({ email });
    expect(unknown.status).toBe(202);
    expect(sent.length).toBe(before);
    const applied = await request(app).post('/api/auth/signup/apply').set('Origin', ORIGIN)
      .send({ email, displayName: 'Ama', studioName: 'Ama Studio', about: 'Weddings' });
    expect(applied.status).toBe(202);
    expect(applied.body).toEqual(unknown.body);
    // The operator is told a studio applied, with the studio name only.
    const alert = sent.at(-1);
    expect(alert).toMatchObject({ purpose: 'application_alert', studioName: 'Ama Studio' });
    expect(JSON.stringify(alert)).not.toContain(email);
    // Pending: still no link, still the same answer.
    const pending = await request(app).post('/api/auth/account/request').set('Origin', ORIGIN).send({ email });
    expect(pending.body).toEqual(unknown.body);
    expect(linkFor(email)).toBeUndefined();
  });

  it('records failed operator alerts and lets an operator retry them', async () => {
    const email = fresh();
    failMail = true;
    await services.signups.apply({ email, displayName: 'Retry', studioName: 'Retry Studio', about: '' });
    failMail = false;
    const id = (await pool.query<{ id: string }>('SELECT id FROM signup_applications WHERE lower(email)=$1', [email])).rows[0].id;
    const failed = (await services.signups.list('pending')).applications.find(item => item.id === id);
    expect(failed).toMatchObject({ notificationStatus: 'failed', notificationAttempts: 1 });
    expect(failed?.notificationLastAttemptAt).toBeTruthy();
    // A process crash after claiming an alert must not strand it forever.
    await pool.query(`UPDATE signup_application_notifications SET status='sending', last_attempt_at=NOW() - INTERVAL '10 minutes' WHERE application_id=$1`, [id]);

    const retried = await services.signups.retryApplicationAlerts(id);
    expect(retried).toEqual({ sent: 1, failed: 0 });
    const delivered = (await services.signups.list('pending')).applications.find(item => item.id === id);
    expect(delivered).toMatchObject({ notificationStatus: 'sent', notificationAttempts: 2 });
    const attempts = await pool.query('SELECT status, attempt_count, failure_code, sent_at FROM signup_application_notifications WHERE application_id=$1', [id]);
    expect(attempts.rows).toHaveLength(1);
    expect(attempts.rows[0]).toMatchObject({ status: 'sent', attempt_count: 2, failure_code: null });
    expect(attempts.rows[0].sent_at).not.toBeNull();
  });

  it('only a platform operator can decide; studio owners and strangers cannot', async () => {
    const owner = await member(fresh());
    const target = fresh();
    await services.signups.apply({ email: target, displayName: 'T', studioName: 'Target', about: '' });
    const id = (await pool.query<{ id: string }>('SELECT id FROM signup_applications WHERE lower(email)=$1', [target])).rows[0].id;
    for (const [method, path] of [['get', '/api/admin/signup-applications'], ['post', `/api/admin/signup-applications/${id}/approve`], ['post', '/api/admin/invitations'], ['get', '/api/admin/studios']] as const) {
      expect((await request(app)[method](path).set('Origin', ORIGIN)).status).toBe(401);
      const forbidden = await request(app)[method](path).set('Origin', ORIGIN).set('Cookie', cookie(owner.sessionToken)).send({ email: fresh() });
      expect(forbidden.status).toBe(403);
    }
    const stillPending = await pool.query('SELECT status FROM signup_applications WHERE id=$1', [id]);
    expect(stillPending.rows[0].status).toBe('pending');
  });

  it('approval records who and when, emails the link, and the link then creates the studio', async () => {
    const email = fresh();
    await services.signups.apply({ email, displayName: 'Kofi', studioName: 'Kofi Photos', about: '' });
    const id = (await pool.query<{ id: string }>('SELECT id FROM signup_applications WHERE lower(email)=$1', [email])).rows[0].id;
    await services.signups.invite({ email: operator }, 'setup');
    await services.accounts.create({ token: linkFor(operator)!, displayName: 'Operator', studioName: 'Operator studio', password });
    const session = await services.auth.login(operator, password);
    const me = await request(app).get('/api/auth/me').set('Cookie', cookie(session.sessionToken));
    expect(me.body.data.isPlatformAdmin).toBe(true);
    const list = await request(app).get('/api/admin/signup-applications?status=pending').set('Origin', ORIGIN).set('Cookie', cookie(session.sessionToken));
    expect(list.status).toBe(200);
    expect(list.body.data.applications.some((item: { id: string }) => item.id === id)).toBe(true);
    const approved = await request(app).post(`/api/admin/signup-applications/${id}/approve`).set('Origin', ORIGIN).set('Cookie', cookie(session.sessionToken));
    expect(approved.status).toBe(200);
    expect(approved.body.data.emailSent).toBe(true);
    const row = (await pool.query('SELECT status,decided_by,decided_at FROM signup_applications WHERE id=$1', [id])).rows[0];
    expect(row.status).toBe('approved');
    expect(row.decided_by.toLowerCase()).toBe(operator);
    expect(row.decided_at).not.toBeNull();
    const token = linkFor(email)!;
    expect(token).toBeTruthy();
    const mailed = sent.at(-1);
    expect(mailed).toMatchObject({ purpose: 'signup', expiresInHours: 168 });
    await services.accounts.create({ token, displayName: 'Kofi', studioName: 'Kofi Photos', password });
    expect((await services.auth.login(email, password)).context?.studioId).toBeTruthy();
  });

  it('a signup link cannot create a studio if the application is not approved', async () => {
    const email = fresh();
    await services.signups.invite({ email }, 'setup');
    const token = linkFor(email)!;
    await services.signups.deny((await pool.query<{ id: string }>('SELECT id FROM signup_applications WHERE lower(email)=$1', [email])).rows[0].id, 'setup');
    await expect(services.accounts.create({ token, displayName: 'X', studioName: 'Y', password })).rejects.toMatchObject({ statusCode: 403, code: 'SIGNUP_NOT_APPROVED' });
    expect((await pool.query('SELECT 1 FROM users WHERE email=$1', [email])).rows).toHaveLength(0);
  });

  it('keeps the decision when the email fails and lets the operator resend', async () => {
    const email = fresh();
    await services.signups.apply({ email, displayName: 'Esi', studioName: 'Esi Studio', about: '' });
    const id = (await pool.query<{ id: string }>('SELECT id FROM signup_applications WHERE lower(email)=$1', [email])).rows[0].id;
    failMail = true;
    const result = await services.signups.approve(id, 'setup');
    failMail = false;
    expect(result.emailSent).toBe(false);
    expect(result.application.status).toBe('approved');
    expect((await services.signups.resend(id)).emailSent).toBe(true);
    expect(linkFor(email)).toBeTruthy();
    await expect(services.signups.resend(randomUUID())).rejects.toMatchObject({ statusCode: 404 });
  });

  it('a denied or existing-account applicant gets the same answer and no change', async () => {
    const existing = fresh();
    await member(existing);
    expect(await services.signups.apply({ email: existing, displayName: 'A', studioName: 'B', about: '' })).toEqual({ accepted: true });
    expect((await pool.query('SELECT 1 FROM signup_applications WHERE lower(email)=$1 AND source=$2 AND studio_name=$3', [existing, 'application', 'B'])).rows).toHaveLength(0);
    const denied = fresh();
    await services.signups.apply({ email: denied, displayName: 'D', studioName: 'Denied', about: '' });
    const id = (await pool.query<{ id: string }>('SELECT id FROM signup_applications WHERE lower(email)=$1', [denied])).rows[0].id;
    await services.signups.deny(id, 'setup');
    expect(await services.signups.apply({ email: denied, displayName: 'D2', studioName: 'Retry', about: '' })).toEqual({ accepted: true });
    expect((await pool.query('SELECT status,studio_name FROM signup_applications WHERE id=$1', [id])).rows[0]).toEqual({ status: 'denied', studio_name: 'Denied' });
    await expect(services.signups.apply({ email: 'not-an-email', displayName: '', studioName: '' })).rejects.toMatchObject({ statusCode: 422 });
  });

  it('a suspended studio disappears from its members until reactivated; other studios are unaffected', async () => {
    const a = await member(fresh());
    const b = await member(fresh());
    await services.signups.setStudioStatus(a.context!.studioId, 'suspended');
    expect((await services.auth.resolveSession(a.sessionToken)).studios).toHaveLength(0);
    await expect(services.auth.resolve(a.sessionToken)).rejects.toThrow();
    expect((await services.auth.resolveSession(b.sessionToken)).studios).toHaveLength(1);
    await services.signups.setStudioStatus(a.context!.studioId, 'active');
    expect((await services.auth.resolveSession(a.sessionToken)).studios).toHaveLength(1);
    await expect(services.signups.setStudioStatus(randomUUID(), 'suspended')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('existing studios stay active and open mode still works as before', async () => {
    expect((await pool.query("SELECT count(*)::int AS n FROM studios WHERE status NOT IN ('active','suspended')")).rows[0].n).toBe(0);
    const open = createApplicationServices({ ...providers, signup: { mode: 'open', adminEmails: [] } });
    const email = fresh();
    await open.accounts.request(email, 'signup');
    expect(linkFor(email)).toBeTruthy();
  });
});
