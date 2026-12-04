ALTER TABLE oauth_authorization_codes
  ADD COLUMN IF NOT EXISTS client_version bigint NOT NULL DEFAULT 1
  CHECK (client_version > 0);

CREATE INDEX IF NOT EXISTS oauth_authorization_codes_client_version_idx
  ON oauth_authorization_codes(client_id, client_version)
  WHERE redeemed_at IS NULL;
