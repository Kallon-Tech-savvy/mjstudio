-- Indexes for foreign keys that cascade or are looked up by photo / access.
-- Without them, deleting a photograph or a gallery scans these tables once per
-- row removed, and per-photo lookups read the whole table.
CREATE INDEX IF NOT EXISTS idx_photo_selections_photo_id ON photo_selections (photo_id);
CREATE INDEX IF NOT EXISTS idx_recommendations_photo_id ON recommendations (photo_id);
CREATE INDEX IF NOT EXISTS idx_photo_feedback_photo_id ON photo_feedback (photo_id);
CREATE INDEX IF NOT EXISTS idx_photo_feedback_access_id ON photo_feedback (gallery_access_id);
CREATE INDEX IF NOT EXISTS idx_gallery_feedback_access_id ON gallery_feedback (gallery_access_id);
CREATE INDEX IF NOT EXISTS idx_photo_downloads_photo_id ON photo_downloads (photo_id);
CREATE INDEX IF NOT EXISTS idx_photo_downloads_session_id ON photo_downloads (client_session_id);
CREATE INDEX IF NOT EXISTS idx_photo_portfolio_consents_photo_id ON photo_portfolio_consents (photo_id);
CREATE INDEX IF NOT EXISTS idx_portfolio_consent_events_photo_id ON portfolio_consent_events (photo_id);

-- Counting a client's chosen photographs reads only the selected rows.
CREATE INDEX IF NOT EXISTS idx_gallery_selection_items_chosen
  ON gallery_selection_items (gallery_selection_id, photo_id) WHERE selected = TRUE;
