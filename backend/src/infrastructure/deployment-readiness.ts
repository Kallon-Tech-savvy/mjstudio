import { PendingMigrationsError } from '../db/readiness.js';

export interface DeploymentChecks {
  database: 'unconfigured' | 'unavailable' | 'ready';
  migrations: 'unknown' | 'pending' | 'ready';
  photoStorage: 'unconfigured' | 'unavailable' | 'ready';
  imageProcessing: 'unconfigured' | 'unavailable' | 'ready';
}

/** Public readiness contains safe dependency states, never configuration values. */
export function deploymentReadiness(checks: DeploymentChecks) {
  return {
    status: Object.values(checks).every(value => value === 'ready') ? 'ready' as const : 'not_ready' as const,
    checks: { ...checks },
  };
}

export type DeploymentReadiness = ReturnType<typeof deploymentReadiness>;

/** Refresh both checks on every probe; a warm instance must not cache health. */
export async function inspectDatabaseReadiness(
  connect: () => Promise<unknown>,
  verifyMigrations: () => Promise<void>,
): Promise<Pick<DeploymentChecks, 'database' | 'migrations'>> {
  try { if (await connect() === false) return { database: 'unavailable', migrations: 'unknown' }; }
  catch { return { database: 'unavailable', migrations: 'unknown' }; }
  try { await verifyMigrations(); }
  catch (error) { return { database: 'ready', migrations: error instanceof PendingMigrationsError ? 'pending' : 'unknown' }; }
  return { database: 'ready', migrations: 'ready' };
}
