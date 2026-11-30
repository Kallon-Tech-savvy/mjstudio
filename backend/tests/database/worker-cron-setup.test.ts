import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { expect, it } from 'vitest';
it('fails clearly without Supabase worker extensions and leaves no open transaction', async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Use an isolated test database.');
  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    const sql = await readFile(new URL('../../../docs/sql/configure_photo_worker_cron.sql', import.meta.url), 'utf8');
    await expect(client.query(sql)).rejects.toThrow('Enable Supabase Cron, pg_net and Vault');
    await client.query('ROLLBACK');
    expect((await client.query('SELECT 1 AS ok')).rows[0].ok).toBe(1);
  } finally { client.release(); await pool.end(); }
});
