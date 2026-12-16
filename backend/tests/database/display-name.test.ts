import { createHash, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { PhotographerAuthService } from '../../src/services/photographer-auth-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Display name tests require TEST_DATABASE_URL pointing to a database whose name ends in _test.');
}
const pool = new Pool({ connectionString: url, max: 4 });
const auth = new PhotographerAuthService(pool, { verify: async () => null } as never);
const users: string[] = [];

afterEach(async () => { for (const id of users.splice(0)) await pool.query('DELETE FROM users WHERE id=$1', [id]); });
afterAll(async () => { await pool.end(); });

async function signedIn(name: string) {
  const userId = randomUUID(); users.push(userId);
  await pool.query("INSERT INTO users (id, email, display_name, auth_provider) VALUES ($1,$2,$3,'integration-test')", [userId, `name-${userId}@example.test`, name]);
  const token = `token-${userId}`;
  await pool.query(
    "INSERT INTO photographer_sessions (id,user_id,token_hash,expires_at) VALUES ($1,$2,$3, NOW() + INTERVAL '1 hour')",
    [randomUUID(), userId, createHash('sha256').update(token).digest('hex')]);
  return { userId, token };
}

describe('updateDisplayName', () => {
  it('changes only the signed-in user\'s own name', async () => {
    const me = await signedIn('Before');
    const other = await signedIn('Someone else');
    await expect(auth.updateDisplayName(me.token, '  After  ')).resolves.toEqual({ displayName: 'After' });
    const name = async (id: string) => (await pool.query('SELECT display_name FROM users WHERE id=$1', [id])).rows[0].display_name;
    expect(await name(me.userId)).toBe('After');
    expect(await name(other.userId)).toBe('Someone else');
    await expect(auth.updateDisplayName(me.token, '   ')).rejects.toMatchObject({ code: 'INVALID_DISPLAY_NAME' });
    expect(await name(me.userId)).toBe('After');
  });

  it('rejects an unknown session and changes nothing', async () => {
    const { userId } = await signedIn('Before');
    await expect(auth.updateDisplayName('not-a-session', 'After')).rejects.toMatchObject({ statusCode: 401 });
    expect((await pool.query('SELECT display_name FROM users WHERE id=$1', [userId])).rows[0].display_name).toBe('Before');
  });
});
