import { createApp } from './app.js';
import { env } from './config/env.js';
import { db, testDatabaseConnection } from './db/client.js';
import { assertDatabaseReady, PendingMigrationsError } from './db/readiness.js';
import { createServerlessApp, deploymentOrigins } from './infrastructure/serverless-app.js';
import { logger } from './logging/logger.js';
import { createApplicationServices, unavailableProviders } from './services/container.js';

// Export an app for Vercel Functions. Do not listen, exit, run migrations, start
// filesystem storage or launch polling loops during module evaluation/builds.
export default createServerlessApp(async () => {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is missing.');
  await testDatabaseConnection();
  await assertDatabaseReady(db);
  const allowedOrigins = deploymentOrigins({
    frontendOrigins: env.FRONTEND_ORIGINS,
    appBaseUrl: env.APP_BASE_URL,
    deploymentHostname: process.env.VERCEL_URL,
  });
  return createApp(createApplicationServices(unavailableProviders(db)), { allowedOrigins });
}, error => {
  // Configuration errors can contain credentials. Log safe categories only.
  logger.error({
    event: 'deployment.initialization_failed',
    databaseConfigured: Boolean(env.DATABASE_URL),
    pendingMigrations: error instanceof PendingMigrationsError ? error.versions : undefined,
  }, 'API deployment is not ready. Verify DATABASE_URL, migration history and FRONTEND_ORIGINS in Vercel. Production photo storage and worker providers also require configuration.');
});
