ALTER TABLE photo_assets
  ADD COLUMN IF NOT EXISTS version_id UUID REFERENCES photograph_versions(id);

CREATE INDEX IF NOT EXISTS idx_photo_assets_version_id
  ON photo_assets(version_id);

ALTER TABLE photograph_versions
  ADD COLUMN IF NOT EXISTS download_asset_id UUID REFERENCES photo_assets(id);

COMMENT ON COLUMN photo_assets.version_id IS
  'Logical photograph version this asset belongs to. A non-current staged asset has version_id and state=superseded.';

DROP INDEX IF EXISTS uq_photograph_versions_current_photo;

CREATE OR REPLACE FUNCTION enforce_one_current_version()
RETURNS TRIGGER LANGUAGE plpgsql AS $$ DECLARE
  target_photo UUID;
  current_count INTEGER;
BEGIN
  IF TG_OP = 'DELETE' THEN target_photo := OLD.photo_id;
  ELSE target_photo := NEW.photo_id; END IF;
  SELECT COUNT(*) INTO current_count
    FROM photograph_versions
   WHERE photo_id = target_photo AND is_current;
  IF current_count <> 1 THEN
    RAISE EXCEPTION 'a photograph with versions requires exactly one current version';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
