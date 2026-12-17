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

/**
 * Read-only: with row-level security enabled, the application's connection must own the
 * tables or bypass row-level security, or every query would silently return no rows.
 */
export async function assertRoleBypassesRowLevelSecurity(database: Pick<Database, 'query'>) {
  const result = await database.query<{ bypass: boolean; foreign_tables: string }>(
    `SELECT (r.rolsuper OR r.rolbypassrls) AS bypass,
            (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relrowsecurity AND NOT pg_has_role(current_user, c.relowner, 'USAGE')) AS foreign_tables
     FROM pg_roles r WHERE r.rolname = current_user`);
  const row = result.rows[0];
  if (!row || (!row.bypass && Number(row.foreign_tables) > 0)) throw new RowLevelSecurityRoleError();
}

export class RowLevelSecurityRoleError extends Error {
  constructor() {
    super('The database role used by the application neither owns the tables nor bypasses row-level security.');
    this.name = 'RowLevelSecurityRoleError';
  }
}

export function databaseSetupGuidance(error: unknown): string {
  if (error instanceof PendingMigrationsError) {
    return 'Database is reachable but application migrations are missing. From the repository root, run npm run migrate --prefix backend against the intended database, then restart the API. Compiled deployments can use npm run migrate:built from the backend package. No migrations were applied by this readiness check.';
  }
  if (error instanceof RowLevelSecurityRoleError) {
    return 'Row-level security is enabled but this DATABASE_URL role would see no rows. Use the project owner role (for Supabase, the postgres role) from the Connect dialog.';
  }
  if (isDatabasePoolerIdentityError(error)) {
    return 'Database pooler cannot match the configured host and username. Copy the complete connection string from the correct database project Connect dialog into backend/.env as DATABASE_URL, replace only the password placeholder, then restart. Do not guess the pooler host or mix connection modes.';
  }
  return 'Cannot verify database readiness. Check DATABASE_URL in backend/.env (host, port, user, password, network reachability), then restart. Inspect the accompanying diagnostic for database permissions or application build issues.';
}
