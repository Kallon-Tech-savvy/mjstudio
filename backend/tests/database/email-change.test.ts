import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { AccountService, type AccountEmailMessage } from '../../src/services/account-service.js';
import { PhotographerAuthService, PostgresScryptPasswordVerifier } from '../../src/services/photographer-auth-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Use an isolated TEST_DATABASE_URL ending in _test.');
const pool = new Pool({ connectionString: url });
const sent: AccountEmailMessage[] = [];
const mail = { assertConfigured() {}, async send(message: AccountEmailMessage) { sent.push(message); } };
const limits = { assertAllowed: async () => undefined };
const accounts = new AccountService(pool, mail, limits, new PostgresScryptPasswordVerifier(pool));
const auth = new PhotographerAuthService(pool, new PostgresScryptPasswordVerifier(pool));
const password = 'synthetic-long-password';
const emails: string[] = [];
afterAll(async () => {
  await pool.query('DELETE FROM studios WHERE id IN (SELECT studio_id FROM studio_members WHERE user_id IN (SELECT id FROM users WHERE email = ANY($1)))', [emails]);
  await pool.query('DELETE FROM users WHERE email = ANY($1)', [emails]);
  await pool.query('DELETE FROM account_action_tokens WHERE email = ANY($1)', [emails]);
  await pool.end();
});

async function user() {
  const email = `change-${randomUUID()}@example.test`;
  emails.push(email);
  await accounts.request(email, 'signup');
  const message = sent.at(-1) as { token: string };
  await accounts.create({ token: message.token, displayName: 'Synthetic', studioName: 'Studio', password });
  const login = await auth.login(email, password);
  return { email, userId: login.context.userId };
}
const link = () => (sent.at(-1) as { token: string }).token;

describe('email change', () => {
  it('moves the account only after the new address is proven, tells the old address, and keeps the session', async () => {
    const me = await user();
    const next = `new-${randomUUID()}@example.test`;
    emails.push(next);
    const before = sent.length;
    await accounts.requestEmailChange(me, next, password);
    expect(sent.length).toBe(before + 1);
    expect(sent.at(-1)).toMatchObject({ email: next, purpose: 'email_change' });
    const stored = await pool.query("SELECT token_hash FROM account_action_tokens WHERE email=$1 AND purpose='email_change'", [next]);
    expect(stored.rows[0].token_hash).not.toBe(link());
    expect((await pool.query('SELECT email FROM users WHERE id=$1', [me.userId])).rows[0].email).toBe(me.email);

    const token = link();
    await expect(accounts.confirmEmailChange(randomUUID(), token)).rejects.toThrow(); // a different signed-in user
    await expect(accounts.confirmEmailChange(me.userId, token)).resolves.toEqual({ changed: true, email: next });
    expect((await pool.query('SELECT email FROM users WHERE id=$1', [me.userId])).rows[0].email).toBe(next);
    expect(sent.at(-1)).toMatchObject({ email: me.email, purpose: 'email_changed', newEmail: next });
    await expect(accounts.confirmEmailChange(me.userId, token)).rejects.toThrow(); // single use
    expect((await auth.login(next, password)).context.userId).toBe(me.userId);
    await expect(auth.login(me.email, password)).rejects.toThrow();
  });

  it('signs out every other device when the change is confirmed, and keeps the confirming session', async () => {
    const me = await user();
    const phone = await auth.login(me.email, password);
    const laptop = await auth.login(me.email, password);
    const next = `moved-${randomUUID()}@example.test`;
    emails.push(next);
    await accounts.requestEmailChange(me, next, password);
    await accounts.confirmEmailChange(me.userId, link(), laptop.sessionToken);
    await expect(auth.resolveSession(laptop.sessionToken)).resolves.toMatchObject({ userId: me.userId });
    await expect(auth.resolveSession(phone.sessionToken)).rejects.toThrow();
  });

  it('needs the current password and does not reveal whether the address is taken', async () => {
    const me = await user();
    const other = await user();
    const before = sent.length;
    await expect(accounts.requestEmailChange(me, `x-${randomUUID()}@example.test`, 'wrong-password-123')).rejects.toMatchObject({ statusCode: 401 });
    expect(sent.length).toBe(before);
    // Taken address: same response, but nothing is sent and no token exists.
    await expect(accounts.requestEmailChange(me, other.email, password)).resolves.toEqual({ accepted: true });
    expect(sent.length).toBe(before);
    expect((await pool.query("SELECT 1 FROM account_action_tokens WHERE email=$1 AND purpose='email_change'", [other.email])).rows).toHaveLength(0);
    await expect(accounts.requestEmailChange(me, me.email.toUpperCase(), password)).rejects.toMatchObject({ code: 'INVALID_ACCOUNT_DETAILS' });
  });

  it('a newer request replaces the older link, and an address claimed meanwhile cannot be taken', async () => {
    const me = await user();
    const a = `a-${randomUUID()}@example.test`; const b = `b-${randomUUID()}@example.test`;
    emails.push(a, b);
    await accounts.requestEmailChange(me, a, password); const first = link();
    await accounts.requestEmailChange(me, b, password); const second = link();
    await expect(accounts.confirmEmailChange(me.userId, first)).rejects.toThrow();
    // Someone registers b before the link is used.
    const rival = await pool.query("INSERT INTO users (id,email,display_name,auth_provider) VALUES ($1,$2,'Rival','integration-test') RETURNING id", [randomUUID(), b]);
    await expect(accounts.confirmEmailChange(me.userId, second)).rejects.toThrow();
    expect((await pool.query('SELECT email FROM users WHERE id=$1', [me.userId])).rows[0].email).toBe(me.email);
    await pool.query('DELETE FROM users WHERE id=$1', [rival.rows[0].id]);
  });
});
