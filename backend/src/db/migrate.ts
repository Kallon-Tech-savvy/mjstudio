import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { migrationFiles } from './migration-files.js';
import { db } from './client.js';

async function executeSqlFile(filePath: string) {
  const sql = await fs.readFile(filePath, 'utf8');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [741029]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    const existing = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [path.basename(filePath)]);
    if (existing.rows[0]) {
      await client.query('COMMIT');
      return;
    }
    await client.query(sql);
    await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [path.basename(filePath)]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required to apply migrations.');
  for (const file of await migrationFiles()) {
    await executeSqlFile(file.path);
  }

  console.log('Database migration completed.');
}

main().finally(() => {
  void db.end();
});
