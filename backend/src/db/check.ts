import { env } from '../config/env.js';
import { logger } from '../logging/logger.js';
import { serializeError } from '../logging/serialize-error.js';
import { db } from './client.js';
import { assertDatabaseReady, databaseSetupGuidance, PendingMigrationsError, assertRoleBypassesRowLevelSecurity } from './readiness.js';

try {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required to check database readiness.');
  await assertDatabaseReady(db);
  await assertRoleBypassesRowLevelSecurity(db);
  console.log('Database connection and application migration ledger are ready. No data was changed.');
} catch (error) {
  logger.error({ err: serializeError(error), pendingMigrations: error instanceof PendingMigrationsError ? error.versions : undefined }, databaseSetupGuidance(error));
  process.exitCode = 1;
} finally {
  await db.end();
}
