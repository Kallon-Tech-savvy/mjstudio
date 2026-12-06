-- Store the active studio on the authenticated session, not on the user.
-- Existing single-studio sessions are backfilled to preserve their current context.
ALTER TABLE photographer_sessions
  ADD COLUMN IF NOT EXISTS active_studio_id UUID REFERENCES studios(id) ON DELETE SET NULL;

WITH single_membership AS (
  SELECT sm.user_id, MIN(sm.studio_id::text)::uuid AS studio_id
    FROM studio_members sm
   GROUP BY sm.user_id
  HAVING COUNT(*) = 1
)
UPDATE photographer_sessions ps
   SET active_studio_id = single_membership.studio_id
  FROM single_membership
 WHERE ps.user_id = single_membership.user_id
   AND ps.active_studio_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_photographer_sessions_active_studio
  ON photographer_sessions (user_id, active_studio_id)
  WHERE revoked_at IS NULL;
