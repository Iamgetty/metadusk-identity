-- Durable, single-use OIDC refresh-token families.
-- Raw refresh tokens are never stored; only SHA-256 token hashes are persisted.
ALTER TABLE oauth_issued_tokens
  ADD COLUMN IF NOT EXISTS refresh_family_id text;

CREATE INDEX IF NOT EXISTS oauth_issued_tokens_refresh_family_idx
  ON oauth_issued_tokens(refresh_family_id, expires_at)
  WHERE refresh_family_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS oauth_refresh_tokens (
  token_hash bytea PRIMARY KEY,
  family_id text NOT NULL,
  identity_id text NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES applications(client_id) ON DELETE CASCADE,
  scopes text[] NOT NULL,
  auth_time timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT oauth_refresh_tokens_hash_length CHECK (octet_length(token_hash) = 32),
  CONSTRAINT oauth_refresh_tokens_family_length CHECK (length(family_id) BETWEEN 16 AND 128),
  CONSTRAINT oauth_refresh_tokens_scopes_nonempty CHECK (cardinality(scopes) > 0)
);

CREATE INDEX IF NOT EXISTS oauth_refresh_tokens_family_idx
  ON oauth_refresh_tokens(family_id, created_at DESC);

CREATE INDEX IF NOT EXISTS oauth_refresh_tokens_subject_client_idx
  ON oauth_refresh_tokens(identity_id, client_id, expires_at);

CREATE INDEX IF NOT EXISTS oauth_refresh_tokens_expiry_idx
  ON oauth_refresh_tokens(expires_at)
  WHERE revoked_at IS NULL;
