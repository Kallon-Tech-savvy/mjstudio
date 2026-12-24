ALTER TABLE galleries
  ADD COLUMN IF NOT EXISTS watermark_enabled BOOLEAN NOT NULL DEFAULT TRUE;

INSERT INTO application_jobs (id, job_type, dedupe_key, payload, available_at)
SELECT gen_random_uuid(),
       'PROCESS_PHOTO_ASSETS',
       pa.id::text,
       jsonb_build_object('photoId', p.id, 'sourceAssetId', pa.id, 'regenerate', true),
       NOW()
  FROM photos p
  JOIN galleries g ON g.id = p.gallery_id
  JOIN photo_assets pa ON pa.photo_id = p.id
 WHERE p.deleted_at IS NULL
   AND g.watermark_enabled = TRUE
   AND pa.type = 'original'
   AND pa.state = 'current'
   AND pa.upload_status = 'uploaded'
ON CONFLICT (job_type, dedupe_key) DO UPDATE
  SET payload = EXCLUDED.payload,
      status = 'pending',
      attempts = 0,
      locked_until = NULL,
      lock_token = NULL,
      failed_at = NULL,
      completed_at = NULL,
      last_error = NULL,
      available_at = NOW(),
      updated_at = NOW()
WHERE application_jobs.status IN ('completed', 'failed');
