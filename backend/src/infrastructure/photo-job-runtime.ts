import { timingSafeEqual } from 'node:crypto';
import { logger } from '../logging/logger.js';
import type { RequestHandler } from 'express';
import type { Database } from '../services/service-common.js';
import { JobWorker, type JobService } from '../services/job-service.js';
import { CleanupPhotoAssetsHandler, ProcessPhotoAssetsHandler, ReconcilePhotoAssetHandler } from '../services/job-handlers.js';
import type { SupabasePhotoStorage } from './supabase-photo-storage.js';

export function photoJobRuntime(database: Database, jobs: JobService, storage: SupabasePhotoStorage) {
  const workers = [
    new JobWorker(jobs, new ProcessPhotoAssetsHandler(storage, storage)),
    new JobWorker(jobs, new ReconcilePhotoAssetHandler(storage, jobs)),
    new JobWorker(jobs, new CleanupPhotoAssetsHandler(storage)),
  ];
  return {
    async run() {
      await storage.assertReady(true);
      let attempted = 0;
      const deadline = Date.now() + 40_000;
      // At most five rounds, with a soft time budget checked before each claim.
      // A running attempt finishes under its durable lease; it is not cancelled.
      for (let round = 0; round < 5; round++) {
        let worked = false;
        for (const worker of workers) {
          if (Date.now() >= deadline) break;
          if (await worker.runOne()) { attempted++; worked = true; }
        }
        if (!worked || Date.now() >= deadline) break;
      }
      await database.query("INSERT INTO photo_worker_heartbeats (runtime) VALUES ('supabase') ON CONFLICT (runtime) DO UPDATE SET last_seen_at = NOW()");
      return { attempted };
    },
    async ready() {
      const result = await database.query<{ ready: boolean }>("SELECT last_seen_at > NOW() - INTERVAL '3 minutes' AS ready FROM photo_worker_heartbeats WHERE runtime = 'supabase'");
      return result.rows[0]?.ready === true;
    },
  };
}

export function photoJobEndpoint(secret: string | undefined, run: () => Promise<{ attempted: number }>): RequestHandler {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const expected = Buffer.from(`Bearer ${secret ?? ''}`);
    const supplied = Buffer.from(req.headers.authorization ?? '');
    if (!secret || secret.length < 32 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      const authorizationIssue = !secret || secret.length < 32 ? 'secret_unconfigured'
        : !req.headers.authorization ? 'header_missing'
        : !req.headers.authorization.startsWith('Bearer ') ? 'header_format_invalid'
        : 'credential_mismatch';
      logger.warn({ event: 'photo_worker.authorization_rejected', reason: authorizationIssue }, 'Scheduled photo worker authorization rejected.');
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Worker authorization required.' } });
      return;
    }
    try { res.json({ data: await run() }); }
    catch { res.status(503).json({ error: { code: 'PHOTO_WORKER_UNAVAILABLE', message: 'Photo processing is temporarily unavailable.' } }); }
  };
}
