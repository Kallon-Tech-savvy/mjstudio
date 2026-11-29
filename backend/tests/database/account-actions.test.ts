import request from 'supertest';
import { createApp } from '../../src/app.js';
import { unavailableServices } from '../../src/services/container.js';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, expect, it } from 'vitest';
import { AccountService, type AccountEmailMessage } from '../../src/services/account-service.js';
import { PhotographerAuthService, PostgresScryptPasswordVerifier } from '../../src/services/photographer-auth-service.js';
import { configuredAccountEmail } from '../../src/infrastructure/account-email.js';
const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Use an isolated TEST_DATABASE_URL ending in _test.');
const pool = new Pool({ connectionString: url });
afterAll(() => pool.end());
const limits = { assertAllowed: async () => undefined };
const emails: AccountEmailMessage[] = [];
const mail = { assertConfigured() {}, async send(message: AccountEmailMessage) { emails.push(message); } };
const accounts = new AccountService(pool, mail, limits);
const auth = new PhotographerAuthService(pool, new PostgresScryptPasswordVerifier(pool));
const password = 'synthetic-long-password';
function secret() { const message = emails.at(-1); if (!message || message.purpose === 'password_changed') throw new Error('Missing synthetic action'); return message.token; }
async function signup(email: string) {
  await accounts.request(email, 'signup'); const token = secret();
  await accounts.create({ token, displayName: 'Synthetic owner', studioName: 'Same studio name', password });
  return token;
}
it('creates separate private studios only after proof, rejects reuse and resets all sessions', async () => {
  const email = `account-${randomUUID()}@example.test`;
  const other = `account-${randomUUID()}@example.test`;
  try {
    await accounts.request(email, 'signup'); const token = secret();
    expect((await pool.query('SELECT id FROM users WHERE email=$1', [email])).rows).toHaveLength(0);
    const stored = await pool.query('SELECT token_hash FROM account_action_tokens WHERE email=$1', [email]);
    expect(stored.rows[0].token_hash).not.toBe(token);
    expect(await accounts.inspect(token, 'signup')).toMatchObject({ state: 'ready', email });
    await expect(accounts.inspect(token, 'password_reset')).rejects.toThrow();
    const completions = await Promise.allSettled([1,2].map(() => accounts.create({ token, displayName: 'Synthetic owner', studioName: 'Same studio name', password })));
    expect(completions.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    await expect(accounts.inspect(token, 'signup')).rejects.toThrow();
    await signup(other);
    const first = await auth.login(email, password, true);
    const second = await auth.login(email, password, false);
    const otherLogin = await auth.login(other, password);
    expect(first.context.studioId).not.toBe(otherLogin.context.studioId);
    await accounts.request(email, 'signup');
    expect(await accounts.inspect(secret(), 'signup')).toMatchObject({ state: 'existing_account' });
    await expect(accounts.create({ token: secret(), displayName: 'Claim', studioName: 'Claim', password })).rejects.toThrow('already has a studio');
    await accounts.request(email, 'password_reset'); const reset = secret();
    const changed = await accounts.resetPassword(reset, 'synthetic-updated-password');
    expect(changed.changed).toBe(true);
    await expect(auth.resolve(first.sessionToken)).rejects.toThrow();
    await expect(auth.resolve(second.sessionToken)).rejects.toThrow();
    expect(await auth.resolve(otherLogin.sessionToken)).not.toBeNull();
    await expect(auth.login(email, password)).rejects.toThrow();
    expect((await auth.login(email, 'synthetic-updated-password')).context.studioId).toBe(first.context.studioId);
    await expect(accounts.resetPassword(reset, password)).rejects.toThrow();
  } finally {
    await pool.query('DELETE FROM studios WHERE id IN (SELECT studio_id FROM studio_members WHERE user_id IN (SELECT id FROM users WHERE email=ANY($1)))', [[email,other]]);
    await pool.query('DELETE FROM users WHERE email=ANY($1)', [[email,other]]);
    await pool.query('DELETE FROM account_action_tokens WHERE email=ANY($1)', [[email,other]]);
  }
});
it('unknown recovery cannot reset a later account, expired links fail and missing delivery creates no token', async () => {
  const email = `unknown-${randomUUID()}@example.test`;
  try {
    expect(await accounts.request(email, 'password_reset')).toEqual({ accepted: true }); const token = secret();
    expect(await accounts.inspect(token, 'password_reset')).toMatchObject({ state: 'no_reset_account' });
    await signup(email);
    await expect(accounts.resetPassword(token, password)).rejects.toThrow();
    await accounts.request(email, 'password_reset'); const expired = secret();
    await pool.query("UPDATE account_action_tokens SET created_at=NOW()-interval '2 hours',expires_at=NOW()-interval '1 hour' WHERE email=$1 AND consumed_at IS NULL", [email]);
    await expect(accounts.inspect(expired, 'password_reset')).rejects.toThrow();
    const unavailable = new AccountService(pool, configuredAccountEmail({}), limits);
    const before = await pool.query('SELECT count(*) FROM account_action_tokens WHERE email=$1', [email]);
    await expect(unavailable.request(email, 'signup')).rejects.toThrow('delivery is unavailable');
    expect((await pool.query('SELECT count(*) FROM account_action_tokens WHERE email=$1', [email])).rows).toEqual(before.rows);
  } finally {
    await pool.query('DELETE FROM studios WHERE id IN (SELECT studio_id FROM studio_members WHERE user_id IN (SELECT id FROM users WHERE email=$1))', [email]);
    await pool.query('DELETE FROM users WHERE email=$1', [email]);
    await pool.query('DELETE FROM account_action_tokens WHERE email=$1', [email]);
  }
});

it('serializes old-password sign-in with recovery and commits a reset despite notification failure', async () => {
  const email = `race-${randomUUID()}@example.test`;
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  let entered: () => void = () => {};
  const verified = new Promise<void>(resolve => { entered = resolve; });
  try {
    await signup(email);
    await accounts.request(email, 'password_reset'); const token = secret();
    const verifier = new PostgresScryptPasswordVerifier(pool);
    const racingAuth = new PhotographerAuthService(pool, { async verify(address, value, transaction) {
      const identity = await verifier.verify(address, value, transaction);
      entered(); await gate; return identity;
    } });
    const login = racingAuth.login(email, password).catch(() => null);
    await verified;
    const failingMail = { assertConfigured() {}, async send() { throw new Error('synthetic delivery failure'); } };
    const reset = new AccountService(pool, failingMail, limits).resetPassword(token, 'synthetic-recovered-password');
    release();
    const session = await login;
    expect(await reset).toEqual({ changed: true, notificationSent: false });
    if (session) await expect(auth.resolve(session.sessionToken)).rejects.toThrow();
    await expect(auth.login(email, password)).rejects.toThrow();
    expect((await auth.login(email, 'synthetic-recovered-password')).context.email).toBe(email);
  } finally {
    release();
    await pool.query('DELETE FROM studios WHERE id IN (SELECT studio_id FROM studio_members WHERE user_id IN (SELECT id FROM users WHERE email=$1))', [email]);
    await pool.query('DELETE FROM users WHERE email=$1', [email]);
    await pool.query('DELETE FROM account_action_tokens WHERE email=$1', [email]);
  }
});
it('does not expose account links to a browser database role even with table SELECT privileges', async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE ROLE mjstudio_account_reader_test NOLOGIN');
    await client.query('GRANT USAGE ON SCHEMA public TO mjstudio_account_reader_test');
    await client.query('GRANT SELECT ON public.account_action_tokens TO mjstudio_account_reader_test');
    await client.query("INSERT INTO account_action_tokens(id,email,purpose,token_hash,expires_at) VALUES ($1,'rls@example.test','signup',$2,NOW()+interval '30 minutes')", [randomUUID(), 'a'.repeat(64)]);
    await client.query('SET LOCAL ROLE mjstudio_account_reader_test');
    expect((await client.query('SELECT * FROM public.account_action_tokens')).rows).toEqual([]);
  } finally { await client.query('ROLLBACK'); client.release(); }
});
it('invalidates undelivered links and finishes an orphaned identity without claiming another studio', async () => {
  const email = `orphan-${randomUUID()}@example.test`;
  const id = randomUUID();
  let unsent = '';
  try {
    const failing = new AccountService(pool, { assertConfigured() {}, async send(message) { if (message.purpose !== 'password_changed') unsent = message.token; throw new Error('synthetic failure'); } }, limits);
    await expect(failing.request(email, 'signup')).rejects.toThrow('synthetic failure');
    await expect(accounts.inspect(unsent, 'signup')).rejects.toThrow();
    await pool.query("INSERT INTO users(id,email,display_name,auth_provider) VALUES ($1,$2,'Synthetic orphan','integration-test')", [id, email]);
    await signup(email);
    const owner = await auth.login(email, password);
    expect(owner.context.userId).toBe(id);
    expect(owner.context.role).toBe('owner');
    expect((await pool.query('SELECT count(*)::int AS count FROM studio_members WHERE user_id=$1', [id])).rows[0].count).toBe(1);
  } finally {
    await pool.query('DELETE FROM studios WHERE id IN (SELECT studio_id FROM studio_members WHERE user_id=$1)', [id]);
    await pool.query('DELETE FROM users WHERE id=$1', [id]);
    await pool.query('DELETE FROM account_action_tokens WHERE email=$1', [email]);
  }
});

it('completes the public API journey from verification through sign-in and recovery using the real database', async () => {
  const email = `http-${randomUUID()}@example.test`;
  const services = unavailableServices();
  services.accounts = accounts; services.auth = auth; services.rateLimits = limits;
  const app = createApp(services, { allowedOrigins: ['https://studio.example.test'] });
  const post = (path: string) => request(app).post(`/api/auth/${path}`).set('Origin', 'https://studio.example.test');
  try {
    const response = await post('account/request').send({ email }).expect(202);
    expect(JSON.stringify(response.body)).not.toContain(secret());
    const token = secret();
    await post('account/inspect').send({ token, purpose: 'signup' }).expect(200);
    await post('account/complete').send({ token, displayName: 'Synthetic HTTP owner', studioName: 'HTTP studio', password }).expect(201);
    const login = await post('login').send({ email, password, rememberMe: true }).expect(200);
    const cookie = login.headers['set-cookie'][0].split(';')[0];
    expect(login.body.data.user.role).toBe('owner');
    const me = await request(app).get('/api/auth/me').set('Cookie', cookie).expect(200);
    expect(me.body.data.user.email).toBe(email);
    await post('password/request').send({ email }).expect(202);
    await post('password/reset').send({ token: secret(), password: 'synthetic-http-updated-password' }).expect(200);
    await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
    await post('login').send({ email, password }).expect(401);
    await post('login').send({ email, password: 'synthetic-http-updated-password' }).expect(200);
  } finally {
    await pool.query('DELETE FROM studios WHERE id IN (SELECT studio_id FROM studio_members WHERE user_id IN (SELECT id FROM users WHERE email=$1))', [email]);
    await pool.query('DELETE FROM users WHERE email=$1', [email]);
    await pool.query('DELETE FROM account_action_tokens WHERE email=$1', [email]);
  }
});
