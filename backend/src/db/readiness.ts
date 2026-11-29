import { isDatabasePoolerIdentityError } from '../errors.js';
import type { Database } from '../services/service-common.js';
import { migrationFiles } from './migration-files.js';

export class PendingMigrationsError extends Error {
  constructor(readonly versions: string[]) {
    super('The database has pending application migrations.');
    this.name = 'PendingMigrationsError';
  }
}

/** Read-only: reject an absent or incomplete ledger without applying SQL. */
export async function assertDatabaseReady(database: Pick<Database, 'query'>) {
  const files = await migrationFiles();
  let applied: string[];
  try {
    const result = await database.query<{ version: string }>('SELECT version FROM schema_migrations');
    applied = result.rows.map((row) => row.version);
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== '42P01') throw error;
    applied = [];
  }
  const versions = new Set(applied);
  const pending = files.map((file) => file.version).filter((version) => !versions.has(version));
  if (pending.length > 0) throw new PendingMigrationsError(pending);
}

export function databaseSetupGuidance(error: unknown): string {
  if (error instanceof PendingMigrationsError) {
    return 'Database is reachable but application migrations are missing. From the repository root, run npm run migrate --prefix backend against the intended database, then restart the API. Compiled deployments can use npm run migrate:built from the backend package. No migrations were applied by this readiness check.';
  }
  if (isDatabasePoolerIdentityError(error)) {
    return 'Database pooler cannot match the configured host and username. Copy the complete connection string from the correct database project Connect dialog into backend/.env as DATABASE_URL, replace only the password placeholder, then restart. Do not guess the pooler host or mix connection modes.';
  }
  return 'Cannot verify database readiness. Check DATABASE_URL in backend/.env (host, port, user, password, network reachability), then restart. Inspect the accompanying diagnostic for database permissions or application build issues.';
}
