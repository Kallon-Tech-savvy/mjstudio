import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { expect, it } from 'vitest';

it('repairs private bucket policy idempotently without changing stored objects', async () => {
  const base = process.env.TEST_DATABASE_URL;
  if (!base || !new URL(base).pathname.endsWith('_test')) throw new Error('Use an isolated test database.');
  const admin = new Pool({ connectionString: base });
  const name = `storage_repair_${randomUUID().replaceAll('-', '')}_test`;
  const url = new URL(base); url.pathname = `/${name}`;
  let pool: Pool | undefined;
  try {
    await admin.query(`CREATE DATABASE ${name}`);
    pool = new Pool({ connectionString: url.toString() });
    const client = await pool.connect();
    try {
      const sql = await readFile(new URL('../../../docs/sql/repair_private_photo_bucket.sql', import.meta.url), 'utf8');
      await expect(client.query(sql)).rejects.toThrow('Supabase Storage is not available');
      await client.query('ROLLBACK');
      await client.query('CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text UNIQUE,public boolean,file_size_limit bigint,allowed_mime_types text[]); CREATE TABLE storage.objects(id uuid PRIMARY KEY,bucket_id text REFERENCES storage.buckets(id))');
      await client.query("INSERT INTO storage.buckets(id,name,public) VALUES('mjstudio-photos','mjstudio-photos',true)");
      await client.query("INSERT INTO storage.objects(id,bucket_id) VALUES($1,'mjstudio-photos')", [randomUUID()]);
      await client.query(sql); await client.query(sql);
      const bucket = (await client.query("SELECT public,file_size_limit::int,allowed_mime_types FROM storage.buckets WHERE id='mjstudio-photos'")).rows[0];
      expect(bucket).toMatchObject({ public: false, file_size_limit: 26214400 });
      expect(bucket.allowed_mime_types).toContain('image/webp');
      expect((await client.query('SELECT count(*)::int AS count FROM storage.objects')).rows[0].count).toBe(1);
      expect((await client.query('SELECT count(*)::int AS count FROM storage.buckets')).rows[0].count).toBe(1);
    } finally { client.release(); }
  } finally {
    await pool?.end(); await admin.query(`DROP DATABASE IF EXISTS ${name}`); await admin.end();
  }
});
