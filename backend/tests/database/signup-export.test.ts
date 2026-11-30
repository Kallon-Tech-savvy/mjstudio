import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { Pool } from 'pg';
import { expect, it } from 'vitest';

it('applies the Supabase signup export atomically, replays safely and rejects missing or inconsistent history', async () => {
  const baseUrl = process.env.TEST_DATABASE_URL;
  if (!baseUrl || !new URL(baseUrl).pathname.endsWith('_test')) throw new Error('Use an isolated TEST_DATABASE_URL ending in _test.');
  const admin = new Pool({ connectionString: baseUrl });
  const databaseName = `signup_export_${randomUUID().replaceAll('-', '')}_test`;
  const url = new URL(baseUrl); url.pathname = `/${databaseName}`;
  let database: Pool | undefined;
  try {
    await admin.query(`CREATE DATABASE ${databaseName}`);
    database = new Pool({ connectionString: url.toString() });
    const client = await database.connect();
    try {
      const sql = await readFile(new URL('../../../docs/sql/014_account_signup_supabase.sql', import.meta.url), 'utf8');
      await expect(client.query(sql)).rejects.toThrow('Application tables or migration history are missing');
      await client.query('ROLLBACK');
      expect((await client.query("SELECT to_regclass('public.users') AS users")).rows[0].users).toBeNull();
      await client.query('CREATE TABLE schema_migrations(version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT NOW())');
      const directory = new URL('../../src/db/migrations/', import.meta.url);
      const previous = (await readdir(directory)).filter(name => name.endsWith('.sql') && name < '014_verified_account_actions.sql').sort();
      for (const name of previous) {
        await client.query('BEGIN');
        await client.query(await readFile(new URL(name, directory), 'utf8'));
        await client.query('INSERT INTO schema_migrations(version) VALUES ($1)', [name]);
        await client.query('COMMIT');
      }
      await client.query("DELETE FROM schema_migrations WHERE version='013_gallery_client_access_scope.sql'");
      await expect(client.query(sql)).rejects.toThrow('Apply prerequisite application migrations before signup');
      await client.query('ROLLBACK');
      expect((await client.query("SELECT to_regclass('public.account_action_tokens') AS tokens")).rows[0].tokens).toBeNull();
      await client.query("INSERT INTO schema_migrations(version) VALUES ('013_gallery_client_access_scope.sql')");
      await client.query(sql);
      const before = await client.query('SELECT version, applied_at FROM schema_migrations ORDER BY version');
      await client.query(sql);
      expect((await client.query('SELECT version, applied_at FROM schema_migrations ORDER BY version')).rows).toEqual(before.rows);
      expect((await client.query("SELECT relrowsecurity FROM pg_class WHERE oid='public.account_action_tokens'::regclass")).rows[0].relrowsecurity).toBe(true);
      expect((await client.query("SELECT count(*)::int AS count FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='email_verified_at'")).rows[0].count).toBe(1);
      await client.query("DELETE FROM schema_migrations WHERE version='014_verified_account_actions.sql'");
      await expect(client.query(sql)).rejects.toThrow('Signup objects already exist without migration 014 history');
      await client.query('ROLLBACK');
      expect((await client.query("SELECT 1 FROM schema_migrations WHERE version='014_verified_account_actions.sql'")).rows).toHaveLength(0);
      await client.query("INSERT INTO schema_migrations(version) VALUES ('014_verified_account_actions.sql')");
      await client.query('DROP TABLE account_action_tokens');
      await expect(client.query(sql)).rejects.toThrow('Migration history and signup schema disagree');
      await client.query('ROLLBACK');
    } finally { client.release(); }
  } finally {
    await database?.end();
    await admin.query(`DROP DATABASE IF EXISTS ${databaseName}`);
    await admin.end();
  }
});
