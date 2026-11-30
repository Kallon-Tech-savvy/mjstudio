import { configuredSupabaseStorage, PhotoStorageReadinessError } from './infrastructure/supabase-photo-storage.js';

// Never print credentials, provider messages, signed links or database URLs.
try {
  const { env } = await import('./config/env.js');
  const storage = configuredSupabaseStorage(env);
  if (!storage) {
    console.error(JSON.stringify({ status: 'unconfigured', required: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_STORAGE_BUCKET'] }));
    process.exitCode = 1;
  } else {
    await storage.assertReady();
    console.log(JSON.stringify({ status: 'ready' }));
  }
} catch (error) {
  console.error(JSON.stringify({ status: 'unavailable', reason: error instanceof PhotoStorageReadinessError ? error.reason : 'configuration_invalid' }));
  process.exitCode = 1;
}
