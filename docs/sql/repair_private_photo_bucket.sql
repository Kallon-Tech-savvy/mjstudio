-- MJ Studio private photo bucket setup/repair.
-- Run this COMPLETE file in the intended Supabase project's SQL Editor.
-- Matches Vercel SUPABASE_STORAGE_BUCKET=mjstudio-photos.
-- No photos are deleted; no browser-role policies or public access are granted.
BEGIN;
DO $mj_photo_bucket$
BEGIN
  IF to_regclass('storage.buckets') IS NULL THEN
    RAISE EXCEPTION 'Supabase Storage is not available in this database. Select the intended Supabase project.';
  END IF;
END;
$mj_photo_bucket$;
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('mjstudio-photos', 'mjstudio-photos', FALSE, 26214400,
        ARRAY['image/jpeg','image/png','image/webp','image/avif','image/tiff','image/gif']::text[])
ON CONFLICT(id) DO UPDATE SET
  public=FALSE,
  file_size_limit=26214400,
  allowed_mime_types=ARRAY['image/jpeg','image/png','image/webp','image/avif','image/tiff','image/gif']::text[];
COMMIT;
-- Confirm the result. If this is correct but readiness still fails, check the
-- SUPABASE_URL and server-only SUPABASE_SERVICE_ROLE_KEY in Vercel.
SELECT id, public, file_size_limit, allowed_mime_types
FROM storage.buckets WHERE id='mjstudio-photos';
