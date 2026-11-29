ALTER TABLE galleries
  ADD COLUMN selection_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN downloads_enabled BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE photo_feedback
  ADD COLUMN request_type TEXT NOT NULL DEFAULT 'note'
  CHECK (request_type IN ('note', 'review', 'retouch'));
