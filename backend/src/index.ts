import { PendingMigrationsError } from './db/readiness.js';
import { createServerlessApp, deploymentOrigins } from './infrastructure/serverless-app.js';
import { logger } from './logging/logger.js';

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
  await testDatabaseConnection();
  const { assertDatabaseReady } = await import('./db/readiness.js');
  await assertDatabaseReady(db);
  const allowedOrigins = deploymentOrigins({
    frontendOrigins: env.FRONTEND_ORIGINS,
    appBaseUrl: env.APP_BASE_URL,
    deploymentHostname: process.env.VERCEL_URL,
  });
  return createApp(container.createApplicationServices(container.unavailableProviders(db)), { allowedOrigins });
}, error => {
  // Configuration errors can contain credentials. Log safe categories only.
  logger.error({
    event: 'deployment.initialization_failed',
    databaseConfigured: Boolean(process.env.DATABASE_URL),
    pendingMigrations: error instanceof PendingMigrationsError ? error.versions : undefined,
  }, 'API deployment is not ready. Verify DATABASE_URL, migration history and FRONTEND_ORIGINS in Vercel. Production photo storage and worker providers also require configuration.');
});
