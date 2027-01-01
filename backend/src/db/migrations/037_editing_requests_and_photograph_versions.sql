CREATE TABLE IF NOT EXISTS editing_requests (
  id UUID PRIMARY KEY,
  gallery_id UUID NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
  photo_id UUID NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  gallery_access_id UUID NOT NULL REFERENCES gallery_access(id) ON DELETE CASCADE,
  request_type TEXT NOT NULL CHECK (request_type IN ('note', 'review', 'retouch')),
  message TEXT NOT NULL CHECK (message <> ''),
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'approved', 'rejected', 'completed')),
  decision_note TEXT,
  decided_by_user_id UUID REFERENCES users(id),
  decided_at TIMESTAMPTZ,
  completed_by_user_id UUID REFERENCES users(id),
  completed_at TIMESTAMPTZ,
  result_version_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (status = 'submitted' AND decided_by_user_id IS NULL AND decided_at IS NULL
      AND completed_by_user_id IS NULL AND completed_at IS NULL AND result_version_id IS NULL)
    OR
    (status = 'approved' AND decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL
      AND completed_by_user_id IS NULL AND completed_at IS NULL AND result_version_id IS NULL)
    OR
    (status = 'rejected' AND decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL
      AND decision_note IS NOT NULL AND completed_by_user_id IS NULL
      AND completed_at IS NULL AND result_version_id IS NULL)
    OR
    (status = 'completed' AND decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL
      AND completed_by_user_id IS NOT NULL AND completed_at IS NOT NULL
      AND result_version_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS photograph_versions (
  id UUID PRIMARY KEY,
  photo_id UUID NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  editing_request_id UUID REFERENCES editing_requests(id),
  version_number INTEGER NOT NULL CHECK (version_number > 0),
  status TEXT NOT NULL CHECK (status IN ('processing', 'ready', 'failed')),
  original_asset_id UUID REFERENCES photo_assets(id),
  preview_asset_id UUID REFERENCES photo_assets(id),
  thumbnail_asset_id UUID REFERENCES photo_assets(id),
  download_asset_id UUID REFERENCES photo_assets(id),
  created_by_user_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (photo_id, version_number),
  UNIQUE (editing_request_id),
  CHECK (NOT is_current OR status = 'ready')
);

ALTER TABLE editing_requests
  ADD CONSTRAINT editing_requests_result_version_fk
  FOREIGN KEY (result_version_id) REFERENCES photograph_versions(id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_photograph_versions_current_photo
  ON photograph_versions (photo_id) WHERE is_current;

CREATE OR REPLACE FUNCTION enforce_editing_request_relationships()
RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM gallery_access ga
    WHERE ga.id = NEW.gallery_access_id AND ga.gallery_id = NEW.gallery_id
  ) THEN RAISE EXCEPTION 'editing request access does not belong to gallery'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM photos p
    WHERE p.id = NEW.photo_id AND p.gallery_id = NEW.gallery_id
  ) THEN RAISE EXCEPTION 'editing request photo does not belong to gallery'; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS editing_request_relationships ON editing_requests;
CREATE TRIGGER editing_request_relationships
BEFORE INSERT OR UPDATE ON editing_requests
FOR EACH ROW EXECUTE FUNCTION enforce_editing_request_relationships();

CREATE OR REPLACE FUNCTION enforce_editing_request_transition()
RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN
  IF OLD.status = NEW.status THEN RETURN NEW; END IF;
  IF OLD.status = 'submitted' AND NEW.status IN ('approved', 'rejected') THEN RETURN NEW; END IF;
  IF OLD.status = 'approved' AND NEW.status = 'completed' THEN
    IF NEW.result_version_id IS NULL THEN RAISE EXCEPTION 'completed request requires result version'; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM photograph_versions v
      WHERE v.id = NEW.result_version_id AND v.editing_request_id = NEW.id
        AND v.photo_id = NEW.photo_id AND v.status = 'ready'
    ) THEN RAISE EXCEPTION 'completed request result version is invalid'; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'invalid editing request transition from % to %', OLD.status, NEW.status;
END $$;

DROP TRIGGER IF EXISTS editing_request_transition ON editing_requests;
CREATE TRIGGER editing_request_transition
BEFORE UPDATE OF status ON editing_requests
FOR EACH ROW EXECUTE FUNCTION enforce_editing_request_transition();

CREATE OR REPLACE FUNCTION enforce_photograph_version_request()
RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN
  IF NEW.editing_request_id IS NULL THEN RETURN NEW; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM editing_requests er
    JOIN photos p ON p.id = er.photo_id
    WHERE er.id = NEW.editing_request_id
      AND er.photo_id = NEW.photo_id
      AND er.gallery_id = p.gallery_id
      AND er.status IN ('approved', 'completed')
  ) THEN RAISE EXCEPTION 'version request is not approved for this photo'; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS photograph_version_request ON photograph_versions;
CREATE TRIGGER photograph_version_request
BEFORE INSERT OR UPDATE OF editing_request_id, photo_id ON photograph_versions
FOR EACH ROW EXECUTE FUNCTION enforce_photograph_version_request();

CREATE OR REPLACE FUNCTION enforce_monotonic_version_number()
RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN
  IF NEW.version_number <> COALESCE(
    (SELECT MAX(version_number) + 1 FROM photograph_versions WHERE photo_id = NEW.photo_id),
    1
  ) THEN RAISE EXCEPTION 'photograph version number must be monotonic'; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS photograph_version_monotonic ON photograph_versions;
CREATE TRIGGER photograph_version_monotonic
BEFORE INSERT ON photograph_versions
FOR EACH ROW EXECUTE FUNCTION enforce_monotonic_version_number();

CREATE OR REPLACE FUNCTION enforce_one_current_version()
RETURNS TRIGGER LANGUAGE plpgsql AS $$ DECLARE
  target_photo UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN target_photo := OLD.photo_id;
  ELSE target_photo := NEW.photo_id; END IF;
  IF EXISTS (SELECT 1 FROM photograph_versions WHERE photo_id = target_photo)
    AND NOT EXISTS (
      SELECT 1 FROM photograph_versions WHERE photo_id = target_photo AND is_current
    ) THEN RAISE EXCEPTION 'a photograph with versions requires exactly one current version'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;

DROP TRIGGER IF EXISTS photograph_version_current ON photograph_versions;
CREATE TRIGGER photograph_version_current
AFTER INSERT OR UPDATE OF is_current OR DELETE ON photograph_versions
FOR EACH ROW EXECUTE FUNCTION enforce_one_current_version();

-- Backfill existing current asset sets as legacy version 1.
INSERT INTO photograph_versions (
  id, photo_id, version_number, status, original_asset_id,
  preview_asset_id, thumbnail_asset_id, created_at, is_current
)
SELECT gen_random_uuid(), p.id, 1, 'ready',
       original.id,
       preview.id,
       thumbnail.id,
       p.created_at,
       TRUE
FROM photos p
JOIN photo_assets original ON original.photo_id = p.id
  AND original.type = 'original' AND original.state = 'current'
LEFT JOIN photo_assets preview ON preview.photo_id = p.id
  AND preview.type = 'preview' AND preview.state = 'current'
LEFT JOIN photo_assets thumbnail ON thumbnail.photo_id = p.id
  AND thumbnail.type = 'thumbnail' AND thumbnail.state = 'current'
WHERE p.deleted_at IS NULL
ON CONFLICT (photo_id, version_number) DO NOTHING;
