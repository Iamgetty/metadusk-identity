ALTER TABLE identity_sessions
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

UPDATE identity_sessions
SET last_seen_at = created_at
WHERE last_seen_at IS NULL;

ALTER TABLE identity_sessions
  ALTER COLUMN last_seen_at SET DEFAULT now(),
  ALTER COLUMN last_seen_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS identity_sessions_last_seen_idx
  ON identity_sessions(identity_id, last_seen_at DESC)
  WHERE revoked_at IS NULL;
