import { configuredAccountEmail } from './infrastructure/account-email.js';
import { configuredSupabaseStorage } from './infrastructure/supabase-photo-storage.js';
import { photoJobRuntime, photoJobEndpoint } from './infrastructure/photo-job-runtime.js';
import { PendingMigrationsError } from './db/readiness.js';
import { createServerlessApp, deploymentOrigins } from './infrastructure/serverless-app.js';
import { logger } from './logging/logger.js';
import { deploymentReadiness, inspectDatabaseReadiness, type DeploymentChecks } from './infrastructure/deployment-readiness.js';

const checks: DeploymentChecks = {
  database: process.env.DATABASE_URL ? 'unavailable' : 'unconfigured',
  migrations: 'unknown',
  photoStorage: 'unconfigured',
  imageProcessing: 'unconfigured',
};

let inspectPhotos: (() => Promise<Pick<DeploymentChecks, 'photoStorage' | 'imageProcessing'>>) | undefined;

// Export an app for Vercel Functions. Do not listen, exit, run migrations, start
// filesystem storage or launch polling loops during module evaluation/builds.
export default createServerlessApp(async () => {
  // Environment parsing and dependent imports can fail too; keep them inside
  // initialization so malformed configuration still gets a safe JSON response.
  const [{ env }, { db, testDatabaseConnection }, { createApp }, container] = await Promise.all([
    import('./config/env.js'),
    import('./db/client.js'),
    import('./app.js'),
    import('./services/container.js'),
  ]);
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is missing.');
  checks.database = 'unavailable';
  checks.migrations = 'unknown';
  await testDatabaseConnection();
  checks.database = 'ready';
  const { assertDatabaseReady } = await import('./db/readiness.js');
  await assertDatabaseReady(db);
  checks.migrations = 'ready';
  const allowedOrigins = deploymentOrigins({
    frontendOrigins: env.FRONTEND_ORIGINS,
    appBaseUrl: env.APP_BASE_URL,
    deploymentHostname: process.env.VERCEL_URL,
  });
  const providers = container.unavailableProviders(db);
  providers.accountEmail = configuredAccountEmail(env);
  const storage = configuredSupabaseStorage(env);
  if (storage) providers.photoStorage = storage;
  const services = container.createApplicationServices(providers);
  const runtime = storage ? photoJobRuntime(db, services.jobs, storage) : null;
  inspectPhotos = async () => {
    if (!storage || !runtime) return { photoStorage: 'unconfigured', imageProcessing: 'unconfigured' };
    try { await storage.assertReady(); }
    catch { return { photoStorage: 'unavailable', imageProcessing: 'unavailable' }; }
    try { return { photoStorage: 'ready', imageProcessing: env.CRON_SECRET && await runtime.ready() ? 'ready' : 'unavailable' }; }
    catch { return { photoStorage: 'ready', imageProcessing: 'unavailable' }; }
  };
  return createApp(services, { allowedOrigins, photoJobEndpoint: runtime ? photoJobEndpoint(env.CRON_SECRET, () => runtime.run()) : undefined });
}, error => {
  if (error instanceof PendingMigrationsError) checks.migrations = 'pending';
  // Configuration errors can contain credentials. Log safe categories only.
  logger.error({
    event: 'deployment.initialization_failed',
    databaseConfigured: Boolean(process.env.DATABASE_URL),
    pendingMigrations: error instanceof PendingMigrationsError ? error.versions : undefined,
  }, 'API deployment is not ready. Verify DATABASE_URL, migration history and FRONTEND_ORIGINS in Vercel. Production photo storage and worker providers also require configuration.');
}, Date.now, async initialized => {
  if (initialized) {
    const [{ db, testDatabaseConnection }, { assertDatabaseReady }] = await Promise.all([
      import('./db/client.js'), import('./db/readiness.js'),
    ]);
    const database = await inspectDatabaseReadiness(testDatabaseConnection, () => assertDatabaseReady(db));
    return deploymentReadiness({ ...checks, ...database, ...(inspectPhotos ? await inspectPhotos() : {}) });
  }
  return deploymentReadiness(checks);
});
