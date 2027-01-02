-- Supabase may expose public tables through its Data API. These two arrived in
-- 037, after 033 enabled row-level security. No policies: browser roles get
-- nothing, while the server's owner role is unaffected.
ALTER TABLE editing_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE photograph_versions ENABLE ROW LEVEL SECURITY;
