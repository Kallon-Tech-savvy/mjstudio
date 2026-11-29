-- Retain capability expiry so deletion can sweep late uploads after expiry.
ALTER TABLE photo_assets ADD COLUMN upload_capability_expires_at timestamptz;

-- A fresh successful worker invocation is required for processing readiness.
CREATE TABLE photo_worker_heartbeats (
  runtime text PRIMARY KEY CHECK (runtime = 'supabase'),
  last_seen_at timestamptz NOT NULL DEFAULT NOW()
);
