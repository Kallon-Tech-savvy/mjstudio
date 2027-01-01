CREATE OR REPLACE FUNCTION enforce_one_current_version()
RETURNS TRIGGER LANGUAGE plpgsql AS $$ DECLARE
  target_photo UUID;
  version_count INTEGER;
  current_count INTEGER;
BEGIN
  IF TG_OP = 'DELETE' THEN target_photo := OLD.photo_id;
  ELSE target_photo := NEW.photo_id; END IF;
  SELECT COUNT(*) INTO version_count
    FROM photograph_versions WHERE photo_id = target_photo;
  IF TG_OP = 'DELETE' AND version_count = 0 THEN RETURN OLD; END IF;
  SELECT COUNT(*) INTO current_count
    FROM photograph_versions
   WHERE photo_id = target_photo AND is_current;
  IF current_count <> 1 THEN
    RAISE EXCEPTION 'a photograph with versions requires exactly one current version';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
