import { Pool } from 'pg';
import { afterAll, expect, it } from 'vitest';
import { migrationFiles } from '../../src/db/migration-files.js';
import { assertDatabaseReady, PendingMigrationsError } from '../../src/db/readiness.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Use an isolated TEST_DATABASE_URL ending in _test.');
const pool = new Pool({ connectionString: url });
afterAll(() => pool.end());

it('rejects an absent ledger without creating one or applying SQL', async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL search_path TO pg_temp');
    await client.query('SAVEPOINT before_check');
    await expect(assertDatabaseReady(client)).rejects.toBeInstanceOf(PendingMigrationsError);
    await client.query('ROLLBACK TO SAVEPOINT before_check');
    const state = await client.query("SELECT to_regclass('schema_migrations') AS ledger, to_regclass('users') AS users");
    expect(state.rows[0]).toEqual({ ledger: null, users: null });
  } finally { await client.query('ROLLBACK'); client.release(); }
});

it('reports the missing versions of a partial ledger without changing existing entries', async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE TEMP TABLE schema_migrations(version text PRIMARY KEY)');
    const files = await migrationFiles();
    await client.query('INSERT INTO schema_migrations VALUES ($1)', [files[0].version]);
    await expect(assertDatabaseReady(client)).rejects.toMatchObject({ versions: files.slice(1).map((file) => file.version) });
    const entries = await client.query('SELECT version FROM schema_migrations');
    expect(entries.rows).toEqual([{ version: files[0].version }]);
  } finally { await client.query('ROLLBACK'); client.release(); }
});

it('accepts the migrated database and preserves its migration timestamps', async () => {
  const before = await pool.query('SELECT version, applied_at FROM schema_migrations ORDER BY version');
  await assertDatabaseReady(pool);
  const after = await pool.query('SELECT version, applied_at FROM schema_migrations ORDER BY version');
  expect(after.rows).toEqual(before.rows);
});

it('does not require nonexistent migration numbers or reject newer ledger entries', async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE TEMP TABLE schema_migrations(version text PRIMARY KEY)');
    for (const file of await migrationFiles()) await client.query('INSERT INTO schema_migrations VALUES ($1)', [file.version]);
    await client.query("INSERT INTO schema_migrations VALUES ('future_migration.sql')");
    await assertDatabaseReady(client);
  } finally { await client.query('ROLLBACK'); client.release(); }
});
