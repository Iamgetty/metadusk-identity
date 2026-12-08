ALTER TABLE oauth_refresh_tokens
  ADD COLUMN IF NOT EXISTS client_version bigint NOT NULL DEFAULT 1
  CHECK (client_version > 0);

CREATE INDEX IF NOT EXISTS oauth_refresh_tokens_client_version_idx
  ON oauth_refresh_tokens(client_id, client_version)
  WHERE revoked_at IS NULL;
