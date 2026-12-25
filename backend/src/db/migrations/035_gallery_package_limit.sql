-- Package maximum per gallery (NULL = no limit) and the moment the photographer
-- approved a client's sent selection (NULL = still revisable by the client).
ALTER TABLE galleries
  ADD COLUMN IF NOT EXISTS selection_limit INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'galleries_selection_limit_positive') THEN
    ALTER TABLE galleries
      ADD CONSTRAINT galleries_selection_limit_positive
      CHECK (selection_limit IS NULL OR (selection_limit > 0 AND selection_limit <= 10000));
  END IF;
END $$;

ALTER TABLE gallery_selections
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
