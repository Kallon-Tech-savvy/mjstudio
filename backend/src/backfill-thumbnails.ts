import { db } from './db/client.js';
import { enqueueThumbnailBackfill, findSoftThumbnails } from './services/thumbnail-backfill.js';

// Dry run by default. Pass --apply to queue regeneration jobs, --limit=N for batch size.
const apply = process.argv.includes('--apply');
const limit = Number(process.argv.find((a) => a.startsWith('--limit='))?.split('=')[1] ?? 200);
try {
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) throw new Error('--limit must be 1-5000');
  if (apply) console.log(JSON.stringify({ queued: await enqueueThumbnailBackfill(db, limit) }));
  else console.log(JSON.stringify({ wouldQueue: (await findSoftThumbnails(db, limit)).length, note: 'dry run; pass --apply' }));
} catch (error) {
  console.error(error instanceof Error ? error.message : 'failed');
  process.exitCode = 1;
} finally {
  await db.end();
}
