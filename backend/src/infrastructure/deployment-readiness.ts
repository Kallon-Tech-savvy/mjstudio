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

export type InitializationStage = 'configuration' | 'database' | 'migrations' | 'providers';
const settingNames = new Set(['NODE_ENV', 'PORT', 'DATABASE_URL', 'APP_BASE_URL', 'FRONTEND_ORIGINS', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_STORAGE_BUCKET', 'RESEND_API_KEY', 'ACCOUNT_EMAIL_FROM', 'CRON_SECRET', 'SESSION_SECRET']);

/** Return allowlisted field names only, never exception messages or input values. */
export function initializationDiagnostic(stage: InitializationStage, error: unknown) {
  const issues = error && typeof error === 'object' && 'issues' in error && Array.isArray(error.issues) ? error.issues : [];
  const invalidSettings = [...new Set(issues.flatMap(issue => {
    const name = issue && typeof issue === 'object' && Array.isArray(issue.path) ? issue.path[0] : undefined;
    return typeof name === 'string' && settingNames.has(name) ? [name] : [];
  }))].sort();
  return { stage, ...(invalidSettings.length ? { invalidSettings } : {}) };
}
