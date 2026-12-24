-- Plan step B: duplicate detection, safe download copy, placeholder colour.
--  * photos.content_hash: SHA-256 of the verified original bytes, set by the
--    server when an upload is confirmed (never taken from the client).
--  * photos.average_color: "#rrggbb" used as a placeholder while a photo loads.
--  * photo_assets.type 'download': a re-encoded copy without location data,
--    served to clients instead of the untouched original.
ALTER TABLE photos
  ADD COLUMN IF NOT EXISTS content_hash TEXT,
  ADD COLUMN IF NOT EXISTS average_color TEXT;

ALTER TABLE photos DROP CONSTRAINT IF EXISTS photos_content_hash_check;
ALTER TABLE photos ADD CONSTRAINT photos_content_hash_check
  CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$');
ALTER TABLE photos DROP CONSTRAINT IF EXISTS photos_average_color_check;
ALTER TABLE photos ADD CONSTRAINT photos_average_color_check
  CHECK (average_color IS NULL OR average_color ~ '^#[0-9a-f]{6}$');

CREATE INDEX IF NOT EXISTS idx_photos_gallery_content_hash
  ON photos (gallery_id, content_hash)
  WHERE content_hash IS NOT NULL AND deleted_at IS NULL;

ALTER TABLE photo_assets DROP CONSTRAINT IF EXISTS photo_assets_type_check;
ALTER TABLE photo_assets
  ADD CONSTRAINT photo_assets_type_check CHECK (type IN ('original', 'preview', 'thumbnail', 'download'));
