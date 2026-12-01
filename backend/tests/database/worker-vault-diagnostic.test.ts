import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { expect, it } from 'vitest';
import { inspectWorkerVault } from '../../src/infrastructure/worker-vault-diagnostic.js';

it('compares the exact active secret inside PostgreSQL without returning Vault values', async () => {
  const base = process.env.TEST_DATABASE_URL;
  if (!base || !new URL(base).pathname.endsWith('_test')) throw new Error('Use an isolated test database.');
  const admin = new Pool({ connectionString: base });
  const name = `worker_vault_${randomUUID().replaceAll('-', '')}_test`;
  const url = new URL(base); url.pathname = `/${name}`;
  let pool: Pool | undefined;
  try {
    await admin.query(`CREATE DATABASE ${name}`);
    pool = new Pool({ connectionString: url.toString() });
    expect(await inspectWorkerVault(pool, 'x'.repeat(32))).toBe('vault_unavailable');
    await pool.query('CREATE SCHEMA vault; CREATE TABLE vault.decrypted_secrets(name text,decrypted_secret text)');
    expect(await inspectWorkerVault(pool, 'x'.repeat(32))).toBe('vault_missing');
    await pool.query("INSERT INTO vault.decrypted_secrets VALUES ('mjstudio_cron_secret',$1)", ['x'.repeat(32)]);
    expect(await inspectWorkerVault(pool, 'x'.repeat(32))).toBe('vault_match');
    expect(await inspectWorkerVault(pool, 'y'.repeat(32))).toBe('vault_mismatch');
    expect(await inspectWorkerVault(pool, 'x'.repeat(32) + ' ')).toBe('vault_mismatch');
    await pool.query("INSERT INTO vault.decrypted_secrets VALUES ('mjstudio_cron_secret',$1)", ['x'.repeat(32)]);
    expect(await inspectWorkerVault(pool, 'x'.repeat(32))).toBe('vault_duplicated');
  } finally { await pool?.end(); await admin.query(`DROP DATABASE IF EXISTS ${name}`); await admin.end(); }
});
