import { inspectWorkerVault } from './infrastructure/worker-vault-diagnostic.js';
import { configuredAccountEmail } from './infrastructure/account-email.js';
import { PhotoStorageReadinessError, configuredSupabaseStorage } from './infrastructure/supabase-photo-storage.js';
import { photoJobRuntime, photoJobEndpoint } from './infrastructure/photo-job-runtime.js';
import { PendingMigrationsError } from './db/readiness.js';
import { createServerlessApp, deploymentOrigins } from './infrastructure/serverless-app.js';
import { logger } from './logging/logger.js';
import { deploymentReadiness, inspectDatabaseReadiness, type DeploymentChecks, initializationDiagnostic, type InitializationStage } from './infrastructure/deployment-readiness.js';

const checks: DeploymentChecks = {
  database: process.env.DATABASE_URL ? 'unavailable' : 'unconfigured',
  migrations: 'unknown',
  photoStorage: 'unconfigured',
  imageProcessing: 'unconfigured',
};

let initializationStage: InitializationStage = 'configuration';
let initializationFailure: ReturnType<typeof initializationDiagnostic> | undefined;

let inspectPhotos: (() => Promise<Pick<DeploymentChecks, 'photoStorage' | 'imageProcessing'> & { storageIssue?: string; workerIssue?: string; authorizationIssue?: string }>) | undefined;

// Export an app for Vercel Functions. Do not listen, exit, run migrations, start
// filesystem storage or launch polling loops during module evaluation/builds.
export default createServerlessApp(async () => {
  // Environment parsing and dependent imports can fail too; keep them inside
  // initialization so malformed configuration still gets a safe JSON response.
  initializationFailure = undefined;
  initializationStage = 'configuration';
  const { env, assertSignupNotificationConfiguration } = await import('./config/env.js');
  const adminEmails = assertSignupNotificationConfiguration();
  initializationStage = 'database';
  const [{ db, testDatabaseConnection }, { createApp }, container] = await Promise.all([
    import('./db/client.js'),
    import('./app.js'),
    import('./services/container.js'),
  ]);
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is missing.');
  checks.database = 'unavailable';
  checks.migrations = 'unknown';
  await testDatabaseConnection();
  checks.database = 'ready';
  initializationStage = 'migrations';
  const { assertDatabaseReady } = await import('./db/readiness.js');
  await assertDatabaseReady(db);
  checks.migrations = 'ready';
  initializationStage = 'providers';
  const allowedOrigins = deploymentOrigins({
    frontendOrigins: env.FRONTEND_ORIGINS,
    appBaseUrl: env.APP_BASE_URL,
    deploymentHostname: process.env.VERCEL_URL,
  });
  const providers = container.unavailableProviders(db);
  providers.accountEmail = configuredAccountEmail(env);
  providers.signup = { mode: env.SIGNUP_MODE, adminEmails };
  const storage = configuredSupabaseStorage(env);
  if (storage) providers.photoStorage = storage;
  const services = container.createApplicationServices(providers);
  const runtime = storage ? photoJobRuntime(db, services.jobs, storage) : null;
  inspectPhotos = async () => {
    if (!storage || !runtime) return { photoStorage: 'unconfigured', imageProcessing: 'unconfigured' };
    try { await storage.assertReady(); }
    catch (error) { return { photoStorage: 'unavailable', imageProcessing: 'unavailable', storageIssue: error instanceof PhotoStorageReadinessError ? error.reason : 'provider_unavailable' }; }
    if (!env.CRON_SECRET) return { photoStorage: 'ready', imageProcessing: 'unavailable', workerIssue: 'worker_secret_missing' };
    try {
      const ready = await runtime.ready();
      return { photoStorage: 'ready', imageProcessing: ready ? 'ready' : 'unavailable', ...(ready ? {} : { workerIssue: 'heartbeat_stale', authorizationIssue: await inspectWorkerVault(db, env.CRON_SECRET) }) };
    } catch { return { photoStorage: 'ready', imageProcessing: 'unavailable', workerIssue: 'worker_check_failed' }; }
  };
  return createApp(services, { allowedOrigins, photoJobEndpoint: runtime ? photoJobEndpoint(env.CRON_SECRET, () => runtime.run()) : undefined });
}, error => {
  initializationFailure = initializationDiagnostic(initializationStage, error);
  if (error instanceof PendingMigrationsError) checks.migrations = 'pending';
  // Configuration errors can contain credentials. Log safe categories only.
  logger.error({
    event: 'deployment.initialization_failed',
    initialization: initializationFailure,
    databaseConfigured: Boolean(process.env.DATABASE_URL),
    pendingMigrations: error instanceof PendingMigrationsError ? error.versions : undefined,
  }, 'API deployment is not ready. Verify DATABASE_URL, migration history and FRONTEND_ORIGINS in Vercel. Production photo storage and worker providers also require configuration.');
}, Date.now, async initialized => {
  if (initialized) {
    const [{ db, testDatabaseConnection }, { assertDatabaseReady }] = await Promise.all([
      import('./db/client.js'), import('./db/readiness.js'),
    ]);
    const database = await inspectDatabaseReadiness(testDatabaseConnection, () => assertDatabaseReady(db));
    const { storageIssue, workerIssue, authorizationIssue, ...photos } = inspectPhotos ? await inspectPhotos() : {};
    const diagnostics = { ...(storageIssue ? { photoStorage: storageIssue } : {}), ...(workerIssue ? { imageProcessing: workerIssue } : {}), ...(authorizationIssue ? { workerAuthorization: authorizationIssue } : {}) };
    return { ...deploymentReadiness({ ...checks, ...database, ...photos }), ...(Object.keys(diagnostics).length ? { diagnostics } : {}) };
  }
  return { ...deploymentReadiness(checks), ...(initializationFailure ? { diagnostics: { initialization: initializationFailure } } : {}) };
});
