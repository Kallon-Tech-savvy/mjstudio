-- The photographer's finished edit of a selected photograph. The original is kept.
ALTER TABLE photo_assets DROP CONSTRAINT IF EXISTS photo_assets_type_check;
ALTER TABLE photo_assets
  ADD CONSTRAINT photo_assets_type_check CHECK (type IN ('original', 'preview', 'thumbnail', 'download', 'final'));
