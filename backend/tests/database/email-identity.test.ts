import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { afterAll, expect, it } from 'vitest';
import { PostgresScryptPasswordVerifier } from '../../src/services/photographer-auth-service.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Use an isolated TEST_DATABASE_URL ending in _test.');
const pool = new Pool({ connectionString: url });
afterAll(() => pool.end());
const migration = new URL('../../src/db/migrations/010_user_email_identity.sql', import.meta.url);

it('rejects case-only duplicate users in the migrated application database', async () => {
  const id = randomUUID();
  const email = `identity-${id}@example.test`;
  try {
    await pool.query("INSERT INTO users(id,email,display_name,auth_provider) VALUES ($1,$2,'Synthetic owner','integration-test')", [id, email]);
    const result = await pool.query("INSERT INTO users(id,email,display_name,auth_provider) VALUES ($1,$2,'Synthetic duplicate','integration-test')", [randomUUID(), email.toUpperCase()])
      .then(() => 'accepted', (error: { code: string }) => error.code);
    expect(result).toBe('23505');
  } finally { await pool.query('DELETE FROM users WHERE lower(email) = lower($1)', [email]); }
});

it('preserves email spelling and sign-in identity across migration and replay', async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE TEMP TABLE users(id uuid PRIMARY KEY, email text NOT NULL UNIQUE, password_hash text)');
    const password = randomBytes(24).toString('base64url');
    const salt = randomBytes(16).toString('hex');
    const id = randomUUID();
    await client.query('INSERT INTO users VALUES ($1,$2,$3)', [id, 'Synthetic.Owner@example.test', `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`]);
    const sql = await readFile(migration, 'utf8');
    await client.query(sql);
    await client.query(sql);
    const verifier = new PostgresScryptPasswordVerifier({ query: client.query.bind(client), connect: pool.connect.bind(pool) });
    expect(await verifier.verify('SYNTHETIC.OWNER@EXAMPLE.TEST', password)).toEqual({ userId: id });
    const stored = await client.query('SELECT email FROM users');
    expect(stored.rows).toEqual([{ email: 'Synthetic.Owner@example.test' }]);
  } finally { await client.query('ROLLBACK'); client.release(); }
});

it('stops an upgrade with existing ambiguous identities without changing either record', async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE TEMP TABLE users(id uuid PRIMARY KEY, email text NOT NULL UNIQUE)');
    await client.query('INSERT INTO users VALUES ($1,$2),($3,$4)', [randomUUID(), 'Collision@example.test', randomUUID(), 'collision@example.test']);
    await client.query('SAVEPOINT before_identity_migration');
    await expect(client.query(await readFile(migration, 'utf8'))).rejects.toMatchObject({ message: 'Resolve case-insensitive user email duplicates before applying migration 010.' });
    await client.query('ROLLBACK TO SAVEPOINT before_identity_migration');
    const count = await client.query('SELECT COUNT(*)::int AS count FROM users');
    expect(count.rows[0].count).toBe(2);
    const indexes = await client.query("SELECT COUNT(*)::int AS count FROM pg_indexes WHERE tablename = 'users' AND schemaname LIKE 'pg_temp%' AND indexname = 'users_email_identity_unique'");
    expect(indexes.rows[0].count).toBe(0);
  } finally { await client.query('ROLLBACK'); client.release(); }
});
