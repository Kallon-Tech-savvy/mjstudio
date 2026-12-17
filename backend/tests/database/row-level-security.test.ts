import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { assertRoleBypassesRowLevelSecurity, RowLevelSecurityRoleError } from '../../src/db/readiness.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Use an isolated TEST_DATABASE_URL ending in _test.');
const pool = new Pool({ connectionString: url });
afterAll(() => pool.end());

describe('row-level security', () => {
  it('is enabled on every public table, so a new migration cannot add an open table', async () => {
    const open = await pool.query(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity ORDER BY 1`);
    expect(open.rows.map((row) => row.relname)).toEqual([]);
  });

  it('shows a browser-style role no rows, while the application connection still reads them', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const email = `rls-${randomUUID()}@example.test`;
      await client.query("INSERT INTO users(id, email, password_hash, display_name) VALUES ($1, $2, 'x', 'Synthetic')", [randomUUID(), email]);
      await client.query('CREATE ROLE rls_probe NOLOGIN');
      await client.query('GRANT USAGE ON SCHEMA public TO rls_probe');
      await client.query('GRANT SELECT ON users, clients, photos TO rls_probe');
      const own = await client.query('SELECT count(*)::int AS n FROM users');
      await client.query('SET LOCAL ROLE rls_probe');
      const probe = await client.query('SELECT count(*)::int AS n FROM users');
      expect(probe.rows[0].n).toBe(0);
      await client.query('RESET ROLE');
      expect(own.rows[0].n).toBeGreaterThanOrEqual(1);
    } finally { await client.query('ROLLBACK'); client.release(); }
  });

  it('accepts the application role and rejects one that neither owns nor bypasses', async () => {
    await expect(assertRoleBypassesRowLevelSecurity(pool)).resolves.toBeUndefined();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('CREATE ROLE rls_plain NOLOGIN');
      await client.query('GRANT USAGE ON SCHEMA public TO rls_plain');
      await client.query('SET LOCAL ROLE rls_plain');
      await expect(assertRoleBypassesRowLevelSecurity(client)).rejects.toBeInstanceOf(RowLevelSecurityRoleError);
    } finally { await client.query('ROLLBACK'); client.release(); }
  });
});
