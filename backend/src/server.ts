import { configuredAccountEmail } from './infrastructure/account-email.js';
import { configuredSupabaseStorage } from './infrastructure/supabase-photo-storage.js';
import { photoJobRuntime, photoJobEndpoint } from './infrastructure/photo-job-runtime.js';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './logging/logger.js';
import { db, testDatabaseConnection } from './db/client.js';
import { serializeError } from './logging/serialize-error.js';
import { assertDatabaseReady, databaseSetupGuidance, PendingMigrationsError } from './db/readiness.js';
import {
  createApplicationServices,
  developmentAccessDelivery,
  unavailableProviders,
} from './services/container.js';
import { LocalDevelopmentPhotoStorage } from './infrastructure/local-photo-storage.js';
import { CleanupPhotoAssetsHandler, ProcessPhotoAssetsHandler, ReconcilePhotoAssetHandler } from './services/job-handlers.js';
import { JobWorker } from './services/job-service.js';

if (!env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required to start the API server.');
}

try {
  await testDatabaseConnection();
  await assertDatabaseReady(db);
} catch (error) {
  logger.error(
    { err: serializeError(error), pendingMigrations: error instanceof PendingMigrationsError ? error.versions : undefined },
    databaseSetupGuidance(error),
  );
  process.exit(1);
}

const adminEmails = env.PLATFORM_ADMIN_EMAILS.split(',').map(item => item.trim().toLowerCase()).filter(Boolean);
if (env.NODE_ENV === 'production' && env.SIGNUP_MODE === 'approval') {
  if (adminEmails.length === 0 || adminEmails.some(email => !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))) {
    throw new Error('Production signup approval requires valid PLATFORM_ADMIN_EMAILS.');
  }
  if (!env.RESEND_API_KEY || !env.ACCOUNT_EMAIL_FROM || !env.APP_BASE_URL) {
    throw new Error('Production signup approval requires RESEND_API_KEY, ACCOUNT_EMAIL_FROM and APP_BASE_URL.');
  }
}

const providers = unavailableProviders(db);
providers.accountEmail = configuredAccountEmail(env);
providers.signup = { mode: env.SIGNUP_MODE, adminEmails: env.PLATFORM_ADMIN_EMAILS };
const supabaseStorage = configuredSupabaseStorage(env);
if (supabaseStorage) providers.photoStorage = supabaseStorage;
const localPhotoStorage = env.NODE_ENV === 'development' && !supabaseStorage
  ? new LocalDevelopmentPhotoStorage(
    resolve(dirname(fileURLToPath(import.meta.url)), '..', '.local-photo-storage'),
    (env.APP_BASE_URL ?? `http://localhost:${env.PORT}`).replace(/\/+$/, ''),
  )
  : null;

if (env.NODE_ENV === 'development') {
  providers.accessDelivery = developmentAccessDelivery();
  if (localPhotoStorage) providers.photoStorage = localPhotoStorage;
}

const services = createApplicationServices(providers);
const runtime = supabaseStorage ? photoJobRuntime(db, services.jobs, supabaseStorage) : null;
const app = createApp(services, {
  photoJobEndpoint: runtime ? photoJobEndpoint(env.CRON_SECRET, () => runtime.run()) : undefined,
  localPhotoStorage: localPhotoStorage ?? undefined,
});

app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, 'MJ Creative Art backend started');
});

if (localPhotoStorage) {
  const workers = [
    new JobWorker(services.jobs, new ProcessPhotoAssetsHandler(localPhotoStorage, localPhotoStorage)),
    new JobWorker(services.jobs, new CleanupPhotoAssetsHandler(localPhotoStorage)),
    new JobWorker(services.jobs, new ReconcilePhotoAssetHandler(localPhotoStorage, services.jobs)),
  ];
  const pollLocalPhotoJobs = async () => {
    try {
      await Promise.all(workers.map((worker) => worker.runOne()));
    } catch (error) {
      logger.error({ err: serializeError(error) }, 'Local photo processing worker failed');
    } finally {
      const timer = setTimeout(pollLocalPhotoJobs, 1000);
      timer.unref();
    }
  };
  void pollLocalPhotoJobs();
}
