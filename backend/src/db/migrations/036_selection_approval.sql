-- Who approved the client's sent selection (approved_at is added in 035).
ALTER TABLE gallery_selections
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES users(id) ON DELETE SET NULL;
